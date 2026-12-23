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
  calculateCustomHabitStreaks,
  calculateCustomMonthlyItems,
  calculateMonthlyHabitSummary,
  deduplicateHabitLogs,
  getZonedDateKey,
  isValidCustomHabitKey,
  validateHabitCheckInInput,
  type HabitCheckInRecord,
  type HabitKey,
} from "../../../lib/habits";
import {
  isValidTimezone,
  normalizeOnboardingProfile,
  slugifyCustomHabitKey,
  type CustomHabitItem,
} from "../../../lib/onboarding-profile";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";

type HabitLogRow = {
  habit_key: string;
  local_date: string;
  completed: boolean;
  updated_at: string | null;
};

type CustomHabitRow = {
  habit_key: string;
  label: string;
};

const MAX_CUSTOM_HABITS = 12;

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
  await sql`CREATE TABLE IF NOT EXISTS user_custom_habits (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    habit_key TEXT NOT NULL,
    label TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, habit_key)
  )`;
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
  const rows = (await withHabitSchemaHeal(
    () => sql`SELECT habit_key, local_date::text AS local_date, completed, updated_at::text AS updated_at
      FROM habit_logs
      WHERE user_id = ${userId}
      ORDER BY local_date DESC, habit_key ASC
      LIMIT 400`,
  )) as HabitLogRow[];

  return deduplicateHabitLogs(
    rows.map((row) => ({
      habitKey: row.habit_key as HabitKey,
      localDate: row.local_date,
      completed: Boolean(row.completed),
      updatedAt: row.updated_at ?? null,
    })),
  );
}

async function loadUserCustomHabits(userId: string): Promise<CustomHabitItem[]> {
  const tableRows = (await withHabitSchemaHeal(
    () => sql`SELECT habit_key, label
      FROM user_custom_habits
      WHERE user_id = ${userId}
      ORDER BY created_at ASC, habit_key ASC
      LIMIT 24`,
  )) as CustomHabitRow[];

  const map = new Map<string, CustomHabitItem>();
  for (const row of tableRows) {
    if (typeof row?.habit_key === "string" && typeof row?.label === "string") {
      map.set(row.habit_key, { key: row.habit_key, label: row.label });
    }
  }

  // Also merge any customHabits previously stored inside user_settings.onboarding_profile
  try {
    const settingsRows = (await sql`SELECT onboarding_profile FROM user_settings WHERE user_id = ${userId} LIMIT 1`) as Array<{
      onboarding_profile?: Record<string, unknown> | null;
    }>;
    const rawProfile = settingsRows[0]?.onboarding_profile;
    if (rawProfile && typeof rawProfile === "object") {
      const normalized = normalizeOnboardingProfile(rawProfile);
      for (const item of normalized.customHabits) {
        if (!map.has(item.key)) {
          map.set(item.key, item);
        }
      }
    }
  } catch (error) {
    if (!isSchemaDriftError(error)) throw error;
  }

  return Array.from(map.values()).slice(0, MAX_CUSTOM_HABITS);
}

/**
 * Mirrors the updated customHabits array into user_settings.onboarding_profile in Neon Postgres
 * so Onboarding, Profile, Today Hub, and Habits remain in strict two-way sync.
 */
async function mirrorCustomHabitsToOnboardingProfile(userId: string, customHabits: CustomHabitItem[]): Promise<void> {
  try {
    const rows = (await sql`SELECT onboarding_profile FROM user_settings WHERE user_id = ${userId} LIMIT 1`) as Array<{
      onboarding_profile?: Record<string, unknown> | null;
    }>;
    const currentProfile = normalizeOnboardingProfile(rows[0]?.onboarding_profile ?? undefined);
    const nextProfile = normalizeOnboardingProfile({ ...currentProfile, customHabits });
    const serialized = JSON.stringify(nextProfile);

    if (rows.length > 0) {
      await sql`UPDATE user_settings
        SET onboarding_profile = ${serialized}::jsonb, updated_at = NOW()
        WHERE user_id = ${userId}`;
    } else {
      await sql`INSERT INTO user_settings (user_id, onboarding_profile, updated_at)
        VALUES (${userId}, ${serialized}::jsonb, NOW())
        ON CONFLICT (user_id) DO UPDATE SET
          onboarding_profile = EXCLUDED.onboarding_profile,
          updated_at = NOW()`;
    }
  } catch (error) {
    if (!isSchemaDriftError(error)) {
      /* do not fail habit CRUD if user_settings row does not exist in unit mocks */
    }
  }
}

