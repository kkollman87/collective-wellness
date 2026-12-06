import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { buildMultiDayMealPlan, startFastingTimer, type MealPlanConfig } from "../../src/lib/meals";
import type { OnboardingProfile } from "../../src/lib/onboarding-profile";
import { substituteExercise, type WorkoutDayPlan, type WorkoutExercise } from "../../src/lib/workouts";
import type { HabitStreakSummary } from "../../src/lib/habits";

type SettingsRow = {
  notification_method: string;
  cycle_start_date: string | null;
  onboarding_profile: OnboardingProfile | null;
  profile_version: number;
  updated_at: string;
};

type WorkoutRow = {
  id: string;
  user_id: string;
  day_key: string;
  local_date: string;
  notes: Record<string, unknown>;
  completed: boolean;
  updated_at: string;
};

type MealRow = {
  fasting_window: string;
  eating_start_time: string;
  eating_end_time: string;
  calorie_target: number;
  protein_target_g: number;
  carbs_target_g: number;
  fat_target_g: number;
  dietary_exclusions: string[];
  grocery_stores: string[];
  fasting_timer: Record<string, unknown>;
  plan_version: number;
  updated_at: string;
};

type HabitRow = {
  user_id: string;
  habit_key: string;
  local_date: string;
  completed: boolean;
  updated_at: string;
};

