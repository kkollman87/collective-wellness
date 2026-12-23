import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CustomHabitItem, OnboardingProfile } from "../../src/lib/onboarding-profile";

type SettingsRow = {
  user_id: string;
  notification_method: string;
  cycle_start_date: string | null;
  time_format: string;
  onboarding_profile: OnboardingProfile | null;
  profile_version: number;
  updated_at: string;
};

type BaselineRow = {
  user_id: string;
  habit_key: string;
  enabled: boolean;
};

type CustomHabitRow = {
  user_id: string;
  habit_key: string;
  label: string;
};

type HabitLogRow = {
  user_id: string;
  habit_key: string;
  local_date: string;
  completed: boolean;
  updated_at: string;
};

const neon = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000777" as string | null,
  settings: new Map<string, SettingsRow>(),
  baselines: new Map<string, BaselineRow>(),
  customHabits: new Map<string, CustomHabitRow>(),
  habitLogs: new Map<string, HabitLogRow>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "cw_session" && neon.sessionUserId ? { value: "valid-habits-int-token" } : undefined,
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

      // ---- user_settings queries ----
      if (q.startsWith("SELECT onboarding_profile FROM user_settings")) {
        const row = neon.settings.get(String(values[0]));
        return row ? [{ onboarding_profile: row.onboarding_profile }] : [];
      }

      if (q.includes("FROM user_settings") && q.startsWith("SELECT")) {
        const row = neon.settings.get(String(values[0]));
        return row ? [row] : [];
      }

      if (q.startsWith("UPDATE user_settings SET onboarding_profile")) {
        const jsonArg = String(values[0]);
        const userId = String(values[1]);
        const existing = neon.settings.get(userId);
        const parsed = JSON.parse(jsonArg) as OnboardingProfile;
        neon.settings.set(userId, {
          user_id: userId,
          notification_method: existing?.notification_method ?? "in-app",
          cycle_start_date: existing?.cycle_start_date ?? null,
          time_format: existing?.time_format ?? "12h",
          onboarding_profile: parsed,
          profile_version: (existing?.profile_version ?? 0) + 1,
          updated_at: "2026-12-23T04:15:00.000Z",
        });
        return [];
      }

      if (q.startsWith("INSERT INTO user_settings")) {
        const userId = String(values[0]);
        const existing = neon.settings.get(userId);
        const profileJson = values.find((v) => typeof v === "string" && v.trim().startsWith("{")) as string | undefined;
        const parsed = profileJson ? (JSON.parse(profileJson) as OnboardingProfile) : existing?.onboarding_profile ?? null;
        const saved: SettingsRow = {
          user_id: userId,
          notification_method: existing?.notification_method ?? "in-app",
          cycle_start_date: existing?.cycle_start_date ?? null,
          time_format: existing?.time_format ?? "12h",
          onboarding_profile: parsed,
          profile_version: (existing?.profile_version ?? 0) + 1,
          updated_at: "2026-12-23T04:15:00.000Z",
        };
        neon.settings.set(userId, saved);
        return [saved];
      }

      // ---- user_habit_baselines queries ----
      if (q.startsWith("INSERT INTO user_habit_baselines")) {
        const userId = String(values[0]);
        const enabledKeys = (values[3] as string[]) ?? [];
        const allKeys = (values[4] as string[]) ?? [];
        for (const k of allKeys) {
          neon.baselines.set(`${userId}:${k}`, {
            user_id: userId,
            habit_key: k,
            enabled: enabledKeys.includes(k),
          });
        }
        return [];
      }

      // ---- user_custom_habits queries ----
      if (q.startsWith("SELECT habit_key, label FROM user_custom_habits")) {
        const userId = String(values[0]);
        return Array.from(neon.customHabits.values())
          .filter((r) => r.user_id === userId)
          .map((r) => ({ habit_key: r.habit_key, label: r.label }));
      }

      if (q.startsWith("INSERT INTO user_custom_habits") && q.includes("FROM UNNEST")) {
        const userId = String(values[0]);
        const keys = (values[1] as string[]) ?? [];
        const labels = (values[2] as string[]) ?? [];
        for (let i = 0; i < keys.length; i++) {
          neon.customHabits.set(`${userId}:${keys[i]}`, {
            user_id: userId,
            habit_key: keys[i],
            label: labels[i],
          });
        }
        return [];
      }

      if (q.startsWith("INSERT INTO user_custom_habits")) {
        const [userId, habitKey, label] = values as [string, string, string];
        neon.customHabits.set(`${userId}:${habitKey}`, { user_id: userId, habit_key: habitKey, label });
        return [];
      }

      if (q.startsWith("DELETE FROM user_custom_habits") && q.includes("NOT (habit_key = ANY")) {
        const userId = String(values[0]);
        const keepKeys = new Set((values[1] as string[]) ?? []);
        for (const [k, row] of neon.customHabits.entries()) {
          if (row.user_id === userId && !keepKeys.has(row.habit_key)) {
            neon.customHabits.delete(k);
          }
        }
        return [];
      }

      if (q.startsWith("DELETE FROM user_custom_habits") && q.includes("AND habit_key =")) {
        const [userId, habitKey] = values as [string, string];
        neon.customHabits.delete(`${userId}:${habitKey}`);
        return [];
      }

      if (q.startsWith("DELETE FROM user_custom_habits WHERE user_id =")) {
        const userId = String(values[0]);
        for (const [k, row] of neon.customHabits.entries()) {
          if (row.user_id === userId) neon.customHabits.delete(k);
        }
        return [];
      }

      // ---- habit_logs queries ----
      if (q.startsWith("SELECT completed FROM habit_logs")) {
        const [userId, habitKey, localDate] = values as [string, string, string];
        const existing = neon.habitLogs.get(`${userId}:${habitKey}:${localDate}`);
        return existing ? [{ completed: existing.completed }] : [];
      }

      if (q.startsWith("SELECT habit_key, local_date::text")) {
        const userId = String(values[0]);
        return Array.from(neon.habitLogs.values())
          .filter((r) => r.user_id === userId)
          .map((r) => ({
            habit_key: r.habit_key,
            local_date: r.local_date,
            completed: r.completed,
            updated_at: r.updated_at,
          }));
      }

      if (q.startsWith("INSERT INTO habit_logs")) {
        const [userId, habitKey, localDate, completed] = values as [string, string, string, boolean];
        const row: HabitLogRow = {
          user_id: userId,
          habit_key: habitKey,
          local_date: localDate,
          completed: Boolean(completed),
          updated_at: "2026-12-23T04:15:00.000Z",
        };
        neon.habitLogs.set(`${userId}:${habitKey}:${localDate}`, row);
        return [row];
      }

      if (q.startsWith("DELETE FROM habit_logs")) {
        const [userId, habitKey] = values as [string, string];
        for (const [k, row] of neon.habitLogs.entries()) {
          if (row.user_id === userId && row.habit_key === habitKey) {
            neon.habitLogs.delete(k);
          }
        }
        return [];
      }

      return [];
    },
  };
});

