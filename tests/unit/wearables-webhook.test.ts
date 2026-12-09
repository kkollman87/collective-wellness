import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  aggregateDailyBiometricSnapshots,
  WEARABLE_PROVIDERS,
  type WearableBiometricSnapshot,
  type WearableProviderId,
} from "../../src/lib/wearables";
import { computeWearableHmacSignature } from "../../src/lib/wearables-hmac";

type StoredWearableRow = {
  user_id: string;
  provider: string;
  event_id: string;
  local_date: string;
  recorded_at: string;
  metrics: Record<string, unknown>;
  signature_verified: boolean;
};

const dbState = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000088" as string | null,
  rows: new Map<string, StoredWearableRow>(),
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

    if (query.startsWith("SELECT event_id FROM wearable_biometric_events")) {
      const [userId, provider, eventId] = values as [string, string, string];
      const existing = dbState.rows.get(`${userId}:${provider}:${eventId}`);
      return existing ? [{ event_id: existing.event_id }] : [];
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
      const existing = dbState.rows.get(key);
      const nextRecorded = existing && existing.recorded_at > recordedAt ? existing.recorded_at : recordedAt;
      dbState.rows.set(key, {
        user_id: userId,
        provider,
        event_id: eventId,
        local_date: localDate,
        recorded_at: nextRecorded,
        metrics: JSON.parse(metricsJson) as Record<string, unknown>,
        signature_verified: Boolean(signatureVerified),
      });
      return [];
    }

    if (query.startsWith("SELECT event_id,")) {
      const userId = String(values[0]);
      return [...dbState.rows.values()].filter((row) => row.user_id === userId);
    }

    return [];
  },
}));

import { GET as webhookGet, POST as webhookPost } from "../../src/app/api/wearables/webhook/[provider]/route";
import { GET as syncGet, POST as syncPost } from "../../src/app/api/wearables/sync/route";
import { GET as indexGet } from "../../src/app/api/wearables/route";

const TEST_SECRET = "cw-test-webhook-signing-secret-2026";

const PROVIDER_SAMPLE_PAYLOADS: Record<WearableProviderId, Record<string, unknown>> = {
  "apple-health": { userId: "user-w1", eventId: "ah-1", localDate: "2026-12-09", stepCount: 8120, activeEnergyBurned: 440, activeMinutes: 48, hrv: 64 },
  garmin: { userId: "user-w1", eventId: "gm-1", localDate: "2026-12-09", steps: 9200, activeKilocalories: 530, moderateIntensityDurationInSeconds: 3000 },
  "samsung-health": { userId: "user-w1", eventId: "sh-1", localDate: "2026-12-09", step_count: 8500, calorie: 480, sleep_score: 91, active_minutes: 52 },
  "nothing-x": { userId: "user-w1", eventId: "nx-1", localDate: "2026-12-09", steps: 7100, active_min: 41, activeCalories: 390, sleep_minutes: 465 },
  "google-fit": { userId: "user-w1", eventId: "gf-1", localDate: "2026-12-09", steps: 7600, move_minutes: 45, calories: 415 },
  oura: { userId: "user-w1", eventId: "ou-1", localDate: "2026-12-09", steps: 6800, sleep_score: 93, readiness_score: 89, hrv_ms: 72 },
  whoop: { userId: "user-w1", eventId: "wh-1", localDate: "2026-12-09", recovery_score: 88, hrv_rmssd_milli: 78, kilojoule: 2300, activeMinutes: 55 },
  strava: { userId: "user-w1", eventId: "st-1", localDate: "2026-12-09", distance: 8200, moving_time: 2700, calories: 610, sport_type: "Run" },
  withings: { userId: "user-w1", eventId: "wi-1", localDate: "2026-12-09", steps: 6950, activeMinutes: 39, calories: 355 },
  fitbit: { userId: "user-w1", eventId: "fb-1", localDate: "2026-12-09", steps: 7890, caloriesOut: 450, minutesFairlyActive: 46 },
  "polar-flow": { userId: "user-w1", eventId: "pf-1", localDate: "2026-12-09", steps: 8740, calories: 545, active_time: 58, recoveryScore: 86 },
};