const db = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000099" as string | null,
  settings: new Map<string, SettingsRow>(),
  habitBaselines: new Map<string, { habit_key: string; reminder_time: string | null; timezone: string; enabled: boolean }>(),
  workouts: new Map<string, WorkoutRow>(),
  meals: new Map<string, MealRow>(),
  habits: new Map<string, HabitRow>(),
  simulateSchemaDriftOnce: false,
  nextError: null as unknown,
  ddlCalls: 0,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (db.sessionUserId ? { value: "valid-integration-token" } : undefined),
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && db.sessionUserId ? { sub: db.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/db")>();
  return {
    ...actual,
    sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      if (db.nextError) {
        throw db.nextError;
      }
      const query = strings.join("?").replace(/\s+/g, " ").trim();

      if (query.startsWith("CREATE TABLE") || query.startsWith("ALTER TABLE") || query.startsWith("CREATE UNIQUE INDEX") || query.startsWith("CREATE INDEX")) {
        db.ddlCalls += 1;
        db.simulateSchemaDriftOnce = false;
        return [];
      }

      if (db.simulateSchemaDriftOnce && !query.includes("FROM user_settings")) {
        db.simulateSchemaDriftOnce = false;
        throw Object.assign(new Error("relation does not exist"), { code: "42P01" });
      }

      // user_settings
      if (query.startsWith("SELECT notification_method")) {
        const row = db.settings.get(String(values[0]));
        return row ? [row] : [];
      }
      if (query.startsWith("SELECT onboarding_profile FROM user_settings")) {
        if (db.simulateSchemaDriftOnce) {
          throw Object.assign(new Error("column onboarding_profile does not exist"), { code: "42703" });
        }
        const row = db.settings.get(String(values[0]));
        return row ? [{ onboarding_profile: row.onboarding_profile }] : [];
      }
      if (query.startsWith("INSERT INTO user_habit_baselines")) {
        const [userId, meditationAlarm, timezone, enabledKeys, allKeys] = values as [string, string, string, string[], string[]];
        for (const key of allKeys) {
          db.habitBaselines.set(`${userId}:${key}`, {
            habit_key: key,
            reminder_time: key === "meditation" ? meditationAlarm : null,
            timezone,
            enabled: enabledKeys.includes(key),
          });
        }
        return [];
      }
      if (query.startsWith("UPDATE user_settings")) {
        const userId = String(values[values.length - 2]);
        const expectedVersion = values[values.length - 1] as number;
        const existing = db.settings.get(userId);
        if (!existing || existing.profile_version !== expectedVersion) return [];
        const hasProfile = Boolean(values[2]);
        const profileJson = values[3] as string | null;
        const updated: SettingsRow = {
          notification_method: (values[0] as string | null) ?? existing.notification_method,
          cycle_start_date: (values[1] as string | null) ?? existing.cycle_start_date,
          onboarding_profile: hasProfile && profileJson ? (JSON.parse(profileJson) as OnboardingProfile) : existing.onboarding_profile,
          profile_version: hasProfile ? existing.profile_version + 1 : existing.profile_version,
          updated_at: new Date().toISOString(),
        };
        db.settings.set(userId, updated);
        return [updated];
      }
      if (query.startsWith("INSERT INTO user_settings")) {
        const userId = String(values[0]);
        const methodValue = values[1] as string | null;
        const dateValue = values[2] as string | null;
        const profileJson = values[3] as string | null;
        const hasProfile = Boolean(values[11]);
        const expectedVersion = values[values.length - 1] as number | null;
        const existing = db.settings.get(userId);
        if (existing && expectedVersion !== null && existing.profile_version !== expectedVersion) return [];
        const next: SettingsRow = {
          notification_method: methodValue ?? existing?.notification_method ?? "in-app",
          cycle_start_date: dateValue ?? existing?.cycle_start_date ?? null,
          onboarding_profile: hasProfile && profileJson ? (JSON.parse(profileJson) as OnboardingProfile) : (existing?.onboarding_profile ?? null),
          profile_version: existing
            ? (hasProfile ? existing.profile_version + 1 : existing.profile_version)
            : (hasProfile ? 1 : 0),
          updated_at: new Date().toISOString(),
        };
        db.settings.set(userId, next);
        return [next];
      }

      // workout_logs
      if (query.startsWith("SELECT id, day_key")) {
        const userId = String(values[0]);
        return [...db.workouts.values()].filter((row) => row.user_id === userId);
      }
      if (query.startsWith("INSERT INTO workout_logs")) {
        const [userId, dayKey, localDate, notesJson, completed] = values as [string, string, string, string, boolean];
        const key = `${userId}:${dayKey}:${localDate}`;
        const existing = db.workouts.get(key);
        const saved: WorkoutRow = {
          id: existing?.id ?? `wlog-${db.workouts.size + 1}`,
          user_id: userId,
          day_key: dayKey,
          local_date: localDate,
          notes: JSON.parse(notesJson) as Record<string, unknown>,
          completed: Boolean(completed),
          updated_at: new Date().toISOString(),
        };
        db.workouts.set(key, saved);
        return [saved];
      }

      // user_meal_plans
      if (query.startsWith("SELECT fasting_window")) {
        const row = db.meals.get(String(values[0]));
        return row ? [row] : [];
      }
      if (query.startsWith("UPDATE user_meal_plans")) {
        const userId = String(values[values.length - 2]);
        const expectedVersion = values[values.length - 1] as number;
        const existing = db.meals.get(userId);
        if (!existing || existing.plan_version !== expectedVersion) return [];
        const [
          fastingWindow, eatingStartTime, eatingEndTime, calories, proteinG, carbsG, fatG, exclusions, stores, timerJson,
        ] = values as [string, string, string, number, number, number, number, string[], string[], string];
        const updated: MealRow = {
          fasting_window: fastingWindow,
          eating_start_time: eatingStartTime,
          eating_end_time: eatingEndTime,
          calorie_target: calories,
          protein_target_g: proteinG,
          carbs_target_g: carbsG,
          fat_target_g: fatG,
          dietary_exclusions: exclusions,
          grocery_stores: stores,
          fasting_timer: JSON.parse(timerJson) as Record<string, unknown>,
          plan_version: existing.plan_version + 1,
          updated_at: new Date().toISOString(),
        };
        db.meals.set(userId, updated);
        return [updated];
      }
      if (query.startsWith("INSERT INTO user_meal_plans")) {
        const [
          userId, fastingWindow, eatingStartTime, eatingEndTime, calories, proteinG, carbsG, fatG, exclusions, stores, timerJson,
        ] = values as [string, string, string, string, number, number, number, number, string[], string[], string];
        const expectedVersion = values[values.length - 1] as number | null;
        const existing = db.meals.get(userId);
        if (existing && expectedVersion !== null && existing.plan_version !== expectedVersion) return [];
        const next: MealRow = {
          fasting_window: fastingWindow,
          eating_start_time: eatingStartTime,
          eating_end_time: eatingEndTime,
          calorie_target: calories,
          protein_target_g: proteinG,
          carbs_target_g: carbsG,
          fat_target_g: fatG,
          dietary_exclusions: exclusions,
          grocery_stores: stores,
          fasting_timer: JSON.parse(timerJson) as Record<string, unknown>,
          plan_version: existing ? existing.plan_version + 1 : 1,
          updated_at: new Date().toISOString(),
        };
        db.meals.set(userId, next);
        return [next];
      }

      // habit_logs
      if (query.startsWith("SELECT completed FROM habit_logs")) {
        const [userId, habitKey, localDate] = values as [string, string, string];
        const existing = db.habits.get(`${userId}:${habitKey}:${localDate}`);
        return existing ? [{ completed: existing.completed }] : [];
      }
      if (query.startsWith("SELECT habit_key, local_date")) {
        const userId = String(values[0]);
        return [...db.habits.values()]
          .filter((row) => row.user_id === userId)
          .map((row) => ({
            habit_key: row.habit_key,
            local_date: row.local_date,
            completed: row.completed,
            updated_at: row.updated_at,
          }));
      }
      if (query.startsWith("INSERT INTO habit_logs")) {
        const [userId, habitKey, localDate, completed] = values as [string, string, string, boolean];
        const key = `${userId}:${habitKey}:${localDate}`;
        const saved: HabitRow = {
          user_id: userId,
          habit_key: habitKey,
          local_date: localDate,
          completed: Boolean(completed),
          updated_at: new Date().toISOString(),
        };
        db.habits.set(key, saved);
        return [saved];
      }

      return [];
    },
  };
});

