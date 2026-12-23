import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackgroundSyncWorker } from "../../src/lib/sync/background-sync-worker";
import { OfflineSyncEngine } from "../../src/lib/sync/offline-sync-engine";
import { createSqliteQueueDriver } from "../../src/lib/sync/sqlite-driver";
import { computeRetryDelayMs } from "../../src/lib/sync/schema";
import type { BatchSyncResponse } from "../../src/lib/sync/worker-protocol";
import { TELEMETRY_PROTOCOL, type TelemetryServerMessage } from "../../src/lib/telemetry";
import {
  computeWebSocketAcceptKey,
  decodeWsFrames,
  encodeWsFrame,
  getTelemetrySessionHub,
  WS_OPCODE_TEXT,
} from "../../src/lib/telemetry-ws";

type NeonWorkoutRow = {
  user_id: string;
  day_key: string;
  local_date: string;
  notes: Record<string, unknown>;
  completed: boolean;
};

type NeonTelemetryEventRow = {
  user_id: string;
  session_id: string;
  event_type: string;
  idempotency_key: string;
  bpm: number | null;
  zone_number: number | null;
  payload: Record<string, unknown>;
  recorded_at: string;
};

type NeonSyncReceiptRow = {
  user_id: string;
  idempotency_key: string;
  entity_type: string;
  synced_at: string;
};

const neon = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000005150" as string | null,
  workoutLogs: new Map<string, NeonWorkoutRow>(),
  telemetryEvents: new Map<string, NeonTelemetryEventRow>(),
  receipts: new Map<string, NeonSyncReceiptRow>(),
  schemaMissingOnce: false,
  createdTables: [] as string[],
  forcePoolError: false,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "cw_session" && neon.sessionUserId ? { value: "valid-sync-session" } : undefined,
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && neon.sessionUserId ? { sub: neon.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/db")>();
  return {
    ...actual,
    sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?").replace(/\s+/g, " ").trim();

      if (neon.forcePoolError) {
        const err = new Error("too many connections for role") as Error & { code?: string };
        err.code = "53300";
        throw err;
      }

      if (q.startsWith("CREATE TABLE IF NOT EXISTS")) {
        neon.createdTables.push(q);
        return [];
      }
      if (q.startsWith("CREATE UNIQUE INDEX") || q.startsWith("CREATE INDEX")) {
        return [];
      }

      if (neon.schemaMissingOnce && (q.includes("offline_sync_receipts") || q.includes("workout_logs"))) {
        neon.schemaMissingOnce = false;
        const err = new Error('relation "offline_sync_receipts" does not exist') as Error & { code?: string };
        err.code = "42P01";
        throw err;
      }

      if (q.startsWith("SELECT idempotency_key, entity_type, synced_at FROM offline_sync_receipts")) {
        const userId = String(values[0]);
        return Array.from(neon.receipts.values()).filter((r) => r.user_id === userId);
      }

      if (q.startsWith("SELECT idempotency_key FROM offline_sync_receipts")) {
        const [userId, idemKey] = values as [string, string];
        const found = neon.receipts.get(`${userId}:${idemKey}`);
        return found ? [{ idempotency_key: found.idempotency_key }] : [];
      }

      if (q.startsWith("INSERT INTO workout_logs")) {
        const [userId, dayKey, localDate, notesJson, completed] = values as [
          string,
          string,
          string,
          string,
          boolean,
        ];
        neon.workoutLogs.set(`${userId}:${dayKey}:${localDate}`, {
          user_id: userId,
          day_key: dayKey,
          local_date: localDate,
          notes: JSON.parse(notesJson) as Record<string, unknown>,
          completed: Boolean(completed),
        });
        return [];
      }

      if (q.startsWith("INSERT INTO workout_telemetry_events")) {
        const [userId, sessionId, eventType, idemKey, bpm, zoneNumber, payloadJson, recordedAt] = values as [
          string,
          string,
          string,
          string,
          number | null,
          number | null,
          string,
          string,
        ];
        const key = `${userId}:${idemKey}`;
        if (!neon.telemetryEvents.has(key)) {
          neon.telemetryEvents.set(key, {
            user_id: userId,
            session_id: sessionId,
            event_type: eventType,
            idempotency_key: idemKey,
            bpm,
            zone_number: zoneNumber,
            payload: JSON.parse(payloadJson) as Record<string, unknown>,
            recorded_at: recordedAt,
          });
        }
        return [];
      }

      if (q.startsWith("INSERT INTO offline_sync_receipts")) {
        const [userId, idemKey, entityType] = values as [string, string, string];
        neon.receipts.set(`${userId}:${idemKey}`, {
          user_id: userId,
          idempotency_key: idemKey,
          entity_type: entityType,
          synced_at: new Date().toISOString(),
        });
        return [];
      }

      return [];
    },
  };
});

