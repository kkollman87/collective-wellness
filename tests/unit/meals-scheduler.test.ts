import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  buildDailyMealPlan,
  buildMultiDayMealPlan,
  calculateWindowDurations,
  computeFastingTimerStatus,
  computeLocalWindowPhase,
  DIETARY_EXCLUSIONS,
  FASTING_TIME_BLOCK_PRESETS,
  formatClockTime12h,
  loadMealPlanConfig,
  MEAL_CATALOG,
  normalizeFastingTimer,
  pauseFastingTimer,
  resumeFastingTimer,
  startFastingTimer,
  stopFastingTimer,
  validateMealPlanConfigInput,
  type MealPlanConfig,
} from "../../src/lib/meals";
import {
  computeLoggedNutritionTotals,
  loadLocalNutritionLog,
  saveLocalNutritionLog,
} from "../../src/lib/nutrition-log";
import { loadExtraGroceryItems, saveExtraGroceryItems } from "../../src/lib/grocery";

type StoredMealRow = {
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

const dbState = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000020" as string | null,
  onboardingProfile: null as Record<string, unknown> | null,
  plans: new Map<string, StoredMealRow>(),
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

    if (query.startsWith("SELECT fasting_window")) {
      const userId = String(values[0]);
      const row = dbState.plans.get(userId);
      return row ? [row] : [];
    }

    if (query.startsWith("SELECT onboarding_profile FROM user_settings")) {
      return dbState.onboardingProfile ? [{ onboarding_profile: dbState.onboardingProfile }] : [];
    }

    if (query.startsWith("UPDATE user_meal_plans")) {
      const [
        fastingWindow,
        eatingStartTime,
        eatingEndTime,
        calories,
        proteinG,
        carbsG,
        fatG,
        exclusions,
        stores,
        timerJson,
        userId,
        expectedVersion,
      ] = values as [string, string, string, number, number, number, number, string[], string[], string, string, number];
      const existing = dbState.plans.get(userId);
      if (!existing || existing.plan_version !== expectedVersion) return [];
      const updated: StoredMealRow = {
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
      dbState.plans.set(userId, updated);
      return [updated];
    }

    if (query.startsWith("INSERT INTO user_meal_plans")) {
      const [
        userId,
        fastingWindow,
        eatingStartTime,
        eatingEndTime,
        calories,
        proteinG,
        carbsG,
        fatG,
        exclusions,
        stores,
        timerJson,
      ] = values as [string, string, string, string, number, number, number, number, string[], string[], string];
      const expectedVersion = values[values.length - 1] as number | null;
      const existing = dbState.plans.get(userId);

      if (existing && expectedVersion !== null && existing.plan_version !== expectedVersion) {
        return [];
      }

      const nextRow: StoredMealRow = {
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
      dbState.plans.set(userId, nextRow);
      return [nextRow];
    }

    return [];
  },
}));

import { GET, PATCH } from "../../src/app/api/meals/route";

