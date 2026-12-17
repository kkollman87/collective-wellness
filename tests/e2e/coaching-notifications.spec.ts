import { expect, test } from "@playwright/test";
import {
  buildAutomaticCoachingCue,
  buildZoneGuidance,
  classifyHeartRateZone,
  computeHeartRateZones,
  createInitialTelemetrySummary,
  defaultCoachingMetadata,
  type ActiveTelemetrySummary,
  type CoachingNotification,
  type TelemetryClientMessage,
  type TelemetryServerMessage,
} from "../../src/lib/telemetry";

test("Real-time coaching notifications display trainer nudges, form reminders, and peer encouragement over WebSocket with acknowledge, filter, compose, and mobile fit", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "coach-e2e-1", email: "sam@example.test", displayName: "Sam Chen" } } }),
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

  let summary: ActiveTelemetrySummary | null = null;
  let seq = 0;
  const sentMessages: TelemetryClientMessage[] = [];
  let pushToClient: ((msg: TelemetryServerMessage) => void) | null = null;

  await page.routeWebSocket(/\/api\/telemetry/, (ws) => {
    pushToClient = (msg) => ws.send(JSON.stringify(msg));

    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw)) as TelemetryClientMessage;
      sentMessages.push(msg);

      if (msg.type === "session:start") {
        summary = createInitialTelemetrySummary({
          sessionId: msg.sessionId,
          activityType: msg.activityType,
          maxHr: msg.maxHr ?? 190,
          targetZone: msg.targetZone ?? 2,
        });
        ws.send(
          JSON.stringify({
            type: "session:ack",
            sessionId: summary.sessionId,
            transport: "websocket",
            connectedClients: 2,
            zones: computeHeartRateZones(summary.maxHr),
            summary,
            notifications: [],
            serverTs: Date.now(),
          } satisfies TelemetryServerMessage),
        );
        return;
      }

      if (!summary) {
        summary = createInitialTelemetrySummary({ sessionId: "sessionId" in msg ? msg.sessionId : "wk-e2e" });
      }

      if (msg.type === "metric:sample") {
        const zone = classifyHeartRateZone(msg.bpm, summary.maxHr);
        summary = {
          ...summary,
          sampleCount: summary.sampleCount + 1,
          currentBpm: msg.bpm,
          avgBpm: msg.bpm,
          peakBpm: Math.max(summary.peakBpm ?? 0, msg.bpm),
          currentZone: zone.zone,
          zoneSeconds: { ...summary.zoneSeconds, [zone.zone]: summary.zoneSeconds[zone.zone] + 2 },
        };
        ws.send(
          JSON.stringify({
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
              timestampMs: Date.now(),
            },
            zone,
            guidance: buildZoneGuidance(zone.zone, summary.targetZone, summary.maxHr),
            summary,
            latencyMs: 3,
            serverTs: Date.now(),
          } satisfies TelemetryServerMessage),
        );
        const autoCue = buildAutomaticCoachingCue({
          sessionId: summary.sessionId,
          zone,
          targetZone: summary.targetZone,
          activityType: summary.activityType,
          sampleCount: summary.sampleCount,
          cadenceRpm: msg.cadenceRpm,
        });
        if (autoCue) {
          ws.send(
            JSON.stringify({
              type: "coaching:notification",
              sessionId: summary.sessionId,
              notification: autoCue,
              serverTs: Date.now(),
            } satisfies TelemetryServerMessage),
          );
        }
        return;
      }

      if (msg.type === "coaching:send") {
        const defaults = defaultCoachingMetadata(msg.kind);
        seq += 1;
        const notification: CoachingNotification = {
          id: `ws-coach-${seq}`,
          sessionId: msg.sessionId,
          kind: msg.kind,
          senderName: msg.senderName || defaults.senderName,
          senderRole: defaults.senderRole,
          title: msg.title || defaults.title,
          message: msg.message,
          exerciseName: msg.exerciseName ?? summary.activityType,
          zoneHint: msg.zoneHint ?? summary.targetZone,
          priority: msg.priority ?? defaults.priority,
          createdAtMs: Date.now(),
          acknowledged: false,
        };
        ws.send(
          JSON.stringify({
            type: "coaching:notification",
            sessionId: msg.sessionId,
            notification,
            serverTs: Date.now(),
          } satisfies TelemetryServerMessage),
        );
        return;
      }

      if (msg.type === "coaching:ack") {
        ws.send(
          JSON.stringify({
            type: "coaching:acknowledged",
            sessionId: msg.sessionId,
            notificationId: msg.notificationId,
            serverTs: Date.now(),
          } satisfies TelemetryServerMessage),
        );
      }
    });
  });

  await page.goto("/fitness");

  const center = page.getByTestId("coaching-notification-center");
  await expect(center).toBeVisible();
  expect(await center.locator("article").count()).toBe(0);

  // Start WebSocket stream
  await page.getByTestId("telemetry-start-btn").click();
  await expect(page.getByTestId("telemetry-transport-badge")).toContainText("Live WebSocket");

  // 1. Stream Zone 4 BPM (164) above Zone 2 target -> auto Trainer Nudge arrives live
  await page.getByTestId("telemetry-sample-164").click();
  await expect(page.getByTestId("coaching-toast-trainer_nudge")).toBeVisible();
  await expect(page.getByTestId("coaching-toast-trainer_nudge")).toContainText("Zone 4");

  // 2. Server pushes a live Form Reminder and a live Peer Encouragement over WebSocket
  expect(pushToClient).not.toBeNull();
  pushToClient!({
    type: "coaching:notification",
    sessionId: "wk-e2e",
    serverTs: Date.now(),
    notification: {
      id: "srv-form-1",
      sessionId: "wk-e2e",
      kind: "form_reminder",
      senderName: "Form Coach Kai",
      senderRole: "Form Coach",
      title: "Shoulder Alignment",
      message: "Draw shoulders down away from your ears and brace your core.",
      priority: "info",
      createdAtMs: Date.now(),
      acknowledged: false,
    },
  });
  pushToClient!({
    type: "coaching:notification",
    sessionId: "wk-e2e",
    serverTs: Date.now(),
    notification: {
      id: "srv-peer-1",
      sessionId: "wk-e2e",
      kind: "peer_encouragement",
      senderName: "Tessa (Morning Crew)",
      senderRole: "Community Peer",
      title: "Strong Finish!",
      message: "Way to show up today Sam — finish this set strong!",
      priority: "celebration",
      createdAtMs: Date.now(),
      acknowledged: false,
    },
  });

  await expect(page.getByTestId("coaching-toast-form_reminder")).toContainText("Shoulder Alignment");
  await expect(page.getByTestId("coaching-toast-peer_encouragement")).toContainText("Tessa (Morning Crew)");
  await expect(page.getByTestId("coaching-unread-badge")).toContainText("3 live alerts");

  // 3. Acknowledge the form reminder -> sends coaching:ack over WebSocket & marks feed item acknowledged
  await page.getByTestId("coaching-ack-srv-form-1").click();
  await expect(page.getByTestId("coaching-toast-form_reminder")).toHaveCount(0);
  await expect(page.getByTestId("coaching-unread-badge")).toContainText("2 live alerts");
  await expect(page.getByTestId("coaching-acknowledged-pill")).toHaveCount(1);

  // 4. Filter by Peers -> shows only peer encouragement
  await page.getByTestId("coaching-filter-peer_encouragement").click();
  await expect(page.getByTestId("coaching-feed-item")).toHaveCount(1);
  await expect(page.getByTestId("coaching-feed-item")).toContainText("Tessa (Morning Crew)");
  await page.getByTestId("coaching-filter-all").click();

  // 5. Compose & send a custom peer encouragement over WebSocket
  await page.getByTestId("coaching-kind-select").selectOption("peer_encouragement");
  await page.getByTestId("coaching-sender-input").fill("Jordan");
  await page.getByTestId("coaching-message-input").fill("Keep that steady cadence — proud of you!");
  await page.getByTestId("coaching-send-btn").click();
  await expect(page.getByTestId("coaching-feed-list")).toContainText("Keep that steady cadence — proud of you!");

  // 6. Mute popups hides live toast stack while keeping feed visible
  await page.getByTestId("coaching-mute-toggle").click();
  await expect(page.getByTestId("coaching-toast-stack")).toHaveCount(0);
  await expect(page.getByTestId("coaching-feed-list")).toBeVisible();

  // Confirm WebSocket protocol messages were exchanged bi-directionally
  expect(sentMessages.some((m) => m.type === "coaching:send")).toBe(true);
  expect(sentMessages.some((m) => m.type === "coaching:ack")).toBe(true);

  // 7. Mobile viewport overflow check
  await page.setViewportSize({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
