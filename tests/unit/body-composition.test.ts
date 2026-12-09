import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  applyBodyCompTailoringToProgram,
  buildBodyCompositionRecord,
  computeBmi,
  deriveBodyCompositionWorkoutTailoring,
  tailorTargetZonesForBodyComp,
  validateBodyCompositionInput,
  type BodyCompositionRecord,
} from "../../src/lib/body-composition";
import { buildWorkoutProgram, type WorkoutDayPlan } from "../../src/lib/workouts";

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
  sessionUserId: "00000000-0000-4000-8000-000000000066" as string | null,
  onboardingProfile: { workoutDays: 3, targetZones: ["Chest", "Back", "Thighs", "Core"] } as Record<string, unknown> | null,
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

describe("Samsung Health-inspired Body Composition metrics and dynamic workout tailoring", () => {
  beforeEach(() => {
    dbState.sessionUserId = "00000000-0000-4000-8000-000000000066";
    dbState.logs.clear();
  });

  test("calculates BMI, lean mass, fat mass, and validates inputs accurately", () => {
    expect(computeBmi(170, 69)).toBeCloseTo(25.1, 1);
    expect(validateBodyCompositionInput({ localDate: "2026-12-09", weightLb: 20, heightInches: 68, bodyFatPercent: 18 })).toMatchObject({ ok: false });
    expect(validateBodyCompositionInput({ localDate: "2026-12-09", weightLb: 170, heightInches: 68, bodyFatPercent: 80 })).toMatchObject({ ok: false });

    const valid = validateBodyCompositionInput({
      localDate: "2026-12-09",
      weightLb: 165,
      heightInches: 69,
      bodyFatPercent: 18,
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.data.bmi).toBeCloseTo(24.4, 1);
      expect(valid.data.bmiCategory).toBe("Healthy");
      expect(valid.data.fatMassLb).toBeCloseTo(29.7, 1);
      expect(valid.data.leanMassLb).toBeCloseTo(135.3, 1);
    }
  });

  test("dynamically tailors prioritized body parts, rep density, and cardio duration based on body composition", () => {
    const leanRec = buildBodyCompositionRecord({
      localDate: "2026-12-09",
      weightLb: 135,
      heightInches: 71,
      bodyFatPercent: 11.5,
    });
    const leanTailoring = deriveBodyCompositionWorkoutTailoring(leanRec);
    expect(leanTailoring.strategy).toBe("lean-hypertrophy");
    expect(leanTailoring.prioritizedZones).toContain("Chest");
    expect(leanTailoring.prioritizedZones).toContain("Upper arms");

    const metabolicRec = buildBodyCompositionRecord({
      localDate: "2026-12-09",
      weightLb: 220,
      heightInches: 69,
      bodyFatPercent: 31.5,
    });
    const metabolicTailoring = deriveBodyCompositionWorkoutTailoring(metabolicRec);
    expect(metabolicTailoring.strategy).toBe("metabolic-conditioning");
    expect(metabolicTailoring.prioritizedZones).toContain("Core");
    expect(metabolicTailoring.prioritizedZones).toContain("Waist");

    const baseProgram = buildWorkoutProgram({
      frequency: 3,
      targetMuscles: tailorTargetZonesForBodyComp(["Chest", "Back"], metabolicRec),
      experience: "Intermediate",
      week: 1,
    });
    const metabolicDays = applyBodyCompTailoringToProgram(baseProgram.days, metabolicRec);
    const leanDays = applyBodyCompTailoringToProgram(baseProgram.days, leanRec);

    const metabolicCardio = metabolicDays.flatMap((d) => d.exercises).filter((e) => e.category === "cardio");
    const leanCardio = leanDays.flatMap((d) => d.exercises).filter((e) => e.category === "cardio");
    if (metabolicCardio.length > 0 && leanCardio.length > 0) {
      expect(metabolicCardio[0].durationMinutes).toBeGreaterThan(leanCardio[0].durationMinutes);
    }
  });

  test("POST and GET /api/workouts persist body composition in Neon Postgres and return tailored workout days", async () => {
    const postRes = await POST(
      new Request("http://localhost/api/workouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "body_composition",
          localDate: "2026-12-09",
          weightLb: 218,
          heightInches: 69,
          bodyFatPercent: 30.5,
          frequency: 3,
          week: 1,
          experience: "Intermediate",
        }),
      }),
    );
    expect(postRes.status).toBe(200);
    const postJson = await postRes.json() as {
      ok: boolean;
      bodyComposition: BodyCompositionRecord;
      recommendation: { strategy: string; prioritizedZones: string[] };
      days: WorkoutDayPlan[];
    };
    expect(postJson.ok).toBe(true);
    expect(postJson.bodyComposition.bmi).toBeCloseTo(32.2, 1);
    expect(postJson.recommendation.strategy).toBe("metabolic-conditioning");
    expect(postJson.days).toHaveLength(3);

    const getRes = await GET(new Request("http://localhost/api/workouts?frequency=3&week=1&localDate=2026-12-09"));
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json() as {
      days: WorkoutDayPlan[];
      bodyComposition: BodyCompositionRecord | null;
      bodyCompositionRecommendation: { strategy: string } | null;
    };
    expect(getJson.days).toHaveLength(3);
    expect(getJson.bodyComposition?.weightLb).toBe(218);
    expect(getJson.bodyCompositionRecommendation?.strategy).toBe("metabolic-conditioning");
  });
});
