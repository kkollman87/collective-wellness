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
  resolveWearableSyncMethod,
  WEARABLE_SYNC_METHODS,
  type WearableConnectionRecord,
} from "../../src/lib/wearable-partners";

type StoredConnRow = {
  user_id: string;
  device_name: string;
  partner_app: string;
  sync_method: string;
  status: string;
  updated_at: string;
};

const dbState = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000088" as string | null,
  onboardingProfile: {
    hardware: ["Oura Ring", "Garmin Connect"],
    customWearables: [
      { name: "Coros Pace 3", partnerApp: "COROS", syncMethod: "OAuth/API" },
      { name: "Ultrahuman Ring AIR", partnerApp: "Ultrahuman", syncMethod: "Webhook" },
    ],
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

    if (query.startsWith("CREATE TABLE IF NOT EXISTS") || query.startsWith("ALTER TABLE")) {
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
      const [userId, deviceName, partnerApp, syncMethod, status] = values as [
        string,
        string,
        string,
        string,
        string,
      ];
      const key = `${userId}:${deviceName}`;
      const row: StoredConnRow = {
        user_id: userId,
        device_name: deviceName,
        partner_app: partnerApp,
        sync_method: syncMethod,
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

describe("Wearable partner app mapping, unlisted trackers, sync methods, and /api/wearables persistence", () => {
  beforeEach(() => {
    dbState.sessionUserId = "00000000-0000-4000-8000-000000000088";
    dbState.connections.clear();
  });

  test("maps all preset, unlisted, and niche wearables to partner apps and default sync methods", () => {
    expect(WEARABLE_SYNC_METHODS).toEqual([
      "OAuth/API",
      "Health Connect/Apple Health bridge",
      "Webhook",
      "Manual",
    ]);

    for (const requiredPartner of [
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
      "Zepp (Amazfit)",
      "COROS",
      "Suunto",
      "Ultrahuman",
      "Other / Niche Companion",
    ] as const) {
      expect(PARTNER_APP_NAMES).toContain(requiredPartner);
    }
    expect(PARTNER_APPS.length).toBe(PARTNER_APP_NAMES.length);

    // Every preset wearable maps to a valid partner app + sync method.
    for (const preset of HARDWARE_OPTIONS) {
      const partner = resolveWearablePartnerApp(preset);
      expect(PARTNER_APP_NAMES).toContain(partner.name);
      expect(WEARABLE_SYNC_METHODS).toContain(partner.defaultSyncMethod);
      expect(partner.connectUrl).toMatch(/^https:\/\//);
    }

    // Unlisted & niche wearables auto-resolve accurately.
    expect(resolveWearablePartnerApp("Amazfit Balance").name).toBe("Zepp (Amazfit)");
    expect(resolveWearableSyncMethod("Amazfit Balance")).toBe("Health Connect/Apple Health bridge");

    expect(resolveWearablePartnerApp("Coros Pace 3").name).toBe("COROS");
    expect(resolveWearableSyncMethod("Coros Pace 3")).toBe("OAuth/API");

    expect(resolveWearablePartnerApp("Suunto Vertical").name).toBe("Suunto");
    expect(resolveWearableSyncMethod("Suunto Vertical")).toBe("OAuth/API");

    expect(resolveWearablePartnerApp("Ultrahuman Ring AIR").name).toBe("Ultrahuman");
    expect(resolveWearableSyncMethod("Ultrahuman Ring AIR")).toBe("Webhook");

    expect(resolveWearablePartnerApp("Renpho Smart Scale").name).toBe("Renpho");
    expect(resolveWearablePartnerApp("Nothing X").name).toBe("Google Fit / Health Connect");

    // Explicit overrides for partner app and sync method win cleanly.
    expect(resolveWearablePartnerApp("OpenSource Ring v2", "Other / Niche Companion").name).toBe(
      "Other / Niche Companion",
    );
    expect(resolveWearableSyncMethod("OpenSource Ring v2", "Other / Niche Companion", "Manual")).toBe("Manual");
    expect(resolveWearableSyncMethod("Amazfit Balance", "Zepp (Amazfit)", "Webhook")).toBe("Webhook");
  });

  test("merges preset and custom wearables with stored connection records including syncMethod", () => {
    const stored: WearableConnectionRecord[] = [
      {
        deviceName: "Oura Ring",
        partnerApp: "Oura",
        partnerUrl: "https://cloud.ouraring.com/",
        syncMethod: "Webhook",
        status: "connected",
        supported: true,
        unsupportedAlert: null,
        updatedAt: "2026-12-16T21:00:00.000Z",
      },
    ];
    const merged = mergeWearablesWithConnections({
      presetHardware: ["Oura Ring", "Garmin Connect"],
      customWearables: [
        { name: "Amazfit Balance", partnerApp: "Zepp (Amazfit)", syncMethod: "Health Connect/Apple Health bridge" },
        { name: "OpenRing v2", partnerApp: "Other / Niche Companion", syncMethod: "Manual" },
      ],
      storedConnections: stored,
    });

    expect(merged).toHaveLength(4);
    expect(merged[0]).toMatchObject({
      deviceName: "Oura Ring",
      partnerApp: "Oura",
      syncMethod: "Webhook",
      status: "connected",
    });
    expect(merged[1]).toMatchObject({
      deviceName: "Garmin Connect",
      partnerApp: "Garmin Connect",
      syncMethod: "OAuth/API",
      status: "not_connected",
    });
    expect(merged[2]).toMatchObject({
      deviceName: "Amazfit Balance",
      partnerApp: "Zepp (Amazfit)",
      syncMethod: "Health Connect/Apple Health bridge",
      status: "not_connected",
    });
    expect(merged[3]).toMatchObject({
      deviceName: "OpenRing v2",
      partnerApp: "Other / Niche Companion",
      syncMethod: "Manual",
      status: "not_connected",
    });
  });

  test("normalizes and validates custom Fitness, Habit, and unlisted Wearable options in onboarding profile", () => {
    const normalized = normalizeOnboardingProfile({
      customTargetZones: ["Hip Flexors", "hip flexors", "Grip Strength"],
      customEquipment: ["Pull-up Bar", "Rowing Erg"],
      customHabits: [
        { key: "", label: "Cold plunge" },
        { key: "custom-read", label: "Read 20 pages" },
      ],
      customWearables: [
        { name: "Coros Pace 3", partnerApp: "COROS" },
        { name: "Ultrahuman Ring AIR", partnerApp: "Ultrahuman", syncMethod: "Webhook" },
      ],
    });

    expect(normalized.customTargetZones).toEqual(["Hip Flexors", "Grip Strength"]);
    expect(normalized.customEquipment).toEqual(["Pull-up Bar", "Rowing Erg"]);
    expect(normalized.customHabits).toEqual([
      { key: "custom-cold-plunge", label: "Cold plunge" },
      { key: "custom-read", label: "Read 20 pages" },
    ]);
    expect(normalized.customWearables).toEqual([
      { name: "Coros Pace 3", partnerApp: "COROS", syncMethod: "OAuth/API" },
      { name: "Ultrahuman Ring AIR", partnerApp: "Ultrahuman", syncMethod: "Webhook" },
    ]);

    expect(
      validateOnboardingProfileInput({
        customTargetZones: ["Hip Flexors"],
        customEquipment: ["Pull-up Bar"],
        customHabits: [{ label: "Cold plunge" }],
        customWearables: [{ name: "Amazfit Balance", partnerApp: "Zepp (Amazfit)", syncMethod: "Manual" }],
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
        {
          name: "Custom Band",
          partnerApp: "Other / Niche Companion",
          syncMethod: "Manual",
        },
      ]);
    }
  });

  test("GET and POST/PATCH /api/wearables persist connection status and syncMethod in Neon Postgres", async () => {
    // 1. GET returns all user preset + custom wearables with syncMethods catalog.
    const initialRes = await GET();
    expect(initialRes.status).toBe(200);
    const initialJson = (await initialRes.json()) as {
      authenticated: boolean;
      partnerApps: unknown[];
      syncMethods: string[];
      connections: WearableConnectionRecord[];
    };
    expect(initialJson.authenticated).toBe(true);
    expect(initialJson.partnerApps.length).toBe(PARTNER_APP_NAMES.length);
    expect(initialJson.syncMethods).toEqual([...WEARABLE_SYNC_METHODS]);
    expect(
      initialJson.connections.map((c) => `${c.deviceName}:${c.partnerApp}:${c.syncMethod}:${c.status}`),
    ).toEqual([
      "Oura Ring:Oura:OAuth/API:not_connected",
      "Garmin Connect:Garmin Connect:OAuth/API:not_connected",
      "Coros Pace 3:COROS:OAuth/API:not_connected",
      "Ultrahuman Ring AIR:Ultrahuman:Webhook:not_connected",
    ]);

    // 2. POST pairs unlisted Ultrahuman Ring AIR with Webhook sync method and persists to wearable_connections.
    const connectRes = await POST(
      new Request("http://localhost:3000/api/wearables", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceName: "Ultrahuman Ring AIR",
          partnerApp: "Ultrahuman",
          syncMethod: "Webhook",
          action: "pair",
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
    expect(connectJson.connection).toMatchObject({
      deviceName: "Ultrahuman Ring AIR",
      partnerApp: "Ultrahuman",
      syncMethod: "Webhook",
      status: "connected",
    });
    expect(
      connectJson.connections.find((c) => c.deviceName === "Ultrahuman Ring AIR"),
    ).toMatchObject({ status: "connected", syncMethod: "Webhook" });

    // 3. PATCH updates sync method to Manual and disconnects.
    const disconnectRes = await PATCH(
      new Request("http://localhost:3000/api/wearables", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceName: "Ultrahuman Ring AIR",
          syncMethod: "Manual",
          status: "not_connected",
        }),
      }),
    );
    expect(disconnectRes.status).toBe(200);
    const disconnectJson = (await disconnectRes.json()) as {
      connection: WearableConnectionRecord;
      connections: WearableConnectionRecord[];
    };
    expect(disconnectJson.connection).toMatchObject({
      status: "not_connected",
      syncMethod: "Manual",
    });

    // 4. Rejects invalid syncMethod (400), empty deviceName (400), and unauthenticated request (401).
    const badSyncRes = await POST(
      new Request("http://localhost:3000/api/wearables", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceName: "Amazfit Balance", syncMethod: "CarrierPigeon", status: "connected" }),
      }),
    );
    expect(badSyncRes.status).toBe(400);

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
