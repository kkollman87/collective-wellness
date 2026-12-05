import { describe, expect, test } from "vitest";
import { COMMUNITY_CATEGORIES, dailyMeditations, isValidAlarmTime, MEDITATION_VIDEOS } from "../../src/lib/mindfulness";

describe("mindfulness and community discovery", () => {
  test("selects exactly three unique videos for each date", () => expect(new Set(dailyMeditations("2026-12-05").map((video) => video.id)).size).toBe(3));
  test("keeps the daily meditation rotation deterministic", () => expect(dailyMeditations("2026-12-05")).toEqual(dailyMeditations("2026-12-05")));
  test("changes the date-seeded rotation across consecutive days", () => expect(dailyMeditations("2026-12-05").map((video) => video.id)).not.toEqual(dailyMeditations("2026-12-06").map((video) => video.id)));
  test("only returns listed video records", () => expect(dailyMeditations("2026-12-05").every((video) => MEDITATION_VIDEOS.some((item) => item.id === video.id))).toBe(true));
  test.each(COMMUNITY_CATEGORIES)("includes the %s activity category", (category) => expect(COMMUNITY_CATEGORIES).toContain(category));
  test.each(["00:00", "06:30", "07:00", "21:00", "23:59"])("accepts local alarm time %s", (time) => expect(isValidAlarmTime(time)).toBe(true));
});
