import { cookies } from "next/headers";
import {
  createSchemaHealer,
  handleApiError,
  isSchemaDriftError,
  NO_STORE_HEADERS,
  parseJsonObject,
} from "../../../lib/api-error";
import { sql } from "../../../lib/db";
import { getZonedDateKey } from "../../../lib/habits";
import { isValidTimezone, normalizeOnboardingProfile } from "../../../lib/onboarding-profile";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";
import {
  buildSleepLogRecord,
  computeSleepSummary,
  deduplicateSleepLogs,
  isValidSleepDate,
  validateSleepLogInput,
  type CpapMaskSeal,
  type EveningRoutineStepId,
  type SleepLogRecord,
} from "../../../lib/sleep";

type SleepLogRow = {
  id: string;
  local_date: string;
  bedtime: string;
  wake_time: string;
  duration_minutes: number;
  sleep_score: number;
  cpap_enabled: boolean;
  cpap_used: boolean;
  cpap_hours: number | null;
  cpap_mask_seal: string | null;
  evening_routine: unknown;
  notes: string | null;
  updated_at: string | null;
};

const withSleepSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS sleep_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    local_date DATE NOT NULL,
    bedtime TEXT NOT NULL,
    wake_time TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL,
    sleep_score INTEGER NOT NULL,
    cpap_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    cpap_used BOOLEAN NOT NULL DEFAULT FALSE,
    cpap_hours DOUBLE PRECISION,
    cpap_mask_seal TEXT,
    evening_routine JSONB NOT NULL DEFAULT '[]'::jsonb,
    notes TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, local_date)
  )`;
  await sql`ALTER TABLE sleep_logs ADD COLUMN IF NOT EXISTS cpap_enabled BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE sleep_logs ADD COLUMN IF NOT EXISTS cpap_used BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE sleep_logs ADD COLUMN IF NOT EXISTS cpap_hours DOUBLE PRECISION`;
  await sql`ALTER TABLE sleep_logs ADD COLUMN IF NOT EXISTS cpap_mask_seal TEXT`;
  await sql`ALTER TABLE sleep_logs ADD COLUMN IF NOT EXISTS evening_routine JSONB NOT NULL DEFAULT '[]'::jsonb`;
  await sql`ALTER TABLE sleep_logs ADD COLUMN IF NOT EXISTS notes TEXT`;
  await sql`ALTER TABLE sleep_logs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS sleep_logs_user_date_unique ON sleep_logs (user_id, local_date)`;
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

function mapRowToSleepRecord(row: SleepLogRow): SleepLogRecord {
  const routineRaw = Array.isArray(row.evening_routine)
    ? (row.evening_routine as EveningRoutineStepId[])
    : [];
  const seal = row.cpap_mask_seal === "Great" || row.cpap_mask_seal === "Good" || row.cpap_mask_seal === "Adjust"
    ? (row.cpap_mask_seal as CpapMaskSeal)
    : null;
  return buildSleepLogRecord(
    {
      localDate: row.local_date,
      bedtime: row.bedtime,
      wakeTime: row.wake_time,
      cpapEnabled: Boolean(row.cpap_enabled),
      cpapUsed: Boolean(row.cpap_used),
      cpapHours: row.cpap_hours !== null && row.cpap_hours !== undefined ? Number(row.cpap_hours) : null,
      cpapMaskSeal: seal,
      eveningRoutineCompleted: routineRaw,
      notes: row.notes ?? undefined,
    },
    row.id,
    row.updated_at ?? undefined,
  );
}

async function loadUserSleepLogs(userId: string): Promise<SleepLogRecord[]> {
  const rows = await withSleepSchemaHeal(
    () => sql`SELECT id::text AS id,
        local_date::text AS local_date,
        bedtime,
        wake_time,
        duration_minutes,
        sleep_score,
        cpap_enabled,
        cpap_used,
        cpap_hours,
        cpap_mask_seal,
        evening_routine,
        notes,
        updated_at::text AS updated_at
      FROM sleep_logs
      WHERE user_id = ${userId}
      ORDER BY local_date DESC, updated_at DESC
      LIMIT 60`,
  ) as SleepLogRow[];

  return deduplicateSleepLogs(rows.map(mapRowToSleepRecord));
}

export async function GET(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json({ error: "Sign in to load sleep logs." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const url = new URL(request.url);
    const timezone = await resolveUserTimezone(userId, url.searchParams.get("timezone"));
    const explicitDate = url.searchParams.get("localDate");
    const todayKey = isValidSleepDate(explicitDate) ? explicitDate : getZonedDateKey(new Date(), timezone);
    const logs = await loadUserSleepLogs(userId);
    const summary = computeSleepSummary(logs, todayKey);

    return Response.json(
      {
        timezone,
        todayKey,
        logs,
        latestLog: summary.latestLog,
        summary,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "sleep/GET", "Unable to load sleep logs right now.");
  }
}

async function saveSleepLog(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json({ error: "Sign in to save sleep logs." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;

    const validated = validateSleepLogInput(parsed.body);
    if (!validated.ok) {
      return Response.json({ error: validated.error }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const computed = buildSleepLogRecord(validated.data);
    const routineJson = JSON.stringify(computed.eveningRoutineCompleted);

    const upsertedRows = await withSleepSchemaHeal(
      () => sql`INSERT INTO sleep_logs (
          user_id,
          local_date,
          bedtime,
          wake_time,
          duration_minutes,
          sleep_score,
          cpap_enabled,
          cpap_used,
          cpap_hours,
          cpap_mask_seal,
          evening_routine,
          notes,
          updated_at
        )
        VALUES (
          ${userId},
          ${computed.localDate}::date,
          ${computed.bedtime},
          ${computed.wakeTime},
          ${computed.durationMinutes},
          ${computed.sleepScore},
          ${computed.cpapEnabled},
          ${computed.cpapUsed},
          ${computed.cpapHours},
          ${computed.cpapMaskSeal},
          ${routineJson}::jsonb,
          ${computed.notes ?? null},
          NOW()
        )
        ON CONFLICT (user_id, local_date) DO UPDATE SET
          bedtime = EXCLUDED.bedtime,
          wake_time = EXCLUDED.wake_time,
          duration_minutes = EXCLUDED.duration_minutes,
          sleep_score = EXCLUDED.sleep_score,
          cpap_enabled = EXCLUDED.cpap_enabled,
          cpap_used = EXCLUDED.cpap_used,
          cpap_hours = EXCLUDED.cpap_hours,
          cpap_mask_seal = EXCLUDED.cpap_mask_seal,
          evening_routine = EXCLUDED.evening_routine,
          notes = EXCLUDED.notes,
          updated_at = NOW()
        RETURNING id::text AS id,
          local_date::text AS local_date,
          bedtime,
          wake_time,
          duration_minutes,
          sleep_score,
          cpap_enabled,
          cpap_used,
          cpap_hours,
          cpap_mask_seal,
          evening_routine,
          notes,
          updated_at::text AS updated_at`,
    ) as SleepLogRow[];

    const savedLog = upsertedRows[0] ? mapRowToSleepRecord(upsertedRows[0]) : computed;
    const logs = await loadUserSleepLogs(userId);
    const timezone = await resolveUserTimezone(
      userId,
      typeof parsed.body.timezone === "string" ? parsed.body.timezone : null,
    );
    const todayKey = getZonedDateKey(new Date(), timezone);
    const summary = computeSleepSummary(logs, todayKey);

    return Response.json(
      {
        log: savedLog,
        logs,
        summary,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "sleep/save", "Unable to save sleep log right now.");
  }
}

export async function POST(request: Request) {
  return saveSleepLog(request);
}

export async function PATCH(request: Request) {
  return saveSleepLog(request);
}

export async function DELETE(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json({ error: "Sign in to remove sleep logs." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const url = new URL(request.url);
    const localDate = url.searchParams.get("localDate")?.trim() ?? "";
    if (!isValidSleepDate(localDate)) {
      return Response.json({ error: "localDate must be a valid YYYY-MM-DD date." }, { status: 400, headers: NO_STORE_HEADERS });
    }

    await withSleepSchemaHeal(
      () => sql`DELETE FROM sleep_logs WHERE user_id = ${userId} AND local_date = ${localDate}::date`,
    );

    const logs = await loadUserSleepLogs(userId);
    const timezone = await resolveUserTimezone(userId, url.searchParams.get("timezone"));
    const todayKey = getZonedDateKey(new Date(), timezone);
    const summary = computeSleepSummary(logs, todayKey);

    return Response.json({ deleted: localDate, logs, summary }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleApiError(error, "sleep/DELETE", "Unable to delete sleep log right now.");
  }
}
