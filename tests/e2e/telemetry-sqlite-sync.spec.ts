import { expect, test } from "@playwright/test";
import {
  buildZoneGuidance,
  classifyHeartRateZone,
  computeHeartRateZones,
  createInitialTelemetrySummary,
  type ActiveTelemetrySummary,
  type HeartRateZoneNumber,
  type TelemetryClientMessage,
  type TelemetryServerMessage,
} from "../../src/lib/telemetry";

function createWsTelemetryHandler() {
  let summary: ActiveTelemetrySummary | null = null;
  let bpmSum = 0;

  return function handle(msg: TelemetryClientMessage): TelemetryServerMessage[] {
    if (msg.type === "session:start") {
      bpmSum = 0;
      summary = createInitialTelemetrySummary({
        sessionId: msg.sessionId,
        activityType: msg.activityType,
        maxHr: msg.maxHr ?? 190,
        targetZone: msg.targetZone ?? 2,
      });
      return [
        {
          type: "session:ack",
          sessionId: summary.sessionId,
          transport: "websocket",
          connectedClients: 1,
          zones: computeHeartRateZones(summary.maxHr),
          summary,
          serverTs: Date.now(),
        },
      ];
    }

    if (!summary) {
      summary = createInitialTelemetrySummary({ sessionId: "sessionId" in msg ? msg.sessionId : "wk-live" });
    }

    if (msg.type === "metric:sample") {
      const zone = classifyHeartRateZone(msg.bpm, summary.maxHr);
      bpmSum += msg.bpm;
      const sampleCount = summary.sampleCount + 1;
      summary = {
        ...summary,
        status: "active",
        sampleCount,
        currentBpm: msg.bpm,
        avgBpm: Math.round(bpmSum / sampleCount),
        peakBpm: summary.peakBpm === null ? msg.bpm : Math.max(summary.peakBpm, msg.bpm),
        currentZone: zone.zone,
        zoneSeconds: { ...summary.zoneSeconds, [zone.zone]: summary.zoneSeconds[zone.zone] + 2 },
        elapsedSeconds: summary.elapsedSeconds + 2,
        totalCalories: Math.round((summary.totalCalories + 0.5) * 10) / 10,
        latestCadenceRpm: msg.cadenceRpm ?? summary.latestCadenceRpm,
        lastSampleAtMs: Date.now(),
      };
      return [
        {
          type: "telemetry:frame",
          sessionId: summary.sessionId,
          sample: {
            bpm: msg.bpm,
            cadenceRpm: msg.cadenceRpm ?? null,
            powerWatts: null,
            distanceMeters: null,
            calories: null,
            reps: null,
            sets: null,
            timestampMs: msg.timestampMs ?? Date.now(),
          },
          zone,
          guidance: buildZoneGuidance(zone.zone, summary.targetZone, summary.maxHr),
          summary,
          latencyMs: 3,
          serverTs: Date.now(),
        },
      ];
    }

    if (msg.type === "command:set-target-zone") {
      summary = { ...summary, targetZone: msg.targetZone as HeartRateZoneNumber };
      return [
        {
          type: "zone:guidance",
          sessionId: summary.sessionId,
          guidance: buildZoneGuidance(summary.currentZone ?? summary.targetZone, summary.targetZone, summary.maxHr),
          summary,
          serverTs: Date.now(),
        },
      ];
    }

    return [];
  };
}

