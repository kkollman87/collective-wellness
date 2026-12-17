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

function createMockTelemetryProcessor(transport: "websocket" | "sse-duplex") {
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
          transport,
          connectedClients: 1,
          zones: computeHeartRateZones(summary.maxHr),
          summary,
          serverTs: Date.now(),
        },
      ];
    }

    if (!summary) {
      summary = createInitialTelemetrySummary({ sessionId: "sessionId" in msg ? msg.sessionId : "wk-mock" });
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
        totalCalories: Math.round((summary.totalCalories + 0.4) * 10) / 10,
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
          latencyMs: 4,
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

    if (msg.type === "session:pause") {
      summary = { ...summary, status: "paused" };
      return [{ type: "session:summary", sessionId: summary.sessionId, summary, serverTs: Date.now() }];
    }

    if (msg.type === "session:resume") {
      summary = { ...summary, status: "active" };
      return [{ type: "session:summary", sessionId: summary.sessionId, summary, serverTs: Date.now() }];
    }

    if (msg.type === "session:end") {
      summary = { ...summary, status: "ended" };
      return [{ type: "session:summary", sessionId: summary.sessionId, summary, serverTs: Date.now() }];
    }

    return [];
  };
}

test("Live workout telemetry streams active BPM and heart rate zones bi-directionally over WebSocket", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "ws-user-1", email: "alex@example.test", displayName: "Alex Rivera" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { settings: { timeFormat: "12h" } } }),
  );
  await page.route("**/api/profile", (route) =>
    route.fulfill({ json: { profile: null } }),
  );
  await page.route("**/api/habits**", (route) =>
    route.fulfill({ json: { habits: [], logs: [] } }),
  );
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], metrics: null, reminders: null } }),
  );
  await page.route("**/api/workouts**", (route) =>
    route.fulfill({ json: { workoutLogs: [], activities: [], bodyComposition: null, bodyCompositionHistory: [] } }),
  );

  const processor = createMockTelemetryProcessor("websocket");
  const receivedTypes: string[] = [];

  await page.routeWebSocket(/\/api\/telemetry/, (ws) => {
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw)) as TelemetryClientMessage;
      receivedTypes.push(msg.type);
      for (const reply of processor(msg)) {
        ws.send(JSON.stringify(reply));
      }
    });
  });

  await page.goto("/fitness");

  const panel = page.getByTestId("live-telemetry-panel");
  await expect(panel).toBeVisible();
  // Ensure LiveTelemetryPanel never introduces <article> nodes that break fitness workout counts
  expect(await panel.locator("article").count()).toBe(0);

  await page.getByTestId("telemetry-start-btn").click();
  await expect(page.getByTestId("telemetry-transport-badge")).toContainText("Live WebSocket");

  // Stream Zone 2 Aerobic Base sample (128 bpm)
  await page.getByTestId("telemetry-sample-128").click();
  await expect(page.getByTestId("telemetry-current-bpm")).toHaveText("128 bpm");
  await expect(page.getByTestId("telemetry-active-zone")).toContainText("Zone 2 · Aerobic Base");
  await expect(page.getByTestId("telemetry-guidance-cue")).toContainText("Locked into Zone 2");

  // Stream Zone 4 Threshold sample (164 bpm) while target is Zone 2 -> "Ease pace"
  await page.getByTestId("telemetry-sample-164").click();
  await expect(page.getByTestId("telemetry-current-bpm")).toHaveText("164 bpm");
  await expect(page.getByTestId("telemetry-active-zone")).toContainText("Zone 4 · Threshold");
  await expect(page.getByTestId("telemetry-guidance-cue")).toContainText("Ease pace");

  // Send bi-directional target-zone command to Zone 4 -> coaching updates to "Locked into Zone 4"
  await page.getByTestId("telemetry-target-zone-4").click();
  await expect(page.getByTestId("telemetry-guidance-cue")).toContainText("Locked into Zone 4");

  // Pause & Resume via bi-directional controls
  await page.getByTestId("telemetry-pause-btn").click();
  await expect(page.getByTestId("telemetry-pause-btn")).toHaveText("Resume");
  await page.getByTestId("telemetry-pause-btn").click();
  await expect(page.getByTestId("telemetry-pause-btn")).toHaveText("Pause");

  // End live stream cleanly
  await page.getByTestId("telemetry-end-btn").click();
  await expect(page.getByTestId("telemetry-start-btn")).toBeVisible();

  expect(receivedTypes).toContain("session:start");
  expect(receivedTypes).toContain("metric:sample");
  expect(receivedTypes).toContain("command:set-target-zone");
  expect(receivedTypes).toContain("session:end");
});

test("Telemetry falls back seamlessly to SSE/HTTP duplex stream and maintains zero mobile overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "sse-user-1", email: "jordan@example.test", displayName: "Jordan Lee" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { settings: { timeFormat: "12h" } } }),
  );
  await page.route("**/api/profile", (route) =>
    route.fulfill({ json: { profile: null } }),
  );
  await page.route("**/api/habits**", (route) =>
    route.fulfill({ json: { habits: [], logs: [] } }),
  );
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], metrics: null, reminders: null } }),
  );
  await page.route("**/api/workouts**", (route) =>
    route.fulfill({ json: { workoutLogs: [], activities: [], bodyComposition: null, bodyCompositionHistory: [] } }),
  );

  // Simulate non-WS proxy closing the upgrade socket so client falls back to SSE-duplex
  await page.routeWebSocket(/\/api\/telemetry/, (ws) => {
    ws.close({ code: 1006, reason: "Upgrade handled via SSE fallback" });
  });

  const processor = createMockTelemetryProcessor("sse-duplex");
  await page.route("**/api/telemetry**", async (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      const body = req.postDataJSON() as TelemetryClientMessage;
      const frames = processor(body);
      await route.fulfill({ json: { ok: true, frames } });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: ": heartbeat\n\n",
    });
  });

  await page.goto("/fitness");
  await page.getByTestId("telemetry-start-btn").click();
  await expect(page.getByTestId("telemetry-transport-badge")).toContainText("Live Duplex Stream");

  await page.getByTestId("telemetry-sample-146").click();
  await expect(page.getByTestId("telemetry-current-bpm")).toHaveText("146 bpm");
  await expect(page.getByTestId("telemetry-active-zone")).toContainText("Zone 3 · Tempo");

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
