import { beforeEach, describe, expect, test, vi } from "vitest";
import personas from "../fixtures/personas.json";
import {
  applyCycleProgression,
  buildWorkoutProgram,
  calculateDayVolume,
  calculateExerciseVolume,
  convertLoadBetweenModes,
  EXERCISE_CATALOG,
  getCatalogExercise,
  recommendNextProgression,
  substituteExercise,
  type WorkoutExercise,
} from "../../src/lib/workouts";
import {
  calculateWeeklyWorkoutProgress,
  getExerciseFormGuide,
  loadUserWorkoutAnalytics,
  recordCompletedWorkoutSession,
} from "../../src/lib/exercise-guides";
import type { Persona } from "../../src/lib/onboarding-profile";

type StoredWorkoutLog = {
  id: string;
  user_id: string;
  day_key: string;
  local_date: string;
  notes: Record<string, unknown>;
  completed: boolean;
  updated_at: string;
};

const dbState = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000010" as string | null,
  onboardingProfile: null as Record<string, unknown> | null,
  logs: new Map<string, StoredWorkoutLog>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (dbState.sessionUserId ? { value: "valid-token" } : undefined),
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && dbState.sessionUserId ? { sub: dbState.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.join("?").replace(/\s+/g, " ").trim();

    if (query.startsWith("SELECT onboarding_profile FROM user_settings")) {
      return dbState.onboardingProfile ? [{ onboarding_profile: dbState.onboardingProfile }] : [];
    }

    if (query.startsWith("SELECT id, day_key")) {
      const userId = String(values[0]);
      return [...dbState.logs.values()].filter((row) => row.user_id === userId);
    }

    if (query.startsWith("INSERT INTO workout_logs")) {
      const [userId, dayKey, localDate, notesJson, completed] = values as [string, string, string, string, boolean];
      const compositeKey = `${userId}:${dayKey}:${localDate}`;
      const existing = dbState.logs.get(compositeKey);
      const saved: StoredWorkoutLog = {
        id: existing?.id ?? `log-${dbState.logs.size + 1}`,
        user_id: userId,
        day_key: dayKey,
        local_date: localDate,
        notes: JSON.parse(notesJson) as Record<string, unknown>,
        completed: Boolean(completed),
        updated_at: new Date().toISOString(),
      };
      dbState.logs.set(compositeKey, saved);
      return [saved];
    }

    return [];
  },
}));

import { GET, POST } from "../../src/app/api/workouts/route";