test("Real-time WebSocket telemetry streams low-latency HR zones, queues offline workout + telemetry deltas in SQLite on disconnect, and flushes cleanly to Neon PostgreSQL on reconnect", async ({
  context,
  page,
}) => {
  const wsInboundTypes: string[] = [];
  const neonBatches: Array<{
    workerHeader: string | null;
    mutations: Array<{ id: string; entityType: string; idempotencyKey: string; payloadJson: string }>;
  }> = [];

  const activeWs: { current: { close: (opts?: { code?: number; reason?: string }) => void } | null } = { current: null };
  const handleWsMessage = createWsTelemetryHandler();

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "sync-ws-user-1", email: "sam@example.test", displayName: "Sam Ortiz" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { settings: { timeFormat: "12h" } } }),
  );
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: null } }));
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { habits: [], logs: [] } }));
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], metrics: null, reminders: null } }),
  );
  await page.route("**/api/workouts**", (route) =>
    route.fulfill({
      json: { workoutLogs: [], activities: [], bodyComposition: null, bodyCompositionHistory: [] },
    }),
  );
  await page.route("**/api/sync", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as {
        mutations: Array<{ id: string; entityType: string; idempotencyKey: string; payloadJson: string }>;
      };
      neonBatches.push({
        workerHeader: route.request().headers()["x-sync-worker"] ?? null,
        mutations: body.mutations,
      });
      await route.fulfill({
        json: {
          ok: true,
          results: body.mutations.map((m) => ({
            id: m.id,
            idempotencyKey: m.idempotencyKey,
            entityType: m.entityType,
            status: "synced",
          })),
          syncedCount: body.mutations.length,
          duplicateCount: 0,
          rejectedCount: 0,
          syncedAt: new Date().toISOString(),
        },
      });
      return;
    }
    await route.fulfill({ json: { syncedCount: 0, lastSyncedAt: null, recentReceipts: [] } });
  });

  await page.routeWebSocket(/\/api\/telemetry/, (ws) => {
    activeWs.current = ws;
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw)) as TelemetryClientMessage;
      wsInboundTypes.push(msg.type);
      for (const reply of handleWsMessage(msg)) {
        ws.send(JSON.stringify(reply));
      }
    });
  });

  const workerReady = page.waitForResponse((res) => res.url().includes("/sync-worker.js") && res.status() === 200);
  await page.goto("/fitness");
  await workerReady;

  // 1. Live WebSocket telemetry streaming with low-latency heart rate zone classification
  await page.getByTestId("telemetry-start-btn").click();
  await expect(page.getByTestId("telemetry-transport-badge")).toContainText("Live WebSocket");

  await page.getByTestId("telemetry-sample-128").click();
  await expect(page.getByTestId("telemetry-current-bpm")).toHaveText("128 bpm");
  await expect(page.getByTestId("telemetry-active-zone")).toContainText("Zone 2 · Aerobic Base");
  await expect(page.getByTestId("telemetry-transport-badge")).toContainText("3ms");

  await page.getByTestId("telemetry-sample-164").click();
  await expect(page.getByTestId("telemetry-current-bpm")).toHaveText("164 bpm");
  await expect(page.getByTestId("telemetry-active-zone")).toContainText("Zone 4 · Threshold");
  await expect(page.getByTestId("telemetry-guidance-cue")).toContainText("Ease pace");

  await page.getByTestId("telemetry-target-zone-4").click();
  await expect(page.getByTestId("telemetry-guidance-cue")).toContainText("Locked into Zone 4");
  expect(wsInboundTypes).toContain("session:start");
  expect(wsInboundTypes).toContain("metric:sample");
  expect(wsInboundTypes).toContain("command:set-target-zone");

  // 2. Simulate mid-workout network disconnect -> log offline workout & HR samples into SQLite queue
  activeWs.current?.close({ code: 1006, reason: "Network disconnected" });
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));

  await page.getByRole("button", { name: /^Save Day \d+ log/ }).first().click();
  await page.getByTestId("telemetry-sample-146").click();
  await page.getByTestId("telemetry-sample-178").click();

  const offlineBadge = page.getByTestId("offline-sync-badge");
  await expect(offlineBadge).toBeVisible();
  await expect(offlineBadge).toContainText("Offline · SQLite Queue: 3 pending");
  await expect(offlineBadge).toHaveAttribute("data-worker-mode", "web-worker");
  expect(neonBatches).toHaveLength(0);

  // 3. Reconnect network -> background Web Worker automatically flushes delta batch to Neon PostgreSQL (/api/sync)
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));

  await expect.poll(() => neonBatches.length).toBeGreaterThanOrEqual(1);
  await expect(page.getByTestId("offline-sync-badge")).toHaveCount(0);
  await expect(page.getByTestId("bg-sync-synced-badge")).toContainText("Neon Synced (3)");

  const flushed = neonBatches.flatMap((b) => b.mutations);
  expect(flushed).toHaveLength(3);
  expect(neonBatches[0].workerHeader).toBe("web-worker");
  // Priority delta sync delivers workout_log before telemetry_sample events
  expect(flushed[0].entityType).toBe("workout_log");
  expect(flushed.filter((m) => m.entityType === "telemetry_sample")).toHaveLength(2);
  expect(new Set(flushed.map((m) => m.idempotencyKey)).size).toBe(3);
});

