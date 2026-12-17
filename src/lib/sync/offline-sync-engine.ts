import {
  computeRetryDelayMs,
  DEFAULT_PRIORITY_BY_ENTITY,
  generateQueueId,
  type EnqueueSyncInput,
  type OfflineSyncEntityType,
  type OfflineSyncQueueItem,
  type OfflineSyncStats,
  type SyncFlushResult,
} from "./schema";
import { createSqliteQueueDriver, type SqliteQueueDriver } from "./sqlite-driver";

export type SyncTransportFn = (item: OfflineSyncQueueItem) => Promise<{ ok: boolean; status: number; error?: string }>;

export type OfflineSyncListener = (snapshot: {
  online: boolean;
  syncing: boolean;
  stats: OfflineSyncStats;
}) => void;

const defaultFetchTransport: SyncTransportFn = async (item) => {
  const res = await fetch(item.endpoint, {
    method: item.method,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "X-Idempotency-Key": item.idempotencyKey,
      "X-Offline-Sync-Queue-Id": item.id,
    },
    body: item.payloadJson,
  });
  if (res.ok) {
    return { ok: true, status: res.status };
  }
  let errorText = `HTTP ${res.status}`;
  try {
    const body = (await res.json()) as { error?: string };
    if (typeof body?.error === "string" && body.error) errorText = body.error;
  } catch {
    /* ignore non-JSON error body */
  }
  return { ok: false, status: res.status, error: errorText };
};

export class OfflineSyncEngine {
  private driver: SqliteQueueDriver | null = null;
  private initPromise: Promise<SqliteQueueDriver> | null = null;
  private flushingPromise: Promise<SyncFlushResult> | null = null;
  private readonly transport: SyncTransportFn;
  private readonly checkOnline: () => boolean;
  private readonly driverOptions?: Parameters<typeof createSqliteQueueDriver>[0];
  private listeners = new Set<OfflineSyncListener>();
  private autoSyncCleanup: (() => void) | null = null;

  constructor(options?: {
    driver?: SqliteQueueDriver;
    transport?: SyncTransportFn;
    isOnline?: () => boolean;
    driverOptions?: Parameters<typeof createSqliteQueueDriver>[0];
  }) {
    this.driver = options?.driver ?? null;
    this.transport = options?.transport ?? defaultFetchTransport;
    this.checkOnline =
      options?.isOnline ??
      (() => (typeof navigator !== "undefined" && typeof navigator.onLine === "boolean" ? navigator.onLine : true));
    this.driverOptions = options?.driverOptions;
  }

  async ready(): Promise<SqliteQueueDriver> {
    if (this.driver) return this.driver;
    if (!this.initPromise) {
      this.initPromise = createSqliteQueueDriver(this.driverOptions).then((d) => {
        this.driver = d;
        return d;
      });
    }
    return this.initPromise;
  }

  isOnline(): boolean {
    return this.checkOnline();
  }

  isSyncing(): boolean {
    return this.flushingPromise !== null;
  }

  subscribe(listener: OfflineSyncListener): () => void {
    this.listeners.add(listener);
    void this.emitState();
    return () => {
      this.listeners.delete(listener);
    };
  }

