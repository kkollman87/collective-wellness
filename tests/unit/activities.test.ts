import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  ACTIVITY_CATEGORIES,
  computeDailyWearableActivityMetrics,
  estimateActivityMetrics,
  validateActivityLogInput,
  type LoggedActivity,
} from "../../src/lib/activities";
import type { UserWorkoutAnalytics } from "../../src/lib/exercise-guides";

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
  sessionUserId: "00000000-0000-4000-8000-000000000099" as string | null,
  onboardingProfile: {
    workoutDays: 3,
    hardware: ["Garmin", "Oura Ring"],
  } as Record<string, unknown> | null,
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

    if (query.startsWith("DELETE FROM workout_logs")) {
      const [userId, dayKey] = values as [string, string];
      for (const [key, row] of dbState.logs.entries()) {
        if (row.user_id === userId && row.day_key === dayKey) {
          dbState.logs.delete(key);
        }
      }
      return [];
    }

    return [];
  },
}));

import { DELETE, GET, POST } from "../../src/app/api/workouts/route";

describe("Activity & Workouts hub categories, metrics, and /api/workouts integration", () => {
  beforeEach(() => {
    dbState.sessionUserId = "00000000-0000-4000-8000-000000000099";
    dbState.onboardingProfile = { workoutDays: 3, hardware: ["Garmin", "Oura Ring"] };
    dbState.logs.clear();
  });

  test("exposes all 12 requested generic exercise categories", () => {
    const labels = ACTIVITY_CATEGORIES.map((c) => c.label);
    expect(labels).toEqual([
      "Walking",
      "Running",
      "Cycling",
      "Strength Training",
      "Swimming",
      "Rollerblading",
      "Skiing",
      "Snowboarding",
      "Surfing",
      "Skateboarding",
      "Flow Arts",
      "Ecstatic Dancing",
    ]);
  });

  test("estimates steps and active calories accurately across distance and non-distance activities", () => {
    const run = estimateActivityMetrics({ category: "running", durationMinutes: 30, distance: 3.1, distanceUnit: "mi" });
    expect(run.steps).toBeGreaterThan(4500);
    expect(run.activeCalories).toBeGreaterThan(250);

    const swim = estimateActivityMetrics({ category: "swimming", durationMinutes: 30, distance: 1.0, distanceUnit: "km" });
    expect(swim.steps).toBe(0);
    expect(swim.activeCalories).toBeGreaterThan(200);

    const ecstatic = estimateActivityMetrics({ category: "ecstatic-dancing", durationMinutes: 45, distance: null });
    expect(ecstatic.steps).toBeGreaterThan(3500);
    expect(ecstatic.activeCalories).toBeGreaterThan(280);

    const flowArts = estimateActivityMetrics({ category: "flow-arts", durationMinutes: 30, distance: null });
    expect(flowArts.steps).toBeGreaterThan(1000);
    expect(flowArts.activeCalories).toBeGreaterThan(120);
  });

  test("validates activity log payloads cleanly", () => {
    expect(validateActivityLogInput({ category: "invalid", durationMinutes: 20 })).toMatchObject({ ok: false });
    expect(validateActivityLogInput({ category: "walking", durationMinutes: 0 })).toMatchObject({ ok: false });
    expect(validateActivityLogInput({ category: "cycling", durationMinutes: 40, distance: -2 })).toMatchObject({ ok: false });

    const valid = validateActivityLogInput({
      category: "skateboarding",
      durationMinutes: 45,
      distance: 4.2,
      distanceUnit: "mi",
      localDate: "2026-12-09",
      wearableSource: "Garmin",
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.data.label).toBe("Skateboarding");
      expect(valid.data.distance).toBe(4.2);
      expect(valid.data.wearableSource).toBe("Garmin");
    }
  });

  test("aggregates daily wearable activity metrics from today's activities and completed workout sessions", () => {
    const activities: LoggedActivity[] = [
      {
        id: "act-1",
        category: "running",
        label: "Running",
        localDate: "2026-12-09",
        durationMinutes: 30,
        distance: 3,
        distanceUnit: "mi",
        steps: 4650,
        activeCalories: 315,
        wearableSource: "Garmin",
        loggedAtIso: "2026-12-09T14:00:00.000Z",
      },
      {
        id: "act-old",
        category: "walking",
        label: "Walking",
        localDate: "2026-12-08",
        durationMinutes: 60,
        distance: 3,
        distanceUnit: "mi",
        steps: 6000,
        activeCalories: 240,
        wearableSource: "Garmin",
        loggedAtIso: "2026-12-08T14:00:00.000Z",
      },
    ];
    const analytics: UserWorkoutAnalytics = {
      totalSessionsCompleted: 1,
      totalVolumeLb: 5400,
      totalSetsCompleted: 12,
      totalRepsCompleted: 110,
      totalCardioMinutes: 15,
      lastCompletedDate: "2026-12-09",
      sessions: [
        {
          id: "sess-1",
          dayKey: "day-1",
          title: "Upper Push",
          localDate: "2026-12-09",
          week: 1,
          completedAtIso: "2026-12-09T12:00:00.000Z",
          completedStrengthVolumeLb: 5400,
          completedSets: 12,
          completedReps: 110,
          completedCardioMinutes: 15,
          cardioLoadScore: 30,
        },
      ],
    };

    const metrics = computeDailyWearableActivityMetrics({
      activities,
      workoutAnalytics: analytics,
      todayDateKey: "2026-12-09",
      connectedWearables: ["Garmin", "Oura Ring"],
    });

    expect(metrics.primaryWearable).toBe("Garmin");
    expect(metrics.connectedWearables).toEqual(["Garmin", "Oura Ring"]);
    expect(metrics.activityCount).toBe(2);
    expect(metrics.steps).toBeGreaterThan(4650);
    expect(metrics.activeMinutes).toBeGreaterThan(30);
    expect(metrics.activeCalories).toBeGreaterThan(315);
  });

  test("POST, GET, and DELETE /api/workouts persist activity logs without breaking workout split days", async () => {
    const postReq = new Request("http://localhost/api/workouts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "activity",
        id: "act-flow-1",
        category: "flow-arts",
        durationMinutes: 35,
        localDate: "2026-12-09",
        wearableSource: "Garmin",
        notes: "Poi & hoop flow in the park",
      }),
    });
    const postRes = await POST(postReq);
    expect(postRes.status).toBe(200);
    const postJson = await postRes.json() as { activity: LoggedActivity; log: { completed: boolean } };
    expect(postJson.log.completed).toBe(true);
    expect(postJson.activity.category).toBe("flow-arts");
    expect(postJson.activity.wearableSource).toBe("Garmin");
    expect(postJson.activity.durationMinutes).toBe(35);

    const getRes = await GET(new Request("http://localhost/api/workouts?frequency=3&week=1&localDate=2026-12-09"));
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json() as {
      days: unknown[];
      activities: LoggedActivity[];
      todayMetrics: { activeMinutes: number; primaryWearable: string };
    };
    expect(getJson.days).toHaveLength(3);
    expect(getJson.activities).toHaveLength(1);
    expect(getJson.activities[0]?.id).toBe("act-flow-1");
    expect(getJson.todayMetrics.activeMinutes).toBe(35);
    expect(getJson.todayMetrics.primaryWearable).toBe("Garmin Connect");

    const delRes = await DELETE(new Request("http://localhost/api/workouts?activityId=act-flow-1", { method: "DELETE" }));
    expect(delRes.status).toBe(200);

    const getAfterDel = await GET(new Request("http://localhost/api/workouts?frequency=3&week=1&localDate=2026-12-09"));
    const afterJson = await getAfterDel.json() as { activities: LoggedActivity[] };
    expect(afterJson.activities).toHaveLength(0);
  });
});