describe("meal planning engine, dietary exclusions, and fasting timer sync", () => {
  beforeEach(() => {
    dbState.sessionUserId = "00000000-0000-4000-8000-000000000020";
    dbState.onboardingProfile = null;
    dbState.plans.clear();
  });

  test("enforces every dietary exclusion strictly and scales meals toward calorie/macro targets", () => {
    const recipeById = new Map(MEAL_CATALOG.map((item) => [item.id, item]));

    for (const exclusion of DIETARY_EXCLUSIONS) {
      const plan = buildDailyMealPlan({
        fastingWindow: "16:8",
        macroTargets: { calories: 2200, proteinG: 150, carbsG: 230, fatG: 70 },
        dietaryExclusions: [exclusion],
        groceryStores: ["Trader Joe's"],
      });
      expect(plan.schedule.length).toBeGreaterThan(0);
      for (const meal of plan.schedule) {
        const recipe = recipeById.get(meal.recipeId);
        expect(recipe?.exclusionsViolated).not.toContain(exclusion);
      }
    }

    // All 8 exclusions simultaneously must still yield a full compliant schedule.
    const allExcludedPlan = buildDailyMealPlan({
      fastingWindow: "16:8",
      macroTargets: { calories: 2400, proteinG: 150, carbsG: 260, fatG: 75 },
      dietaryExclusions: [...DIETARY_EXCLUSIONS],
      groceryStores: ["Whole Foods"],
    });
    expect(allExcludedPlan.schedule).toHaveLength(3);
    expect(allExcludedPlan.totals.calories).toBeGreaterThanOrEqual(2000);
    for (const meal of allExcludedPlan.schedule) {
      expect(recipeById.get(meal.recipeId)?.exclusionsViolated).toEqual([]);
    }

    // Custom window crossing midnight computes accurate eating/fasting durations.
    expect(calculateWindowDurations("Custom", "20:00", "02:00")).toEqual({ fastingHours: 18, eatingHours: 6 });
  });

  test("preserves exact fasting timer elapsed and remaining time across reloads and pause/resume cycles", () => {
    const t0 = Date.parse("2026-12-05T20:00:00.000Z");
    const started = startFastingTimer(16, t0);
    // Simulate reload 4 hours later.
    const after4h = computeFastingTimerStatus(started, t0 + 4 * 3_600_000);
    expect(after4h.status).toBe("fasting");
    expect(after4h.formattedElapsed).toBe("04:00:00");
    expect(after4h.formattedRemaining).toBe("12:00:00");
    expect(after4h.progressPercent).toBe(25);

    // Pause at 4h, reload 2h later -> remaining stays frozen at 12:00:00.
    const paused = pauseFastingTimer(started, t0 + 4 * 3_600_000);
    const whilePaused = computeFastingTimerStatus(paused, t0 + 6 * 3_600_000);
    expect(whilePaused.status).toBe("paused");
    expect(whilePaused.formattedRemaining).toBe("12:00:00");

    // Resume at t0 + 6h, check 2h after resuming -> 10:00:00 remaining.
    const resumed = resumeFastingTimer(paused, t0 + 6 * 3_600_000);
    const afterResume = computeFastingTimerStatus(resumed, t0 + 8 * 3_600_000);
    expect(afterResume.status).toBe("fasting");
    expect(afterResume.formattedElapsed).toBe("06:00:00");
    expect(afterResume.formattedRemaining).toBe("10:00:00");

    // Stop resets cleanly to eating state.
    const stopped = stopFastingTimer(16, t0 + 8 * 3_600_000);
    expect(computeFastingTimerStatus(stopped, t0 + 9 * 3_600_000).status).toBe("eating");
  });

  test("persists meal targets, exclusions, and fasting timer via /api/meals with optimistic concurrency", async () => {
    dbState.onboardingProfile = { fastingWindow: "18:6", groceryStores: ["Costco"] };
    const bootRes = await GET();
    expect(bootRes.status).toBe(200);
    const boot = await bootRes.json() as { config: MealPlanConfig; planVersion: number };
    expect(boot.config.fastingWindow).toBe("18:6");
    expect(boot.config.groceryStores).toEqual(["Costco"]);
    expect(boot.planVersion).toBe(0);

    const timer = startFastingTimer(18, Date.parse("2026-12-05T19:00:00.000Z"));
    const saveRes = await PATCH(
      new Request("http://localhost/api/meals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedVersion: 0,
          config: {
            fastingWindow: "18:6",
            eatingStartTime: "13:00",
            eatingEndTime: "19:00",
            macroTargets: { calories: 2350, proteinG: 165, carbsG: 240, fatG: 75 },
            dietaryExclusions: ["dairy-free", "nut-free"],
            groceryStores: ["Costco", "Trader Joe's"],
            fastingTimer: timer,
          },
        }),
      }),
    );
    expect(saveRes.status).toBe(200);
    const saved = await saveRes.json() as { config: MealPlanConfig; planVersion: number };
    expect(saved.planVersion).toBe(1);
    expect(saved.config.macroTargets.calories).toBe(2350);
    expect(saved.config.dietaryExclusions).toEqual(["dairy-free", "nut-free"]);
    expect(saved.config.fastingTimer.startedAtIso).toBe(timer.startedAtIso);

    // Stale expectedVersion 0 must return 409 Conflict instead of overwriting.
    const staleRes = await PATCH(
      new Request("http://localhost/api/meals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedVersion: 0,
          config: { macroTargets: { calories: 1800 } },
        }),
      }),
    );
    expect(staleRes.status).toBe(409);

    // Reload via GET returns exact persisted timer, targets, and exclusions.
    const reloaded = await (await GET()).json() as { config: MealPlanConfig; planVersion: number };
    expect(reloaded.planVersion).toBe(1);
    expect(reloaded.config.fastingTimer.status).toBe("fasting");
    expect(reloaded.config.fastingTimer.startedAtIso).toBe(timer.startedAtIso);
    expect(reloaded.config.dietaryExclusions).toEqual(["dairy-free", "nut-free"]);
  });

  test("handles OMAD, Custom clamping, completed/skewed/corrupt timers, validation boundaries, and multi-day bounds", () => {
    // OMAD produces 1 meal; Custom equal start/end clamps cleanly to 23h eat / 1h fast.
    const omad = buildDailyMealPlan({ fastingWindow: "OMAD", macroTargets: { calories: 2000, proteinG: 140, carbsG: 200, fatG: 65 } });
    expect(omad.schedule).toHaveLength(1);
    expect(omad.fastingHours).toBe(23);

    expect(calculateWindowDurations("Custom", "12:00", "12:00")).toEqual({ fastingHours: 1, eatingHours: 23 });
    expect(calculateWindowDurations("Custom", "18:00", "18:30")).toEqual({ fastingHours: 23, eatingHours: 1 });

    // Completed fast (nowMs past targetEndAtIso) reports 00:00:00 remaining, 100%, isComplete: true.
    const t0 = Date.parse("2026-12-05T20:00:00.000Z");
    const started = startFastingTimer(16, t0);
    const done = computeFastingTimerStatus(started, t0 + 18 * 3_600_000);
    expect(done.isComplete).toBe(true);
    expect(done.remainingMs).toBe(0);
    expect(done.formattedRemaining).toBe("00:00:00");
    expect(done.progressPercent).toBe(100);

    // Clock skew (nowMs earlier than startedAtIso) clamps elapsed to 0 instead of negative.
    const skewed = computeFastingTimerStatus(started, t0 - 60_000);
    expect(skewed.elapsedMs).toBe(0);
    expect(skewed.progressPercent).toBe(0);

    // Corrupted timestamps never produce NaN.
    const corruptTimer = computeFastingTimerStatus(
      {
        status: "fasting",
        startedAtIso: "not-a-date",
        targetEndAtIso: "also-bad",
        targetDurationHours: 16,
        pausedRemainingMs: null,
        updatedAtIso: "not-a-date",
      },
      t0,
    );
    expect(corruptTimer.status).toBe("eating");
    expect(Number.isNaN(corruptTimer.remainingMs)).toBe(false);

    // Inverted targetEndAtIso <= startedAtIso is healed by normalizeFastingTimer.
    const healed = normalizeFastingTimer({
      status: "fasting",
      startedAtIso: "2026-12-05T20:00:00.000Z",
      targetEndAtIso: "2026-12-05T18:00:00.000Z",
      targetDurationHours: 16,
    });
    expect(Date.parse(healed.targetEndAtIso!)).toBeGreaterThan(Date.parse(healed.startedAtIso!));

    // Pause on eating and resume on fasting are clean no-ops.
    const stopped = stopFastingTimer(16, t0);
    expect(pauseFastingTimer(stopped, t0)).toBe(stopped);
    expect(resumeFastingTimer(started, t0)).toBe(started);

    // Input validator rejects out-of-range macros, invalid times, unknown exclusions, and bad timer timestamps.
    expect(validateMealPlanConfigInput({ macroTargets: { calories: 900 } }).ok).toBe(false);
    expect(validateMealPlanConfigInput({ macroTargets: { proteinG: 500 } }).ok).toBe(false);
    expect(validateMealPlanConfigInput({ eatingStartTime: "24:00" }).ok).toBe(false);
    expect(validateMealPlanConfigInput({ dietaryExclusions: ["keto-only"] }).ok).toBe(false);
    expect(validateMealPlanConfigInput({ fastingTimer: { status: "running" } }).ok).toBe(false);
    expect(validateMealPlanConfigInput({ fastingTimer: { startedAtIso: "bad-iso" } }).ok).toBe(false);

    // buildMultiDayMealPlan clamps daysCount to [1..7], and loadMealPlanConfig tolerates corrupt JSON.
    expect(buildMultiDayMealPlan({}, 0).days).toHaveLength(1);
    expect(buildMultiDayMealPlan({}, 99).days).toHaveLength(7);
    expect(buildMultiDayMealPlan({}, Number.NaN).days).toHaveLength(3);
    expect(loadMealPlanConfig({ getItem: () => "{corrupt", setItem: () => undefined }, "u1")).toBeNull();
  });

  test("computes clear 12-hour fasting time blocks, custom start/stop windows, nutrition logs, and persistent grocery extras", () => {
    expect(formatClockTime12h("00:00")).toBe("12:00 AM");
    expect(formatClockTime12h("12:00")).toBe("12:00 PM");
    expect(formatClockTime12h("14:00")).toBe("2:00 PM");
    expect(formatClockTime12h("22:00")).toBe("10:00 PM");
    expect(formatClockTime12h("16:00")).toBe("4:00 PM");
    expect(formatClockTime12h("20:00")).toBe("8:00 PM");

    const presetLabels = FASTING_TIME_BLOCK_PRESETS.map((p) => p.label);
    expect(presetLabels).toContain("12:00 PM to 12:00 AM");
    expect(presetLabels).toContain("2:00 PM to 10:00 PM");
    expect(presetLabels).toContain("4:00 PM to 8:00 PM");

    // Inside 2:00 PM - 10:00 PM eating window at 5:00 PM local time.
    const afternoon = new Date(2026, 11, 9, 17, 0, 0);
    const phaseAfternoon = computeLocalWindowPhase("14:00", "22:00", afternoon);
    expect(phaseAfternoon.inEatingWindow).toBe(true);
    expect(phaseAfternoon.eatingRangeLabel).toBe("2:00 PM to 10:00 PM");
    expect(phaseAfternoon.fastingRangeLabel).toBe("10:00 PM to 2:00 PM");
    expect(phaseAfternoon.minutesUntilTransition).toBe(300);

    // Midnight-spanning 12:00 PM - 12:00 AM block at 11:00 PM is still inside eating window (60 min left).
    const lateNight = new Date(2026, 11, 9, 23, 0, 0);
    const phaseMidnight = computeLocalWindowPhase("12:00", "00:00", lateNight);
    expect(phaseMidnight.inEatingWindow).toBe(true);
    expect(phaseMidnight.eatingRangeLabel).toBe("12:00 PM to 12:00 AM");
    expect(phaseMidnight.minutesUntilTransition).toBe(60);

    // Custom start/stop (10:30 AM to 6:30 PM) at 8:00 AM is in fasting window (150 min until open).
    const morning = new Date(2026, 11, 9, 8, 0, 0);
    const phaseCustom = computeLocalWindowPhase("10:30", "18:30", morning);
    expect(phaseCustom.inEatingWindow).toBe(false);
    expect(phaseCustom.eatingRangeLabel).toBe("10:30 AM to 6:30 PM");
    expect(phaseCustom.fastingRangeLabel).toBe("6:30 PM to 10:30 AM");
    expect(phaseCustom.minutesUntilTransition).toBe(150);

    // Nutrition log & grocery extra items persist cleanly in storage.
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
    };
    const savedLog = saveLocalNutritionLog(
      {
        waterOz: 24,
        lastHydrationAt: "14:15",
        meals: [
          {
            id: "m1",
            name: "High-Protein Snack",
            slot: "Snack",
            calories: 250,
            proteinG: 25,
            carbsG: 20,
            fatG: 8,
            loggedAt: "14:30",
          },
        ],
      },
      storage,
      "2026-12-09",
      "user-1",
    );
    const reloadedLog = loadLocalNutritionLog(storage, "2026-12-09", "user-1");
    expect(reloadedLog.waterOz).toBe(savedLog.waterOz);
    const totals = computeLoggedNutritionTotals(reloadedLog);
    expect(totals).toMatchObject({ calories: 250, proteinG: 25, waterOz: 24, waterGlasses: 3, mealCount: 1 });

    saveExtraGroceryItems(["2 lemons", "1 avocado"], storage, "user-1");
    expect(loadExtraGroceryItems(storage, "user-1")).toEqual(["2 lemons", "1 avocado"]);
  });
});