  private async emitState(): Promise<void> {
    if (this.listeners.size === 0) return;
    const stats = await this.getStats();
    const snapshot = {
      online: this.isOnline(),
      syncing: this.isSyncing(),
      stats,
    };
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        /* isolate subscriber errors */
      }
    }
  }

  async enqueue(input: EnqueueSyncInput): Promise<OfflineSyncQueueItem> {
    const driver = await this.ready();
    const nowMs = input.nowMs ?? Date.now();
    const item: OfflineSyncQueueItem = {
      id: generateQueueId(input.entityType === "workout_log" ? "wkq" : "tlq"),
      entityType: input.entityType,
      idempotencyKey: input.idempotencyKey.trim().slice(0, 128),
      endpoint: input.endpoint,
      method: input.method ?? "POST",
      payloadJson: JSON.stringify(input.payload),
      priority: input.priority ?? DEFAULT_PRIORITY_BY_ENTITY[input.entityType],
      status: "pending",
      attemptCount: 0,
      maxAttempts: Math.max(1, Math.min(20, input.maxAttempts ?? 5)),
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
      nextRetryAtMs: 0,
      lastError: null,
    };
    const saved = await driver.upsertItem(item);
    await this.emitState();
    return saved;
  }

  /**
   * Queues a workout day log or exercise session update into local SQLite storage.
   * Deterministic `idempotencyKey` ensures repeated offline edits for the same day coalesce cleanly.
   */
  async enqueueWorkoutLog(
    payload: {
      dayKey: string;
      localDate: string;
      week?: number;
      experience?: string;
      exercises: unknown[];
      completed?: boolean;
      [key: string]: unknown;
    },
    options?: { idempotencyKey?: string; nowMs?: number },
  ): Promise<OfflineSyncQueueItem> {
    const idempotencyKey =
      options?.idempotencyKey || `workout:${payload.dayKey}:${payload.localDate}`;
    return this.enqueue({
      entityType: "workout_log",
      idempotencyKey,
      endpoint: "/api/workouts",
      method: "POST",
      payload,
      priority: DEFAULT_PRIORITY_BY_ENTITY.workout_log,
      nowMs: options?.nowMs,
    });
  }

  /**
   * Queues an active workout telemetry sample, zone command, session transition,
   * or live coaching event into SQLite when disconnected from network interfaces.
   */
  async enqueueTelemetryUpdate(
    payload: Record<string, unknown> & { type: string; sessionId?: string; timestampMs?: number },
    options?: { idempotencyKey?: string; nowMs?: number },
  ): Promise<OfflineSyncQueueItem> {
    const nowMs = options?.nowMs ?? Date.now();
    const sessionId = typeof payload.sessionId === "string" && payload.sessionId ? payload.sessionId : "active-workout";
    const entityType: OfflineSyncEntityType =
      payload.type === "metric:sample"
        ? "telemetry_sample"
        : payload.type.startsWith("coaching:")
          ? "coaching_event"
          : "telemetry_session";

    const ts = typeof payload.timestampMs === "number" ? payload.timestampMs : nowMs;
    const idempotencyKey =
      options?.idempotencyKey ||
      `telemetry:${sessionId}:${payload.type}:${ts}:${Math.random().toString(36).slice(2, 6)}`;

    return this.enqueue({
      entityType,
      idempotencyKey,
      endpoint: "/api/telemetry",
      method: "POST",
      payload,
      priority: DEFAULT_PRIORITY_BY_ENTITY[entityType],
      nowMs,
    });
  }

  async flush(options?: { nowMs?: number; limit?: number; force?: boolean }): Promise<SyncFlushResult> {
    if (this.flushingPromise) {
      return this.flushingPromise;
    }

    const run = async (): Promise<SyncFlushResult> => {
      const driver = await this.ready();
      const nowMs = options?.nowMs ?? Date.now();

      if (!options?.force && !this.isOnline()) {
        const stats = await driver.getStats();
        return {
          skippedOffline: true,
          attempted: 0,
          synced: 0,
          failed: 0,
          deadLettered: 0,
          remaining: stats.totalQueued,
        };
      }

      const dueItems = await driver.getDueItems(nowMs, options?.limit ?? 100);
      let attempted = 0;
      let synced = 0;
      let failed = 0;
      let deadLettered = 0;

      for (const item of dueItems) {
        if (!options?.force && !this.isOnline()) {
          break;
        }
        attempted += 1;
        await driver.markSyncing(item.id, nowMs);
        await this.emitState();

        try {
          const response = await this.transport(item);
          if (response.ok) {
            await driver.markSynced(item.id, Date.now());
            synced += 1;
            continue;
          }

          const nextAttempt = item.attemptCount + 1;
          const isPermanentValidationError =
            response.status === 400 || response.status === 413 || response.status === 422;
          const isAuthRequired = response.status === 401 || response.status === 403;
          const isDeadLetter = isPermanentValidationError || (!isAuthRequired && nextAttempt >= item.maxAttempts);
          const nextRetryAtMs = isDeadLetter ? 0 : Date.now() + computeRetryDelayMs(nextAttempt);

          await driver.markFailed(
            item.id,
            response.error || `HTTP ${response.status}`,
            nextRetryAtMs,
            isDeadLetter,
            Date.now(),
          );
          if (isDeadLetter) deadLettered += 1;
          else failed += 1;
        } catch (error) {
          const nextAttempt = item.attemptCount + 1;
          const message = error instanceof Error ? error.message : "Network interface unavailable";
          const isDeadLetter = nextAttempt >= item.maxAttempts;
          const nextRetryAtMs = isDeadLetter ? 0 : Date.now() + computeRetryDelayMs(nextAttempt);
          await driver.markFailed(item.id, message, nextRetryAtMs, isDeadLetter, Date.now());
          if (isDeadLetter) deadLettered += 1;
          else failed += 1;

          // Stop draining immediately if network interface dropped mid-flush.
          if (!options?.force && !this.isOnline()) {
            break;
          }
        }
      }

      if (synced > 0) {
        await driver.setMeta("last_flush_at_ms", String(Date.now()), Date.now());
      }

      const finalStats = await driver.getStats();
      return {
        skippedOffline: false,
        attempted,
        synced,
        failed,
        deadLettered,
        remaining: finalStats.totalQueued,
      };
    };

    this.flushingPromise = run().finally(() => {
      this.flushingPromise = null;
      void this.emitState();
    });

    return this.flushingPromise;
  }

  startAutoSync(): () => void {
    if (typeof window === "undefined") return () => {};
    if (this.autoSyncCleanup) return this.autoSyncCleanup;

    const handleOnline = () => {
      void this.emitState();
      void this.flush();
    };
    const handleOffline = () => {
      void this.emitState();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && this.isOnline()) {
        void this.flush();
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);

    this.autoSyncCleanup = () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
      this.autoSyncCleanup = null;
    };
    return this.autoSyncCleanup;
  }

  async getStats(): Promise<OfflineSyncStats> {
    const driver = await this.ready();
    return driver.getStats();
  }

  async listPending(limit = 100): Promise<OfflineSyncQueueItem[]> {
    const driver = await this.ready();
    return driver.listItems({ status: ["pending", "failed", "syncing"], limit });
  }

  async listAll(limit = 200): Promise<OfflineSyncQueueItem[]> {
    const driver = await this.ready();
    return driver.listItems({ limit });
  }

  async retryFailed(): Promise<SyncFlushResult> {
    const driver = await this.ready();
    await driver.resetFailedToPending(Date.now());
    await this.emitState();
    return this.flush();
  }

  async pruneSynced(maxAgeMs = 24 * 60 * 60 * 1000): Promise<number> {
    const driver = await this.ready();
    const deleted = await driver.deleteSyncedBefore(Date.now() - maxAgeMs);
    await this.emitState();
    return deleted;
  }

  async clear(): Promise<void> {
    const driver = await this.ready();
    await driver.clear();
    await this.emitState();
  }

  async close(): Promise<void> {
    this.autoSyncCleanup?.();
    if (this.driver) {
      await this.driver.close();
      this.driver = null;
    }
    this.initPromise = null;
  }
}

const globalSyncKey = "__cwOfflineSyncEngine__";

export function getOfflineSyncEngine(): OfflineSyncEngine {
  const g = globalThis as Record<string, unknown>;
  if (!(g[globalSyncKey] instanceof OfflineSyncEngine)) {
    const engine = new OfflineSyncEngine();
    if (typeof window !== "undefined") {
      engine.startAutoSync();
    }
    g[globalSyncKey] = engine;
  }
  return g[globalSyncKey] as OfflineSyncEngine;
}