import {
  DELETE as deleteHabit,
  GET as getHabits,
  PATCH as patchHabit,
  POST as postHabit,
} from "../../src/app/api/habits/route";
import { GET as getSettings, PATCH as patchSettings } from "../../src/app/api/settings/route";

describe("Cross-Route Custom Habits Integration (/api/habits <-> /api/settings Neon Postgres Sync)", () => {
  const userId = "00000000-0000-4000-8000-000000000777";

  beforeEach(() => {
    neon.sessionUserId = userId;
    neon.settings.clear();
    neon.baselines.clear();
    neon.customHabits.clear();
    neon.habitLogs.clear();
  });

  it("creates, checks in, renames, and deletes custom habits in /api/habits while synchronizing with /api/settings and leaving zero orphaned records", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-22T18:00:00.000Z"));

      // 1. Seed user's onboarding questionnaire baselines via PATCH /api/settings
      const seedRes = await patchSettings(
        new Request("http://localhost/api/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            onboardingProfile: {
              workoutDays: 4,
              habitBaselines: {
                dailyHabits: ["meditation", "hydration", "sleep", "movement", "fasting"],
                meditationAlarm: "07:30",
                timezone: "UTC",
              },
              customHabits: [],
            },
          }),
        }),
      );
      expect(seedRes.status).toBe(200);
      expect(neon.baselines.size).toBe(5);

      // 2. Create custom habit inside /api/habits -> persists in user_custom_habits & mirrors into user_settings.onboarding_profile
      const createRes = await postHabit(
        new Request("http://localhost/api/habits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "create_habit", label: "Post-Run Mobility" }),
        }),
      );
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()) as { habit: CustomHabitItem; customHabits: CustomHabitItem[] };
      expect(created.habit).toEqual({ key: "custom-post-run-mobility", label: "Post-Run Mobility" });

      // Confirm /api/settings (Onboarding Questionnaire) immediately sees the newly created custom habit
      const settingsAfterCreate = (await (await getSettings()).json()) as { onboardingProfile: OnboardingProfile };
      expect(settingsAfterCreate.onboardingProfile.customHabits).toEqual([created.habit]);
      expect(settingsAfterCreate.onboardingProfile.habitBaselines.dailyHabits).toEqual([
        "meditation",
        "hydration",
        "sleep",
        "movement",
        "fasting",
      ]);

      // 3. Log check-ins for both built-in ("meditation") and custom ("custom-post-run-mobility") habits
      await postHabit(
        new Request("http://localhost/api/habits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ habitKey: "meditation", localDate: "2026-12-22", completed: true, timezone: "UTC" }),
        }),
      );
      await postHabit(
        new Request("http://localhost/api/habits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            habitKey: created.habit.key,
            localDate: "2026-12-21",
            completed: true,
            timezone: "UTC",
          }),
        }),
      );
      await postHabit(
        new Request("http://localhost/api/habits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            habitKey: created.habit.key,
            localDate: "2026-12-22",
            completed: true,
            timezone: "UTC",
          }),
        }),
      );
      expect(neon.habitLogs.size).toBe(3);

      // 4. Rename custom habit via PATCH /api/habits -> syncs updated label to /api/settings & retains 2-day streak
      const renameRes = await patchHabit(
        new Request("http://localhost/api/habits", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "rename_habit",
            habitKey: created.habit.key,
            label: "Evening Mobility Flow",
          }),
        }),
      );
      expect(renameRes.status).toBe(200);
      const settingsAfterRename = (await (await getSettings()).json()) as { onboardingProfile: OnboardingProfile };
      expect(settingsAfterRename.onboardingProfile.customHabits).toEqual([
        { key: created.habit.key, label: "Evening Mobility Flow" },
      ]);

      // 5. Delete custom habit via DELETE /api/habits -> zero orphaned records in user_custom_habits, habit_logs, or onboarding_profile
      const deleteRes = await deleteHabit(
        new Request(`http://localhost/api/habits?habitKey=${encodeURIComponent(created.habit.key)}`, {
          method: "DELETE",
        }),
      );
      expect(deleteRes.status).toBe(200);

      // user_custom_habits must be empty; custom habit_logs must be purged while built-in meditation log & baselines remain intact!
      expect(neon.customHabits.size).toBe(0);
      expect(Array.from(neon.habitLogs.values()).map((r) => r.habit_key)).toEqual(["meditation"]);

      const settingsAfterDelete = (await (await getSettings()).json()) as { onboardingProfile: OnboardingProfile };
      expect(settingsAfterDelete.onboardingProfile.customHabits).toEqual([]);
      expect(settingsAfterDelete.onboardingProfile.habitBaselines.dailyHabits).toEqual([
        "meditation",
        "hydration",
        "sleep",
        "movement",
        "fasting",
      ]);

      const habitsAfterDelete = (await (await getHabits(new Request("http://localhost/api/habits?timezone=UTC"))).json()) as {
        customHabits: CustomHabitItem[];
        customStreaks: unknown[];
        logs: Array<{ habitKey: string }>;
      };
      expect(habitsAfterDelete.customHabits).toEqual([]);
      expect(habitsAfterDelete.customStreaks).toEqual([]);
      expect(habitsAfterDelete.logs.map((l) => l.habitKey)).toEqual(["meditation"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reconciles user_custom_habits cleanly when Onboarding saves additions and removals via PATCH /api/settings (no zombie resurrection)", async () => {
    // 1. Add custom habit in Onboarding via PATCH /api/settings
    const addFromOnboarding = await patchSettings(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          onboardingProfile: {
            customHabits: [
              { key: "custom-morning-sunlight", label: "Morning Sunlight" },
              { key: "custom-cold-plunge", label: "Cold Plunge" },
            ],
          },
        }),
      }),
    );
    expect(addFromOnboarding.status).toBe(200);
    expect(neon.customHabits.size).toBe(2);

    // Verify GET /api/habits reflects both habits immediately
    const habitsBefore = (await (await getHabits(new Request("http://localhost/api/habits?timezone=UTC"))).json()) as {
      customHabits: CustomHabitItem[];
    };
    expect(habitsBefore.customHabits).toHaveLength(2);

    // 2. Remove "Cold Plunge" from Onboarding and save via PATCH /api/settings
    const removeFromOnboarding = await patchSettings(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          onboardingProfile: {
            customHabits: [{ key: "custom-morning-sunlight", label: "Morning Sunlight" }],
          },
        }),
      }),
    );
    expect(removeFromOnboarding.status).toBe(200);

    // user_custom_habits must have pruned "custom-cold-plunge" so GET /api/habits does NOT resurrect it
    expect(Array.from(neon.customHabits.values()).map((r) => r.habit_key)).toEqual(["custom-morning-sunlight"]);
    const habitsAfter = (await (await getHabits(new Request("http://localhost/api/habits?timezone=UTC"))).json()) as {
      customHabits: CustomHabitItem[];
    };
    expect(habitsAfter.customHabits).toEqual([{ key: "custom-morning-sunlight", label: "Morning Sunlight" }]);

    // 3. Multi-user isolation: another user sees empty custom habits
    neon.sessionUserId = "00000000-0000-4000-8000-000000000888";
    const otherUserHabits = (await (await getHabits(new Request("http://localhost/api/habits?timezone=UTC"))).json()) as {
      customHabits: CustomHabitItem[];
    };
    expect(otherUserHabits.customHabits).toEqual([]);
  });

  it("blocks deleting built-in baseline habits (400) and enforces 401 when unauthenticated across both routes", async () => {
    const deleteBuiltIn = await deleteHabit(
      new Request("http://localhost/api/habits?habitKey=meditation", { method: "DELETE" }),
    );
    expect(deleteBuiltIn.status).toBe(400);

    neon.sessionUserId = null;
    expect((await getHabits(new Request("http://localhost/api/habits"))).status).toBe(401);
    expect((await getSettings()).status).toBe(401);
    expect(
      (
        await postHabit(
          new Request("http://localhost/api/habits", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "create_habit", label: "Unauth Habit" }),
          }),
        )
      ).status,
    ).toBe(401);
  });
});
