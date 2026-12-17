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
  normalizeOnboardingProfile,
  validateOnboardingProfileInput,
} from "../../../lib/onboarding-profile";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";
import {
  computeDailyWearableActivityMetrics,
  deduplicateActivities,
  normalizeLoggedActivity,
  validateActivityLogInput,
  type LoggedActivity,
} from "../../../lib/activities";
import {
  applyBodyCompTailoringToProgram,
  deduplicateBodyCompLogs,
  deriveBodyCompositionWorkoutTailoring,
  normalizeBodyCompositionRecord,
  tailorTargetZonesForBodyComp,
  validateBodyCompositionInput,
  type BodyCompositionRecord,
} from "../../../lib/body-composition";
import { getLocalCalendarDate } from "../../../lib-date";
import {
  buildWorkoutProgram,
  calculateDayVolume,
  calculateProgramVolume,
  getCatalogExercise,
  recommendNextProgression,
  type CardioZone,
  type ExerciseCategory,
  type ExperienceLevel,
  type LoadMode,
  type LoggedSet,
  type WorkoutExercise,
} from "../../../lib/workouts";

const VALID_EXPERIENCES: readonly ExperienceLevel[] = ["Beginner", "Intermediate", "Advanced"];
const VALID_CATEGORIES: readonly ExerciseCategory[] = ["dumbbell", "bench", "cardio", "bodyweight"];
const VALID_LOAD_MODES: readonly LoadMode[] = ["per_dumbbell", "single_dumbbell", "total_load", "bodyweight", "cardio"];
const VALID_CARDIO_ZONES: readonly CardioZone[] = ["Zone 2", "Tempo", "HIIT"];

const withUserSettingsSchemaHeal = createSchemaHealer(async () => {
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS onboarding_profile JSONB`;
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS workout_days SMALLINT`;
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS target_zones TEXT[] NOT NULL DEFAULT '{}'`;
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS profile_version INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`;
});

const withWorkoutSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS workout_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day_key TEXT NOT NULL,
    local_date DATE NOT NULL,
    notes JSONB,
    completed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`ALTER TABLE workout_logs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS workout_logs_user_day_date_unique ON workout_logs (user_id, day_key, local_date)`;
});

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function sanitizeLoggedSets(value: unknown): LoggedSet[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 30) return undefined;
  const result: LoggedSet[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const raw = item as Record<string, unknown>;
    const reps = Number(raw.reps);
    const weightLb = Number(raw.weightLb);
    if (!Number.isFinite(reps) || reps < 0 || reps > 200) continue;
    if (!Number.isFinite(weightLb) || weightLb < 0 || weightLb > 2000) continue;
    result.push({
      reps: Math.round(reps),
      weightLb: Math.round(weightLb * 2) / 2,
      completed: Boolean(raw.completed),
    });
  }
  return result;
}

