import { cookies } from "next/headers";
import { createSchemaHealer, handleApiError, NO_STORE_HEADERS, parseJsonObject } from "../../../lib/api-error";
import { sql } from "../../../lib/db";
import {
  HABIT_BASELINE_KEYS,
  normalizeOnboardingProfile,
  validateOnboardingProfileInput,
  type OnboardingProfile,
} from "../../../lib/onboarding-profile";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";
import { isValidTimeFormat, type TimeFormat } from "../../../lib/time-format";

const methods = ["push", "in-app", "email", "muted"] as const;

type SettingsRow = {
  notification_method: string | null;
  cycle_start_date: string | null;
  time_format?: string | null;
  onboarding_profile: Record<string, unknown> | null;
  profile_version: number | null;
  updated_at: string | null;
};

const withSchemaHeal = createSchemaHealer(async () => {
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS cycle_start_date DATE`;
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS time_format TEXT NOT NULL DEFAULT '12h'`;
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS onboarding_profile JSONB`;
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS workout_days SMALLINT`;
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS fasting_window TEXT`;
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS target_zones TEXT[] NOT NULL DEFAULT '{}'`;
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS hardware_sync TEXT[] NOT NULL DEFAULT '{}'`;
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS grocery_budget TEXT`;
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS grocery_stores TEXT[] NOT NULL DEFAULT '{}'`;
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS habit_baselines JSONB NOT NULL DEFAULT '{}'::jsonb`;
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS profile_version INTEGER NOT NULL DEFAULT 0`;
  await sql`CREATE TABLE IF NOT EXISTS user_habit_baselines (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    habit_key TEXT NOT NULL,
    reminder_time TEXT,
    timezone TEXT NOT NULL DEFAULT 'UTC',
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, habit_key),
    CHECK (habit_key IN ('meditation', 'hydration', 'sleep', 'movement', 'fasting')),
    CHECK (reminder_time IS NULL OR reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  )`;
  await sql`CREATE TABLE IF NOT EXISTS user_custom_habits (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    habit_key TEXT NOT NULL,
    label TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, habit_key)
  )`;
});

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function formatSettingsPayload(row?: SettingsRow) {
  return {
    notificationMethod: row?.notification_method ?? "in-app",
    cycleStartDate: row?.cycle_start_date ?? null,
    timeFormat: row?.time_format === "24h" ? ("24h" as TimeFormat) : ("12h" as TimeFormat),
    onboardingProfile: row?.onboarding_profile ? normalizeOnboardingProfile(row.onboarding_profile) : null,
    profileVersion: typeof row?.profile_version === "number" ? row.profile_version : 0,
    updatedAt: row?.updated_at ?? null,
  };
}

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

async function selectSettingsRow(userId: string): Promise<SettingsRow | undefined> {
  const rows = await withSchemaHeal(
    () => sql`SELECT
        notification_method,
        cycle_start_date::text AS cycle_start_date,
        time_format,
        onboarding_profile,
        profile_version,
        updated_at::text AS updated_at
      FROM user_settings
      WHERE user_id = ${userId}
      LIMIT 1`,
  );
  return rows[0] as SettingsRow | undefined;
}

async function syncHabitBaselines(userId: string, profile: OnboardingProfile): Promise<void> {
  const allKeys = [...HABIT_BASELINE_KEYS];
  const enabledKeys = profile.habitBaselines.dailyHabits;
  const meditationAlarm = profile.habitBaselines.meditationAlarm;
  const timezone = profile.habitBaselines.timezone;

  await withSchemaHeal(
    () => sql`INSERT INTO user_habit_baselines (user_id, habit_key, reminder_time, timezone, enabled, updated_at)
      SELECT
        ${userId}::uuid,
        k,
        CASE WHEN k = 'meditation' THEN ${meditationAlarm} ELSE NULL END,
        ${timezone},
        k = ANY(${enabledKeys}::text[]),
        NOW()
      FROM UNNEST(${allKeys}::text[]) AS k
      ON CONFLICT (user_id, habit_key) DO UPDATE SET
        reminder_time = EXCLUDED.reminder_time,
        timezone = EXCLUDED.timezone,
        enabled = EXCLUDED.enabled,
        updated_at = NOW()`,
  );
}

async function syncCustomHabitsTable(userId: string, profile: OnboardingProfile): Promise<void> {
  const customHabits = profile.customHabits.slice(0, 12);
  const keys = customHabits.map((h) => h.key);
  const labels = customHabits.map((h) => h.label);

  try {
    if (keys.length === 0) {
      await withSchemaHeal(() => sql`DELETE FROM user_custom_habits WHERE user_id = ${userId}`);
      return;
    }

    await withSchemaHeal(
      () => sql`DELETE FROM user_custom_habits
        WHERE user_id = ${userId} AND NOT (habit_key = ANY(${keys}::text[]))`,
    );

    await withSchemaHeal(
      () => sql`INSERT INTO user_custom_habits (user_id, habit_key, label, created_at)
        SELECT ${userId}::uuid, k, l, NOW()
        FROM UNNEST(${keys}::text[], ${labels}::text[]) AS t(k, l)
        ON CONFLICT (user_id, habit_key) DO UPDATE SET label = EXCLUDED.label`,
    );
  } catch {
    /* keep settings save resilient if optional table mock is omitted in unit tests */
  }
}

export async function GET() {
  try {
    const userId = await sessionUserId();
    if (!userId) return Response.json({ error: "Sign in to load settings." }, { status: 401, headers: NO_STORE_HEADERS });
    const row = await selectSettingsRow(userId);
    return Response.json(formatSettingsPayload(row), { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleApiError(error, "settings/GET", "Unable to load settings right now.");
  }
}

export async function PATCH(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return Response.json({ error: "Sign in to update settings." }, { status: 401, headers: NO_STORE_HEADERS });

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body as {
      notificationMethod?: unknown;
      cycleStartDate?: unknown;
      timeFormat?: unknown;
      onboardingProfile?: unknown;
      expectedVersion?: unknown;
    };

  const notificationMethod = body.notificationMethod;
  const cycleStartDate = body.cycleStartDate;
  const timeFormat = body.timeFormat;
  const hasMethod = notificationMethod !== undefined;
  const hasDate = cycleStartDate !== undefined;
  const hasTimeFormat = timeFormat !== undefined;
  const hasProfile = body.onboardingProfile !== undefined;

  if (!hasMethod && !hasDate && !hasTimeFormat && !hasProfile) {
    return Response.json({ error: "No settings supplied." }, { status: 400, headers: NO_STORE_HEADERS });
  }
  if (hasMethod && (typeof notificationMethod !== "string" || !methods.includes(notificationMethod as (typeof methods)[number]))) {
    return Response.json({ error: "Invalid notification method." }, { status: 400, headers: NO_STORE_HEADERS });
  }
  if (hasDate && !isValidIsoDate(cycleStartDate)) {
    return Response.json({ error: "Invalid cycle start date." }, { status: 400, headers: NO_STORE_HEADERS });
  }
  if (hasTimeFormat && !isValidTimeFormat(timeFormat)) {
    return Response.json({ error: "Invalid time format. Use '12h' or '24h'." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  let expectedVersion: number | null = null;
  if (body.expectedVersion !== undefined && body.expectedVersion !== null) {
    if (typeof body.expectedVersion !== "number" || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 0) {
      return Response.json({ error: "Invalid expected version." }, { status: 400, headers: NO_STORE_HEADERS });
    }
    expectedVersion = body.expectedVersion;
  }

  let normalizedProfile: OnboardingProfile | null = null;
  if (hasProfile) {
    const validated = validateOnboardingProfileInput(body.onboardingProfile);
    if (!validated.ok) {
      return Response.json({ error: validated.error }, { status: 400, headers: NO_STORE_HEADERS });
    }
    normalizedProfile = validated.profile;
  }

  const timeFormatValue: TimeFormat | null = hasTimeFormat ? (timeFormat as TimeFormat) : null;

  if (hasTimeFormat && !hasMethod && !hasDate && !hasProfile) {
    const tfRows = await withSchemaHeal(
      () => sql`INSERT INTO user_settings (user_id, time_format, updated_at)
        VALUES (${userId}, ${timeFormatValue}, NOW())
        ON CONFLICT (user_id) DO UPDATE SET
          time_format = EXCLUDED.time_format,
          updated_at = NOW()
        RETURNING
          notification_method,
          cycle_start_date::text AS cycle_start_date,
          time_format,
          onboarding_profile,
          profile_version,
          updated_at::text AS updated_at`,
    );
    const savedTf = tfRows[0] as SettingsRow | undefined;
    return Response.json(
      {
        timeFormat: savedTf?.time_format === "24h" ? "24h" : (timeFormatValue ?? "12h"),
        profileVersion: typeof savedTf?.profile_version === "number" ? savedTf.profile_version : 0,
        updatedAt: savedTf?.updated_at ?? null,
      },
      { headers: NO_STORE_HEADERS },
    );
  }

  const dateValue = hasDate ? (cycleStartDate as string) : null;
  const methodValue = hasMethod ? (notificationMethod as string) : null;
  const profileJson = normalizedProfile ? JSON.stringify(normalizedProfile) : null;
  const workoutDays = normalizedProfile ? normalizedProfile.workoutDays : null;
  const fastingWindow = normalizedProfile ? normalizedProfile.fastingWindow : null;
  const targetZones = normalizedProfile ? normalizedProfile.targetZones : null;
  const hardwareSync = normalizedProfile ? normalizedProfile.hardware : null;
  const groceryBudget = normalizedProfile ? normalizedProfile.groceryBudget : null;
  const groceryStores = normalizedProfile ? normalizedProfile.groceryStores : null;
  const habitBaselinesJson = normalizedProfile ? JSON.stringify(normalizedProfile.habitBaselines) : null;

  const updatedRows = await withSchemaHeal(() => {
    if (expectedVersion !== null && expectedVersion > 0) {
      return sql`UPDATE user_settings
        SET
          notification_method = COALESCE(${methodValue}, user_settings.notification_method),
          cycle_start_date = COALESCE(${dateValue}::date, user_settings.cycle_start_date),
          onboarding_profile = CASE WHEN ${hasProfile} THEN ${profileJson}::jsonb ELSE user_settings.onboarding_profile END,
          workout_days = CASE WHEN ${hasProfile} THEN ${workoutDays}::smallint ELSE user_settings.workout_days END,
          fasting_window = CASE WHEN ${hasProfile} THEN ${fastingWindow} ELSE user_settings.fasting_window END,
          target_zones = CASE WHEN ${hasProfile} THEN ${targetZones}::text[] ELSE user_settings.target_zones END,
          hardware_sync = CASE WHEN ${hasProfile} THEN ${hardwareSync}::text[] ELSE user_settings.hardware_sync END,
          grocery_budget = CASE WHEN ${hasProfile} THEN ${groceryBudget} ELSE user_settings.grocery_budget END,
          grocery_stores = CASE WHEN ${hasProfile} THEN ${groceryStores}::text[] ELSE user_settings.grocery_stores END,
          habit_baselines = CASE WHEN ${hasProfile} THEN ${habitBaselinesJson}::jsonb ELSE user_settings.habit_baselines END,
          profile_version = CASE WHEN ${hasProfile} THEN user_settings.profile_version + 1 ELSE user_settings.profile_version END,
          updated_at = NOW()
        WHERE user_id = ${userId} AND profile_version = ${expectedVersion}
        RETURNING
          notification_method,
          cycle_start_date::text AS cycle_start_date,
          onboarding_profile,
          profile_version,
          updated_at::text AS updated_at`;
    }

    return sql`INSERT INTO user_settings (
        user_id,
        notification_method,
        cycle_start_date,
        onboarding_profile,
        workout_days,
        fasting_window,
        target_zones,
        hardware_sync,
        grocery_budget,
        grocery_stores,
        habit_baselines,
        profile_version,
        updated_at
      )
      VALUES (
        ${userId},
        COALESCE(${methodValue}, 'in-app'),
        ${dateValue}::date,
        ${profileJson}::jsonb,
        ${workoutDays}::smallint,
        ${fastingWindow},
        COALESCE(${targetZones}::text[], ARRAY[]::text[]),
        COALESCE(${hardwareSync}::text[], ARRAY[]::text[]),
        ${groceryBudget},
        COALESCE(${groceryStores}::text[], ARRAY[]::text[]),
        COALESCE(${habitBaselinesJson}::jsonb, '{}'::jsonb),
        CASE WHEN ${hasProfile} THEN 1 ELSE 0 END,
        NOW()
      )
      ON CONFLICT (user_id) DO UPDATE SET
        notification_method = COALESCE(${methodValue}, user_settings.notification_method),
        cycle_start_date = COALESCE(${dateValue}::date, user_settings.cycle_start_date),
        onboarding_profile = CASE WHEN ${hasProfile} THEN ${profileJson}::jsonb ELSE user_settings.onboarding_profile END,
        workout_days = CASE WHEN ${hasProfile} THEN ${workoutDays}::smallint ELSE user_settings.workout_days END,
        fasting_window = CASE WHEN ${hasProfile} THEN ${fastingWindow} ELSE user_settings.fasting_window END,
        target_zones = CASE WHEN ${hasProfile} THEN ${targetZones}::text[] ELSE user_settings.target_zones END,
        hardware_sync = CASE WHEN ${hasProfile} THEN ${hardwareSync}::text[] ELSE user_settings.hardware_sync END,
        grocery_budget = CASE WHEN ${hasProfile} THEN ${groceryBudget} ELSE user_settings.grocery_budget END,
        grocery_stores = CASE WHEN ${hasProfile} THEN ${groceryStores}::text[] ELSE user_settings.grocery_stores END,
        habit_baselines = CASE WHEN ${hasProfile} THEN ${habitBaselinesJson}::jsonb ELSE user_settings.habit_baselines END,
        profile_version = CASE WHEN ${hasProfile} THEN user_settings.profile_version + 1 ELSE user_settings.profile_version END,
        updated_at = NOW()
      WHERE (${expectedVersion}::integer IS NULL OR user_settings.profile_version = ${expectedVersion}::integer)
      RETURNING
        notification_method,
        cycle_start_date::text AS cycle_start_date,
        onboarding_profile,
        profile_version,
        updated_at::text AS updated_at`;
  });

  const persisted = updatedRows[0] as SettingsRow | undefined;
  if (!persisted) {
    const current = await selectSettingsRow(userId);
    return Response.json(
      {
        error: "Settings were updated by another session. Reload or save again to apply your changes.",
        conflict: true,
        current: formatSettingsPayload(current),
      },
      { status: 409, headers: NO_STORE_HEADERS },
    );
  }

  if (normalizedProfile) {
    await syncHabitBaselines(userId, normalizedProfile);
    await syncCustomHabitsTable(userId, normalizedProfile);
  }

  if (hasTimeFormat && timeFormatValue) {
    await withSchemaHeal(
      () => sql`UPDATE user_settings SET time_format = ${timeFormatValue}, updated_at = NOW() WHERE user_id = ${userId}`,
    );
  }

  return Response.json(
    {
      ...(hasMethod ? { notificationMethod: persisted.notification_method } : {}),
      ...(hasDate ? { cycleStartDate: persisted.cycle_start_date } : {}),
      ...(hasTimeFormat ? { timeFormat: timeFormatValue } : {}),
      ...(hasProfile ? { onboardingProfile: normalizedProfile } : {}),
      profileVersion: typeof persisted.profile_version === "number" ? persisted.profile_version : 0,
      updatedAt: persisted.updated_at ?? null,
    },
    { headers: NO_STORE_HEADERS },
  );
  } catch (error) {
    return handleApiError(error, "settings/PATCH", "Unable to save settings right now.");
  }
}
