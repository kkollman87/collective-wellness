import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CustomHabitItem, OnboardingProfile } from "../../src/lib/onboarding-profile";

const neon = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000912" as string | null,
  customHabits: new Map<string, { user_id: string; habit_key: string; label: string }>(),
  habitLogs: new Map<string, { user_id: string; habit_key: string; local_date: string; completed: boolean }>(),
  onboardingProfile: null as OnboardingProfile | null,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "cw_session" && neon.sessionUserId ? { value: "valid-consolidation-token" } : undefined,
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && neon.sessionUserId ? { sub: neon.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/db")>();
  return {
    ...actual,
    sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?").replace(/\s+/g, " ").trim();
      if (q.startsWith("CREATE TABLE") || q.startsWith("ALTER TABLE") || q.startsWith("CREATE UNIQUE INDEX")) {
        return [];
      }
      if (q.startsWith("SELECT onboarding_profile FROM user_settings")) {
        return neon.onboardingProfile ? [{ onboarding_profile: neon.onboardingProfile }] : [];
      }
      if (q.startsWith("UPDATE user_settings SET onboarding_profile") || q.startsWith("INSERT INTO user_settings")) {
        const jsonArg = values.find((v) => typeof v === "string" && v.startsWith("{")) as string | undefined;
        if (jsonArg) neon.onboardingProfile = JSON.parse(jsonArg) as OnboardingProfile;
        return [];
      }
      if (q.startsWith("SELECT completed FROM habit_logs")) {
        const [userId, habitKey, localDate] = values as [string, string, string];
        const existing = neon.habitLogs.get(`${userId}:${habitKey}:${localDate}`);
        return existing ? [{ completed: existing.completed }] : [];
      }
      if (q.startsWith("INSERT INTO habit_logs")) {
        const [userId, habitKey, localDate, completed] = values as [string, string, string, boolean];
        const row = { user_id: userId, habit_key: habitKey, local_date: localDate, completed: Boolean(completed) };
        neon.habitLogs.set(`${userId}:${habitKey}:${localDate}`, row);
        return [{ ...row, updated_at: "2026-12-22T20:00:00.000Z" }];
      }
      if (q.startsWith("SELECT habit_key, local_date::text")) {
        const userId = String(values[0]);
        return Array.from(neon.habitLogs.values())
          .filter((r) => r.user_id === userId)
          .map((r) => ({ ...r, updated_at: "2026-12-22T20:00:00.000Z" }));
      }
      if (q.startsWith("SELECT habit_key, label FROM user_custom_habits")) {
        const userId = String(values[0]);
        return Array.from(neon.customHabits.values())
          .filter((r) => r.user_id === userId)
          .map((r) => ({ habit_key: r.habit_key, label: r.label }));
      }
      if (q.startsWith("INSERT INTO user_custom_habits")) {
        const [userId, habitKey, label] = values as [string, string, string];
        neon.customHabits.set(`${userId}:${habitKey}`, { user_id: userId, habit_key: habitKey, label });
        return [];
      }
      if (q.startsWith("DELETE FROM user_custom_habits")) {
        const [userId, habitKey] = values as [string, string];
        neon.customHabits.delete(`${userId}:${habitKey}`);
        return [];
      }
      if (q.startsWith("DELETE FROM habit_logs")) {
        const [userId, habitKey] = values as [string, string];
        for (const [k, row] of neon.habitLogs.entries()) {
          if (row.user_id === userId && row.habit_key === habitKey) neon.habitLogs.delete(k);
        }
        return [];
      }
      return [];
    },
  };
});

import { GET as getHabits, POST as postHabit } from "../../src/app/api/habits/route";