test("SQLite queue preserves offline workout mutations across transient 503 failure, succeeds on retry, and live /api/telemetry + /api/sync enforce 401 auth", async ({
  context,
  page,
  request,
}) => {
  let syncAttempts = 0;

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "sync-retry-user-1", email: "riley@example.test", displayName: "Riley Kim" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { settings: { timeFormat: "12h" } } }),
  );
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: null } }));
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { habits: [], logs: [] } }));
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], metrics: null, reminders: null } }),
  );
  await page.route("**/api/workouts**", (route) =>
    route.fulfill({
      json: { workoutLogs: [], activities: [], bodyComposition: null, bodyCompositionHistory: [] },
    }),
  );
  await page.route("**/api/sync", async (route) => {
    if (route.request().method() !== "POST") {
      await route.fulfill({ json: { syncedCount: 0, lastSyncedAt: null, recentReceipts: [] } });
      return;
    }
    syncAttempts += 1;
    const body = route.request().postDataJSON() as {
      mutations: Array<{ id: string; entityType: string; idempotencyKey: string }>;
    };
    // First attempt returns transient 503 (Neon DB busy); second attempt succeeds cleanly
    if (syncAttempts === 1) {
      await route.fulfill({ status: 503, json: { error: "Neon database busy" } });
      return;
    }
    await route.fulfill({
      json: {
        ok: true,
        results: body.mutations.map((m) => ({
          id: m.id,
          idempotencyKey: m.idempotencyKey,
          entityType: m.entityType,
          status: "synced",
        })),
        syncedCount: body.mutations.length,
        duplicateCount: 0,
        rejectedCount: 0,
        syncedAt: new Date().toISOString(),
      },
    });
  });

  await page.goto("/fitness");
  await expect(page.getByTestId("live-telemetry-panel")).toBeVisible();

  // Queue an offline workout log while disconnected
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await page.getByRole("button", { name: /^Save Day \d+ log/ }).first().click();
  await expect(page.getByTestId("offline-sync-badge")).toContainText("SQLite Queue: 1 pending");

  // Reconnect: first sync hits 503 -> SQLite preserves the 1 pending mutation and exposes manual Sync queue button
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => syncAttempts).toBe(1);
  await expect(page.getByTestId("offline-sync-badge")).toContainText("SQLite Queue: 1 pending");
  await expect(page.getByTestId("offline-sync-flush-btn")).toBeVisible();

  // Wait past 2s exponential backoff window and flush cleanly -> Neon Synced (1)
  await page.waitForTimeout(2200);
  await page.getByTestId("offline-sync-flush-btn").click();
  await expect.poll(() => syncAttempts).toBe(2);
  await expect(page.getByTestId("offline-sync-badge")).toHaveCount(0);
  await expect(page.getByTestId("bg-sync-synced-badge")).toContainText("Neon Synced (1)");

  // Live unmocked /api/telemetry & /api/sync enforce 401 when unauthenticated
  const unauthTelemetry = await request.get("/api/telemetry");
  expect(unauthTelemetry.status()).toBe(401);
  const unauthSync = await request.post("/api/sync", { data: { mutations: [] } });
  expect(unauthSync.status()).toBe(401);
});
