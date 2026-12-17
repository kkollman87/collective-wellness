import { beforeEach, describe, expect, test, vi } from "vitest";
import { computeWearableHmacSignature } from "../../src/lib/wearables-hmac";
import {
  detectWearablePartnerApp,
  type WearableConnectionRecord,
} from "../../src/lib/wearable-partners";

type SettingsRow = {
  user_id: string;
  notification_method: string;
  cycle_start_date: string | null;
  profile_version: number;
  onboarding_profile: Record<string, unknown> | null;
};

type ConnectionRow = {
  user_id: string;
  device_name: string;
  partner_app: string;
  sync_method: string;
  status: string;
  updated_at: string;
};

type BiometricEventRow = {
  id: string;
  user_id: string;
  provider: string;
  event_id: string;
  local_date: string;
  recorded_at: string;
  metrics: Record<string, unknown>;
  signature_verified: boolean;
  updated_at: string;
};

const db = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000099" as string | null,
  settings: new Map<string, SettingsRow>(),
  connections: new Map<string, ConnectionRow>(),
  biometricEvents: new Map<string, BiometricEventRow>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (db.sessionUserId ? { value: "valid-session-token" } : undefined),
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && db.sessionUserId ? { sub: db.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.join("?").replace(/\s+/g, " ").trim();

    if (
      query.startsWith("CREATE TABLE IF NOT EXISTS") ||
      query.startsWith("CREATE INDEX IF NOT EXISTS") ||
      query.startsWith("ALTER TABLE")
    ) {
      return [];
    }

    // user_settings queries
    if (query.includes("FROM user_settings") && query.startsWith("SELECT")) {
      const userId = String(values[0]);
      const row = db.settings.get(userId);
      return row ? [row] : [];
    }

    if (query.startsWith("INSERT INTO user_settings")) {
      const userId = String(values[0]);
      const existing = db.settings.get(userId);
      const rawProfile = values.find((v) => typeof v === "string" && v.trim().startsWith("{")) as string | undefined;
      const parsedProfile = rawProfile ? (JSON.parse(rawProfile) as Record<string, unknown>) : existing?.onboarding_profile ?? null;
      const saved: SettingsRow = {
        user_id: userId,
        notification_method: existing?.notification_method ?? "in-app",
        cycle_start_date: existing?.cycle_start_date ?? null,
        profile_version: (existing?.profile_version ?? 0) + 1,
        onboarding_profile: parsedProfile,
      };
      db.settings.set(userId, saved);
      return [saved];
    }

    // wearable_connections queries
    if (query.includes("FROM wearable_connections") && query.startsWith("SELECT")) {
      const userId = String(values[0]);
      return [...db.connections.values()].filter((row) => row.user_id === userId);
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
      const row: ConnectionRow = {
        user_id: userId,
        device_name: deviceName,
        partner_app: partnerApp,
        sync_method: syncMethod,
        status,
        updated_at: "2026-12-16T23:00:00.000Z",
      };
      db.connections.set(key, row);
      return [row];
    }

    // wearable_biometric_events queries
    if (query.includes("FROM wearable_biometric_events") && query.includes("WHERE user_id =") && query.includes("event_id =")) {
      const [userId, provider, eventId] = values as [string, string, string];
      const key = `${userId}:${provider}:${eventId}`;
      const row = db.biometricEvents.get(key);
      return row ? [{ id: row.id }] : [];
    }

    if (query.includes("FROM wearable_biometric_events") && query.startsWith("SELECT")) {
      const userId = String(values[0]);
      return [...db.biometricEvents.values()].filter((row) => row.user_id === userId);
    }

    if (query.startsWith("INSERT INTO wearable_biometric_events")) {
      const [userId, provider, eventId, localDate, recordedAt, metricsJson, signatureVerified] = values as [
        string,
        string,
        string,
        string,
        string,
        string,
        boolean,
      ];
      const key = `${userId}:${provider}:${eventId}`;
      const existing = db.biometricEvents.get(key);
      const row: BiometricEventRow = {
        id: existing?.id ?? `evt-${db.biometricEvents.size + 1}`,
        user_id: userId,
        provider,
        event_id: eventId,
        local_date: localDate,
        recorded_at: recordedAt,
        metrics: JSON.parse(metricsJson) as Record<string, unknown>,
        signature_verified: Boolean(signatureVerified),
        updated_at: "2026-12-16T23:01:00.000Z",
      };
      db.biometricEvents.set(key, row);
      return [row];
    }

    return [];
  },
}));

import { PATCH as patchSettings } from "../../src/app/api/settings/route";
import { GET as getWearables, POST as postWearables } from "../../src/app/api/wearables/route";
import { GET as getWearablesSync, POST as postWearablesSync } from "../../src/app/api/wearables/sync/route";
import { POST as postWearableWebhook } from "../../src/app/api/wearables/webhook/[provider]/route";