describe("workout split generator, progression, substitutions, and volume tracking", () => {
  beforeEach(() => {
    dbState.sessionUserId = "00000000-0000-4000-8000-000000000010";
    dbState.onboardingProfile = null;
    dbState.logs.clear();
  });

  test("generates accurate 3-to-5-day splits across all 40 personas with dumbbell, bench, and cardio coverage", () => {
    for (const frequency of [3, 4, 5]) {
      const program = buildWorkoutProgram({
        frequency,
        targetMuscles: ["Chest", "Back (Upper/Lats/Lower)", "Legs / Thighs (Quads & Hamstrings)", "Core / Abs"],
        experience: "Intermediate",
        week: 1,
      });
      expect(program.days).toHaveLength(frequency);
      const categories = new Set(program.days.flatMap((day) => day.exercises.map((ex) => ex.category)));
      expect(categories.has("bench")).toBe(true);
      expect(categories.has("dumbbell")).toBe(true);
      expect(categories.has("cardio")).toBe(true);
      expect(program.volume.plannedStrengthVolumeLb).toBeGreaterThan(0);
      expect(program.volume.plannedCardioMinutes).toBeGreaterThan(0);
    }

    for (const persona of personas as Persona[]) {
      const program = buildWorkoutProgram({
        frequency: persona.workoutDays,
        targetMuscles: persona.targetBodyParts,
        experience: "Intermediate",
        week: 2,
      });
      expect(program.days).toHaveLength(persona.workoutDays);
      expect(program.days.every((day) => day.exercises.length >= 2)).toBe(true);
    }
  });

  test("progresses dumbbell, bench, and cardio prescriptions accurately across weeks 1-5", () => {
    const bench = getCatalogExercise("flat-bench-press")!;
    const dbPress = getCatalogExercise("db-overhead-press")!;
    const cardio = getCatalogExercise("zone2-incline-walk")!;

    const benchWeeks = [1, 2, 3, 4, 5].map((wk) => applyCycleProgression(bench, wk, "Intermediate"));
    expect(benchWeeks[0].weightLb).toBe(115);
    expect(benchWeeks[1].weightLb).toBe(120);
    expect(benchWeeks[2].weightLb).toBe(125);
    expect(benchWeeks[3].weightLb).toBe(130);
    // Week 5 deload trims load (~85% rounded to 5 lb) and drops 1 set.
    expect(benchWeeks[4].weightLb).toBe(100);
    expect(benchWeeks[4].sets).toBe(benchWeeks[0].sets - 1);

    const dbWeeks = [1, 2, 3, 4, 5].map((wk) => applyCycleProgression(dbPress, wk, "Intermediate"));
    expect(dbWeeks[0].weightLb).toBe(25);
    expect(dbWeeks[1].reps).toBe(dbWeeks[0].reps + 1);
    expect(dbWeeks[2].weightLb).toBe(27.5);
    expect(dbWeeks[3].reps).toBe(dbWeeks[2].reps + 1);
    expect(dbWeeks[4].weightLb).toBe(22.5);

    const cardioWeeks = [1, 2, 3, 4, 5].map((wk) => applyCycleProgression(cardio, wk, "Intermediate"));
    expect(cardioWeeks[0].durationMinutes).toBe(20);
    expect(cardioWeeks[1].durationMinutes).toBe(22);
    expect(cardioWeeks[2].durationMinutes).toBe(24);
    expect(cardioWeeks[3].durationMinutes).toBe(26);
    expect(cardioWeeks[4].durationMinutes).toBe(17);
  });

  test("calculates bilateral dumbbell, single dumbbell, bench, bodyweight, and cardio volume accurately", () => {
    const exercises: WorkoutExercise[] = [
      // Per-dumbbell (x2): 3 sets * 10 reps * 30 lb * 2 = 1800 lb
      {
        id: "flat-db-bench-press",
        name: "Flat Dumbbell Bench Press",
        category: "dumbbell",
        loadMode: "per_dumbbell",
        targetZone: "Chest",
        sets: 3,
        reps: 10,
        minReps: 8,
        maxReps: 12,
        weightLb: 30,
        durationMinutes: 0,
        completed: true,
      },
      // Total bench load (x1): 4 sets * 8 reps * 120 lb = 3840 lb
      {
        id: "flat-bench-press",
        name: "Flat Bench Press",
        category: "bench",
        loadMode: "total_load",
        targetZone: "Chest",
        sets: 4,
        reps: 8,
        minReps: 6,
        maxReps: 10,
        weightLb: 120,
        durationMinutes: 0,
        completed: false,
        loggedSets: [
          { reps: 8, weightLb: 120, completed: true },
          { reps: 8, weightLb: 120, completed: true },
          { reps: 8, weightLb: 120, completed: false },
        ],
      },
      // Single dumbbell (x1): 3 sets * 10 reps * 45 lb = 1350 lb
      {
        id: "db-goblet-squat",
        name: "Dumbbell Goblet Squat",
        category: "dumbbell",
        loadMode: "single_dumbbell",
        targetZone: "Thighs",
        sets: 3,
        reps: 10,
        minReps: 8,
        maxReps: 12,
        weightLb: 45,
        durationMinutes: 0,
        completed: true,
      },
      // Tempo cardio: 20 min * 1.4 = 28 cardio load score, 0 strength tonnage
      {
        id: "tempo-cycling-ride",
        name: "Tempo Stationary Cycling",
        category: "cardio",
        loadMode: "cardio",
        targetZone: "Thighs",
        sets: 1,
        reps: 1,
        minReps: 1,
        maxReps: 1,
        weightLb: 0,
        durationMinutes: 20,
        cardioZone: "Tempo",
        completed: true,
      },
    ];

    expect(calculateExerciseVolume(exercises[0]).plannedVolumeLb).toBe(1800);
    expect(calculateExerciseVolume(exercises[1]).plannedVolumeLb).toBe(3840);
    expect(calculateExerciseVolume(exercises[1]).completedVolumeLb).toBe(1920);
    expect(calculateExerciseVolume(exercises[2]).plannedVolumeLb).toBe(1350);
    expect(calculateExerciseVolume(exercises[3]).cardioLoadScore).toBe(28);

    const dayVol = calculateDayVolume(exercises);
    expect(dayVol.plannedStrengthVolumeLb).toBe(1800 + 3840 + 1350);
    expect(dayVol.completedStrengthVolumeLb).toBe(1800 + 1920 + 1350);
    expect(dayVol.byCategory.dumbbell).toBe(1800 + 1350);
    expect(dayVol.byCategory.bench).toBe(3840);
    expect(dayVol.plannedCardioMinutes).toBe(20);
    expect(dayVol.completedCardioMinutes).toBe(20);
    expect(dayVol.cardioLoadScore).toBe(28);
  });

  test("adapts loads cleanly on exercise substitution and recommends double progression accurately", () => {
    const bench = applyCycleProgression(getCatalogExercise("flat-bench-press")!, 1, "Intermediate");
    // 115 lb total bench -> per_dumbbell: round((115 * 0.8) / 2, 2.5) = 45 lb per dumbbell
    expect(convertLoadBetweenModes(115, "total_load", "per_dumbbell")).toBe(45);
    const swapped = substituteExercise(bench, "flat-db-bench-press", 1, "Intermediate");
    expect(swapped.id).toBe("flat-db-bench-press");
    expect(swapped.loadMode).toBe("per_dumbbell");
    expect(swapped.weightLb).toBe(45);
    expect(swapped.substitutedFrom).toBe("Flat Bench Press");
    // Volume recalculates using x2 per-dumbbell multiplier: 4 sets * 8 reps * 45 lb * 2 = 2880 lb
    expect(calculateExerciseVolume(swapped).plannedVolumeLb).toBe(4 * 8 * 45 * 2);

    // Double progression at top of rep range -> increase weight by +5 lb (> 25 lb) and reset to minReps.
    const maxedDb: WorkoutExercise = { ...swapped, reps: swapped.maxReps, completed: true };
    const nextDb = recommendNextProgression(maxedDb, 2);
    expect(nextDb.action).toBe("increase_weight");
    expect(nextDb.recommendedWeightLb).toBe(50);
    expect(nextDb.recommendedReps).toBe(swapped.minReps);
  });

  test("persists workout logs atomically via /api/workouts and recomputes volume server-side", async () => {
    dbState.onboardingProfile = { workoutDays: 4, targetZones: ["Chest", "Back", "Thighs", "Core"] };
    const initialGet = await GET(new Request("http://localhost/api/workouts?frequency=4&week=2&experience=Intermediate"));
    expect(initialGet.status).toBe(200);
    const plan = await initialGet.json() as { frequency: number; days: Array<{ dayKey: string; exercises: WorkoutExercise[] }> };
    expect(plan.frequency).toBe(4);
    expect(plan.days).toHaveLength(4);

    const day1 = plan.days[0];
    const substituted = [substituteExercise(day1.exercises[0], "flat-db-bench-press", 2, "Intermediate"), ...day1.exercises.slice(1)].map(
      (ex) => ({ ...ex, completed: true }),
    );

    const postRes = await POST(
      new Request("http://localhost/api/workouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dayKey: "day-1",
          localDate: "2026-12-05",
          week: 2,
          experience: "Intermediate",
          exercises: substituted,
        }),
      }),
    );
    expect(postRes.status).toBe(200);
    const saved = await postRes.json() as {
      log: { dayKey: string; localDate: string; completed: boolean };
      volume: { plannedStrengthVolumeLb: number; completedStrengthVolumeLb: number };
      nextProgression: Array<{ exerciseId: string }>;
    };
    expect(saved.log.dayKey).toBe("day-1");
    expect(saved.log.completed).toBe(true);
    expect(saved.volume.completedStrengthVolumeLb).toBe(saved.volume.plannedStrengthVolumeLb);
    expect(saved.nextProgression).toHaveLength(substituted.length);

    // Upserting the same (user, day-1, 2026-12-05) replaces in place without duplicate rows.
    const secondPost = await POST(
      new Request("http://localhost/api/workouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dayKey: "day-1",
          localDate: "2026-12-05",
          week: 2,
          experience: "Intermediate",
          exercises: substituted,
        }),
      }),
    );
    expect(secondPost.status).toBe(200);
    expect(dbState.logs.size).toBe(1);
  });

  test("handles Beginner/Advanced progression, cardio-to-strength swaps, NaN clamping, and recommendation branches", () => {
    const bench = getCatalogExercise("flat-bench-press")!;
    const pushup = getCatalogExercise("push-up-tempo")!;
    const cardio = getCatalogExercise("zone2-incline-walk")!;

    // Beginner bench caps linear weight bumps on week 4 and adds +1 rep instead.
    const begW3 = applyCycleProgression(bench, 3, "Beginner");
    const begW4 = applyCycleProgression(bench, 4, "Beginner");
    expect(begW4.weightLb).toBe(begW3.weightLb);
    expect(begW4.reps).toBe(begW3.reps + 1);

    // Advanced scales above Intermediate.
    const advW1 = applyCycleProgression(bench, 1, "Advanced");
    const intW1 = applyCycleProgression(bench, 1, "Intermediate");
    expect(advW1.weightLb).toBeGreaterThan(intW1.weightLb);

    // Substituting a cardio exercise into a strength exercise uses target sets/reps instead of cardio's 1x1.
    const cardioEx = applyCycleProgression(cardio, 2, "Intermediate");
    const swappedStrength = substituteExercise(cardioEx, "flat-bench-press", 2, "Intermediate");
    expect(swappedStrength.sets).toBe(4);
    expect(swappedStrength.reps).toBe(6);
    expect(swappedStrength.weightLb).toBeGreaterThan(0);

    // Unknown or identical substitute ID is a clean no-op.
    expect(substituteExercise(swappedStrength, "non-existent-id")).toBe(swappedStrength);
    expect(substituteExercise(swappedStrength, swappedStrength.id)).toBe(swappedStrength);

    // NaN / negative inputs in volume calculation clamp safely to 0 without producing NaN.
    const corrupted: WorkoutExercise = {
      ...intW1,
      sets: Number.NaN,
      reps: -5,
      weightLb: Number.POSITIVE_INFINITY,
      durationMinutes: Number.NaN,
    };
    const safeVol = calculateExerciseVolume(corrupted);
    expect(safeVol.plannedVolumeLb).toBe(0);
    expect(Number.isNaN(safeVol.completedVolumeLb)).toBe(false);

    // Progression recommendations cover incomplete (maintain), mid-range (increase_reps), bodyweight top-range, cardio, and deload.
    expect(recommendNextProgression({ ...intW1, completed: false }, 2).action).toBe("maintain");
    expect(recommendNextProgression({ ...intW1, reps: intW1.minReps, completed: true }, 2)).toMatchObject({
      action: "increase_reps",
      recommendedReps: intW1.minReps + 1,
    });
    const bwEx = applyCycleProgression(pushup, 1, "Intermediate");
    expect(recommendNextProgression({ ...bwEx, reps: bwEx.maxReps, completed: true }, 2)).toMatchObject({
      action: "increase_reps",
      recommendedWeightLb: 0,
      recommendedReps: bwEx.maxReps + 2,
    });
    expect(recommendNextProgression({ ...cardioEx, completed: true }, 3).action).toBe("increase_duration");
    expect(recommendNextProgression({ ...cardioEx, completed: false }, 3).action).toBe("maintain");
    expect(recommendNextProgression({ ...cardioEx, completed: true }, 5).action).toBe("deload");
    expect(recommendNextProgression({ ...intW1, completed: true }, 5).action).toBe("deload");
  });

  test("resolves YouTube form guides for every catalog exercise, tracks remaining weekly workout types, and records user analytics", () => {
    for (const item of EXERCISE_CATALOG) {
      const guide = getExerciseFormGuide(item);
      expect(guide.youtubeUrl).toMatch(/^https:\/\/www\.youtube\.com\/results\?search_query=/);
      expect(guide.cues).toHaveLength(3);
      expect(guide.primaryMuscles.length).toBeGreaterThan(0);
    }

    const program = buildWorkoutProgram({
      frequency: 3,
      targetMuscles: ["Chest", "Back", "Thighs", "Core"],
      experience: "Intermediate",
      week: 1,
    });
    const initialProgress = calculateWeeklyWorkoutProgress(program.days);
    expect(initialProgress.totalWorkouts).toBe(3);
    expect(initialProgress.completedWorkouts).toBe(0);
    expect(initialProgress.remainingWorkouts).toBe(3);
    expect(initialProgress.remainingTypes.map((t) => t.dayKey)).toEqual(["day-1", "day-2", "day-3"]);

    // Complete all sets on Day 2 and verify remaining workouts drop to 2 with Day 2 removed.
    const updatedDays = program.days.map((day) => {
      if (day.dayKey !== "day-2") return day;
      const doneExercises = day.exercises.map((ex) => ({
        ...ex,
        completed: true,
        loggedSets: Array.from({ length: ex.sets }, () => ({ reps: ex.reps, weightLb: ex.weightLb, completed: true })),
      }));
      return { ...day, exercises: doneExercises, volume: calculateDayVolume(doneExercises) };
    });

    const afterDay2 = calculateWeeklyWorkoutProgress(updatedDays);
    expect(afterDay2.completedWorkouts).toBe(1);
    expect(afterDay2.remainingWorkouts).toBe(2);
    expect(afterDay2.remainingTypes.map((t) => t.dayKey)).toEqual(["day-1", "day-3"]);

    // Persist completed session into user analytics state and verify totals & deduplication.
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };
    const day2 = updatedDays[1];
    recordCompletedWorkoutSession(day2, "2026-12-09", 1, storage, "user-analytics-1");
    const analytics = loadUserWorkoutAnalytics(storage, "user-analytics-1");
    expect(analytics.totalSessionsCompleted).toBe(1);
    expect(analytics.totalVolumeLb).toBe(day2.volume.completedStrengthVolumeLb);
    expect(analytics.totalSetsCompleted).toBe(day2.volume.completedSets);
    expect(analytics.totalRepsCompleted).toBe(day2.volume.completedReps);
  });
});