import { GET as settingsGet, PATCH as settingsPatch } from "../../src/app/api/settings/route";
import { GET as workoutsGet, POST as workoutsPost } from "../../src/app/api/workouts/route";
import { GET as mealsGet, PATCH as mealsPatch } from "../../src/app/api/meals/route";
import { GET as habitsGet, POST as habitsPost } from "../../src/app/api/habits/route";

describe("cross-route API integration flows across onboarding, workouts, meals, grocery, and habit streaks", () => {
  beforeEach(() => {
    db.sessionUserId = "00000000-0000-4000-8000-000000000099";
    db.settings.clear();
    db.habitBaselines.clear();
    db.workouts.clear();
    db.meals.clear();
    db.habits.clear();
    db.simulateSchemaDriftOnce = false;
    db.nextError = null;
    db.ddlCalls = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("propagates onboarding settings into workouts, meals, compiled grocery lists, and DST-safe habit streaks", async () => {
    // 1. Save onboarding settings.
    const onboardingPayload = {
      expectedVersion: 0,
      notificationMethod: "push",
      cycleStartDate: "2026-03-01",
      onboardingProfile: {
        workoutDays: 4,
        targetZones: ["Chest", "Back", "Glutes", "Core"],
        hardware: ["Garmin Connect", "Oura Ring"],
        fastingWindow: "18:6",
        groceryBudget: "Moderate",
        groceryStores: ["Trader Joe's", "Costco"],
        habitBaselines: {
          meditationAlarm: "06:30",
          careerModule: true,
          timezone: "America/Los_Angeles",
          dailyHabits: ["meditation", "hydration", "sleep", "fasting"],
        },
      },
    };
    const settingsRes = await settingsPatch(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(onboardingPayload),
      }),
    );
    expect(settingsRes.status).toBe(200);
    const settingsSaved = await settingsRes.json() as { profileVersion: number };
    expect(settingsSaved.profileVersion).toBe(1);

    // 2. Workouts GET inherits 4-day split from onboarding; POST persists substituted exercise + loggedSets.
    const workoutsBoot = await workoutsGet(new Request("http://localhost/api/workouts"));
    expect(workoutsBoot.status).toBe(200);
    const plan = await workoutsBoot.json() as { frequency: number; days: WorkoutDayPlan[] };
    expect(plan.frequency).toBe(4);
    expect(plan.days).toHaveLength(4);

    const day1 = plan.days[0];
    const swappedFirst = substituteExercise(day1.exercises[0], "flat-db-bench-press", 1, "Intermediate");
    const loggedExercises: WorkoutExercise[] = [
      {
        ...swappedFirst,
        completed: true,
        loggedSets: [
          { reps: 10, weightLb: swappedFirst.weightLb, completed: true },
          { reps: 10, weightLb: swappedFirst.weightLb, completed: true },
        ],
      },
      ...day1.exercises.slice(1),
    ];

    const workoutSaveRes = await workoutsPost(
      new Request("http://localhost/api/workouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dayKey: "day-1",
          localDate: "2026-03-08",
          week: 1,
          experience: "Intermediate",
          exercises: loggedExercises,
        }),
      }),
    );
    expect(workoutSaveRes.status).toBe(200);

    const workoutsReload = await (await workoutsGet(new Request("http://localhost/api/workouts"))).json() as {
      days: WorkoutDayPlan[];
    };
    expect(workoutsReload.days[0].exercises[0].id).toBe("flat-db-bench-press");
    expect(workoutsReload.days[0].exercises[0].substitutedFrom).toBe("Flat Bench Press");

    // 3. Meals GET bootstraps 18:6 + Costco/Trader Joe's from onboarding; PATCH saves vegan/nut-free + timer.
    const mealsBoot = await (await mealsGet()).json() as { config: MealPlanConfig; planVersion: number };
    expect(mealsBoot.config.fastingWindow).toBe("18:6");
    expect(mealsBoot.config.groceryStores).toEqual(["Trader Joe's", "Costco"]);
    expect(mealsBoot.planVersion).toBe(0);

    const timerStart = Date.parse("2026-03-08T03:00:00.000Z");
    const mealsSaveRes = await mealsPatch(
      new Request("http://localhost/api/meals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedVersion: 0,
          config: {
            ...mealsBoot.config,
            macroTargets: { calories: 2200, proteinG: 150, carbsG: 230, fatG: 70 },
            dietaryExclusions: ["vegan", "nut-free"],
            fastingTimer: startFastingTimer(18, timerStart),
          },
        }),
      }),
    );
    expect(mealsSaveRes.status).toBe(200);
    const savedMeals = await mealsSaveRes.json() as { config: MealPlanConfig; planVersion: number };
    expect(savedMeals.planVersion).toBe(1);

    // 4. Compiled multi-day grocery list from persisted meal config deduplicates & excludes animal/nut products.
    const { compiledGrocery } = buildMultiDayMealPlan(savedMeals.config, 5);
    expect(compiledGrocery.totalItems).toBeGreaterThan(0);
    expect(compiledGrocery.deduplicatedCount).toBeGreaterThan(0);
    expect(
      compiledGrocery.items.every(
        (item) => item.stores.includes("Trader Joe's") && item.stores.includes("Costco"),
      ),
    ).toBe(true);
    expect(
      compiledGrocery.items.some((item) => /chicken|salmon|shrimp|egg|yogurt|almond/i.test(item.name)),
    ).toBe(false);

    // 5. Habits GET inherits America/Los_Angeles timezone and preserves streaks across DST spring-forward (2026-03-08).
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-09T18:00:00.000Z")); // 2026-03-09 11:00 PDT

    for (const dateKey of ["2026-03-07", "2026-03-08", "2026-03-09", "2026-03-09"]) {
      const res = await habitsPost(
        new Request("http://localhost/api/habits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ habitKey: "meditation", localDate: dateKey, completed: true }),
        }),
      );
      expect(res.status).toBe(200);
    }

    const habitsRes = await habitsGet(new Request("http://localhost/api/habits"));
    expect(habitsRes.status).toBe(200);
    const habitsBody = await habitsRes.json() as { timezone: string; todayKey: string; streaks: HabitStreakSummary[] };
    expect(habitsBody.timezone).toBe("America/Los_Angeles");
    expect(habitsBody.todayKey).toBe("2026-03-09");
    const meditationStreak = habitsBody.streaks.find((item) => item.habitKey === "meditation");
    expect(meditationStreak?.currentStreak).toBe(3);
    expect(meditationStreak?.longestStreak).toBe(3);
    expect(meditationStreak?.completedToday).toBe(true);
    expect(db.habits.size).toBe(3);

    // Future check-in beyond +1 day skew is rejected cleanly with 400.
    const futureRes = await habitsPost(
      new Request("http://localhost/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ habitKey: "meditation", localDate: "2026-03-12", completed: true }),
      }),
    );
    expect(futureRes.status).toBe(400);
  });

  test("handles concurrent bursts across settings, meals, habits, and workouts with zero 500s and exact row invariants", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-05T18:00:00.000Z"));

    // 10 concurrent onboarding saves with expectedVersion: 0 -> 1 winner (200) + 9 conflicts (409).
    const settingsBurst = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        settingsPatch(
          new Request("http://localhost/api/settings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              expectedVersion: 0,
              onboardingProfile: { workoutDays: (idx % 4) + 2, fastingWindow: "16:8" },
            }),
          }),
        ),
      ),
    );
    expect(settingsBurst.filter((res) => res.status === 200)).toHaveLength(1);
    expect(settingsBurst.filter((res) => res.status === 409)).toHaveLength(9);
    expect(settingsBurst.some((res) => res.status >= 500)).toBe(false);

    // 10 concurrent meal plan saves with expectedVersion: 0 -> 1 winner (200) + 9 conflicts (409).
    const mealsBurst = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        mealsPatch(
          new Request("http://localhost/api/meals", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              expectedVersion: 0,
              config: { macroTargets: { calories: 1900 + idx * 50 } },
            }),
          }),
        ),
      ),
    );
    expect(mealsBurst.filter((res) => res.status === 200)).toHaveLength(1);
    expect(mealsBurst.filter((res) => res.status === 409)).toHaveLength(9);

    // 10 concurrent identical habit check-ins -> zero 500s, single row, streak = 1.
    const habitsBurst = await Promise.all(
      Array.from({ length: 10 }, () =>
        habitsPost(
          new Request("http://localhost/api/habits", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ habitKey: "hydration", localDate: "2026-12-05", completed: true, timezone: "UTC" }),
          }),
        ),
      ),
    );
    expect(habitsBurst.every((res) => res.status === 200)).toBe(true);
    expect(db.habits.size).toBe(1);

    // 10 concurrent workout logs for the same day/date -> zero 500s, single row.
    const workoutsBurst = await Promise.all(
      Array.from({ length: 10 }, () =>
        workoutsPost(
          new Request("http://localhost/api/workouts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              dayKey: "day-1",
              localDate: "2026-12-05",
              week: 1,
              experience: "Intermediate",
              exercises: [
                {
                  id: "flat-bench-press",
                  name: "Flat Bench Press",
                  category: "bench",
                  loadMode: "total_load",
                  sets: 4,
                  reps: 8,
                  weightLb: 115,
                  completed: true,
                },
              ],
            }),
          }),
        ),
      ),
    );
    expect(workoutsBurst.every((res) => res.status === 200)).toBe(true);
    expect(db.workouts.size).toBe(1);
  });

  test("auto-heals schema drift without 500s and enforces 400/401/413/503 contracts across routes", async () => {
    // Schema drift on optional user_settings lookup in meals/workouts/habits degrades cleanly without 500.
    db.simulateSchemaDriftOnce = true;
    const mealsRes = await mealsGet();
    expect(mealsRes.status).toBe(200);
    expect(db.ddlCalls).toBeGreaterThanOrEqual(1);

    // Oversized JSON payload returns 413 Payload Too Large.
    const hugeBody = JSON.stringify({ onboardingProfile: { groceryStores: ["a".repeat(150_000)] } });
    const tooLargeRes = await settingsPatch(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: hugeBody,
      }),
    );
    expect(tooLargeRes.status).toBe(413);

    // Malformed JSON returns 400.
    const badJsonRes = await workoutsPost(
      new Request("http://localhost/api/workouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad-json",
      }),
    );
    expect(badJsonRes.status).toBe(400);

    // Pool exhaustion (53300) returns 503 + Retry-After across all four modules.
    db.nextError = Object.assign(new Error("too many connections"), { code: "53300" });
    for (const res of await Promise.all([
      settingsGet(),
      workoutsGet(new Request("http://localhost/api/workouts")),
      mealsGet(),
      habitsGet(new Request("http://localhost/api/habits")),
    ])) {
      expect(res.status).toBe(503);
      expect(res.headers.get("Retry-After")).toBe("2");
    }

    // Unauthenticated requests return 401.
    db.nextError = null;
    db.sessionUserId = null;
    for (const res of await Promise.all([
      settingsGet(),
      workoutsGet(new Request("http://localhost/api/workouts")),
      mealsGet(),
      habitsGet(new Request("http://localhost/api/habits")),
    ])) {
      expect(res.status).toBe(401);
    }
  });
});