describe("Meditation & Breathing Consolidation Integration — Strict Mindfulness Ownership & Habits Neon Persistence", () => {
  beforeEach(() => {
    neon.sessionUserId = "00000000-0000-4000-8000-000000000912";
    neon.customHabits.clear();
    neon.habitLogs.clear();
    neon.onboardingProfile = null;
  });

  it("ensures HabitTracker and TodayHub contain zero duplicate meditation players, YouTube links, or guided breathing triggers while Mindfulness owns them", () => {
    const root = path.resolve(__dirname, "../..");
    const habitTrackerSrc = fs.readFileSync(path.join(root, "src/components/habits/habit-tracker.tsx"), "utf8");
    const todayHubSrc = fs.readFileSync(path.join(root, "src/components/dashboard/today-hub.tsx"), "utf8");
    const mindfulnessSrc = fs.readFileSync(path.join(root, "src/app/ui/mindfulness-recovery.tsx"), "utf8");

    // HabitTracker must not duplicate meditation players, YouTube links, or breathing triggers
    expect(habitTrackerSrc).not.toContain("BreathingExerciseModal");
    expect(habitTrackerSrc).not.toContain("habit-meditation-iframe");
    expect(habitTrackerSrc).not.toContain("habits-breathing-trigger");
    expect(habitTrackerSrc).not.toContain("habits-curated-meditation-link");
    expect(habitTrackerSrc).not.toContain("meditationEmbedUrl");
    expect(habitTrackerSrc).not.toContain("meditationWatchUrl");
    expect(habitTrackerSrc).not.toContain("dailyMeditations");

    // TodayHub must not duplicate guided breathing trigger/modal or meditation video players
    expect(todayHubSrc).not.toContain("BreathingExerciseModal");
    expect(todayHubSrc).not.toContain("today-breathing-trigger");
    expect(todayHubSrc).not.toContain("meditationEmbedUrl");
    expect(todayHubSrc).not.toContain("meditationWatchUrl");

    // Mindfulness strictly consolidates all meditation players, fallback links, and guided breathing controls
    expect(mindfulnessSrc).toContain("BreathingExercise");
    expect(mindfulnessSrc).toContain("BreathingExerciseModal");
    expect(mindfulnessSrc).toContain("mindfulness-breathing-section");
    expect(mindfulnessSrc).toContain("mindfulness-breathing-trigger");
    expect(mindfulnessSrc).toContain("meditation-video-iframe");
    expect(mindfulnessSrc).toContain("meditation-fallback-link");
    expect(mindfulnessSrc).toContain("meditationEmbedUrl");
    expect(mindfulnessSrc).toContain("meditationWatchUrl");
  });

  it("preserves custom habit creation, multi-day streak logging, and Neon Postgres persistence in /api/habits", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-22T15:00:00.000Z"));

      // 1. Create a custom habit
      const createRes = await postHabit(
        new Request("http://localhost/api/habits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "create_habit", label: "Evening Stretch" }),
        }),
      );
      expect(createRes.status).toBe(201);
      const { habit } = (await createRes.json()) as { habit: CustomHabitItem };
      expect(habit).toEqual({ key: "custom-evening-stretch", label: "Evening Stretch" });

      // 2. Log 3-day streak for custom habit + today's check-in for Daily meditation baseline
      for (const localDate of ["2026-12-20", "2026-12-21", "2026-12-22"]) {
        const res = await postHabit(
          new Request("http://localhost/api/habits", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ habitKey: habit.key, localDate, completed: true, timezone: "UTC" }),
          }),
        );
        expect(res.status).toBe(200);
      }

      const medRes = await postHabit(
        new Request("http://localhost/api/habits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ habitKey: "meditation", localDate: "2026-12-22", completed: true, timezone: "UTC" }),
        }),
      );
      expect(medRes.status).toBe(200);

      // 3. Hydrate via GET /api/habits and verify Neon persistence of custom streak, baseline streak, and onboarding mirror
      const getRes = await getHabits(new Request("http://localhost/api/habits?timezone=UTC"));
      expect(getRes.status).toBe(200);
      const payload = (await getRes.json()) as {
        customHabits: CustomHabitItem[];
        customStreaks: Array<{ habitKey: string; currentStreak: number; longestStreak: number }>;
        streaks: Array<{ habitKey: string; currentStreak: number; completedToday: boolean }>;
      };

      expect(payload.customHabits).toEqual([habit]);
      expect(payload.customStreaks[0]).toMatchObject({
        habitKey: habit.key,
        currentStreak: 3,
        longestStreak: 3,
      });
      expect(payload.streaks.find((s) => s.habitKey === "meditation")).toMatchObject({
        currentStreak: 1,
        completedToday: true,
      });
      expect(neon.onboardingProfile?.customHabits).toEqual([habit]);
    } finally {
      vi.useRealTimers();
    }
  });
});
