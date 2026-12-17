import { beforeEach, describe, expect, it, vi } from "vitest";

type MockWorkoutRow = {
  user_id: string;
  day_key: string;
  local_date: string;
  notes: unknown;
  completed: boolean;
};

type MockTelemetryRow = {
  user_id: string;
  session_id: string;
  event_type: string;
  idempotency_key: string;
  bpm: number | null;
  zone_number: number | null;
};

type MockReceiptRow = {
  user_id: string;
  idempotency_key: string;
  entity_type: string;
  synced_at: string;
};

const db = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000777" as string | null,
  workoutLogs: new Map<string, MockWorkoutRow>(),
  telemetryEvents: new Map<string, MockTelemetryRow>(),
  receipts: new Map<string, MockReceiptRow>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "cw_session" && db.sessionUserId ? { value: "valid-sync-token" } : undefined,
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && db.sessionUserId ? { sub: db.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/db")>();
  return {
    ...actual,
    sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?").replace(/\s+/g, " ").trim();

      if (q.startsWith("CREATE TABLE") || q.startsWith("CREATE UNIQUE INDEX")) {
        return [];
      }

      if (q.startsWith("SELECT idempotency_key, entity_type, synced_at FROM offline_sync_receipts")) {
        const userId = String(values[0]);
        return Array.from(db.receipts.values()).filter((r) => r.user_id === userId);
      }

      if (q.startsWith("SELECT idempotency_key FROM offline_sync_receipts")) {
        const key = `${values[0]}:${values[1]}`;
        const row = db.receipts.get(key);
        return row ? [{ idempotency_key: row.idempotency_key }] : [];
      }

      if (q.startsWith("INSERT INTO workout_logs")) {
        const [userId, dayKey, localDate, notesJson, completed] = values as [
          string,
          string,
          string,
          string,
          boolean,
        ];
        db.workoutLogs.set(`${userId}:${dayKey}:${localDate}`, {
          user_id: userId,
          day_key: dayKey,
          local_date: localDate,
          notes: JSON.parse(notesJson),
          completed,
        });
        return [];
      }

      if (q.startsWith("INSERT INTO workout_telemetry_events")) {
        const [userId, sessionId, eventType, idemKey, bpm, zoneNumber] = values as [
          string,
          string,
          string,
          string,
          number | null,
          number | null,
        ];
        const composite = `${userId}:${idemKey}`;
        if (!db.telemetryEvents.has(composite)) {
          db.telemetryEvents.set(composite, {
            user_id: userId,
            session_id: sessionId,
            event_type: eventType,
            idempotency_key: idemKey,
            bpm,
            zone_number: zoneNumber,
          });
        }
        return [];
      }

      if (q.startsWith("INSERT INTO offline_sync_receipts")) {
        const [userId, idemKey, entityType] = values as [string, string, string];
        db.receipts.set(`${userId}:${idemKey}`, {
          user_id: userId,
          idempotency_key: idemKey,
          entity_type: entityType,
          synced_at: "2026-12-17T06:00:00.000Z",
        });
        return [];
      }

      return [];
    },
  };
});

import { GET as getSyncStatus, POST as postSyncBatch } from "../../src/app/api/sync/route";
import { BackgroundSyncWorker, OfflineSyncEngine, type BatchSyncResponse } from "../../src/lib/sync";
import { getTelemetrySessionHub } from "../../src/lib/telemetry-ws";