describe("End-to-end wearable connections integration (partner resolution, Neon Postgres status transition, and deduplicated biometric sync)", () => {
  beforeEach(() => {
    db.sessionUserId = "00000000-0000-4000-8000-000000000099";
    db.settings.clear();
    db.connections.clear();
    db.biometricEvents.clear();
    process.env.WEARABLE_WEBHOOK_SECRET_GARMIN = "integration-garmin-secret";
    process.env.WEARABLE_WEBHOOK_SECRET_OURA = "integration-oura-secret";
  });

  test("resolves all 11 preset wearables and custom devices to partner apps, and flags unsupported devices with an alert", async () => {
    const presetExpectations: Array<[string, string]> = [
      ["Garmin Connect", "Garmin Connect"],
      ["Apple Health", "Apple Health"],
      ["Fitbit", "Fitbit"],
      ["Oura Ring", "Oura"],
      ["WHOOP", "WHOOP"],
      ["Samsung Health", "Samsung Health"],
      ["Polar", "Polar Flow"],
      ["Withings", "Withings"],
      ["Renpho", "Renpho"],
      ["Google Fit", "Google Fit / Health Connect"],
      ["Health Connect", "Google Fit / Health Connect"],
      ["Strava", "Strava"],
    ];

    for (const [device, expectedPartner] of presetExpectations) {
      const detected = detectWearablePartnerApp(device);
      expect(detected.supported).toBe(true);
      expect(detected.partner.name).toBe(expectedPartner);
      expect(detected.alertMessage).toBeNull();
    }

    // Custom recognized unlisted trackers
    expect(detectWearablePartnerApp("Amazfit Balance")).toMatchObject({
      supported: true,
      partner: { name: "Zepp (Amazfit)" },
      alertMessage: null,
    });
    expect(detectWearablePartnerApp("Coros Pace 3")).toMatchObject({
      supported: true,
      partner: { name: "COROS" },
      alertMessage: null,
    });
    expect(detectWearablePartnerApp("Suunto Race")).toMatchObject({
      supported: true,
      partner: { name: "Suunto" },
      alertMessage: null,
    });
    expect(detectWearablePartnerApp("Ultrahuman Ring AIR")).toMatchObject({
      supported: true,
      partner: { name: "Ultrahuman" },
      alertMessage: null,
    });

    // Unrecognized / unsupported custom device surfaces an alert
    const unsupported = detectWearablePartnerApp("Acme Mystery Band 9000");
    expect(unsupported.supported).toBe(false);
    expect(unsupported.partner.name).toBe("Other / Niche Companion");
    expect(unsupported.alertMessage).toMatch(/No native partner app found for "Acme Mystery Band 9000"/i);

    // Save all 11 presets + 2 custom devices (1 recognized, 1 unsupported) into user_settings via PATCH /api/settings
    const saveRes = await patchSettings(
      new Request("http://localhost:3000/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          onboardingProfile: {
            hardware: presetExpectations.map(([dev]) => dev),
            customWearables: [
              { name: "Amazfit Balance", partnerApp: "Zepp (Amazfit)", syncMethod: "Health Connect/Apple Health bridge" },
              { name: "Acme Mystery Band 9000", partnerApp: "Other / Niche Companion", syncMethod: "Manual" },
            ],
          },
        }),
      }),
    );
    expect(saveRes.status).toBe(200);

    // Fetch via GET /api/wearables and confirm every preset, custom, and unsupported device resolves accurately
    const wearablesRes = await getWearables();
    expect(wearablesRes.status).toBe(200);
    const wearablesData = (await wearablesRes.json()) as { connections: WearableConnectionRecord[] };

    expect(wearablesData.connections).toHaveLength(14);
    for (const [device, expectedPartner] of presetExpectations) {
      const entry = wearablesData.connections.find((c) => c.deviceName === device);
      expect(entry).toMatchObject({
        partnerApp: expectedPartner,
        status: "not_connected",
        supported: true,
        unsupportedAlert: null,
      });
    }

    expect(wearablesData.connections.find((c) => c.deviceName === "Amazfit Balance")).toMatchObject({
      partnerApp: "Zepp (Amazfit)",
      syncMethod: "Health Connect/Apple Health bridge",
      supported: true,
      unsupportedAlert: null,
      status: "not_connected",
    });

    const unsupportedRow = wearablesData.connections.find((c) => c.deviceName === "Acme Mystery Band 9000");
    expect(unsupportedRow).toMatchObject({
      partnerApp: "Other / Niche Companion",
      syncMethod: "Manual",
      supported: false,
      status: "not_connected",
    });
    expect(unsupportedRow?.unsupportedAlert).toMatch(/No native partner app found/i);
  });

  test("transitions wearable status from Not Connected to Connected in Neon Postgres and deduplicates live biometric sync handshakes", async () => {
    // 1. Seed user settings with Garmin Connect & Oura Ring.
    await patchSettings(
      new Request("http://localhost:3000/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          onboardingProfile: {
            hardware: ["Garmin Connect", "Oura Ring"],
          },
        }),
      }),
    );

    const beforeConnect = (await (await getWearables()).json()) as { connections: WearableConnectionRecord[] };
    expect(beforeConnect.connections.find((c) => c.deviceName === "Garmin Connect")?.status).toBe("not_connected");

    // 2. Establish active connection via POST /api/wearables (Profile Connect action).
    const connectRes = await postWearables(
      new Request("http://localhost:3000/api/wearables", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceName: "Garmin Connect",
          partnerApp: "Garmin Connect",
          syncMethod: "OAuth/API",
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
    expect(connectJson.connection.status).toBe("connected");
    expect(connectJson.connections.find((c) => c.deviceName === "Garmin Connect")?.status).toBe("connected");
    expect(db.connections.get("00000000-0000-4000-8000-000000000099:Garmin Connect")?.status).toBe("connected");

    // Confirm persisted status survives fresh GET /api/wearables.
    const afterConnect = (await (await getWearables()).json()) as { connections: WearableConnectionRecord[] };
    expect(afterConnect.connections.find((c) => c.deviceName === "Garmin Connect")?.status).toBe("connected");
    expect(afterConnect.connections.find((c) => c.deviceName === "Oura Ring")?.status).toBe("not_connected");

    // 3. Live biometric sync handshake via POST /api/wearables/sync (send identical eventId twice).
    const syncPayload = {
      provider: "garmin",
      eventId: "garmin-handshake-2026-12-16-001",
      localDate: "2026-12-16",
      recordedAt: "2026-12-16T22:45:00.000Z",
      steps: 8420,
      activeMinutes: 54,
      activeCalories: 510,
      restingHeartRateBpm: 55,
    };

    const firstSyncRes = await postWearablesSync(
      new Request("http://localhost:3000/api/wearables/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(syncPayload),
      }),
    );
    expect(firstSyncRes.status).toBe(200);
    const firstSync = (await firstSyncRes.json()) as {
      ok: boolean;
      deduplicated: boolean;
      snapshots: unknown[];
      dailySummary: { steps: number; activeMinutes: number; activeCalories: number };
    };
    expect(firstSync.ok).toBe(true);
    expect(firstSync.deduplicated).toBe(false);
    expect(firstSync.snapshots).toHaveLength(1);
    expect(firstSync.dailySummary).toMatchObject({ steps: 8420, activeMinutes: 54, activeCalories: 510 });

    // Re-deliver identical event -> must deduplicate cleanly with zero duplicate records!
    const duplicateSyncRes = await postWearablesSync(
      new Request("http://localhost:3000/api/wearables/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(syncPayload),
      }),
    );
    expect(duplicateSyncRes.status).toBe(200);
    const duplicateSync = (await duplicateSyncRes.json()) as {
      ok: boolean;
      deduplicated: boolean;
      snapshots: unknown[];
      dailySummary: { steps: number; activeMinutes: number; activeCalories: number };
    };
    expect(duplicateSync.deduplicated).toBe(true);
    expect(duplicateSync.snapshots).toHaveLength(1);
    expect(duplicateSync.dailySummary.steps).toBe(8420);
    expect(db.biometricEvents.size).toBe(1);

    // 4. Live HMAC-signed webhook handshake via POST /api/wearables/webhook/oura (also tested for idempotent replay).
    const webhookBody = JSON.stringify({
      userId: "00000000-0000-4000-8000-000000000099",
      eventId: "oura-webhook-2026-12-16-001",
      localDate: "2026-12-16",
      recordedAt: "2026-12-16T22:50:00.000Z",
      sleepDurationMinutes: 465,
      sleepScore: 88,
      hrvMs: 72,
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = computeWearableHmacSignature(webhookBody, "integration-oura-secret", { timestamp: ts });

    const webhookReq = () =>
      new Request("http://localhost:3000/api/wearables/webhook/oura", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-oura-signature": sig,
          "x-oura-timestamp": ts,
        },
        body: webhookBody,
      });

    const firstHookRes = await postWearableWebhook(webhookReq(), {
      params: Promise.resolve({ provider: "oura" }),
    });
    expect(firstHookRes.status).toBe(200);
    const firstHookJson = (await firstHookRes.json()) as { ok: boolean; deduplicated: boolean };
    expect(firstHookJson.ok).toBe(true);
    expect(firstHookJson.deduplicated).toBe(false);

    const replayHookRes = await postWearableWebhook(webhookReq(), {
      params: Promise.resolve({ provider: "oura" }),
    });
    expect(replayHookRes.status).toBe(200);
    const replayHookJson = (await replayHookRes.json()) as { ok: boolean; deduplicated: boolean };
    expect(replayHookJson.deduplicated).toBe(true);
    expect(db.biometricEvents.size).toBe(2);

    // Verify GET /api/wearables/sync returns exactly 2 deduplicated snapshots (Garmin + Oura).
    const finalSyncRes = await getWearablesSync(
      new Request("http://localhost:3000/api/wearables/sync?localDate=2026-12-16"),
    );
    expect(finalSyncRes.status).toBe(200);
    const finalSync = (await finalSyncRes.json()) as {
      snapshots: unknown[];
      dailySummary: { steps: number; sleepScore: number | null; sleepDurationMinutes: number | null };
    };
    expect(finalSync.snapshots).toHaveLength(2);
    expect(finalSync.dailySummary).toMatchObject({ steps: 8420, sleepScore: 88, sleepDurationMinutes: 465 });
  });
});
