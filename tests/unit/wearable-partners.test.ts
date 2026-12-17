import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  HARDWARE_OPTIONS,
  normalizeOnboardingProfile,
  validateOnboardingProfileInput,
} from "../../src/lib/onboarding-profile";
import {
  mergeWearablesWithConnections,
  PARTNER_APP_NAMES,
  PARTNER_APPS,
  resolveWearablePartnerApp,
  type WearableConnectionRecord,
} from "../../src/lib/wearable-partners";

type StoredConnRow = {
  user_id: string;
  device_name: string;
  partner_app: string;
  status: string;
  updated_at: string;
};

const dbState = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000088" as string | null,
  onboardingProfile: {
    hardware: ["Oura Ring", "Garmin Connect"],
    customWearables: [{ name: "Coros Pace 3", partnerApp: "Strava" }],
  } as Record<string, unknown> | null,
  connections: new Map<string, StoredConnRow>(),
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

    if (query.startsWith("CREATE TABLE IF NOT EXISTS")) {
      return [];
    }

    if (query.startsWith("SELECT onboarding_profile FROM user_settings")) {
      return dbState.onboardingProfile ? [{ onboarding_profile: dbState.onboardingProfile }] : [];
    }

    if (query.startsWith("SELECT id, provider")) {
      return [];
    }

    if (query.includes("FROM wearable_connections")) {
      const userId = String(values[0]);
      return [...dbState.connections.values()].filter((row) => row.user_id === userId);
    }

    if (query.startsWith("INSERT INTO wearable_connections")) {
      const [userId, deviceName, partnerApp, status] = values as [string, string, string, string];
      const key = `${userId}:${deviceName}`;
      const row: StoredConnRow = {
        user_id: userId,
        device_name: deviceName,
        partner_app: partnerApp,
        status,
        updated_at: "2026-12-16T22:00:00.000Z",
      };
      dbState.connections.set(key, row);
      return [row];
    }

    return [];
  },
}));

import { GET, PATCH, POST } from "../../src/app/api/wearables/route";

