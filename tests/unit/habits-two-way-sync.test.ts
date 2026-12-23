import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CustomHabitItem, OnboardingProfile } from "../../src/lib/onboarding-profile";

const db = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000612" as string | null,
  customHabits: new Map<string, { user_id: string; habit_key: string; label: string }>(),
  habitLogs: new Map<string, { user_id: string; habit_key: string; local_date: string; completed: boolean }>(),
  onboardingProfile: null as OnboardingProfile | null,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "cw_session" && db.sessionUserId ? { value: "valid-habits-token" } : undefined,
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
      const q = strings.join("?").replace(/\s+/g, " ").trim();
      if (q.startsWith("CREATE TABLE") || q.startsWith("ALTER TABLE") || q.startsWith("CREATE UNIQUE INDEX")) {
        return [];
      }

      if (q.startsWith("SELECT onboarding_profile FROM user_settings")) {
        return db.onboardingProfile ? [{ onboarding_profile: db.onboardingProfile }] : [];
      }

      if (q.startsWith("UPDATE user_settings SET onboarding_profile") || q.startsWith("INSERT INTO user_settings")) {
        const jsonArg = values.find((v) => typeof v === "string" && v.startsWith("{")) as string | undefined;
        if (jsonArg) db.onboardingProfile = JSON.parse(jsonArg) as OnboardingProfile;
        return [];
      }

      if (q.startsWith("SELECT completed FROM habit_logs")) {
        const [userId, habitKey, localDate] = values as [string, string, string];
        const existing = db.habitLogs.get(`${userId}:${habitKey}:${localDate}`);
        return existing ? [{ completed: existing.completed }] : [];
      }

      if (q.startsWith("INSERT INTO habit_logs")) {
        const [userId, habitKey, localDate, completed] = values as [string, string, string, boolean];
        const key = `${userId}:${habitKey}:${localDate}`;
        const row = { user_id: userId, habit_key: habitKey, local_date: localDate, completed: Boolean(completed) };
        db.habitLogs.set(key, row);
        return [{ ...row, updated_at: "2026-12-22T20:00:00.000Z" }];
      }

      if (q.startsWith("SELECT habit_key, local_date::text")) {
        const userId = String(values[0]);
        return Array.from(db.habitLogs.values())
          .filter((r) => r.user_id === userId)
          .map((r) => ({ ...r, updated_at: "2026-12-22T20:00:00.000Z" }));
      }

      if (q.startsWith("SELECT habit_key, label FROM user_custom_habits")) {
        const userId = String(values[0]);
        return Array.from(db.customHabits.values())
          .filter((r) => r.user_id === userId)
          .map((r) => ({ habit_key: r.habit_key, label: r.label }));
      }

      if (q.startsWith("INSERT INTO user_custom_habits")) {
        const [userId, habitKey, label] = values as [string, string, string];
        db.customHabits.set(`${userId}:${habitKey}`, { user_id: userId, habit_key: habitKey, label });
        return [];
      }

      if (q.startsWith("DELETE FROM user_custom_habits")) {
        const [userId, habitKey] = values as [string, string];
        db.customHabits.delete(`${userId}:${habitKey}`);
        return [];
      }

      if (q.startsWith("DELETE FROM habit_logs")) {
        const [userId, habitKey] = values as [string, string];
        for (const [k, row] of db.habitLogs.entries()) {
          if (row.user_id === userId && row.habit_key === habitKey) {
            db.habitLogs.delete(k);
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

describe("/api/habits two-way dynamic custom habit CRUD & Neon persistence", () => {
  beforeEach(() => {
    db.sessionUserId = "00000000-0000-4000-8000-000000000612";
    db.customHabits.clear();
    db.habitLogs.clear();
    db.onboardingProfile = null;
  });

  it("creates, deduplicates, lists, and removes custom habits in Neon Postgres while mirroring user_settings.onboarding_profile", async () => {
    // 1. Create habit via POST /api/habits
    const createRes = await postHabit(
      new Request("http://localhost/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_habit", label: "Evening Foam Roll" }),
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      ok: boolean;
      habit: CustomHabitItem;
      customHabits: CustomHabitItem[];
    };
    expect(created.ok).toBe(true);
    expect(created.habit.label).toBe("Evening Foam Roll");
    expect(created.customHabits).toHaveLength(1);
    expect(db.onboardingProfile?.customHabits).toEqual([created.habit]);

    // 2. Duplicate creation is idempotent (no duplicate row)
    const dupRes = await postHabit(
      new Request("http://localhost/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_habit", label: "Evening Foam Roll" }),
      }),
    );
    expect(dupRes.status).toBe(200);
    const dupJson = (await dupRes.json()) as { deduplicated: boolean; customHabits: CustomHabitItem[] };
    expect(dupJson.deduplicated).toBe(true);
    expect(dupJson.customHabits).toHaveLength(1);

    // 3. GET /api/habits returns persisted customHabits alongside logs/streaks
    const getRes = await getHabits(new Request("http://localhost/api/habits?timezone=UTC"));
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as { customHabits: CustomHabitItem[] };
    expect(getJson.customHabits).toEqual([created.habit]);

    // 4. DELETE /api/habits removes habit from user_custom_habits, habit_logs, and mirrors removal to onboarding_profile
    db.habitLogs.set(`00000000-0000-4000-8000-000000000612:${created.habit.key}:2026-12-22`, {
      user_id: "00000000-0000-4000-8000-000000000612",
      habit_key: created.habit.key,
      local_date: "2026-12-22",
      completed: true,
    });

    const delRes = await deleteHabit(
      new Request(`http://localhost/api/habits?habitKey=${encodeURIComponent(created.habit.key)}`, {
        method: "DELETE",
      }),
    );
    expect(delRes.status).toBe(200);
    const delJson = (await delRes.json()) as { ok: boolean; removedKey: string; customHabits: CustomHabitItem[] };
    expect(delJson.ok).toBe(true);
    expect(delJson.removedKey).toBe(created.habit.key);
    expect(delJson.customHabits).toEqual([]);
    expect(db.customHabits.size).toBe(0);
    expect(db.habitLogs.size).toBe(0);
    expect(db.onboardingProfile?.customHabits).toEqual([]);
  });

  it("enforces 400 validation and 401 auth on custom habit creation and deletion", async () => {
    const emptyLabel = await postHabit(
      new Request("http://localhost/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_habit", label: "   " }),
      }),
    );
    expect(emptyLabel.status).toBe(400);

    const missingKey = await deleteHabit(new Request("http://localhost/api/habits", { method: "DELETE" }));
    expect(missingKey.status).toBe(400);

    const builtInDelete = await deleteHabit(
      new Request("http://localhost/api/habits?habitKey=meditation", { method: "DELETE" }),
    );
    expect(builtInDelete.status).toBe(400);

    const invalidCheckIn = await postHabit(
      new Request("http://localhost/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ habitKey: "bogus-habit", localDate: "2026-12-22", completed: true, timezone: "UTC" }),
      }),
    );
    expect(invalidCheckIn.status).toBe(400);

    db.sessionUserId = null;
    const unauthDel = await deleteHabit(
      new Request("http://localhost/api/habits?habitKey=custom-stretch", { method: "DELETE" }),
    );
    expect(unauthDel.status).toBe(401);
  });

  it("persists custom habit check-ins to habit_logs, computes customStreaks & monthly counts, and cleans up logs on delete", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-22T16:00:00.000Z"));

      // 1. Create custom habit
      const createRes = await postHabit(
        new Request("http://localhost/api/habits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "create_habit", label: "Evening Mobility" }),
        }),
      );
      expect(createRes.status).toBe(201);
      const { habit } = (await createRes.json()) as { habit: CustomHabitItem };
      expect(habit.key).toBe("custom-evening-mobility");

      // 2. Check in yesterday and today via POST /api/habits
      const yestRes = await postHabit(
        new Request("http://localhost/api/habits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            habitKey: habit.key,
            localDate: "2026-12-21",
            completed: true,
            timezone: "UTC",
          }),
        }),
      );
      expect(yestRes.status).toBe(200);

      const todayRes = await postHabit(
        new Request("http://localhost/api/habits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            habitKey: habit.key,
            localDate: "2026-12-22",
            completed: true,
            timezone: "UTC",
          }),
        }),
      );
      expect(todayRes.status).toBe(200);
      const todayJson = (await todayRes.json()) as {
        customStreaks: Array<{ habitKey: string; currentStreak: number; longestStreak: number; completedToday: boolean }>;
        customMonthlyItems: Array<{ habitKey: string; completedDaysInMonth: number }>;
      };
      expect(todayJson.customStreaks).toHaveLength(1);
      expect(todayJson.customStreaks[0]).toMatchObject({
        habitKey: habit.key,
        currentStreak: 2,
        longestStreak: 2,
        completedToday: true,
      });
      expect(todayJson.customMonthlyItems[0]).toMatchObject({
        habitKey: habit.key,
        completedDaysInMonth: 2,
      });

      // 3. Rename custom habit via PATCH /api/habits -> preserves existing streak logs & mirrors to onboarding_profile
      const renameRes = await patchHabit(
        new Request("http://localhost/api/habits", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "rename_habit",
            habitKey: habit.key,
            label: "Evening Mobility Flow",
          }),
        }),
      );
      expect(renameRes.status).toBe(200);
      const renameJson = (await renameRes.json()) as { ok: boolean; habit: CustomHabitItem; customHabits: CustomHabitItem[] };
      expect(renameJson.habit).toEqual({ key: habit.key, label: "Evening Mobility Flow" });
      expect(db.onboardingProfile?.customHabits).toEqual([{ key: habit.key, label: "Evening Mobility Flow" }]);

      // 4. GET /api/habits returns renamed label + preserved 2-day streak!
      const getRes = await getHabits(new Request("http://localhost/api/habits?timezone=UTC"));
      expect(getRes.status).toBe(200);
      const getJson = (await getRes.json()) as {
        logs: Array<{ habitKey: string; localDate: string; completed: boolean }>;
        customStreaks: Array<{ habitKey: string; label: string; currentStreak: number }>;
      };
      expect(getJson.logs.filter((l) => l.habitKey === habit.key)).toHaveLength(2);
      expect(getJson.customStreaks[0]).toMatchObject({
        habitKey: habit.key,
        label: "Evening Mobility Flow",
        currentStreak: 2,
      });

      // 5. DELETE removes both user_custom_habits and habit_logs
      const delRes = await deleteHabit(
        new Request(`http://localhost/api/habits?habitKey=${encodeURIComponent(habit.key)}`, { method: "DELETE" }),
      );
      expect(delRes.status).toBe(200);
      const delJson = (await delRes.json()) as { logs: unknown[]; customHabits: CustomHabitItem[] };
      expect(delJson.customHabits).toEqual([]);
      expect(delJson.logs).toEqual([]);
      expect(db.habitLogs.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