function validateAndNormalizeExercises(
  value: unknown,
): { ok: true; exercises: WorkoutExercise[] } | { ok: false; error: string } {
  if (!Array.isArray(value) || value.length === 0 || value.length > 30) {
    return { ok: false, error: "Provide between 1 and 30 exercises." };
  }

  const normalized: WorkoutExercise[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      return { ok: false, error: "Each exercise must be an object." };
    }
    const raw = item as Record<string, unknown>;
    const id = typeof raw.id === "string" ? raw.id.trim().slice(0, 80) : "";
    const catalog = getCatalogExercise(id);
    const name = typeof raw.name === "string" && raw.name.trim()
      ? raw.name.trim().slice(0, 120)
      : catalog?.name ?? "";
    if (!id || !name) {
      return { ok: false, error: "Each exercise requires a valid id and name." };
    }

    const category = typeof raw.category === "string" && VALID_CATEGORIES.includes(raw.category as ExerciseCategory)
      ? (raw.category as ExerciseCategory)
      : catalog?.category;
    const loadMode = typeof raw.loadMode === "string" && VALID_LOAD_MODES.includes(raw.loadMode as LoadMode)
      ? (raw.loadMode as LoadMode)
      : catalog?.loadMode;
    if (!category || !loadMode) {
      return { ok: false, error: `Invalid category or load mode for exercise "${name}".` };
    }

    const sets = Number(raw.sets ?? catalog?.defaultSets ?? 1);
    const reps = Number(raw.reps ?? catalog?.minReps ?? 1);
    const minReps = Number(raw.minReps ?? catalog?.minReps ?? 1);
    const maxReps = Number(raw.maxReps ?? catalog?.maxReps ?? Math.max(minReps, reps));
    const weightLb = Number(raw.weightLb ?? 0);
    const durationMinutes = Number(raw.durationMinutes ?? 0);

    if (!Number.isFinite(sets) || sets < 1 || sets > 30) {
      return { ok: false, error: `Invalid sets count for "${name}".` };
    }
    if (!Number.isFinite(reps) || reps < 0 || reps > 200) {
      return { ok: false, error: `Invalid reps count for "${name}".` };
    }
    if (!Number.isFinite(weightLb) || weightLb < 0 || weightLb > 2000) {
      return { ok: false, error: `Invalid weight for "${name}".` };
    }
    if (!Number.isFinite(durationMinutes) || durationMinutes < 0 || durationMinutes > 300) {
      return { ok: false, error: `Invalid cardio duration for "${name}".` };
    }

    const cardioZone = category === "cardio"
      ? (typeof raw.cardioZone === "string" && VALID_CARDIO_ZONES.includes(raw.cardioZone as CardioZone)
        ? (raw.cardioZone as CardioZone)
        : catalog?.cardioZone ?? "Zone 2")
      : undefined;

    normalized.push({
      id,
      name,
      category,
      loadMode,
      targetZone: typeof raw.targetZone === "string" && raw.targetZone.trim()
        ? raw.targetZone.trim().slice(0, 60)
        : catalog?.targetZone ?? "Full-body mobility",
      sets: Math.round(sets),
      reps: Math.round(reps),
      minReps: Math.max(1, Math.round(Number.isFinite(minReps) ? minReps : 1)),
      maxReps: Math.max(1, Math.round(Number.isFinite(maxReps) ? maxReps : 1)),
      weightLb: category === "cardio" || loadMode === "bodyweight" ? 0 : Math.round(weightLb * 2) / 2,
      durationMinutes: category === "cardio" ? Math.round(durationMinutes) : 0,
      ...(cardioZone ? { cardioZone } : {}),
      completed: Boolean(raw.completed),
      ...(typeof raw.substitutedFrom === "string" && raw.substitutedFrom.trim()
        ? { substitutedFrom: raw.substitutedFrom.trim().slice(0, 120) }
        : {}),
      ...(raw.loggedSets !== undefined ? { loggedSets: sanitizeLoggedSets(raw.loggedSets) } : {}),
    });
  }

  return { ok: true, exercises: normalized };
}

type StoredWorkoutRow = {
  id: string;
  day_key: string;
  local_date: string;
  notes: {
    kind?: string;
    activity?: LoggedActivity;
    bodyComposition?: BodyCompositionRecord;
    week?: number;
    experience?: ExperienceLevel;
    exercises?: WorkoutExercise[];
    volume?: ReturnType<typeof calculateDayVolume>;
  } | null;
  completed: boolean;
  updated_at?: string;
};

