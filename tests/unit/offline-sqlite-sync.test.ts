import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  BrowserIndexedDbSqliteDriver,
  computeRetryDelayMs,
  createSqliteQueueDriver,
  OFFLINE_SQLITE_DDL,
  OfflineSyncEngine,
  type OfflineSyncQueueItem,
} from "../../src/lib/sync";

const tempDirs: string[] = [];

function createTempSqlitePath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cw-sqlite-sync-"));
  tempDirs.push(dir);
  return path.join(dir, "offline-queue.sqlite");
}

afterEach(() => {
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore Windows lock cleanup */
    }
  }
});

describe("Offline-First SQLite Storage Engine (web/src/lib/sync)", () => {
  it("defines valid SQLite DDL and deterministic exponential retry backoff", () => {
    expect(OFFLINE_SQLITE_DDL.length).toBeGreaterThanOrEqual(4);
    expect(OFFLINE_SQLITE_DDL[0]).toContain("CREATE TABLE IF NOT EXISTS offline_sync_queue");
    expect(computeRetryDelayMs(1)).toBe(2000);
    expect(computeRetryDelayMs(2)).toBe(4000);
    expect(computeRetryDelayMs(3)).toBe(8000);
    expect(computeRetryDelayMs(10)).toBe(60000);
  });

  it("queues workout logs and telemetry updates while offline, coalesces duplicates, and drains in priority+FIFO order on reconnect", async () => {
    const dbPath = createTempSqlitePath();
    let online = false;
    const delivered: Array<{ endpoint: string; idempotencyKey: string; entityType: string; payload: Record<string, unknown> }> = [];

    const engine = new OfflineSyncEngine({
      isOnline: () => online,
      driverOptions: { sqliteFilePath: dbPath, preferNativeNode: true },
      transport: async (item: OfflineSyncQueueItem) => {
        delivered.push({
          endpoint: item.endpoint,
          idempotencyKey: item.idempotencyKey,
          entityType: item.entityType,
          payload: JSON.parse(item.payloadJson) as Record<string, unknown>,
        });
        return { ok: true, status: 200 };
      },
    });

    const driver = await engine.ready();
    // On Node 22.5+/26 uses real native node:sqlite; on Node 20 falls back cleanly to memory-sqlite
    expect(["node-sqlite", "memory-sqlite"]).toContain(driver.driverKind);

    // 1. Queue telemetry samples first (priority 10)
    await engine.enqueueTelemetryUpdate(
      { type: "metric:sample", sessionId: "wk-off-1", bpm: 128, timestampMs: 1_000 },
      { idempotencyKey: "tel-sample-1", nowMs: 1_000 },
    );
    await engine.enqueueTelemetryUpdate(
      { type: "metric:sample", sessionId: "wk-off-1", bpm: 152, timestampMs: 2_000 },
      { idempotencyKey: "tel-sample-2", nowMs: 2_000 },
    );

    // 2. Queue workout log twice for same day -> must coalesce via UNIQUE(idempotency_key)
    await engine.enqueueWorkoutLog(
      { dayKey: "day-1", localDate: "2026-12-17", exercises: [{ name: "Goblet Squat", sets: 3 }], completed: false },
      { nowMs: 3_000 },
    );
    await engine.enqueueWorkoutLog(
      { dayKey: "day-1", localDate: "2026-12-17", exercises: [{ name: "Goblet Squat", sets: 4 }], completed: true },
      { nowMs: 4_000 },
    );

    // Offline flush skips without touching transport
    const offlineFlush = await engine.flush({ nowMs: 5_000 });
    expect(offlineFlush.skippedOffline).toBe(true);
    expect(offlineFlush.remaining).toBe(3); // 1 coalesced workout_log + 2 telemetry_sample
    expect(delivered).toHaveLength(0);

    // Persist durability check on real SQLite file across close/reopen
    if (driver.driverKind === "node-sqlite") {
      await engine.close();
      expect(fs.existsSync(dbPath)).toBe(true);

      const reopened = new OfflineSyncEngine({
        isOnline: () => true,
        driverOptions: { sqliteFilePath: dbPath, preferNativeNode: true },
        transport: async (item) => {
          delivered.push({
            endpoint: item.endpoint,
            idempotencyKey: item.idempotencyKey,
            entityType: item.entityType,
            payload: JSON.parse(item.payloadJson) as Record<string, unknown>,
          });
          return { ok: true, status: 200 };
        },
      });

      const statsBefore = await reopened.getStats();
      expect(statsBefore.pending).toBe(3);

      const flushRes = await reopened.flush({ nowMs: 6_000 });
      expect(flushRes.skippedOffline).toBe(false);
      expect(flushRes.synced).toBe(3);
      expect(flushRes.remaining).toBe(0);

      // Workout log (priority 20) flushes FIRST with coalesced `completed: true`, then telemetry samples in FIFO order
      expect(delivered[0].entityType).toBe("workout_log");
      expect(delivered[0].payload.completed).toBe(true);
      expect(delivered[1].payload.bpm).toBe(128);
      expect(delivered[2].payload.bpm).toBe(152);

      const pruned = await reopened.pruneSynced(0);
      expect(pruned).toBe(3);
      await reopened.close();
    } else {
      online = true;
      const flushRes = await engine.flush({ nowMs: 6_000 });
      expect(flushRes.synced).toBe(3);
      expect(delivered[0].entityType).toBe("workout_log");
      expect(delivered[0].payload.completed).toBe(true);
      await engine.close();
    }
  });

  it("handles transient 503 backoff retries, permanent 400 dead-lettering, and retryFailed recovery", async () => {
    const driver = new BrowserIndexedDbSqliteDriver({ persistBrowser: false });
    await driver.init();

    let attempt = 0;
    const engine = new OfflineSyncEngine({
      driver,
      isOnline: () => true,
      transport: async (item) => {
        if (item.idempotencyKey === "bad-payload") {
          return { ok: false, status: 400, error: "Invalid exercise payload" };
        }
        attempt += 1;
        if (attempt === 1) {
          return { ok: false, status: 503, error: "Database busy" };
        }
        return { ok: true, status: 200 };
      },
    });

    await engine.enqueueTelemetryUpdate(
      { type: "metric:sample", sessionId: "wk-retry", bpm: 140 },
      { idempotencyKey: "transient-sample", nowMs: 1_000 },
    );
    await engine.enqueueTelemetryUpdate(
      { type: "metric:sample", sessionId: "wk-retry", bpm: 999 },
      { idempotencyKey: "bad-payload", nowMs: 1_001 },
    );

    const first = await engine.flush({ nowMs: 2_000 });
    expect(first.failed).toBe(1);
    expect(first.deadLettered).toBe(1);

    const midStats = await engine.getStats();
    expect(midStats.failed).toBe(1);
    expect(midStats.deadLetter).toBe(1);

    // Retry resets failed/dead-lettered or recovers transient item cleanly
    const recovered = await engine.retryFailed();
    expect(recovered.synced).toBe(1);
    expect(recovered.deadLettered).toBe(1);

    const finalStats = await engine.getStats();
    expect(finalStats.synced).toBe(1);
    expect(finalStats.deadLetter).toBe(1);
    expect(finalStats.totalQueued).toBe(0);

    await engine.close();
  });

  it("initializes cleanly via createSqliteQueueDriver factory", async () => {
    const driver = await createSqliteQueueDriver({ preferNativeNode: false, persistBrowser: false });
    const stats = await driver.getStats();
    expect(stats.driverKind).toBe("memory-sqlite");
    expect(stats.totalQueued).toBe(0);
    await driver.close();
  });
});