describe("11-provider wearable webhooks, HMAC signature verification, and deterministic persistence", () => {
  const originalSecret = process.env.WEARABLE_WEBHOOK_SECRET;

  beforeEach(() => {
    process.env.WEARABLE_WEBHOOK_SECRET = TEST_SECRET;
    dbState.sessionUserId = "00000000-0000-4000-8000-000000000088";
    dbState.rows.clear();
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.WEARABLE_WEBHOOK_SECRET;
    else process.env.WEARABLE_WEBHOOK_SECRET = originalSecret;
  });

  test("registers all 11 required wearable providers in /api/wearables discovery", async () => {
    const res = await indexGet();
    expect(res.status).toBe(200);
    const json = await res.json() as { providers: typeof WEARABLE_PROVIDERS; hmacAlgorithm: string };
    expect(json.hmacAlgorithm).toBe("HMAC-SHA256");
    expect(json.providers.map((p) => p.name)).toEqual([
      "Apple Health",
      "Garmin",
      "Samsung Health",
      "Nothing X",
      "Google Fit",
      "Oura",
      "WHOOP",
      "Strava",
      "Withings",
      "Fitbit",
      "Polar Flow",
    ]);
  });

  test.each(WEARABLE_PROVIDERS)(
    "verifies HMAC-SHA256 webhook and normalizes biometrics for $name ($id)",
    async (provider) => {
      const payload = PROVIDER_SAMPLE_PAYLOADS[provider.id];
      const rawBody = JSON.stringify(payload);
      const nowTs = String(Math.floor(Date.now() / 1000));
      const useBase64 = provider.id === "fitbit" || provider.id === "whoop";
      const signature = computeWearableHmacSignature(rawBody, TEST_SECRET, {
        timestamp: nowTs,
        encoding: useBase64 ? "base64" : "hex",
      });

      const req = new Request(`http://localhost/api/wearables/webhook/${provider.id}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [provider.signatureHeaders[0]]: signature,
          [provider.timestampHeaders[0]]: nowTs,
        },
        body: rawBody,
      });

      const res = await webhookPost(req, { params: Promise.resolve({ provider: provider.id }) });
      expect(res.status).toBe(200);
      const json = await res.json() as {
        ok: boolean;
        verified: boolean;
        deduplicated: boolean;
        provider: string;
        snapshot: WearableBiometricSnapshot;
      };
      expect(json.ok).toBe(true);
      expect(json.verified).toBe(true);
      expect(json.deduplicated).toBe(false);
      expect(json.provider).toBe(provider.id);
      expect(json.snapshot.providerName).toBe(provider.name);
      expect(json.snapshot.localDate).toBe("2026-12-09");
    },
  );

  test("rejects tampered payloads, missing signatures, stale replay timestamps, unknown providers, and oversized bodies", async () => {
    const rawBody = JSON.stringify(PROVIDER_SAMPLE_PAYLOADS.garmin);
    const validSig = computeWearableHmacSignature(rawBody, TEST_SECRET);

    // 1. Tampered body with original signature -> 401
    const tampered = await webhookPost(
      new Request("http://localhost/api/wearables/webhook/garmin", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-garmin-signature": validSig },
        body: rawBody.replace("9200", "99999"),
      }),
      { params: Promise.resolve({ provider: "garmin" }) },
    );
    expect(tampered.status).toBe(401);

    // 2. Missing signature -> 401
    const missingSig = await webhookPost(
      new Request("http://localhost/api/wearables/webhook/garmin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rawBody,
      }),
      { params: Promise.resolve({ provider: "garmin" }) },
    );
    expect(missingSig.status).toBe(401);

    // 3. Replay timestamp older than 5 minutes -> 401
    const staleTs = String(Math.floor(Date.now() / 1000) - 600);
    const staleSig = computeWearableHmacSignature(rawBody, TEST_SECRET, { timestamp: staleTs });
    const staleRes = await webhookPost(
      new Request("http://localhost/api/wearables/webhook/garmin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-garmin-signature": staleSig,
          "x-webhook-timestamp": staleTs,
        },
        body: rawBody,
      }),
      { params: Promise.resolve({ provider: "garmin" }) },
    );
    expect(staleRes.status).toBe(401);

    // 4. Unknown provider -> 404
    const unknownRes = await webhookPost(
      new Request("http://localhost/api/wearables/webhook/unknown-watch", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-cw-signature": validSig },
        body: rawBody,
      }),
      { params: Promise.resolve({ provider: "unknown-watch" }) },
    );
    expect(unknownRes.status).toBe(404);

    // 5. Oversized payload > 128 KiB -> 413
    const hugeBody = JSON.stringify({ pad: "x".repeat(140_000) });
    const oversizedRes = await webhookPost(
      new Request("http://localhost/api/wearables/webhook/garmin", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-garmin-signature": validSig },
        body: hugeBody,
      }),
      { params: Promise.resolve({ provider: "garmin" }) },
    );
    expect(oversizedRes.status).toBe(413);

    // Zero writes occurred from any rejected request.
    expect(dbState.rows.size).toBe(0);
  });

  test("handles Strava and Fitbit GET webhook subscription verification challenges securely", async () => {
    const stravaOk = await webhookGet(
      new Request(
        `http://localhost/api/wearables/webhook/strava?hub.mode=subscribe&hub.challenge=strava_xyz_123&hub.verify_token=${TEST_SECRET}`,
      ),
      { params: Promise.resolve({ provider: "strava" }) },
    );
    expect(stravaOk.status).toBe(200);
    expect(await stravaOk.json()).toEqual({ "hub.challenge": "strava_xyz_123" });

    const stravaBad = await webhookGet(
      new Request(
        "http://localhost/api/wearables/webhook/strava?hub.mode=subscribe&hub.challenge=strava_xyz_123&hub.verify_token=wrong",
      ),
      { params: Promise.resolve({ provider: "strava" }) },
    );
    expect(stravaBad.status).toBe(403);

    const fitbitOk = await webhookGet(
      new Request(`http://localhost/api/wearables/webhook/fitbit?verify=${TEST_SECRET}`),
      { params: Promise.resolve({ provider: "fitbit" }) },
    );
    expect(fitbitOk.status).toBe(204);
  });

  test("guarantees deterministic idempotent persistence and real-time SSE/JSON sync regardless of replay order", async () => {
    const sendSigned = async (provider: WearableProviderId, payload: Record<string, unknown>) => {
      const rawBody = JSON.stringify(payload);
      const sig = computeWearableHmacSignature(rawBody, TEST_SECRET);
      return webhookPost(
        new Request(`http://localhost/api/wearables/webhook/${provider}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-cw-signature": sig },
          body: rawBody,
        }),
        { params: Promise.resolve({ provider }) },
      );
    };

    const userId = dbState.sessionUserId!;
    const garminBody = { ...PROVIDER_SAMPLE_PAYLOADS.garmin, userId, recordedAt: "2026-12-09T14:00:00.000Z" };
    const ouraBody = { ...PROVIDER_SAMPLE_PAYLOADS.oura, userId, recordedAt: "2026-12-09T13:00:00.000Z" };

    const first = await (await sendSigned("garmin", garminBody)).json() as { deduplicated: boolean };
    expect(first.deduplicated).toBe(false);

    // Replaying identical Garmin event is idempotent and deduplicated.
    const replay = await (await sendSigned("garmin", garminBody)).json() as { deduplicated: boolean };
    expect(replay.deduplicated).toBe(true);

    await sendSigned("oura", ouraBody);

    // Verify deterministic daily summary via GET /api/wearables/sync
    const syncRes = await syncGet(new Request("http://localhost/api/wearables/sync?localDate=2026-12-09"));
    expect(syncRes.status).toBe(200);
    const syncJson = await syncRes.json() as {
      snapshots: WearableBiometricSnapshot[];
      dailySummary: ReturnType<typeof aggregateDailyBiometricSnapshots>;
    };
    expect(syncJson.snapshots).toHaveLength(2);
    expect(syncJson.dailySummary.steps).toBe(9200); // Deterministic max across Garmin (9200) & Oura (6800)
    expect(syncJson.dailySummary.sleepScore).toBe(93);
    expect(syncJson.dailySummary.recoveryScore).toBe(89);

    // Order-independent aggregation check
    const reversedSummary = aggregateDailyBiometricSnapshots([...syncJson.snapshots].reverse(), "2026-12-09");
    expect(reversedSummary).toEqual(syncJson.dailySummary);

    // Real-time SSE stream frame
    const sseRes = await syncGet(new Request("http://localhost/api/wearables/sync?localDate=2026-12-09&stream=1"));
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
    const sseText = await sseRes.text();
    expect(sseText).toContain("event: biometric-sync");
    expect(sseText).toContain("9200");

    // Authenticated manual sync via POST /api/wearables/sync
    const manualRes = await syncPost(
      new Request("http://localhost/api/wearables/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "polar-flow",
          eventId: "manual-pf-1",
          localDate: "2026-12-09",
          metrics: { steps: 10150, activeMinutes: 64, activeCalories: 620 },
        }),
      }),
    );
    expect(manualRes.status).toBe(200);
    const manualJson = await manualRes.json() as { dailySummary: { steps: number } };
    expect(manualJson.dailySummary.steps).toBe(10150);
  });
});