export async function GET(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return Response.json({ error: "Sign in to load workouts." }, { status: 401, headers: NO_STORE_HEADERS });

  const url = new URL(request.url);
  const weekParam = Number(url.searchParams.get("week") ?? "1");
  const week = Number.isInteger(weekParam) && weekParam >= 1 && weekParam <= 5 ? weekParam : 1;
  const experienceParam = url.searchParams.get("experience");
  const experience: ExperienceLevel = experienceParam && VALID_EXPERIENCES.includes(experienceParam as ExperienceLevel)
    ? (experienceParam as ExperienceLevel)
    : "Intermediate";

  let rawProfile: Record<string, unknown> | null | undefined;
  try {
    const settingsRows = await sql`SELECT onboarding_profile FROM user_settings WHERE user_id = ${userId} LIMIT 1`;
    rawProfile = (settingsRows[0] as { onboarding_profile?: Record<string, unknown> | null } | undefined)?.onboarding_profile;
  } catch (error) {
    if (!isSchemaDriftError(error)) throw error;
  }
  const profile = normalizeOnboardingProfile(rawProfile);

  const freqParam = Number(url.searchParams.get("frequency") ?? profile.workoutDays);
  const frequency = [2, 3, 4, 5].includes(freqParam) ? freqParam : profile.workoutDays;

  const logRows = await withWorkoutSchemaHeal(
    () => sql`SELECT id, day_key, local_date::text AS local_date, notes, completed, updated_at::text AS updated_at
      FROM workout_logs
      WHERE user_id = ${userId}
      ORDER BY local_date DESC, updated_at DESC
      LIMIT 35`,
  ) as StoredWorkoutRow[];

  const latestByDay = new Map<string, StoredWorkoutRow>();
  const rawActivities: LoggedActivity[] = [];
  const rawBodyComps: BodyCompositionRecord[] = [];
  for (const row of logRows) {
    if (row.day_key.startsWith("activity:") || row.notes?.kind === "activity") {
      const normalized = normalizeLoggedActivity(row.notes?.activity);
      if (normalized) rawActivities.push(normalized);
      continue;
    }
    if (row.day_key.startsWith("bodycomp:") || row.notes?.kind === "body_composition") {
      const normalized = normalizeBodyCompositionRecord(row.notes?.bodyComposition);
      if (normalized) rawBodyComps.push(normalized);
      continue;
    }
    if (!latestByDay.has(row.day_key)) latestByDay.set(row.day_key, row);
  }
  const activities = deduplicateActivities(rawActivities);
  const bodyCompositionHistory = deduplicateBodyCompLogs(rawBodyComps);
  const latestBodyComposition = bodyCompositionHistory[0] ?? null;
  const bodyCompositionRecommendation = latestBodyComposition
    ? deriveBodyCompositionWorkoutTailoring(latestBodyComposition)
    : null;
  const todayDateParam = url.searchParams.get("localDate");
  const resolvedTodayDate = isValidIsoDate(todayDateParam) ? todayDateParam : getLocalCalendarDate().dateKey;
  const todayMetrics = computeDailyWearableActivityMetrics({
    activities,
    todayDateKey: resolvedTodayDate,
    connectedWearables: profile.hardware,
  });

  const baseTargetZones = profile.targetZones.length > 0 ? profile.targetZones : ["Chest", "Back", "Thighs", "Core"];
  const effectiveTargetZones = tailorTargetZonesForBodyComp(baseTargetZones, latestBodyComposition);

  const rawProgram = buildWorkoutProgram({
    frequency,
    targetMuscles: effectiveTargetZones,
    experience,
    week,
    primaryModality: profile.fitnessGoals.primaryModality,
    equipment: profile.fitnessGoals.equipment,
    routinePreset: profile.fitnessGoals.routinePreset,
  });
  const tailoredDays = applyBodyCompTailoringToProgram(rawProgram.days, latestBodyComposition);

  const mergedDays = tailoredDays.map((day) => {
    const saved = latestByDay.get(day.dayKey);
    const savedExercises = Array.isArray(saved?.notes?.exercises) && saved.notes.exercises.length > 0
      ? saved.notes.exercises
      : day.exercises;
    return {
      ...day,
      exercises: savedExercises,
      volume: calculateDayVolume(savedExercises),
      lastLoggedDate: saved?.local_date ?? null,
      completed: Boolean(saved?.completed),
      nextProgression: savedExercises.map((exercise) => recommendNextProgression(exercise, Math.min(5, week + 1))),
    };
  });

  return Response.json(
    {
      frequency,
      week,
      experience,
      fitnessGoals: profile.fitnessGoals,
      targetZones: baseTargetZones,
      days: mergedDays,
      volume: calculateProgramVolume(mergedDays),
      activities,
      todayMetrics,
      bodyComposition: latestBodyComposition,
      bodyCompositionHistory,
      bodyCompositionRecommendation,
      recentLogs: logRows
        .filter(
          (row) =>
            !row.day_key.startsWith("activity:") &&
            row.notes?.kind !== "activity" &&
            !row.day_key.startsWith("bodycomp:") &&
            row.notes?.kind !== "body_composition",
        )
        .map((row) => ({
          id: row.id,
          dayKey: row.day_key,
          localDate: row.local_date,
          completed: Boolean(row.completed),
          volume: Array.isArray(row.notes?.exercises) ? calculateDayVolume(row.notes.exercises) : row.notes?.volume ?? null,
          updatedAt: row.updated_at ?? null,
        })),
    },
    { headers: NO_STORE_HEADERS },
  );
  } catch (error) {
    return handleApiError(error, "workouts/GET", "Unable to load workouts right now.");
  }
}

