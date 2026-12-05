import { describe, expect, test } from "vitest";
import { getLocalCalendarDate, localDateDifferenceInDays, parseLocalDateKey } from "../../src/lib-date";

describe("local calendar alignment and five-week offsets", () => {
  const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  test.each(weekdays.map((name, day) => ({ name, day })))("resolves $name at local midnight", ({ name, day }) => {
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
});
