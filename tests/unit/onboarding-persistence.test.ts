import { beforeEach, describe, expect, test, vi } from "vitest";
import personas from "../fixtures/personas.json";
import { discoverNearbyGroceryStores } from "../../src/lib/grocery-discovery";
import {
  DIET_STYLES,
  HARDWARE_OPTIONS,
  loadOnboardingProfile,
  normalizeOnboardingProfile,
  onboardingProfileStorageKey,
  personaToOnboardingProfile,
  saveOnboardingProfile,
  TARGET_ZONES,
  validateOnboardingProfileInput,
  type OnboardingProfile,
  type Persona,
} from "../../src/lib/onboarding-profile";

type FakeUserRow = {
  notification_method: string;
  cycle_start_date: string | null;
  onboarding_profile: OnboardingProfile | null;
  workout_days: number | null;
  fasting_window: string | null;
  target_zones: string[];
  hardware_sync: string[];
  grocery_budget: string | null;
  grocery_stores: string[];
  habit_baselines: Record<string, unknown>;
  profile_version: number;
  updated_at: string;
};

type FakeHabitBaselineRow = {
  user_id: string;
  habit_key: string;
  reminder_time: string | null;
  timezone: string;
  enabled: boolean;
};

const dbState = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000001" as string | null,
  settings: new Map<string, FakeUserRow>(),
  habitBaselines: new Map<string, FakeHabitBaselineRow>(),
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

    if (query.startsWith("SELECT notification_method")) {
      const userId = String(values[0]);
      const row = dbState.settings.get(userId);
      return row ? [row] : [];
    }

    if (query.startsWith("INSERT INTO user_habit_baselines")) {
      const [userId, meditationAlarm, timezone, enabledKeys, allKeys] = values as [
        string,
        string,
        string,
        string[],
        string[],
      ];
      for (const habitKey of allKeys) {
        dbState.habitBaselines.set(`${userId}:${habitKey}`, {
          user_id: userId,
          habit_key: habitKey,
          reminder_time: habitKey === "meditation" ? meditationAlarm : null,
          timezone,
          enabled: enabledKeys.includes(habitKey),
        });
      }
      return [];
    }

    if (query.startsWith("UPDATE user_settings")) {
      const [
        methodValue,
        dateValue,
        hasProfile1,
        profileJson,
        hasProfile2,
        workoutDays,
        hasProfile3,
        fastingWindow,
        hasProfile4,
        targetZones,
        hasProfile5,
        hardwareSync,
        hasProfile6,
        groceryBudget,
        hasProfile7,
        groceryStores,
        hasProfile8,
        habitBaselinesJson,
        hasProfile9,
        userId,
        expectedVersion,
      ] = values as [
        string | null,
        string | null,
        boolean,
        string | null,
        boolean,
        number | null,
        boolean,
        string | null,
        boolean,
        string[] | null,
        boolean,
        string[] | null,
        boolean,
        string | null,
        boolean,
        string[] | null,
        boolean,
        string | null,
        boolean,
        string,
        number,
      ];
      const existing = dbState.settings.get(userId);
      if (!existing || existing.profile_version !== expectedVersion) return [];
      const hasProfile = hasProfile1 && hasProfile2 && hasProfile3 && hasProfile4 && hasProfile5 && hasProfile6 && hasProfile7 && hasProfile8 && hasProfile9;
      const updated: FakeUserRow = {
        notification_method: methodValue ?? existing.notification_method,
        cycle_start_date: dateValue ?? existing.cycle_start_date,
        onboarding_profile: hasProfile && profileJson ? (JSON.parse(profileJson) as OnboardingProfile) : existing.onboarding_profile,
        workout_days: hasProfile ? workoutDays : existing.workout_days,
        fasting_window: hasProfile ? fastingWindow : existing.fasting_window,
        target_zones: hasProfile && targetZones ? targetZones : existing.target_zones,
        hardware_sync: hasProfile && hardwareSync ? hardwareSync : existing.hardware_sync,
        grocery_budget: hasProfile ? groceryBudget : existing.grocery_budget,
        grocery_stores: hasProfile && groceryStores ? groceryStores : existing.grocery_stores,
        habit_baselines: hasProfile && habitBaselinesJson ? (JSON.parse(habitBaselinesJson) as Record<string, unknown>) : existing.habit_baselines,
        profile_version: hasProfile ? existing.profile_version + 1 : existing.profile_version,
        updated_at: new Date().toISOString(),
      };
      dbState.settings.set(userId, updated);
      return [updated];
    }

    if (query.startsWith("INSERT INTO user_settings")) {
      const [
        userId,
        methodValue,
        dateValue,
        profileJson,
        workoutDays,
        fastingWindow,
        targetZones,
        hardwareSync,
        groceryBudget,
        groceryStores,
        habitBaselinesJson,
        hasProfileInsert,
      ] = values as [
        string,
        string | null,
        string | null,
        string | null,
        number | null,
        string | null,
        string[] | null,
        string[] | null,
        string | null,
        string[] | null,
        string | null,
        boolean,
      ];
      const expectedVersion = values[values.length - 1] as number | null;
      const existing = dbState.settings.get(userId);

      if (!existing) {
        const inserted: FakeUserRow = {
          notification_method: methodValue ?? "in-app",
          cycle_start_date: dateValue ?? null,
          onboarding_profile: profileJson ? (JSON.parse(profileJson) as OnboardingProfile) : null,
          workout_days: workoutDays,
          fasting_window: fastingWindow,
          target_zones: targetZones ?? [],
          hardware_sync: hardwareSync ?? [],
          grocery_budget: groceryBudget,
          grocery_stores: groceryStores ?? [],
          habit_baselines: habitBaselinesJson ? (JSON.parse(habitBaselinesJson) as Record<string, unknown>) : {},
          profile_version: hasProfileInsert ? 1 : 0,
          updated_at: new Date().toISOString(),
        };
        dbState.settings.set(userId, inserted);
        return [inserted];
      }

      if (expectedVersion !== null && existing.profile_version !== expectedVersion) {
        return [];
      }

      const updated: FakeUserRow = {
        notification_method: methodValue ?? existing.notification_method,
        cycle_start_date: dateValue ?? existing.cycle_start_date,
        onboarding_profile: hasProfileInsert && profileJson ? (JSON.parse(profileJson) as OnboardingProfile) : existing.onboarding_profile,
        workout_days: hasProfileInsert ? workoutDays : existing.workout_days,
        fasting_window: hasProfileInsert ? fastingWindow : existing.fasting_window,
        target_zones: hasProfileInsert && targetZones ? targetZones : existing.target_zones,
        hardware_sync: hasProfileInsert && hardwareSync ? hardwareSync : existing.hardware_sync,
        grocery_budget: hasProfileInsert ? groceryBudget : existing.grocery_budget,
        grocery_stores: hasProfileInsert && groceryStores ? groceryStores : existing.grocery_stores,
        habit_baselines: hasProfileInsert && habitBaselinesJson ? (JSON.parse(habitBaselinesJson) as Record<string, unknown>) : existing.habit_baselines,
        profile_version: hasProfileInsert ? existing.profile_version + 1 : existing.profile_version,
        updated_at: new Date().toISOString(),
      };
      dbState.settings.set(userId, updated);
      return [updated];
    }

    return [];
  },
}));

