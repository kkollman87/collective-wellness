import { describe, expect, test } from "vitest";
import {
  computeFiveWeekCycleProgress,
  cycleStartDateStorageKey,
  getLocalCalendarDate,
  loadCycleStartDate,
  localDateDifferenceInDays,
  parseLocalDateKey,
  resolveWeeklySplitSchedule,
  saveCycleStartDate,
} from "../../src/lib-date";

describe("local calendar alignment and five-week offsets", () => {
  const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  test.each(weekdays.map((name, day) => ({ name, day })))("resolves $name at local midnight", ({ day }) => {
    const value = getLocalCalendarDate(new Date(2026, 11, 6 + day, 18, 47));
    expect(value).toMatchObject({ dayOfWeek: day, mondayFirstDayIndex: (day + 6) % 7, dateKey: `2026-12-${String(6 + day).padStart(2, "0")}` });
  });

  test.each(Array.from({ length: 5 }, (_, i) => i + 1))("parses a valid local cycle date for December day %i", (day) => {
    expect(parseLocalDateKey(`2026-12-${String(day).padStart(2, "0")}`)?.getDate()).toBe(day);
  });

  test.each([0, 1, 6, 7, 14, 34])("computes cycle offset %i from local dates", (offset) => {
    const start = parseLocalDateKey("2026-01-01")!;
    const now = new Date(2026, 0, 1 + offset, 20, 15);
    expect(localDateDifferenceInDays(start, getLocalCalendarDate(now).date)).toBe(offset);
  });

  test("rejects impossible day-of-month values", () => expect(parseLocalDateKey("2026-02-30")).toBeNull());
  test("rejects non-padded local date keys", () => expect(parseLocalDateKey("2026-2-03")).toBeNull());

  test("resolves day of week dynamically across IANA timezones via Intl.DateTimeFormat", () => {
    // 2026-12-07T02:30:00Z is Sunday Dec 6 in Los Angeles (UTC-8) and Monday Dec 7 in Tokyo (UTC+9).
    const instant = new Date("2026-12-07T02:30:00.000Z");
    const la = getLocalCalendarDate(instant, "America/Los_Angeles");
    const tokyo = getLocalCalendarDate(instant, "Asia/Tokyo");

    expect(la).toMatchObject({
      dateKey: "2026-12-06",
      weekdayName: "Sunday",
      dayOfWeek: 0,
      mondayFirstDayIndex: 6,
      timeZone: "America/Los_Angeles",
    });
    expect(tokyo).toMatchObject({
      dateKey: "2026-12-07",
      weekdayName: "Monday",
      dayOfWeek: 1,
      mondayFirstDayIndex: 0,
      timeZone: "Asia/Tokyo",
    });
  });

  test("recalculates five-week relative day milestones dynamically for active, future, and completed cycles", () => {
    const active = computeFiveWeekCycleProgress("2026-12-01", "2026-12-10");
    expect(active.elapsedDays).toBe(9);
    expect(active.currentWeek).toBe(2);
    expect(active.cycleDay).toBe(10);
    expect(active.dayInWeek).toBe(3);
    expect(active.progressLabel).toBe("Week 2 · Day 10 of 35 (Day 3 of week)");
    expect(active.milestones.map((m) => m.status)).toEqual(["completed", "current", "upcoming", "upcoming", "upcoming"]);
    expect(active.milestones[0]).toMatchObject({
      week: 1,
      relativeDayLabel: "Days 1–7",
      startDateKey: "2026-12-01",
      endDateKey: "2026-12-07",
    });
    expect(active.milestones[4]).toMatchObject({
      week: 5,
      relativeDayLabel: "Days 29–35",
      startDateKey: "2026-12-29",
      endDateKey: "2027-01-04",
    });

    const future = computeFiveWeekCycleProgress("2026-12-20", "2026-12-16");
    expect(future.isFuture).toBe(true);
    expect(future.daysUntilStart).toBe(4);
    expect(future.milestones.every((m) => m.status === "upcoming")).toBe(true);

    const completed = computeFiveWeekCycleProgress("2026-10-01", "2026-11-15");
    expect(completed.isCompleted).toBe(true);
    expect(completed.cycleDay).toBe(35);
    expect(completed.milestones.every((m) => m.status === "completed")).toBe(true);
  });

  test("maps today's local weekday to the active workout split without static Monday/Day 1 defaults", () => {
    // 3-day split schedules Mon (Day 1), Wed (Day 2), Fri (Day 3).
    const wednesday = resolveWeeklySplitSchedule(3, 2);
    expect(wednesday.todaySlot).toMatchObject({ weekdayName: "Wednesday", isRest: false, workoutDayNumber: 2, dayKey: "day-2" });
    expect(wednesday.activeWorkoutDayKey).toBe("day-2");

    // Thursday is a rest day on a 3-day split -> points to next scheduled workout (Friday / Day 3).
    const thursday = resolveWeeklySplitSchedule(3, 3);
    expect(thursday.todaySlot).toMatchObject({ weekdayName: "Thursday", isRest: true, workoutDayNumber: null, dayKey: null });
    expect(thursday.activeWorkoutDayKey).toBe("day-3");
  });

  test("persists cycle start dates per user scope and rejects invalid date keys", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };

    expect(saveCycleStartDate("2026-11-25", storage, "user-a")).toBe("2026-11-25");
    expect(saveCycleStartDate("2026-12-03", storage, "user-b")).toBe("2026-12-03");
    expect(saveCycleStartDate("not-a-date", storage, "user-a")).toBeNull();
    expect(cycleStartDateStorageKey("user-a")).not.toBe(cycleStartDateStorageKey("user-b"));
    expect(loadCycleStartDate(storage, "user-a")).toBe("2026-11-25");
    expect(loadCycleStartDate(storage, "user-b")).toBe("2026-12-03");
  });
});
