import { cookies } from "next/headers";
import {
  createSchemaHealer,
  handleApiError,
  isSchemaDriftError,
  NO_STORE_HEADERS,
  parseJsonObject,
} from "../../../lib/api-error";
import { sql } from "../../../lib/db";
import {
  calculateAllHabitStreaks,
  calculateMonthlyHabitSummary,
  deduplicateHabitLogs,
  getZonedDateKey,
  validateHabitCheckInInput,
  type HabitBaselineKey,
  type HabitCheckInRecord,
} from "../../../lib/habits";
import { isValidTimezone, normalizeOnboardingProfile } from "../../../lib/onboarding-profile";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";

type HabitLogRow = {
  habit_key: string;
  local_date: string;
  completed: boolean;
  updated_at: string | null;
};

const withHabitSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS habit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    habit_key TEXT NOT NULL,
    local_date DATE NOT NULL,
    completed BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, habit_key, local_date)
  )`;
  await sql`ALTER TABLE habit_logs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS habit_logs_user_habit_date_unique ON habit_logs (user_id, habit_key, local_date)`;
});

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

async function resolveUserTimezone(userId: string, explicitTimezone?: string | null): Promise<string> {
  if (explicitTimezone && isValidTimezone(explicitTimezone)) {
    return explicitTimezone.trim();
  }
  try {
    const rows = await sql`SELECT onboarding_profile FROM user_settings WHERE user_id = ${userId} LIMIT 1`;
    const profile = normalizeOnboardingProfile(
      (rows[0] as { onboarding_profile?: Record<string, unknown> | null } | undefined)?.onboarding_profile,
    );
    return profile.habitBaselines.timezone || "UTC";
  } catch (error) {
    if (isSchemaDriftError(error)) return "UTC";
    throw error;
  }
}

async function loadUserHabitLogs(userId: string): Promise<HabitCheckInRecord[]> {
  const rows = await withHabitSchemaHeal(
    () => sql`SELECT habit_key, local_date::text AS local_date, completed, updated_at::text AS updated_at
      FROM habit_logs
      WHERE user_id = ${userId}
      ORDER BY local_date DESC, habit_key ASC
      LIMIT 400`,
  ) as HabitLogRow[];

  return deduplicateHabitLogs(
    rows.map((row) => ({
      habitKey: row.habit_key as HabitBaselineKey,
      localDate: row.local_date,
      completed: Boolean(row.completed),
      updatedAt: row.updated_at ?? null,
    })),
  );
}

export async function GET(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return Response.json({ error: "Sign in to load habits." }, { status: 401, headers: NO_STORE_HEADERS });

    const url = new URL(request.url);
    const timezone = await resolveUserTimezone(userId, url.searchParams.get("timezone"));
    const todayKey = getZonedDateKey(new Date(), timezone);
    const logs = await loadUserHabitLogs(userId);
    const streaks = calculateAllHabitStreaks(logs, todayKey);
    const monthlySummary = calculateMonthlyHabitSummary(logs, todayKey);

    return Response.json(
      {
        timezone,
        todayKey,
        logs,
        streaks,
        monthlySummary,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "habits/GET", "Unable to load habits right now.");
  }
}

async function saveHabitCheckIn(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return Response.json({ error: "Sign in to record habit check-ins." }, { status: 401, headers: NO_STORE_HEADERS });

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;

  const resolvedTz = await resolveUserTimezone(
    userId,
    typeof body.timezone === "string" ? body.timezone : null,
  );
  const validated = validateHabitCheckInInput({ ...body, timezone: body.timezone ?? resolvedTz });
  if (!validated.ok) {
    return Response.json({ error: validated.error }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const { habitKey, localDate, completed, timezone } = validated.data;

  // Inspect existing row to report whether this write was an idempotent duplicate check-in.
  const existingRows = await withHabitSchemaHeal(
    () => sql`SELECT completed FROM habit_logs WHERE user_id = ${userId} AND habit_key = ${habitKey} AND local_date = ${localDate}::date LIMIT 1`,
  ) as Array<{ completed: boolean }>;
  const deduplicated = existingRows.length > 0 && Boolean(existingRows[0].completed) === completed;

  // Single atomic upsert on UNIQUE (user_id, habit_key, local_date) guarantees zero duplicate rows under concurrency.
  const upsertedRows = await withHabitSchemaHeal(
    () => sql`INSERT INTO habit_logs (user_id, habit_key, local_date, completed, updated_at)
      VALUES (${userId}, ${habitKey}, ${localDate}::date, ${completed}, NOW())
      ON CONFLICT (user_id, habit_key, local_date) DO UPDATE SET
        completed = EXCLUDED.completed,
        updated_at = NOW()
      RETURNING habit_key, local_date::text AS local_date, completed, updated_at::text AS updated_at`,
  ) as HabitLogRow[];

  const savedRow = upsertedRows[0];
  const todayKey = getZonedDateKey(new Date(), timezone);
  const logs = await loadUserHabitLogs(userId);
  const streaks = calculateAllHabitStreaks(logs, todayKey);
  const monthlySummary = calculateMonthlyHabitSummary(logs, todayKey);

  return Response.json(
    {
      record: {
        habitKey: (savedRow?.habit_key ?? habitKey) as HabitBaselineKey,
        localDate: savedRow?.local_date ?? localDate,
        completed: savedRow ? Boolean(savedRow.completed) : completed,
        updatedAt: savedRow?.updated_at ?? null,
      },
      deduplicated,
      timezone,
      todayKey,
      logs,
      streaks,
      monthlySummary,
    },
    { headers: NO_STORE_HEADERS },
  );
  } catch (error) {
    return handleApiError(error, "habits/save", "Unable to record habit check-in right now.");
  }
}

export async function POST(request: Request) {
  return saveHabitCheckIn(request);
}

export async function PATCH(request: Request) {
  return saveHabitCheckIn(request);
}