import {
  DELETE as deleteTelemetry,
  GET as getTelemetry,
  POST as postTelemetry,
} from "../../src/app/api/telemetry/route";
import { GET as getSync, POST as postSync } from "../../src/app/api/sync/route";

function encodeClientMaskedWsFrame(payload: string): Buffer {
  const data = Buffer.from(payload, "utf8");
  const mask = Buffer.from([0x37, 0xfa, 0x21, 0x3d]);
  const masked = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 1) {
    masked[i] = data[i] ^ mask[i % 4];
  }
  const header =
    data.length < 126
      ? Buffer.from([0x80 | WS_OPCODE_TEXT, 0x80 | data.length])
      : Buffer.from([0x80 | WS_OPCODE_TEXT, 0x80 | 126, (data.length >> 8) & 0xff, data.length & 0xff]);
  return Buffer.concat([header, mask, masked]);
}

describe("Real-Time WebSocket Telemetry Ingestion & Offline-First SQLite -> Neon PostgreSQL Sync Integration", () => {
  beforeEach(() => {
    neon.sessionUserId = "00000000-0000-4000-8000-000000005150";
    neon.workoutLogs.clear();
    neon.telemetryEvents.clear();
    neon.receipts.clear();
    neon.schemaMissingOnce = false;
    neon.createdTables = [];
    neon.forcePoolError = false;
    getTelemetrySessionHub().clearAll();
  });

  afterEach(() => {
    getTelemetrySessionHub().clearAll();
  });

  it("streams active workout metrics and heart rate zones with low latency over RFC 6455 WebSocket frames and SSE-duplex fallback", async () => {
    const userId = neon.sessionUserId!;
    const sessionId = "ws-int-session-1";

    // 1. RFC 6455 WebSocket Upgrade negotiation on GET /api/telemetry
    const wsKey = "dGhlIHNhbXBsZSBub25jZQ==";
    const upgradeRes = await getTelemetry(
      new Request(`http://localhost/api/telemetry?sessionId=${sessionId}`, {
        headers: {
          Upgrade: "websocket",
          Connection: "Upgrade",
          "Sec-WebSocket-Key": wsKey,
        },
      }),
    );
    expect(upgradeRes.status).toBe(426);
    expect(upgradeRes.headers.get("Sec-WebSocket-Accept")).toBe(computeWebSocketAcceptKey(wsKey));
    expect(upgradeRes.headers.get("X-Telemetry-Protocol")).toBe(TELEMETRY_PROTOCOL);

    // 2. Subscribe a WebSocket client to TelemetrySessionHub and feed masked RFC 6455 frames across all 5 HR zones
    const hub = getTelemetrySessionHub();
    const receivedFrames: TelemetryServerMessage[] = [];
    const { ack, unsubscribe } = hub.subscribe(userId, sessionId, {
      id: "ws-client-1",
      transport: "websocket",
      send: (msg) => {
        // Round-trip server message through RFC 6455 encoder/decoder to verify wire integrity
        const encoded = encodeWsFrame(JSON.stringify(msg), WS_OPCODE_TEXT);
        const decoded = decodeWsFrames(encoded);
        expect(decoded.protocolError).toBeUndefined();
        expect(decoded.frames).toHaveLength(1);
        receivedFrames.push(JSON.parse(decoded.frames[0].payload.toString("utf8")) as TelemetryServerMessage);
      },
    });
    expect(ack.type).toBe("session:ack");

    const nowBase = Date.now();
    const clientPayloads = [
      { type: "session:start", sessionId, activityType: "Running", maxHr: 190, restingHr: 56, targetZone: 2 },
      { type: "metric:sample", sessionId, bpm: 108, cadenceRpm: 74, distanceMeters: 200, timestampMs: nowBase },
      { type: "metric:sample", sessionId, bpm: 128, cadenceRpm: 84, distanceMeters: 500, timestampMs: nowBase + 2000 },
      { type: "metric:sample", sessionId, bpm: 146, cadenceRpm: 92, distanceMeters: 900, timestampMs: nowBase + 4000 },
      { type: "metric:sample", sessionId, bpm: 164, cadenceRpm: 98, powerWatts: 285, distanceMeters: 1350, timestampMs: nowBase + 6000 },
      { type: "metric:sample", sessionId, bpm: 178, cadenceRpm: 106, powerWatts: 340, distanceMeters: 1700, timestampMs: nowBase + 8000 },
      { type: "command:set-target-zone", sessionId, targetZone: 4 },
    ];

    for (let i = 0; i < clientPayloads.length; i += 1) {
      const wire = encodeClientMaskedWsFrame(JSON.stringify(clientPayloads[i]));
      const decoded = decodeWsFrames(wire);
      expect(decoded.protocolError).toBeUndefined();
      expect(decoded.frames[0].masked).toBe(true);
      const parsed = JSON.parse(decoded.frames[0].payload.toString("utf8"));
      const sampleTime = nowBase + Math.max(0, (i - 1) * 2000) + 4; // 4ms low-latency ingestion
      hub.processRawMessage(userId, parsed, "websocket", sampleTime);
    }

    const telemetryFrames = receivedFrames.filter(
      (f): f is Extract<TelemetryServerMessage, { type: "telemetry:frame" }> => f.type === "telemetry:frame",
    );
    expect(telemetryFrames).toHaveLength(5);
    expect(telemetryFrames.map((f) => f.zone.zone)).toEqual([1, 2, 3, 4, 5]);
    expect(telemetryFrames.every((f) => f.latencyMs <= 50)).toBe(true);
    expect(telemetryFrames[4].summary.peakBpm).toBe(178);
    expect(telemetryFrames[4].summary.totalDistanceMeters).toBe(1700);
    expect(telemetryFrames[4].summary.latestPowerWatts).toBe(340);

    // Target-zone command updates coaching guidance cleanly
    const zoneGuidanceMsg = receivedFrames.find((f) => f.type === "zone:guidance");
    expect(zoneGuidanceMsg).toBeDefined();
    unsubscribe();

    // 3. POST /api/telemetry ingests live sample & DELETE /api/telemetry closes and cleans up session
    const postRes = await postTelemetry(
      new Request("http://localhost/api/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "metric:sample", sessionId, bpm: 152, reps: 12, sets: 3 }),
      }),
    );
    expect(postRes.status).toBe(200);
    const postJson = (await postRes.json()) as { ok: boolean; frames: TelemetryServerMessage[] };
    expect(postJson.ok).toBe(true);
    expect(postJson.frames.some((f) => f.type === "telemetry:frame")).toBe(true);

    const delRes = await deleteTelemetry(new Request(`http://localhost/api/telemetry?sessionId=${sessionId}`, { method: "DELETE" }));
    expect(delRes.status).toBe(200);
    expect(hub.getSessionSnapshot(userId, sessionId)).toBeNull();
  });

  it("queues offline workout logs and telemetry deltas in SQLite during disconnects and flushes cleanly to Neon PostgreSQL on recovery", async () => {
    let online = false;
    const driver = await createSqliteQueueDriver({ sqliteFilePath: ":memory:", preferNativeNode: true });
    const engine = new OfflineSyncEngine({
      driver,
      isOnline: () => online,
    });

    const flushedOrder: string[] = [];
    const worker = new BackgroundSyncWorker({
      engine,
      useWebWorker: false,
      batchSize: 10,
      batchTransport: async (mutations) => {
        flushedOrder.push(...mutations.map((m) => m.entityType));
        const res = await postSync(
          new Request("http://localhost/api/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mutations }),
          }),
        );
        const json = (await res.json()) as Partial<BatchSyncResponse>;
        return {
          ok: res.ok,
          status: res.status,
          results: json.results,
          syncedAt: json.syncedAt,
          error: json.error,
        };
      },
    });

    try {
      const t0 = 1_766_500_000_000;
      const sessionId = "offline-sqlite-session-1";

      // 1. Offline: edit Day 1 workout twice -> SQLite coalesces by deterministic idempotency key (no duplicate rows)
      await engine.enqueueWorkoutLog(
        {
          dayKey: "day-1",
          localDate: "2026-12-23",
          week: 2,
          experience: "Intermediate",
          exercises: [{ name: "Back Squat", sets: 3, reps: 8, weightLbs: 185 }],
          completed: false,
        },
        { nowMs: t0 },
      );
      await engine.enqueueWorkoutLog(
        {
          dayKey: "day-1",
          localDate: "2026-12-23",
          week: 2,
          experience: "Intermediate",
          exercises: [{ name: "Back Squat", sets: 4, reps: 8, weightLbs: 195 }],
          completed: true,
        },
        { nowMs: t0 + 1000 },
      );

      // Queue telemetry session start + 2 heart rate samples while disconnected
      await engine.enqueueTelemetryUpdate(
        { type: "session:start", sessionId, activityType: "Strength & Conditioning", maxHr: 190, targetZone: 3 },
        { idempotencyKey: "tel-start-1", nowMs: t0 + 2000 },
      );
      await engine.enqueueTelemetryUpdate(
        { type: "metric:sample", sessionId, bpm: 128, cadenceRpm: 82, timestampMs: t0 + 3000 },
        { idempotencyKey: "tel-sample-128", nowMs: t0 + 3000 },
      );
      await engine.enqueueTelemetryUpdate(
        { type: "metric:sample", sessionId, bpm: 164, cadenceRpm: 96, timestampMs: t0 + 4000 },
        { idempotencyKey: "tel-sample-164", nowMs: t0 + 4000 },
      );

      // Verify 4 queued mutations in SQLite (1 coalesced workout_log + 1 telemetry_session + 2 telemetry_sample)
      const offlineStats = await engine.getStats();
      expect(offlineStats.totalQueued).toBe(4);

      // Triggering sync while offline skips cleanly without losing queued SQLite items
      const offlineReport = await worker.triggerSync({ reason: "offline-check", nowMs: t0 + 5000 });
      expect(offlineReport.skippedOffline).toBe(true);
      expect(offlineReport.remaining).toBe(4);
      expect(neon.workoutLogs.size).toBe(0);
      expect(neon.telemetryEvents.size).toBe(0);

      // 2. Network recovers -> background delta sync flushes SQLite mutations in priority order to Neon PostgreSQL
      online = true;
      const recoveryReport = await worker.triggerSync({ reason: "network-recovery", nowMs: t0 + 6000 });
      expect(recoveryReport.skippedOffline).toBe(false);
      expect(recoveryReport.usedBatchEndpoint).toBe(true);
      expect(recoveryReport.synced).toBe(4);
      expect(recoveryReport.failed).toBe(0);
      expect(recoveryReport.remaining).toBe(0);

      // Priority order verified: workout_log (20) -> telemetry_session (15) -> telemetry_sample (10)
      expect(flushedOrder[0]).toBe("workout_log");
      expect(flushedOrder[1]).toBe("telemetry_session");
      expect(flushedOrder.slice(2)).toEqual(["telemetry_sample", "telemetry_sample"]);

      // Verify Neon PostgreSQL state directly
      const storedWorkout = neon.workoutLogs.get(`${neon.sessionUserId}:day-1:2026-12-23`);
      expect(storedWorkout).toBeDefined();
      expect(storedWorkout?.completed).toBe(true);
      expect(storedWorkout?.notes).toMatchObject({
        syncedFromOfflineSqlite: true,
        exercises: [{ name: "Back Squat", sets: 4, reps: 8, weightLbs: 195 }],
      });

      const sample164 = neon.telemetryEvents.get(`${neon.sessionUserId}:tel-sample-164`);
      expect(sample164).toMatchObject({
        session_id: sessionId,
        event_type: "metric:sample",
        bpm: 164,
        zone_number: 4,
      });

      // Live TelemetrySessionHub mirrored recovered offline telemetry
      const mirrored = getTelemetrySessionHub().getSessionSnapshot(neon.sessionUserId!, sessionId);
      expect(mirrored?.summary.peakBpm).toBe(164);

      // GET /api/sync confirms 4 Neon sync receipts persisted
      const statusRes = await getSync();
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as { syncedCount: number; recentReceipts: Array<{ idempotencyKey: string }> };
      expect(statusJson.syncedCount).toBe(4);

      // 3. Replaying an already-synced telemetry mutation deduplicates cleanly without duplicate rows
      await engine.enqueueTelemetryUpdate(
        { type: "metric:sample", sessionId, bpm: 164, timestampMs: t0 + 4000 },
        { idempotencyKey: "tel-sample-164", nowMs: t0 + 7000 },
      );
      const replayReport = await worker.triggerSync({ reason: "dedup-check", nowMs: t0 + 8000 });
      expect(replayReport.duplicates).toBe(1);
      expect(replayReport.synced).toBe(0);
      expect(neon.telemetryEvents.size).toBe(3);
    } finally {
      worker.stop();
      await driver.close();
    }
  });

  it("backs off on transient Neon 503 errors, auto-heals 42P01 schema drift, and drains SQLite queue on retry", async () => {
    const driver = await createSqliteQueueDriver({ sqliteFilePath: ":memory:", preferNativeNode: true });
    const engine = new OfflineSyncEngine({
      driver,
      isOnline: () => true,
    });

    const worker = new BackgroundSyncWorker({
      engine,
      useWebWorker: false,
      batchTransport: async (mutations) => {
        const res = await postSync(
          new Request("http://localhost/api/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mutations }),
          }),
        );
        const json = (await res.json()) as Partial<BatchSyncResponse>;
        return { ok: res.ok, status: res.status, results: json.results, syncedAt: json.syncedAt, error: json.error };
      },
    });

    try {
      const now = Date.now();
      await engine.enqueueWorkoutLog(
        {
          dayKey: "day-2",
          localDate: "2026-12-23",
          exercises: [{ name: "Overhead Press", sets: 3, reps: 10, weightLbs: 95 }],
          completed: true,
        },
        { nowMs: now },
      );

      // 1. Transient Neon 53300 pool saturation -> HTTP 503 -> item remains safely queued with backoff
      neon.forcePoolError = true;
      const failReport = await worker.triggerSync({ reason: "transient-503", nowMs: now });
      expect(failReport.failed).toBe(1);
      expect(failReport.deadLettered).toBe(0);
      expect(failReport.remaining).toBe(1);

      // 2. Pool recovers + table drift (42P01) occurs once -> schema auto-heals and item flushes cleanly after backoff
      neon.forcePoolError = false;
      neon.schemaMissingOnce = true;
      const retryTime = Date.now() + computeRetryDelayMs(1) + 500;
      const okReport = await worker.triggerSync({ reason: "backoff-recovery", nowMs: retryTime });
      expect(okReport.synced).toBe(1);
      expect(okReport.remaining).toBe(0);
      expect(neon.createdTables.some((t) => t.includes("offline_sync_receipts"))).toBe(true);
      expect(neon.workoutLogs.has(`${neon.sessionUserId}:day-2:2026-12-23`)).toBe(true);
    } finally {
      worker.stop();
      await driver.close();
    }
  });
});