describe("BackgroundSyncWorker + /api/sync Neon PostgreSQL Batch Persistence", () => {
  beforeEach(() => {
    db.sessionUserId = "00000000-0000-4000-8000-000000000777";
    db.workoutLogs.clear();
    db.telemetryEvents.clear();
    db.receipts.clear();
    getTelemetrySessionHub().clearAll();
  });

  it("flushes queued SQLite workout logs, telemetry updates, and coaching cues in a prioritized batch to Neon PostgreSQL on connection recovery", async () => {
    let online = false;
    const engine = new OfflineSyncEngine({
      isOnline: () => online,
      driverOptions: { preferNativeNode: true, sqliteFilePath: ":memory:" },
    });

    const worker = new BackgroundSyncWorker({
      engine,
      useWebWorker: false,
      batchSize: 25,
      batchTransport: async (mutations): Promise<BatchSyncResponse> => {
        const res = await postSyncBatch(
          new Request("http://localhost/api/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mutations }),
          }),
        );
        const json = (await res.json()) as BatchSyncResponse;
        return { ...json, ok: res.ok, status: res.status };
      },
    });

    // Queue mutations while disconnected from network
    await engine.enqueueTelemetryUpdate(
      { type: "metric:sample", sessionId: "wk-neon-1", bpm: 134, cadenceRpm: 86, timestampMs: 1_000 },
      { idempotencyKey: "tel-neon-1", nowMs: 1_000 },
    );
    await engine.enqueueTelemetryUpdate(
      {
        type: "coaching:send",
        sessionId: "wk-neon-1",
        kind: "peer_encouragement",
        senderName: "Maya",
        message: "Strong recovery finish!",
      },
      { idempotencyKey: "coach-neon-1", nowMs: 1_500 },
    );
    await engine.enqueueWorkoutLog(
      {
        dayKey: "day-2",
        localDate: "2026-12-17",
        week: 2,
        experience: "Intermediate",
        exercises: [{ name: "Dumbbell Row", sets: 4, reps: 10 }],
        completed: true,
      },
      { nowMs: 2_000 },
    );

    // Offline attempt skips cleanly without touching Neon
    const offlineReport = await worker.triggerSync({ nowMs: 3_000 });
    expect(offlineReport.skippedOffline).toBe(true);
    expect(offlineReport.remaining).toBe(3);
    expect(db.workoutLogs.size).toBe(0);
    expect(db.telemetryEvents.size).toBe(0);

    // Connection recovers -> BackgroundSyncWorker flushes batch into Neon PostgreSQL
    online = true;
    const recoveredReport = await worker.triggerSync({ nowMs: 4_000 });
    expect(recoveredReport.skippedOffline).toBe(false);
    expect(recoveredReport.usedBatchEndpoint).toBe(true);
    expect(recoveredReport.batches).toBe(1);
    expect(recoveredReport.synced).toBe(3);
    expect(recoveredReport.remaining).toBe(0);

    // Confirm Neon PostgreSQL tables received exact persisted rows
    expect(db.workoutLogs.size).toBe(1);
    const savedWorkout = Array.from(db.workoutLogs.values())[0];
    expect(savedWorkout.day_key).toBe("day-2");
    expect(savedWorkout.completed).toBe(true);

    expect(db.telemetryEvents.size).toBe(2);
    const sampleEvent = db.telemetryEvents.get("00000000-0000-4000-8000-000000000777:tel-neon-1");
    expect(sampleEvent?.bpm).toBe(134);
    expect(sampleEvent?.zone_number).toBe(3);

    // Replay the exact same telemetry idempotencyKey -> deduplicated cleanly as `duplicate`
    await engine.enqueueTelemetryUpdate(
      { type: "metric:sample", sessionId: "wk-neon-1", bpm: 134, timestampMs: 1_000 },
      { idempotencyKey: "tel-neon-1", nowMs: 5_000 },
    );
    const replayReport = await worker.triggerSync({ nowMs: 6_000 });
    expect(replayReport.duplicates).toBe(1);
    expect(replayReport.remaining).toBe(0);
    expect(db.telemetryEvents.size).toBe(2); // Zero duplicate rows in Neon

    // GET /api/sync confirms persisted receipts
    const statusRes = await getSyncStatus();
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as { syncedCount: number; lastSyncedAt: string };
    expect(statusJson.syncedCount).toBe(3);
    expect(statusJson.lastSyncedAt).toBe("2026-12-17T06:00:00.000Z");

    worker.stop();
    await engine.close();
  });

  it("handles transient 503 Neon outage with retry recovery and isolates rejected mutations to dead_letter", async () => {
    const engine = new OfflineSyncEngine({
      isOnline: () => true,
      driverOptions: { preferNativeNode: false, persistBrowser: false },
    });

    let failOnce = true;
    const worker = new BackgroundSyncWorker({
      engine,
      useWebWorker: false,
      batchTransport: async (mutations): Promise<BatchSyncResponse> => {
        if (failOnce) {
          failOnce = false;
          return { ok: false, status: 503, error: "Neon pool busy" };
        }
        const res = await postSyncBatch(
          new Request("http://localhost/api/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mutations }),
          }),
        );
        const json = (await res.json()) as BatchSyncResponse;
        return { ...json, ok: res.ok, status: res.status };
      },
    });

    await engine.enqueueTelemetryUpdate(
      { type: "metric:sample", sessionId: "wk-mix", bpm: 128 },
      { idempotencyKey: "valid-sample", nowMs: 1_000 },
    );
    await engine.enqueueTelemetryUpdate(
      { type: "metric:sample", sessionId: "wk-mix", bpm: 999 }, // Invalid BPM -> rejected by /api/sync
      { idempotencyKey: "invalid-sample", nowMs: 1_001 },
    );

    // 1st attempt hits transient 503 -> both marked failed with backoff
    const first = await worker.triggerSync({ nowMs: 2_000 });
    expect(first.failed).toBe(2);
    expect(worker.getSnapshot().lastError).toContain("Neon pool busy");

    // 2nd attempt after backoff window -> valid syncs to Neon, invalid dead-letters cleanly
    const second = await worker.triggerSync({ nowMs: Date.now() + 10_000 });
    expect(second.synced).toBe(1);
    expect(second.deadLettered).toBe(1);
    expect(second.remaining).toBe(0);

    const stats = await engine.getStats();
    expect(stats.synced).toBe(1);
    expect(stats.deadLetter).toBe(1);

    worker.stop();
    await engine.close();
  });

  it("enforces 401 unauthenticated rejection and 400 batch size limit on /api/sync", async () => {
    db.sessionUserId = null;
    const unauth = await postSyncBatch(
      new Request("http://localhost/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mutations: [] }),
      }),
    );
    expect(unauth.status).toBe(401);

    db.sessionUserId = "00000000-0000-4000-8000-000000000777";
    const oversizedBatch = Array.from({ length: 51 }, (_, i) => ({
      id: `m-${i}`,
      entityType: "telemetry_sample",
      idempotencyKey: `k-${i}`,
      payload: { type: "metric:sample", sessionId: "s", bpm: 120 },
    }));
    const tooLarge = await postSyncBatch(
      new Request("http://localhost/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mutations: oversizedBatch }),
      }),
    );
    expect(tooLarge.status).toBe(400);
  });
});