describe("Wearable partner app mapping, custom questionnaire options, and /api/wearables persistence", () => {
  beforeEach(() => {
    dbState.sessionUserId = "00000000-0000-4000-8000-000000000088";
    dbState.connections.clear();
  });

  test("maps all 11 required partner apps cleanly for preset and custom wearables", () => {
    expect(PARTNER_APP_NAMES).toEqual([
      "Garmin Connect",
      "Apple Health",
      "Fitbit",
      "Oura",
      "WHOOP",
      "Samsung Health",
      "Polar Flow",
      "Withings",
      "Renpho",
      "Google Fit / Health Connect",
      "Strava",
    ]);
    expect(PARTNER_APPS).toHaveLength(11);

    // Every preset wearable maps to one of the 11 partner apps.
    for (const preset of HARDWARE_OPTIONS) {
      const partner = resolveWearablePartnerApp(preset);
      expect(PARTNER_APP_NAMES).toContain(partner.name);
      expect(partner.connectUrl).toMatch(/^https:\/\//);
    }

    expect(resolveWearablePartnerApp("Apple Watch").name).toBe("Apple Health");
    expect(resolveWearablePartnerApp("Garmin Connect").name).toBe("Garmin Connect");
    expect(resolveWearablePartnerApp("Oura Ring").name).toBe("Oura");
    expect(resolveWearablePartnerApp("WHOOP").name).toBe("WHOOP");
    expect(resolveWearablePartnerApp("Fitbit").name).toBe("Fitbit");
    expect(resolveWearablePartnerApp("Samsung Health").name).toBe("Samsung Health");
    expect(resolveWearablePartnerApp("Polar Flow").name).toBe("Polar Flow");
    expect(resolveWearablePartnerApp("Withings").name).toBe("Withings");
    expect(resolveWearablePartnerApp("Renpho Smart Scale").name).toBe("Renpho");
    expect(resolveWearablePartnerApp("Nothing X").name).toBe("Google Fit / Health Connect");
    expect(resolveWearablePartnerApp("Google Fit").name).toBe("Google Fit / Health Connect");
    expect(resolveWearablePartnerApp("Coros Pace 3").name).toBe("Strava");

    // Explicit partner app override wins for custom wearables.
    expect(resolveWearablePartnerApp("Custom Smart Ring", "Samsung Health").name).toBe("Samsung Health");
  });

  test("merges preset and custom wearables with stored connection records without duplicates", () => {
    const stored: WearableConnectionRecord[] = [
      {
        deviceName: "Oura Ring",
        partnerApp: "Oura",
        partnerUrl: "https://cloud.ouraring.com/",
        status: "connected",
        updatedAt: "2026-12-16T21:00:00.000Z",
      },
    ];
    const merged = mergeWearablesWithConnections({
      presetHardware: ["Oura Ring", "Garmin Connect"],
      customWearables: [{ name: "Renpho Scale", partnerApp: "Renpho" }],
      storedConnections: stored,
    });

    expect(merged).toHaveLength(3);
    expect(merged[0]).toMatchObject({ deviceName: "Oura Ring", partnerApp: "Oura", status: "connected" });
    expect(merged[1]).toMatchObject({ deviceName: "Garmin Connect", partnerApp: "Garmin Connect", status: "not_connected" });
    expect(merged[2]).toMatchObject({ deviceName: "Renpho Scale", partnerApp: "Renpho", status: "not_connected" });
  });

  test("normalizes and validates custom Fitness, Habit, and Wearable options in onboarding profile", () => {
    const normalized = normalizeOnboardingProfile({
      customTargetZones: ["Hip Flexors", "hip flexors", "Grip Strength"],
      customEquipment: ["Pull-up Bar", "Rowing Erg"],
      customHabits: [{ key: "", label: "Cold plunge" }, { key: "custom-read", label: "Read 20 pages" }],
      customWearables: [{ name: "Coros Pace 3", partnerApp: "Strava" }],
    });

    expect(normalized.customTargetZones).toEqual(["Hip Flexors", "Grip Strength"]);
    expect(normalized.customEquipment).toEqual(["Pull-up Bar", "Rowing Erg"]);
    expect(normalized.customHabits).toEqual([
      { key: "custom-cold-plunge", label: "Cold plunge" },
      { key: "custom-read", label: "Read 20 pages" },
    ]);
    expect(normalized.customWearables).toEqual([{ name: "Coros Pace 3", partnerApp: "Strava" }]);

    expect(
      validateOnboardingProfileInput({
        customTargetZones: ["Hip Flexors"],
        customEquipment: ["Pull-up Bar"],
        customHabits: [{ label: "Cold plunge" }],
        customWearables: [{ name: "Renpho Scale", partnerApp: "Renpho" }],
      }),
    ).toMatchObject({ ok: true });

    expect(validateOnboardingProfileInput({ customTargetZones: "not-an-array" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/custom target zones/i),
    });
    expect(validateOnboardingProfileInput({ customWearables: "not-an-array" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/custom wearables/i),
    });
    const fallbackValidated = validateOnboardingProfileInput({
      customWearables: [{ name: "Custom Band", partnerApp: "UnknownApp" }],
    });
    expect(fallbackValidated.ok).toBe(true);
    if (fallbackValidated.ok) {
      expect(fallbackValidated.profile.customWearables).toEqual([
        { name: "Custom Band", partnerApp: "Google Fit / Health Connect" },
      ]);
    }
  });

  test("GET and POST/PATCH /api/wearables persist wearable connection status in Neon Postgres", async () => {
    // 1. GET returns all user preset + custom wearables as not_connected initially.
    const initialRes = await GET();
    expect(initialRes.status).toBe(200);
    const initialJson = (await initialRes.json()) as {
      authenticated: boolean;
      partnerApps: unknown[];
      connections: WearableConnectionRecord[];
    };
    expect(initialJson.authenticated).toBe(true);
    expect(initialJson.partnerApps).toHaveLength(11);
    expect(initialJson.connections.map((c) => `${c.deviceName}:${c.partnerApp}:${c.status}`)).toEqual([
      "Oura Ring:Oura:not_connected",
      "Garmin Connect:Garmin Connect:not_connected",
      "Coros Pace 3:Strava:not_connected",
    ]);

    // 2. POST connects Oura Ring and persists to wearable_connections.
    const connectRes = await POST(
      new Request("http://localhost:3000/api/wearables", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceName: "Oura Ring",
          partnerApp: "Oura",
          status: "connected",
        }),
      }),
    );
    expect(connectRes.status).toBe(200);
    const connectJson = (await connectRes.json()) as {
      ok: boolean;
      connection: WearableConnectionRecord;
      connections: WearableConnectionRecord[];
    };
    expect(connectJson.ok).toBe(true);
    expect(connectJson.connection.status).toBe("connected");
    expect(connectJson.connections.find((c) => c.deviceName === "Oura Ring")?.status).toBe("connected");

    // 3. PATCH disconnects Oura Ring.
    const disconnectRes = await PATCH(
      new Request("http://localhost:3000/api/wearables", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceName: "Oura Ring",
          status: "not_connected",
        }),
      }),
    );
    expect(disconnectRes.status).toBe(200);
    const disconnectJson = (await disconnectRes.json()) as {
      connections: WearableConnectionRecord[];
    };
    expect(disconnectJson.connections.find((c) => c.deviceName === "Oura Ring")?.status).toBe("not_connected");

    // 4. Rejects invalid payload (400) and unauthenticated request (401).
    const badRes = await POST(
      new Request("http://localhost:3000/api/wearables", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceName: "", status: "connected" }),
      }),
    );
    expect(badRes.status).toBe(400);

    dbState.sessionUserId = null;
    const unauthRes = await POST(
      new Request("http://localhost:3000/api/wearables", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceName: "Oura Ring", status: "connected" }),
      }),
    );
    expect(unauthRes.status).toBe(401);
  });
});
