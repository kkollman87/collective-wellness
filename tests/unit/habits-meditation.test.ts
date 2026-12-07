import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  addDaysToDateKey,
  calculateHabitStreak,
  calculateMonthlyHabitSummary,
  dateKeyDifferenceInDays,
  deduplicateHabitLogs,
  getCurrentWeekDays,
  getZonedDateKey,
  loadLocalHabitLogs,
  saveLocalHabitLogs,
  validateHabitCheckInInput,
  type HabitCheckInRecord,
  type HabitMonthlySummary,
  type HabitStreakSummary,
} from "../../src/lib/habits";
import {
  isValidYouTubeVideoId,
  MEDITATION_VIDEOS,
  meditationEmbedUrl,
  meditationWatchUrl,
} from "../../src/lib/mindfulness";

type StoredHabitRow = {
  user_id: string;
  habit_key: string;
  local_date: string;
  completed: boolean;
  updated_at: string;
};

const dbState = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000030" as string | null,
  onboardingProfile: null as Record<string, unknown> | null,
  rows: new Map<string, StoredHabitRow>(),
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

    if (query.startsWith("SELECT completed FROM habit_logs")) {
      const [userId, habitKey, localDate] = values as [string, string, string];
      const existing = dbState.rows.get(`${userId}:${habitKey}:${localDate}`);
      return existing ? [{ completed: existing.completed }] : [];
    }

    if (query.startsWith("SELECT habit_key, local_date")) {
      const userId = String(values[0]);
      return [...dbState.rows.values()]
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
      const record: StoredHabitRow = {
        user_id: userId,
        habit_key: habitKey,
        local_date: localDate,
        completed: Boolean(completed),
        updated_at: new Date().toISOString(),
      };
      dbState.rows.set(key, record);
      return [record];
    }

    return [];
  },
}));

import { GET, POST } from "../../src/app/api/habits/route";