import { GET, PATCH } from "../../src/app/api/settings/route";

describe("onboarding profile schema and atomic settings persistence", () => {
  beforeEach(() => {
    dbState.sessionUserId = "00000000-0000-4000-8000-000000000001";
    dbState.settings.clear();
    dbState.habitBaselines.clear();
  });

  test("persists all 40 test personas losslessly with fitness goals, dietary windows, and habit baselines", async () => {
    for (const persona of personas as Persona[]) {
      dbState.sessionUserId = `00000000-0000-4000-8000-${persona.id.replace("persona_", "").padStart(12, "0")}`;
      const profile = personaToOnboardingProfile(persona);
      const validated = validateOnboardingProfileInput(profile);
      expect(validated.ok).toBe(true);

      const patchRes = await PATCH(
        new Request("http://localhost/api/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ onboardingProfile: profile, expectedVersion: 0 }),
        }),
      );
      expect(patchRes.status).toBe(200);
      const patched = await patchRes.json() as { onboardingProfile: OnboardingProfile; profileVersion: number };
      expect(patched.profileVersion).toBe(1);
      expect(patched.onboardingProfile.workoutDays).toBe(persona.workoutDays);
      expect(patched.onboardingProfile.fastingWindow).toBe(persona.fastingWindow);
      expect(patched.onboardingProfile.groceryBudget).toBe(persona.groceryBudget);
      expect(patched.onboardingProfile.groceryStores).toEqual(persona.groceryStores);
      expect(patched.onboardingProfile.habitBaselines.meditationAlarm).toBe(persona.meditationAlarm);
      expect(patched.onboardingProfile.habitBaselines.timezone).toBe(persona.timezone);
      expect(patched.onboardingProfile.habitBaselines.careerModule).toBe(persona.careerModule);

      const getRes = await GET();
      expect(getRes.status).toBe(200);
      const loaded = await getRes.json() as { onboardingProfile: OnboardingProfile; profileVersion: number };
      expect(loaded.profileVersion).toBe(1);
      expect(loaded.onboardingProfile).toEqual(profile);

      const meditationBaseline = dbState.habitBaselines.get(`${dbState.sessionUserId}:meditation`);
      expect(meditationBaseline?.reminder_time).toBe(persona.meditationAlarm);
      expect(meditationBaseline?.timezone).toBe(persona.timezone);
      expect(meditationBaseline?.enabled).toBe(true);
    }
  });

  test("enforces optimistic concurrency and returns 409 Conflict with current state on stale version", async () => {
    const [firstPersona, secondPersona] = personas as Persona[];
    const firstProfile = personaToOnboardingProfile(firstPersona);
    const secondProfile = personaToOnboardingProfile(secondPersona);

    const firstRes = await PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingProfile: firstProfile, expectedVersion: 0 }),
      }),
    );
    expect(firstRes.status).toBe(200);

    // Concurrent stale write still using expectedVersion 0 must conflict instead of silently clobbering.
    const staleRes = await PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingProfile: secondProfile, expectedVersion: 0 }),
      }),
    );
    expect(staleRes.status).toBe(409);
    const conflictBody = await staleRes.json() as { conflict: boolean; current: { profileVersion: number; onboardingProfile: OnboardingProfile } };
    expect(conflictBody.conflict).toBe(true);
    expect(conflictBody.current.profileVersion).toBe(1);
    expect(conflictBody.current.onboardingProfile).toEqual(firstProfile);

    // Re-trying with the latest version succeeds atomically.
    const retryRes = await PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingProfile: secondProfile, expectedVersion: 1 }),
      }),
    );
    expect(retryRes.status).toBe(200);
    const retried = await retryRes.json() as { profileVersion: number; onboardingProfile: OnboardingProfile };
    expect(retried.profileVersion).toBe(2);
    expect(retried.onboardingProfile).toEqual(secondProfile);
  });

  test("preserves notificationMethod and cycleStartDate during onboarding updates without version interference", async () => {
    const profile = personaToOnboardingProfile((personas as Persona[])[0]);

    const notifRes = await PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationMethod: "email", cycleStartDate: "2026-12-01" }),
      }),
    );
    expect(notifRes.status).toBe(200);
    const notifBody = await notifRes.json() as { profileVersion: number };
    expect(notifBody.profileVersion).toBe(0);

    const onboardingRes = await PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingProfile: profile, expectedVersion: 0 }),
      }),
    );
    expect(onboardingRes.status).toBe(200);

    const loaded = await (await GET()).json() as {
      notificationMethod: string;
      cycleStartDate: string;
      onboardingProfile: OnboardingProfile;
      profileVersion: number;
    };
    expect(loaded.notificationMethod).toBe("email");
    expect(loaded.cycleStartDate).toBe("2026-12-01");
    expect(loaded.onboardingProfile).toEqual(profile);
    expect(loaded.profileVersion).toBe(1);
  });

  test("rejects malformed onboarding payloads and invalid calendar dates", async () => {
    const badWorkout = await PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingProfile: { workoutDays: 9 } }),
      }),
    );
    expect(badWorkout.status).toBe(400);

    const badAlarm = await PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingProfile: { habitBaselines: { meditationAlarm: "25:99" } } }),
      }),
    );
    expect(badAlarm.status).toBe(400);

    const badTimezone = await PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingProfile: { habitBaselines: { timezone: "Mars/Olympus_Mons" } } }),
      }),
    );
    expect(badTimezone.status).toBe(400);

    const badDate = await PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleStartDate: "2026-02-31" }),
      }),
    );
    expect(badDate.status).toBe(400);
  });

  test("scopes local storage per user and tolerates storage write failures", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };
    const p1 = personaToOnboardingProfile((personas as Persona[])[0]);
    const p2 = personaToOnboardingProfile((personas as Persona[])[1]);

    saveOnboardingProfile(p1, storage, "user-a");
    saveOnboardingProfile(p2, storage, "user-b");

    expect(onboardingProfileStorageKey("user-a")).not.toBe(onboardingProfileStorageKey("user-b"));
    expect(loadOnboardingProfile(storage, "user-a")).toEqual(p1);
    expect(loadOnboardingProfile(storage, "user-b")).toEqual(p2);

    const throwingStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(() => saveOnboardingProfile(p1, throwingStorage, "user-a")).not.toThrow();
  });

  test("normalizes legacy flat onboarding fields, deduplicates aliases/stores, and enforces auth and boundary limits", async () => {
    // Legacy flat fields (meditationAlarm, careerModule, timezone) & alias normalization.
    const legacy = normalizeOnboardingProfile({
      workoutDays: 99,
      targetZones: ["Legs / Thighs (Quads & Hamstrings)", "thighs", "Lats", "delts", "biceps", "UnknownZone"],
      hardware: ["aura", "Oura Ring", "garmin", "GARMIN CONNECT", "unknown-device"],
      fastingWindow: "InvalidWindow",
      groceryBudget: "  premium " as unknown as OnboardingProfile["groceryBudget"],
      groceryStores: Array.from({ length: 20 }, (_, idx) => (idx < 2 ? "trader joe's" : `Store ${idx}`)),
      meditationAlarm: "06:45",
      careerModule: true,
      timezone: "America/Denver",
    });
    expect(legacy.workoutDays).toBe(3);
    expect(legacy.fastingWindow).toBe("Standard");
    expect(legacy.groceryBudget).toBe("Premium");
    expect(legacy.targetZones).toEqual(["Thighs", "Back", "Shoulders", "Upper arms"]);
    expect(legacy.hardware).toEqual(["Oura Ring", "Garmin Connect"]);
    expect(legacy.groceryStores[0]).toBe("Trader Joe's");
    expect(legacy.groceryStores).toHaveLength(16);
    expect(legacy.habitBaselines.meditationAlarm).toBe("06:45");
    expect(legacy.habitBaselines.careerModule).toBe(true);
    expect(legacy.habitBaselines.timezone).toBe("America/Denver");

    // Corrupted JSON in localStorage falls back cleanly to defaults.
    const corruptStorage = { getItem: () => "{not-json", setItem: () => undefined };
    expect(loadOnboardingProfile(corruptStorage, "user-x").workoutDays).toBe(3);

    // Validation boundaries reject invalid types, fractional days, and oversized lists.
    expect(validateOnboardingProfileInput(null).ok).toBe(false);
    expect(validateOnboardingProfileInput({ workoutDays: 3.5 }).ok).toBe(false);
    expect(validateOnboardingProfileInput({ groceryStores: Array.from({ length: 17 }, (_, i) => `S${i}`) }).ok).toBe(false);
    expect(validateOnboardingProfileInput({ habitBaselines: [] }).ok).toBe(false);
    expect(validateOnboardingProfileInput({ careerModule: "yes" }).ok).toBe(false);

    // Empty PATCH returns 400; unauthenticated GET/PATCH returns 401.
    const emptyPatch = await PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(emptyPatch.status).toBe(400);

    dbState.sessionUserId = null;
    expect((await GET()).status).toBe(401);
    expect(
      (
        await PATCH(
          new Request("http://localhost/api/settings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ notificationMethod: "push" }),
          }),
        )
      ).status,
    ).toBe(401);
  });

  test("validates diet style switching, weekly active days, specific weekdays, and location-based grocery discovery", async () => {
    expect(TARGET_ZONES).toHaveLength(12);
    expect(HARDWARE_OPTIONS.length).toBeGreaterThanOrEqual(11);
    expect(DIET_STYLES).toContain("Intermittent Fasting");
    expect(DIET_STYLES).toContain("Mediterranean");

    const discoveredSF = discoverNearbyGroceryStores("94107");
    expect(discoveredSF.regionLabel).toBe("West Coast");
    expect(discoveredSF.stores.map((s) => s.name)).toContain("Trader Joe's");
    expect(discoveredSF.stores.map((s) => s.name)).toContain("Sprouts");

    const discoveredATL = discoverNearbyGroceryStores("Atlanta");
    expect(discoveredATL.regionLabel).toBe("Southeast");
    expect(discoveredATL.stores.map((s) => s.name)).toContain("Publix");

    const customPayload = {
      workoutDays: 5,
      targetZones: ["Chest", "Shoulders", "Glutes", "Core"],
      hardware: ["Garmin Connect", "Oura Ring"],
      fastingWindow: "Standard",
      dietPlan: {
        style: "Mediterranean",
        activeDaysPerWeek: 4,
        activeDays: ["Mon", "Tue", "Thu", "Sat"],
      },
      location: "Atlanta",
      groceryBudget: "Moderate",
      groceryStores: discoveredATL.stores.map((s) => s.name),
    };

    const res = await PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingProfile: customPayload, expectedVersion: 0 }),
      }),
    );
    expect(res.status).toBe(200);
    const saved = await res.json() as { onboardingProfile: OnboardingProfile };
    expect(saved.onboardingProfile.dietPlan).toEqual({
      style: "Mediterranean",
      activeDaysPerWeek: 4,
      activeDays: ["Mon", "Tue", "Thu", "Sat"],
    });
    expect(saved.onboardingProfile.location).toBe("Atlanta");
    expect(saved.onboardingProfile.groceryStores).toContain("Publix");

    // Reject invalid diet style and invalid active days.
    expect(validateOnboardingProfileInput({ dietPlan: { style: "Lunar" } }).ok).toBe(false);
    expect(validateOnboardingProfileInput({ dietPlan: { activeDaysPerWeek: 9 } }).ok).toBe(false);
    expect(validateOnboardingProfileInput({ dietPlan: { activeDays: ["Funday"] } }).ok).toBe(false);
  });
});