async function saveWorkout(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return Response.json({ error: "Sign in to save workouts." }, { status: 401, headers: NO_STORE_HEADERS });

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body as {
      kind?: unknown;
      category?: unknown;
      durationMinutes?: unknown;
      distance?: unknown;
      distanceUnit?: unknown;
      steps?: unknown;
      activeCalories?: unknown;
      wearableSource?: unknown;
      notes?: unknown;
      id?: unknown;
      loggedAtIso?: unknown;
      dayKey?: unknown;
      localDate?: unknown;
      frequency?: unknown;
      week?: unknown;
      experience?: unknown;
      exercises?: unknown;
      completed?: unknown;
      weightLb?: unknown;
      weightKg?: unknown;
      heightInches?: unknown;
      bodyFatPercent?: unknown;
      workoutDays?: unknown;
      targetZones?: unknown;
      customTargetZones?: unknown;
      customEquipment?: unknown;
      fitnessGoals?: unknown;
      primaryModality?: unknown;
      equipment?: unknown;
      routinePreset?: unknown;
    };

  if (body.kind === "fitness_preferences") {
    let existingRaw: Record<string, unknown> | null | undefined;
    try {
      const existingRows = await sql`SELECT onboarding_profile FROM user_settings WHERE user_id = ${userId} LIMIT 1`;
      existingRaw = (existingRows[0] as { onboarding_profile?: Record<string, unknown> | null } | undefined)?.onboarding_profile;
    } catch (error) {
      if (!isSchemaDriftError(error)) throw error;
    }
    const currentProfile = normalizeOnboardingProfile(existingRaw);

    const incomingFg =
      body.fitnessGoals && typeof body.fitnessGoals === "object" && !Array.isArray(body.fitnessGoals)
        ? (body.fitnessGoals as Record<string, unknown>)
        : {};

    const candidateProfile = {
      ...currentProfile,
      workoutDays: body.workoutDays !== undefined ? body.workoutDays : currentProfile.workoutDays,
      targetZones: body.targetZones !== undefined ? body.targetZones : currentProfile.targetZones,
      customTargetZones:
        body.customTargetZones !== undefined ? body.customTargetZones : currentProfile.customTargetZones,
      customEquipment:
        body.customEquipment !== undefined ? body.customEquipment : currentProfile.customEquipment,
      fitnessGoals: {
        primaryModality:
          body.primaryModality !== undefined
            ? body.primaryModality
            : incomingFg.primaryModality !== undefined
              ? incomingFg.primaryModality
              : currentProfile.fitnessGoals.primaryModality,
        equipment:
          body.equipment !== undefined
            ? body.equipment
            : incomingFg.equipment !== undefined
              ? incomingFg.equipment
              : currentProfile.fitnessGoals.equipment,
        routinePreset:
          body.routinePreset !== undefined
            ? body.routinePreset
            : incomingFg.routinePreset !== undefined
              ? incomingFg.routinePreset
              : currentProfile.fitnessGoals.routinePreset,
      },
    };

    const validatedProfile = validateOnboardingProfileInput(candidateProfile);
    if (!validatedProfile.ok) {
      return Response.json({ error: validatedProfile.error }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const savedProfile = validatedProfile.profile;
    const profileJson = JSON.stringify(savedProfile);

    await withUserSettingsSchemaHeal(
      () => sql`INSERT INTO user_settings (
          user_id,
          onboarding_profile,
          workout_days,
          target_zones,
          profile_version,
          updated_at
        )
        VALUES (
          ${userId},
          ${profileJson}::jsonb,
          ${savedProfile.workoutDays},
          ${savedProfile.targetZones},
          1,
          NOW()
        )
        ON CONFLICT (user_id) DO UPDATE SET
          onboarding_profile = EXCLUDED.onboarding_profile,
          workout_days = EXCLUDED.workout_days,
          target_zones = EXCLUDED.target_zones,
          profile_version = COALESCE(user_settings.profile_version, 0) + 1,
          updated_at = NOW()`,
    );

    const weekVal = Number.isInteger(Number(body.week)) && Number(body.week) >= 1 && Number(body.week) <= 5
      ? Number(body.week)
      : 1;
    const expVal: ExperienceLevel =
      typeof body.experience === "string" && VALID_EXPERIENCES.includes(body.experience as ExperienceLevel)
        ? (body.experience as ExperienceLevel)
        : "Intermediate";

    const built = buildWorkoutProgram({
      frequency: savedProfile.workoutDays,
      targetMuscles: savedProfile.targetZones.length > 0 ? savedProfile.targetZones : ["Chest", "Back", "Thighs", "Core"],
      experience: expVal,
      week: weekVal,
      primaryModality: savedProfile.fitnessGoals.primaryModality,
      equipment: savedProfile.fitnessGoals.equipment,
      routinePreset: savedProfile.fitnessGoals.routinePreset,
    });

    return Response.json(
      {
        ok: true,
        onboardingProfile: savedProfile,
        fitnessGoals: savedProfile.fitnessGoals,
        frequency: savedProfile.workoutDays,
        targetZones: savedProfile.targetZones,
        days: built.days,
        volume: built.volume,
      },
      { headers: NO_STORE_HEADERS },
    );
  }

  if (body.kind === "activity") {
    const validatedActivity = validateActivityLogInput(body);
    if (!validatedActivity.ok) {
      return Response.json({ error: validatedActivity.error }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const activity = validatedActivity.data;
    const activityDayKey = `activity:${activity.id}`;
    const activityNotesJson = JSON.stringify({ kind: "activity", activity });

    const rows = await withWorkoutSchemaHeal(
      () => sql`INSERT INTO workout_logs (user_id, day_key, local_date, notes, completed, updated_at)
        VALUES (${userId}, ${activityDayKey}, ${activity.localDate}::date, ${activityNotesJson}::jsonb, TRUE, NOW())
        ON CONFLICT (user_id, day_key, local_date) DO UPDATE SET
          notes = EXCLUDED.notes,
          completed = TRUE,
          updated_at = NOW()
        RETURNING id, day_key, local_date::text AS local_date, completed, updated_at::text AS updated_at`,
    );

    const saved = rows[0] as { id: string; day_key: string; local_date: string; completed: boolean; updated_at: string } | undefined;
    return Response.json(
      {
        activity,
        log: {
          id: saved?.id ?? activity.id,
          dayKey: saved?.day_key ?? activityDayKey,
          localDate: saved?.local_date ?? activity.localDate,
          completed: true,
          updatedAt: saved?.updated_at ?? activity.loggedAtIso,
        },
      },
      { headers: NO_STORE_HEADERS },
    );
  }

  if (body.kind === "body_composition") {
    const validatedComp = validateBodyCompositionInput(body);
    if (!validatedComp.ok) {
      return Response.json({ error: validatedComp.error }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const record = validatedComp.data;
    const compDayKey = `bodycomp:${record.localDate}`;
    const compNotesJson = JSON.stringify({ kind: "body_composition", bodyComposition: record });

    await withWorkoutSchemaHeal(
      () => sql`INSERT INTO workout_logs (user_id, day_key, local_date, notes, completed, updated_at)
        VALUES (${userId}, ${compDayKey}, ${record.localDate}::date, ${compNotesJson}::jsonb, TRUE, NOW())
        ON CONFLICT (user_id, day_key, local_date) DO UPDATE SET
          notes = EXCLUDED.notes,
          completed = TRUE,
          updated_at = NOW()
        RETURNING id, day_key, local_date::text AS local_date, completed, updated_at::text AS updated_at`,
    );

    let rawProfile: Record<string, unknown> | null | undefined;
    try {
      const settingsRows = await sql`SELECT onboarding_profile FROM user_settings WHERE user_id = ${userId} LIMIT 1`;
      rawProfile = (settingsRows[0] as { onboarding_profile?: Record<string, unknown> | null } | undefined)?.onboarding_profile;
    } catch (error) {
      if (!isSchemaDriftError(error)) throw error;
    }
    const profile = normalizeOnboardingProfile(rawProfile);
    const freqNum = [2, 3, 4, 5].includes(Number(body.frequency)) ? Number(body.frequency) : profile.workoutDays;
    const weekVal = Number.isInteger(Number(body.week)) && Number(body.week) >= 1 && Number(body.week) <= 5
      ? Number(body.week)
      : 1;
    const expVal: ExperienceLevel =
      typeof body.experience === "string" && VALID_EXPERIENCES.includes(body.experience as ExperienceLevel)
        ? (body.experience as ExperienceLevel)
        : "Intermediate";

    const recommendation = deriveBodyCompositionWorkoutTailoring(record);
    const baseZones = profile.targetZones.length > 0 ? profile.targetZones : ["Chest", "Back", "Thighs", "Core"];
    const tailoredZones = tailorTargetZonesForBodyComp(baseZones, record);
    const rawProgram = buildWorkoutProgram({
      frequency: freqNum,
      targetMuscles: tailoredZones,
      experience: expVal,
      week: weekVal,
      primaryModality: profile.fitnessGoals.primaryModality,
      equipment: profile.fitnessGoals.equipment,
      routinePreset: profile.fitnessGoals.routinePreset,
    });
    const tailoredDays = applyBodyCompTailoringToProgram(rawProgram.days, record);

    return Response.json(
      {
        ok: true,
        bodyComposition: record,
        recommendation,
        tailoredZones,
        days: tailoredDays,
      },
      { headers: NO_STORE_HEADERS },
    );
  }

  const dayKey = typeof body.dayKey === "string" ? body.dayKey.trim() : "";
  if (!/^day-[1-5]$/.test(dayKey)) {
    return Response.json({ error: "dayKey must be between day-1 and day-5." }, { status: 400, headers: NO_STORE_HEADERS });
  }
  if (!isValidIsoDate(body.localDate)) {
    return Response.json({ error: "localDate must be a valid YYYY-MM-DD date." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const weekNum = Number(body.week ?? 1);
  if (!Number.isInteger(weekNum) || weekNum < 1 || weekNum > 5) {
    return Response.json({ error: "week must be an integer between 1 and 5." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const experience: ExperienceLevel =
    typeof body.experience === "string" && VALID_EXPERIENCES.includes(body.experience as ExperienceLevel)
      ? (body.experience as ExperienceLevel)
      : "Intermediate";

  const validated = validateAndNormalizeExercises(body.exercises);
  if (!validated.ok) {
    return Response.json({ error: validated.error }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const exercises = validated.exercises;
  const volume = calculateDayVolume(exercises);
  const completed = typeof body.completed === "boolean"
    ? body.completed
    : exercises.every((exercise) => exercise.completed);
  const nextProgression = exercises.map((exercise) => recommendNextProgression(exercise, Math.min(5, weekNum + 1)));
  const notesJson = JSON.stringify({ week: weekNum, experience, exercises, volume });

  const rows = await withWorkoutSchemaHeal(
    () => sql`INSERT INTO workout_logs (user_id, day_key, local_date, notes, completed, updated_at)
      VALUES (${userId}, ${dayKey}, ${body.localDate}::date, ${notesJson}::jsonb, ${completed}, NOW())
      ON CONFLICT (user_id, day_key, local_date) DO UPDATE SET
        notes = EXCLUDED.notes,
        completed = EXCLUDED.completed,
        updated_at = NOW()
      RETURNING id, day_key, local_date::text AS local_date, completed, updated_at::text AS updated_at`,
  );

  const saved = rows[0] as { id: string; day_key: string; local_date: string; completed: boolean; updated_at: string } | undefined;

  return Response.json(
    {
      log: {
        id: saved?.id ?? null,
        dayKey: saved?.day_key ?? dayKey,
        localDate: saved?.local_date ?? body.localDate,
        completed: saved?.completed ?? completed,
        updatedAt: saved?.updated_at ?? null,
      },
      exercises,
      volume,
      nextProgression,
    },
    { headers: NO_STORE_HEADERS },
  );
  } catch (error) {
    return handleApiError(error, "workouts/save", "Unable to save workout log right now.");
  }
}

export async function POST(request: Request) {
  return saveWorkout(request);
}

export async function PATCH(request: Request) {
  return saveWorkout(request);
}

export async function DELETE(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return Response.json({ error: "Sign in to remove activity logs." }, { status: 401, headers: NO_STORE_HEADERS });

    const url = new URL(request.url);
    const activityId = url.searchParams.get("activityId")?.trim() ?? "";
    if (!activityId || !/^[a-zA-Z0-9:_-]{4,80}$/.test(activityId)) {
      return Response.json({ error: "Valid activityId query parameter is required." }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const activityDayKey = activityId.startsWith("activity:") ? activityId : `activity:${activityId}`;
    await withWorkoutSchemaHeal(
      () => sql`DELETE FROM workout_logs WHERE user_id = ${userId} AND day_key = ${activityDayKey}`,
    );
    return Response.json({ ok: true, deletedId: activityId }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleApiError(error, "workouts/DELETE", "Unable to remove activity log right now.");
  }
}
