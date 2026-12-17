import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  normalizeOnboardingProfile,
  validateOnboardingProfileInput,
  type OnboardingProfile,
} from "../../src/lib/onboarding-profile";
import { buildWorkoutProgram, type WorkoutDayPlan } from "../../src/lib/workouts";

const dbState = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000044" as string | null,
  onboardingProfile: null as Record<string, unknown> | null,
  profileVersion: 0,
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

    if (query.startsWith("INSERT INTO user_settings")) {
      const [, profileJson] = values as [string, string];
      dbState.onboardingProfile = JSON.parse(profileJson) as Record<string, unknown>;
      dbState.profileVersion += 1;
      return [];
    }

    if (query.startsWith("SELECT id, day_key")) {
      return [];
    }

    return [];
  },
}));

import { GET, POST } from "../../src/app/api/workouts/route";

describe("two-way Fitness Goals sync between onboarding, /api/workouts, and workout generator", () => {
  beforeEach(() => {
    dbState.sessionUserId = "00000000-0000-4000-8000-000000000044";
    dbState.onboardingProfile = null;
    dbState.profileVersion = 0;
  });

  test("normalizes and validates primaryModality, routinePreset, and equipment in OnboardingProfile", () => {
    const valid = validateOnboardingProfileInput({
      workoutDays: 4,
      targetZones: ["Back", "Glutes", "Core"],
      fitnessGoals: {
        primaryModality: "Calisthenics & Bodyweight",
        routinePreset: "Upper / Lower",
        equipment: ["Bodyweight Only", "Resistance Bands"],
      },
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.profile.fitnessGoals.primaryModality).toBe("Calisthenics & Bodyweight");
      expect(valid.profile.fitnessGoals.routinePreset).toBe("Upper / Lower");
      expect(valid.profile.fitnessGoals.equipment).toEqual(["Bodyweight Only", "Resistance Bands"]);
    }

    const invalidModality = validateOnboardingProfileInput({
      fitnessGoals: { primaryModality: "Unknown Sport" as never },
    });
    expect(invalidModality.ok).toBe(false);
  });

  test("buildWorkoutProgram adapts exercises and day titles to modality, equipment, and routine preset", () => {
    const bwProgram = buildWorkoutProgram({
      frequency: 3,
      targetMuscles: ["Chest", "Core", "Full-body mobility"],
      primaryModality: "Calisthenics & Bodyweight",
      equipment: ["Bodyweight Only"],
      routinePreset: "Push / Pull / Legs",
    });
    expect(bwProgram.days).toHaveLength(3);
    expect(bwProgram.days[0].title).toContain("Push");
    // Bodyweight-only mode replaces dumbbell/bench exercises with bodyweight/cardio options
    const allStrengthCategories = bwProgram.days
      .flatMap((day) => day.exercises)
      .filter((ex) => ex.category !== "cardio")
      .map((ex) => ex.category);
    expect(allStrengthCategories.every((cat) => cat === "bodyweight")).toBe(true);

    const enduranceProgram = buildWorkoutProgram({
      frequency: 4,
      targetMuscles: ["Thighs", "Core"],
      primaryModality: "Endurance & Cardio",
      equipment: ["Cardio Machine / Track", "Dumbbells"],
      routinePreset: "Athletic Conditioning",
    });
    expect(enduranceProgram.days).toHaveLength(4);
    expect(enduranceProgram.days.every((day) => day.exercises.some((ex) => ex.category === "cardio"))).toBe(true);
  });

  test("POST /api/workouts kind=fitness_preferences persists two-way to user_settings and GET /api/workouts hydrates it", async () => {
    dbState.onboardingProfile = normalizeOnboardingProfile({
      workoutDays: 3,
      targetZones: ["Chest", "Back"],
      location: "Denver, CO",
    });

    const postRes = await POST(
      new Request("http://localhost/api/workouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "fitness_preferences",
          workoutDays: 5,
          targetZones: ["Shoulders", "Back", "Glutes", "Core"],
          fitnessGoals: {
            primaryModality: "Hybrid Strength & Conditioning",
            routinePreset: "Push / Pull / Legs",
            equipment: ["Dumbbells", "Kettlebells", "Cardio Machine / Track"],
          },
          week: 2,
          experience: "Intermediate",
        }),
      }),
    );

    expect(postRes.status).toBe(200);
    const postJson = await postRes.json() as {
      ok: boolean;
      onboardingProfile: OnboardingProfile;
      frequency: number;
      days: WorkoutDayPlan[];
    };
    expect(postJson.ok).toBe(true);
    expect(postJson.frequency).toBe(5);
    expect(postJson.days).toHaveLength(5);
    expect(postJson.days[0].title).toContain("Push");
    // Preserves non-fitness onboarding fields (like location) during two-way update
    expect(postJson.onboardingProfile.location).toBe("Denver, CO");
    expect(dbState.profileVersion).toBe(1);

    // Subsequent GET /api/workouts returns the persisted modality, routine, and 5-day split
    const getRes = await GET(new Request("http://localhost/api/workouts?week=2"));
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json() as {
      frequency: number;
      fitnessGoals: OnboardingProfile["fitnessGoals"];
      targetZones: string[];
      days: WorkoutDayPlan[];
    };
    expect(getJson.frequency).toBe(5);
    expect(getJson.fitnessGoals.primaryModality).toBe("Hybrid Strength & Conditioning");
    expect(getJson.fitnessGoals.routinePreset).toBe("Push / Pull / Legs");
    expect(getJson.targetZones).toEqual(["Shoulders", "Back", "Glutes", "Core"]);
    expect(getJson.days).toHaveLength(5);
  });
});