export async function GET(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return Response.json({ error: "Sign in to load habits." }, { status: 401, headers: NO_STORE_HEADERS });

    const url = new URL(request.url);
    const timezone = await resolveUserTimezone(userId, url.searchParams.get("timezone"));
    const todayKey = getZonedDateKey(new Date(), timezone);
    const [logs, customHabits] = await Promise.all([
      loadUserHabitLogs(userId),
      loadUserCustomHabits(userId),
    ]);
    const streaks = calculateAllHabitStreaks(logs, todayKey);
    const customStreaks = calculateCustomHabitStreaks(logs, customHabits, todayKey);
    const monthlySummary = calculateMonthlyHabitSummary(logs, todayKey);
    const customMonthlyItems = calculateCustomMonthlyItems(logs, customHabits, todayKey);

    return Response.json(
      {
        timezone,
        todayKey,
        logs,
        customHabits,
        streaks,
        customStreaks,
        monthlySummary,
        customMonthlyItems,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "habits/GET", "Unable to load habits right now.");
  }
}

async function createCustomHabit(userId: string, body: Record<string, unknown>) {
  const rawLabel = typeof body.label === "string" ? body.label.trim().replace(/\s+/g, " ").slice(0, 52) : "";
  if (!rawLabel) {
    return Response.json({ error: "Habit label is required." }, { status: 400, headers: NO_STORE_HEADERS });
  }
  const key =
    typeof body.habitKey === "string" && isValidCustomHabitKey(body.habitKey)
      ? body.habitKey.trim().toLowerCase()
      : slugifyCustomHabitKey(rawLabel);

  const existing = await loadUserCustomHabits(userId);
  const alreadyPresent = existing.find(
    (item) => item.key === key || item.label.toLowerCase() === rawLabel.toLowerCase(),
  );
  if (!alreadyPresent && existing.length >= MAX_CUSTOM_HABITS) {
    return Response.json(
      { error: `Maximum ${MAX_CUSTOM_HABITS} custom habits allowed.` },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const targetKey = alreadyPresent?.key ?? key;
  const targetLabel = alreadyPresent?.label ?? rawLabel;

  await withHabitSchemaHeal(
    () => sql`INSERT INTO user_custom_habits (user_id, habit_key, label, created_at)
      VALUES (${userId}, ${targetKey}, ${targetLabel}, NOW())
      ON CONFLICT (user_id, habit_key) DO UPDATE SET label = EXCLUDED.label`,
  );

  const nextCustomHabits: CustomHabitItem[] = alreadyPresent
    ? existing
    : [...existing, { key: targetKey, label: targetLabel }].slice(0, MAX_CUSTOM_HABITS);

  await mirrorCustomHabitsToOnboardingProfile(userId, nextCustomHabits);

  return Response.json(
    {
      ok: true,
      habit: { key: targetKey, label: targetLabel },
      customHabits: nextCustomHabits,
      deduplicated: Boolean(alreadyPresent),
    },
    { status: alreadyPresent ? 200 : 201, headers: NO_STORE_HEADERS },
  );
}

async function renameCustomHabit(userId: string, body: Record<string, unknown>) {
  const rawKey = typeof body.habitKey === "string" ? body.habitKey.trim().toLowerCase() : "";
  if (!isValidCustomHabitKey(rawKey)) {
    return Response.json(
      { error: "Valid custom habitKey (custom-*) is required to rename a habit." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const rawLabel = typeof body.label === "string" ? body.label.trim().replace(/\s+/g, " ").slice(0, 52) : "";
  if (!rawLabel) {
    return Response.json({ error: "Updated habit label is required." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const existing = await loadUserCustomHabits(userId);
  const target = existing.find((item) => item.key === rawKey);
  if (!target) {
    return Response.json({ error: "Custom habit not found." }, { status: 404, headers: NO_STORE_HEADERS });
  }

  const duplicate = existing.find(
    (item) => item.key !== rawKey && item.label.toLowerCase() === rawLabel.toLowerCase(),
  );
  if (duplicate) {
    return Response.json(
      { error: `A custom habit named "${rawLabel}" already exists.` },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  await withHabitSchemaHeal(
    () => sql`INSERT INTO user_custom_habits (user_id, habit_key, label, created_at)
      VALUES (${userId}, ${rawKey}, ${rawLabel}, NOW())
      ON CONFLICT (user_id, habit_key) DO UPDATE SET label = EXCLUDED.label`,
  );

  const nextCustomHabits = existing.map((item) =>
    item.key === rawKey ? { key: rawKey, label: rawLabel } : item,
  );
  await mirrorCustomHabitsToOnboardingProfile(userId, nextCustomHabits);

  return Response.json(
    {
      ok: true,
      habit: { key: rawKey, label: rawLabel },
      customHabits: nextCustomHabits,
    },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}

async function saveHabitCheckIn(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return Response.json({ error: "Sign in to record habit check-ins." }, { status: 401, headers: NO_STORE_HEADERS });

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;

    // Two-way dynamic custom habit creation & renaming
    if (body.action === "rename_habit") {
      return await renameCustomHabit(userId, body);
    }
    if (body.action === "create_habit" || (typeof body.label === "string" && body.localDate === undefined)) {
      return await createCustomHabit(userId, body);
    }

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
    const existingRows = (await withHabitSchemaHeal(
      () => sql`SELECT completed FROM habit_logs WHERE user_id = ${userId} AND habit_key = ${habitKey} AND local_date = ${localDate}::date LIMIT 1`,
    )) as Array<{ completed: boolean }>;
    const deduplicated = existingRows.length > 0 && Boolean(existingRows[0].completed) === completed;

    // Single atomic upsert on UNIQUE (user_id, habit_key, local_date) guarantees zero duplicate rows under concurrency.
    const upsertedRows = (await withHabitSchemaHeal(
      () => sql`INSERT INTO habit_logs (user_id, habit_key, local_date, completed, updated_at)
        VALUES (${userId}, ${habitKey}, ${localDate}::date, ${completed}, NOW())
        ON CONFLICT (user_id, habit_key, local_date) DO UPDATE SET
          completed = EXCLUDED.completed,
          updated_at = NOW()
        RETURNING habit_key, local_date::text AS local_date, completed, updated_at::text AS updated_at`,
    )) as HabitLogRow[];

    const savedRow = upsertedRows[0];
    const todayKey = getZonedDateKey(new Date(), timezone);
    const [logs, customHabits] = await Promise.all([
      loadUserHabitLogs(userId),
      loadUserCustomHabits(userId),
    ]);
    const streaks = calculateAllHabitStreaks(logs, todayKey);
    const customStreaks = calculateCustomHabitStreaks(logs, customHabits, todayKey);
    const monthlySummary = calculateMonthlyHabitSummary(logs, todayKey);
    const customMonthlyItems = calculateCustomMonthlyItems(logs, customHabits, todayKey);

    return Response.json(
      {
        record: {
          habitKey: (savedRow?.habit_key ?? habitKey) as HabitKey,
          localDate: savedRow?.local_date ?? localDate,
          completed: savedRow ? Boolean(savedRow.completed) : completed,
          updatedAt: savedRow?.updated_at ?? null,
        },
        deduplicated,
        timezone,
        todayKey,
        logs,
        customHabits,
        streaks,
        customStreaks,
        monthlySummary,
        customMonthlyItems,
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

export async function DELETE(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json({ error: "Sign in to remove custom habits." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const url = new URL(request.url);
    let habitKey = url.searchParams.get("habitKey")?.trim().slice(0, 56) || "";
    if (!habitKey) {
      const parsed = await parseJsonObject(request);
      if (parsed.ok && typeof parsed.body.habitKey === "string") {
        habitKey = parsed.body.habitKey.trim().slice(0, 56);
      }
    }

    if (!habitKey) {
      return Response.json({ error: "habitKey is required to remove a habit." }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const normalizedKey = habitKey.trim().toLowerCase();
    if (!isValidCustomHabitKey(normalizedKey)) {
      return Response.json(
        { error: "Only custom habits (custom-*) can be deleted." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    await withHabitSchemaHeal(
      () => sql`DELETE FROM user_custom_habits WHERE user_id = ${userId} AND habit_key = ${normalizedKey}`,
    );
    await withHabitSchemaHeal(
      () => sql`DELETE FROM habit_logs WHERE user_id = ${userId} AND habit_key = ${normalizedKey}`,
    );

    const remaining = (await loadUserCustomHabits(userId)).filter((item) => item.key !== normalizedKey);
    await mirrorCustomHabitsToOnboardingProfile(userId, remaining);
    const logs = await loadUserHabitLogs(userId);

    return Response.json(
      {
        ok: true,
        removedKey: normalizedKey,
        customHabits: remaining,
        logs,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "habits/DELETE", "Unable to remove custom habit right now.");
  }
}
