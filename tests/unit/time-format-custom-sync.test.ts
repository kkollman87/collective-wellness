import { beforeEach, describe, expect, test, vi } from "vitest";
import { formatAgendaTime } from "../../src/lib/calendar-agenda";
import { computeLocalWindowPhase } from "../../src/lib/meals";
import { normalizeOnboardingProfile } from "../../src/lib/onboarding-profile";
import {
  formatClockTime,
  formatFastingWindowLabel,
  formatTimeRange,
  normalizeTimeFormat,
} from "../../src/lib/time-format";

type StoredSettings = {
  notification_method: string;
  cycle_start_date: string | null;
  time_format: string;
  onboarding_profile: Record<string, unknown> | null;
  profile_version: number;
  updated_at: string;
};

const db = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000123" as string | null,
  settings: new Map<string, StoredSettings>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (db.sessionUserId ? { value: "valid-token" } : undefined),
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && db.sessionUserId ? { sub: db.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.join("?").replace(/\s+/g, " ").trim();

    if (query.startsWith("ALTER TABLE") || query.startsWith("CREATE TABLE IF NOT EXISTS")) {
      return [];
    }
    if (query.includes("FROM user_settings") && query.startsWith("SELECT")) {
      const userId = String(values[0]);
      const row = db.settings.get(userId);
      return row ? [row] : [];
    }
    if (query.startsWith("INSERT INTO user_settings (user_id, time_format")) {
      const [userId, timeFormat] = values as [string, string];
      const existing = db.settings.get(userId);
      const saved: StoredSettings = {
        notification_method: existing?.notification_method ?? "in-app",
        cycle_start_date: existing?.cycle_start_date ?? null,
        time_format: timeFormat,
        onboarding_profile: existing?.onboarding_profile ?? null,
        profile_version: existing?.profile_version ?? 0,
        updated_at: "2026-12-16T23:10:00.000Z",
      };
      db.settings.set(userId, saved);
      return [saved];
    }
    if (query.startsWith("UPDATE user_settings SET time_format")) {
      const [timeFormat, userId] = values as [string, string];
      const existing = db.settings.get(userId);
      if (existing) {
        existing.time_format = timeFormat;
        db.settings.set(userId, existing);
      }
      return [];
    }
    return [];
  },
}));

import { GET, PATCH } from "../../src/app/api/settings/route";

describe("Global 12h/24h Time Format, fasting window labels, and custom write-in options", () => {
  beforeEach(() => {
    db.sessionUserId = "00000000-0000-4000-8000-000000000123";
    db.settings.clear();
  });

  test("formats fasting window labels and app timestamps dynamically in 12h (default) and 24h modes", () => {
    expect(normalizeTimeFormat(undefined)).toBe("12h");
    expect(normalizeTimeFormat("24h")).toBe("24h");

    // 12-hour defaults
    expect(formatFastingWindowLabel("Standard", "12h")).toBe("Standard (12:12)");
    expect(formatFastingWindowLabel("16:8", "12h")).toBe("2:00 PM - 10:00 PM (2 to 10)");
    expect(formatFastingWindowLabel("20:4", "12h")).toBe("4:00 PM - 8:00 PM (4 to 8)");
    expect(formatFastingWindowLabel("21:3", "12h")).toBe("6:00 PM - 9:00 PM (6 to 9)");

    // 24-hour toggle
    expect(formatFastingWindowLabel("16:8", "24h")).toBe("14:00 - 22:00 (16:8)");
    expect(formatFastingWindowLabel("20:4", "24h")).toBe("16:00 - 20:00 (20:4)");
    expect(formatFastingWindowLabel("21:3", "24h")).toBe("18:00 - 21:00 (21:3)");

    expect(formatClockTime("07:15", "12h")).toBe("7:15 AM");
    expect(formatClockTime("07:15", "24h")).toBe("07:15");
    expect(formatAgendaTime("18:30", "12h")).toBe("6:30 PM");
    expect(formatAgendaTime("18:30", "24h")).toBe("18:30");
    expect(formatTimeRange("14:00", "22:00", "24h")).toBe("14:00 - 22:00");

    const phase12 = computeLocalWindowPhase("14:00", "22:00", new Date("2026-12-16T15:00:00"), "12h");
    const phase24 = computeLocalWindowPhase("14:00", "22:00", new Date("2026-12-16T15:00:00"), "24h");
    expect(phase12.eatingRangeLabel).toBe("2:00 PM to 10:00 PM");
    expect(phase24.eatingRangeLabel).toBe("14:00 - 22:00");
  });

  test("preserves custom write-in grocery stores, target areas, habits, and wearables cleanly", () => {
    const profile = normalizeOnboardingProfile({
      fastingWindow: "21:3",
      customTargetZones: ["Hip Flexors"],
      customHabits: [{ key: "", label: "Evening stretching" }],
      customWearables: [{ name: "Suunto Race", partnerApp: "Suunto", syncMethod: "OAuth/API" }],
      groceryStores: ["Trader Joe's", "H-E-B Central Market", "Local Farmers Co-op"],
    });
    expect(profile.fastingWindow).toBe("21:3");
    expect(profile.customTargetZones).toEqual(["Hip Flexors"]);
    expect(profile.customHabits).toEqual([{ key: "custom-evening-stretching", label: "Evening stretching" }]);
    expect(profile.customWearables).toEqual([
      { name: "Suunto Race", partnerApp: "Suunto", syncMethod: "OAuth/API" },
    ]);
    expect(profile.groceryStores).toEqual(["Trader Joe's", "H-E-B Central Market", "Local Farmers Co-op"]);
  });

  test("GET and PATCH /api/settings persist global timeFormat in Neon Postgres and reject invalid values", async () => {
    // Defaults to 12h
    const initRes = await GET();
    expect(initRes.status).toBe(200);
    expect(await initRes.json()).toMatchObject({ timeFormat: "12h" });

    // Switch to 24h
    const patchRes = await PATCH(
      new Request("http://localhost:3000/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timeFormat: "24h" }),
      }),
    );
    expect(patchRes.status).toBe(200);
    expect(await patchRes.json()).toMatchObject({ timeFormat: "24h" });

    const reloaded = await (await GET()).json();
    expect(reloaded).toMatchObject({ timeFormat: "24h" });

    // Rejects invalid timeFormat
    const badRes = await PATCH(
      new Request("http://localhost:3000/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timeFormat: "military" }),
      }),
    );
    expect(badRes.status).toBe(400);
  });
});