describe("daily 10-minute meditation player links and timezone-safe habit streaks", () => {
  beforeEach(() => {
    dbState.sessionUserId = "00000000-0000-4000-8000-000000000030";
    dbState.onboardingProfile = null;
    dbState.rows.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("validates all daily 10-minute meditation video IDs, embed URLs, and watch fallback links", () => {
    expect(MEDITATION_VIDEOS).toHaveLength(7);
    for (const video of MEDITATION_VIDEOS) {
      expect(video.durationMinutes).toBe(10);
      expect(isValidYouTubeVideoId(video.id)).toBe(true);
      expect(meditationEmbedUrl(video.id)).toBe(`https://www.youtube-nocookie.com/embed/${video.id}?rel=0&modestbranding=1`);
      expect(meditationWatchUrl(video.id)).toBe(`https://www.youtube.com/watch?v=${video.id}`);
    }
    expect(isValidYouTubeVideoId("bad-id")).toBe(false);
    expect(() => meditationEmbedUrl("bad/../../id")).toThrow();
  });

  test("resolves calendar dates in explicit IANA timezones without UTC rollover or DST bugs", () => {
    // 2026-12-06T04:30:00Z is still 2026-12-05 23:30 in New York and 20:30 in Los Angeles.
    const lateEveningUtc = new Date("2026-12-06T04:30:00.000Z");
    expect(getZonedDateKey(lateEveningUtc, "UTC")).toBe("2026-12-06");
    expect(getZonedDateKey(lateEveningUtc, "America/New_York")).toBe("2026-12-05");
    expect(getZonedDateKey(lateEveningUtc, "America/Los_Angeles")).toBe("2026-12-05");

    // 30 minutes later: New York rolls to 2026-12-06, Los Angeles stays 2026-12-05.
    const midnightEstUtc = new Date("2026-12-06T05:00:00.000Z");
    expect(getZonedDateKey(midnightEstUtc, "America/New_York")).toBe("2026-12-06");
    expect(getZonedDateKey(midnightEstUtc, "America/Los_Angeles")).toBe("2026-12-05");

    // DST spring-forward (2026-03-08) and fall-back (2026-11-01) preserve exact 1-day arithmetic.
    expect(addDaysToDateKey("2026-03-07", 1)).toBe("2026-03-08");
    expect(addDaysToDateKey("2026-03-08", 1)).toBe("2026-03-09");
    expect(dateKeyDifferenceInDays("2026-03-07", "2026-03-09")).toBe(2);
    expect(addDaysToDateKey("2026-11-01", 1)).toBe("2026-11-02");
    expect(dateKeyDifferenceInDays("2026-10-31", "2026-11-02")).toBe(2);
  });

  test("deduplicates repeated same-day check-ins and preserves grace-period streaks across midnight", () => {
    const duplicateLogs: HabitCheckInRecord[] = [
      { habitKey: "meditation", localDate: "2026-12-03", completed: true, updatedAt: "2026-12-03T12:00:00Z" },
      { habitKey: "meditation", localDate: "2026-12-04", completed: true, updatedAt: "2026-12-04T12:00:00Z" },
      { habitKey: "meditation", localDate: "2026-12-05", completed: true, updatedAt: "2026-12-05T08:00:00Z" },
      // Duplicate check-ins on the same day must NOT inflate streak beyond 3.
      { habitKey: "meditation", localDate: "2026-12-05", completed: true, updatedAt: "2026-12-05T19:00:00Z" },
      { habitKey: "meditation", localDate: "2026-12-05", completed: true, updatedAt: "2026-12-05T21:00:00Z" },
    ];

    expect(deduplicateHabitLogs(duplicateLogs)).toHaveLength(3);

    const onDec5 = calculateHabitStreak("meditation", duplicateLogs, "2026-12-05");
    expect(onDec5.currentStreak).toBe(3);
    expect(onDec5.longestStreak).toBe(3);
    expect(onDec5.completedToday).toBe(true);

    // At 00:05 on Dec 6 before checking in, the 3-day streak stays active until Dec 6 ends.
    const onDec6Morning = calculateHabitStreak("meditation", duplicateLogs, "2026-12-06");
    expect(onDec6Morning.completedToday).toBe(false);
    expect(onDec6Morning.currentStreak).toBe(3);

    // If Dec 6 is completely missed, by Dec 7 currentStreak drops to 0 while longestStreak stays 3.
    const onDec7 = calculateHabitStreak("meditation", duplicateLogs, "2026-12-07");
    expect(onDec7.currentStreak).toBe(0);
    expect(onDec7.longestStreak).toBe(3);
  });

  test("prevents duplicate rows on /api/habits POST and rejects invalid or future dates", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T03:00:00.000Z")); // 2026-12-05 19:00 in America/Los_Angeles
    const fixedToday = getZonedDateKey(new Date(), "America/Los_Angeles");
    expect(fixedToday).toBe("2026-12-05");
    const yesterday = addDaysToDateKey(fixedToday, -1);

    // Seed yesterday's check-in.
    const resYesterday = await POST(
      new Request("http://localhost/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          habitKey: "meditation",
          localDate: yesterday,
          completed: true,
          timezone: "America/Los_Angeles",
        }),
      }),
    );
    expect(resYesterday.status).toBe(200);

    // First check-in for today.
    const firstToday = await POST(
      new Request("http://localhost/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          habitKey: "meditation",
          localDate: fixedToday,
          completed: true,
          timezone: "America/Los_Angeles",
        }),
      }),
    );
    expect(firstToday.status).toBe(200);
    const firstBody = await firstToday.json() as { deduplicated: boolean; streaks: HabitStreakSummary[] };
    expect(firstBody.deduplicated).toBe(false);
    expect(firstBody.streaks.find((item) => item.habitKey === "meditation")?.currentStreak).toBe(2);

    // Duplicate check-in for the exact same day is idempotent and does NOT add a duplicate row or inflate streak.
    const dupToday = await POST(
      new Request("http://localhost/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          habitKey: "meditation",
          localDate: fixedToday,
          completed: true,
          timezone: "America/Los_Angeles",
        }),
      }),
    );
    expect(dupToday.status).toBe(200);
    const dupBody = await dupToday.json() as { deduplicated: boolean; streaks: HabitStreakSummary[] };
    expect(dupBody.deduplicated).toBe(true);
    expect(dupBody.streaks.find((item) => item.habitKey === "meditation")?.currentStreak).toBe(2);
    expect(dbState.rows.size).toBe(2);

    // GET resolves todayKey in America/Los_Angeles.
    const getRes = await GET(new Request("http://localhost/api/habits?timezone=America/Los_Angeles"));
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json() as { todayKey: string; timezone: string };
    expect(getBody.timezone).toBe("America/Los_Angeles");
    expect(getBody.todayKey).toBe(fixedToday);

    // Rejects future date (> +1 day) and impossible date.
    const farFuture = addDaysToDateKey(fixedToday, 5);
    expect(validateHabitCheckInInput({ habitKey: "meditation", localDate: farFuture, timezone: "America/Los_Angeles" }).ok).toBe(false);
    const badDateRes = await POST(
      new Request("http://localhost/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ habitKey: "meditation", localDate: "2026-02-30", timezone: "America/Los_Angeles" }),
      }),
    );
    expect(badDateRes.status).toBe(400);
  });

  test("handles leap years, year boundaries, unchecking today, corrupted timestamps, and future log filtering", () => {
    // Leap-year continuity: Feb 28 -> Feb 29 -> Mar 1 in 2028.
    const leapLogs: HabitCheckInRecord[] = [
      { habitKey: "hydration", localDate: "2028-02-28", completed: true },
      { habitKey: "hydration", localDate: "2028-02-29", completed: true },
      { habitKey: "hydration", localDate: "2028-03-01", completed: true },
    ];
    expect(calculateHabitStreak("hydration", leapLogs, "2028-03-01")).toMatchObject({
      currentStreak: 3,
      longestStreak: 3,
      completedToday: true,
    });

    // Year-boundary continuity: Dec 31 -> Jan 1.
    const yearBoundaryLogs: HabitCheckInRecord[] = [
      { habitKey: "sleep", localDate: "2026-12-30", completed: true },
      { habitKey: "sleep", localDate: "2026-12-31", completed: true },
      { habitKey: "sleep", localDate: "2027-01-01", completed: true },
    ];
    expect(calculateHabitStreak("sleep", yearBoundaryLogs, "2027-01-01")).toMatchObject({
      currentStreak: 3,
      longestStreak: 3,
    });

    // Unchecking today with a newer timestamp preserves yesterday's grace-period streak.
    // Corrupted updatedAt on an older record is cleanly superseded by a valid timestamp.
    const mixedLogs: HabitCheckInRecord[] = [
      { habitKey: "meditation", localDate: "2026-12-04", completed: true, updatedAt: "2026-12-04T10:00:00Z" },
      { habitKey: "meditation", localDate: "2026-12-05", completed: true, updatedAt: "not-a-valid-timestamp" },
      { habitKey: "meditation", localDate: "2026-12-05", completed: false, updatedAt: "2026-12-05T12:00:00Z" },
      // Future log beyond todayKey must not inflate streak.
      { habitKey: "meditation", localDate: "2026-12-06", completed: true, updatedAt: "2026-12-06T08:00:00Z" },
    ];
    const summary = calculateHabitStreak("meditation", mixedLogs, "2026-12-05");
    expect(summary.completedToday).toBe(false);
    expect(summary.currentStreak).toBe(1);
    expect(summary.longestStreak).toBe(1);
    expect(summary.lastCompletedDate).toBe("2026-12-04");

    // Corrupted or throwing localStorage never throws.
    const brokenStorage = {
      getItem: () => "{broken-json",
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(loadLocalHabitLogs(brokenStorage, "user-1")).toEqual([]);
    expect(saveLocalHabitLogs(leapLogs, brokenStorage, "user-1")).toHaveLength(3);
  });

  test("builds Monday-through-Sunday week grid, highlights today's local day, and computes monthly counts accurately", async () => {
    // Wednesday 2026-12-09 -> Monday 2026-12-07 through Sunday 2026-12-13.
    const wedWeek = getCurrentWeekDays("2026-12-09");
    expect(wedWeek.map((d) => d.weekdayName)).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ]);
    expect(wedWeek.map((d) => d.dateKey)).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
    ]);
    expect(wedWeek.filter((d) => d.isToday).map((d) => d.weekdayName)).toEqual(["Wednesday"]);
    expect(wedWeek[0].isPast).toBe(true);
    expect(wedWeek[6].isFuture).toBe(true);

    // Sunday 2026-12-06 -> spans cross-month Monday 2026-11-30 through Sunday 2026-12-06.
    const sunWeek = getCurrentWeekDays("2026-12-06");
    expect(sunWeek[0].dateKey).toBe("2026-11-30");
    expect(sunWeek[6].dateKey).toBe("2026-12-06");
    expect(sunWeek[6].isToday).toBe(true);

    // Monthly summary counts only completed logs in the current month (YYYY-MM), deduplicated.
    const logs: HabitCheckInRecord[] = [
      { habitKey: "meditation", localDate: "2026-11-30", completed: true, updatedAt: "2026-11-30T10:00:00Z" },
      { habitKey: "meditation", localDate: "2026-12-07", completed: true, updatedAt: "2026-12-07T08:00:00Z" },
      { habitKey: "meditation", localDate: "2026-12-07", completed: true, updatedAt: "2026-12-07T18:00:00Z" },
      { habitKey: "meditation", localDate: "2026-12-08", completed: true, updatedAt: "2026-12-08T08:00:00Z" },
      { habitKey: "meditation", localDate: "2026-12-09", completed: true, updatedAt: "2026-12-09T08:00:00Z" },
      { habitKey: "hydration", localDate: "2026-12-08", completed: true, updatedAt: "2026-12-08T09:00:00Z" },
      { habitKey: "hydration", localDate: "2026-12-09", completed: false, updatedAt: "2026-12-09T09:00:00Z" },
    ];
    const monthly = calculateMonthlyHabitSummary(logs, "2026-12-09");
    expect(monthly.monthKey).toBe("2026-12");
    expect(monthly.daysInMonth).toBe(31);
    expect(monthly.totalCompletions).toBe(4);
    expect(monthly.activeDaysCount).toBe(3);
    expect(monthly.perHabit.find((h) => h.habitKey === "meditation")?.completedDaysInMonth).toBe(3);
    expect(monthly.perHabit.find((h) => h.habitKey === "hydration")?.completedDaysInMonth).toBe(1);

    // API allows toggling any day within the current Mon-Sun week and returns monthlySummary + streaks.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T14:00:00.000Z")); // Wednesday UTC
    const monRes = await POST(
      new Request("http://localhost/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ habitKey: "hydration", localDate: "2026-12-07", completed: true, timezone: "UTC" }),
      }),
    );
    expect(monRes.status).toBe(200);
    const tueRes = await POST(
      new Request("http://localhost/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ habitKey: "hydration", localDate: "2026-12-08", completed: true, timezone: "UTC" }),
      }),
    );
    expect(tueRes.status).toBe(200);
    const wedRes = await POST(
      new Request("http://localhost/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ habitKey: "hydration", localDate: "2026-12-09", completed: true, timezone: "UTC" }),
      }),
    );
    expect(wedRes.status).toBe(200);
    const wedBody = await wedRes.json() as { streaks: HabitStreakSummary[]; monthlySummary: HabitMonthlySummary };
    expect(wedBody.streaks.find((item) => item.habitKey === "hydration")?.currentStreak).toBe(3);
    expect(wedBody.monthlySummary.totalCompletions).toBe(3);

    // Past days in the week and +1 day skew are accepted, while future dates beyond +1 day are rejected.
    expect(validateHabitCheckInInput({ habitKey: "hydration", localDate: "2026-12-07", timezone: "UTC" }).ok).toBe(true);
    expect(validateHabitCheckInInput({ habitKey: "hydration", localDate: "2026-12-10", timezone: "UTC" }).ok).toBe(true);
    expect(validateHabitCheckInInput({ habitKey: "hydration", localDate: "2026-12-12", timezone: "UTC" }).ok).toBe(false);
  });
});
