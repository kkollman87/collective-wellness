import { computeRetryDelayMs, generateQueueId, type OfflineSyncQueueItem } from "./schema";
import { getOfflineSyncEngine, type OfflineSyncEngine } from "./offline-sync-engine";
import {
  SYNC_BROADCAST_CHANNEL,
  SYNC_SW_TAG,
  toBatchPayload,
  type BackgroundSyncSnapshot,
  type BackgroundWorkerMode,
  type BackgroundWorkerState,
  type BatchSyncResponse,
  type SyncWorkerRequest,
  type SyncWorkerResponse,
} from "./worker-protocol";

export type BatchTransportFn = (
  mutations: ReturnType<typeof toBatchPayload>,
  endpoint: string,
) => Promise<BatchSyncResponse>;

export type BackgroundSyncListener = (snapshot: BackgroundSyncSnapshot) => void;

export type BackgroundSyncFlushReport = {
  skippedOffline: boolean;
  usedBatchEndpoint: boolean;
  batches: number;
  synced: number;
  duplicates: number;
  failed: number;
  deadLettered: number;
  remaining: number;
};

type NetworkInformationLike = EventTarget & {
  addEventListener?: (type: string, listener: EventListener) => void;
  removeEventListener?: (type: string, listener: EventListener) => void;
};

type NavigatorWithLocksAndConnection = Navigator & {
  connection?: NetworkInformationLike;
  locks?: {
    request: <T>(
      name: string,
      options: { ifAvailable?: boolean },
      callback: (lock: unknown | null) => Promise<T>,
    ) => Promise<T>;
  };
};

const LEASE_META_KEY = "bg_worker_lease";
const LEASE_TTL_MS = 15_000;

async function defaultBatchFetchTransport(
  mutations: ReturnType<typeof toBatchPayload>,
  endpoint: string,
): Promise<BatchSyncResponse> {
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-Sync-Worker": "background-loop",
      },
      body: JSON.stringify({ mutations }),
    });
    type SyncJsonBody = { results?: BatchSyncResponse["results"]; syncedAt?: string; error?: string };
    let json: SyncJsonBody | null = null;
    try {
      json = (await res.json()) as SyncJsonBody;
    } catch {
      json = null;
    }
    return {
      ok: res.ok,
      status: res.status,
      results: Array.isArray(json?.results) ? json.results : undefined,
      syncedAt: typeof json?.syncedAt === "string" ? json.syncedAt : undefined,
      error: !res.ok ? json?.error || `HTTP ${res.status}` : undefined,
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error instanceof Error ? error.message : "Network interface disconnected",
    };
  }
}

/**
 * Background synchronization worker that monitors network recovery (`online`, Network Information API,
 * visibility, Service Worker Background Sync, and adaptive polling) and flushes queued SQLite
 * workout & telemetry mutations in prioritized batches back to Neon PostgreSQL via `/api/sync`.
 */
export class BackgroundSyncWorker {
  private readonly engine: OfflineSyncEngine;
  private readonly syncEndpoint: string;
  private readonly batchSize: number;
  private readonly pollIntervalMs: number;
  private readonly fallbackToIndividualEndpoints: boolean;
  private readonly customBatchTransport?: BatchTransportFn;
  private readonly useWebWorker: boolean;
  private readonly workerScriptUrl: string;
  private readonly workerId = generateQueueId("bgw");

  private webWorker: Worker | null = null;
  private pendingWorkerRequests = new Map<
    string,
    { resolve: (res: BatchSyncResponse) => void; timer: ReturnType<typeof setTimeout> }
  >();
  private channel: BroadcastChannel | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private cleanupFns: Array<() => void> = [];
  private listeners = new Set<BackgroundSyncListener>();
  private activeFlushPromise: Promise<BackgroundSyncFlushReport> | null = null;

  private started = false;
  private state: BackgroundWorkerState = "stopped";
  private mode: BackgroundWorkerMode = "background-loop";
  private lastRecoveryAtMs: number | null = null;
  private lastSyncedAtMs: number | null = null;
  private totalBatchesFlushed = 0;
  private totalMutationsSynced = 0;
  private lastError: string | null = null;

  constructor(options?: {
    engine?: OfflineSyncEngine;
    syncEndpoint?: string;
    batchSize?: number;
    pollIntervalMs?: number;
    fallbackToIndividualEndpoints?: boolean;
    batchTransport?: BatchTransportFn;
    useWebWorker?: boolean;
    workerScriptUrl?: string;
  }) {
    this.engine = options?.engine ?? getOfflineSyncEngine();
    this.syncEndpoint = options?.syncEndpoint ?? "/api/sync";
    this.batchSize = Math.max(1, Math.min(50, options?.batchSize ?? 25));
    this.pollIntervalMs = Math.max(1_000, options?.pollIntervalMs ?? 20_000);
    this.fallbackToIndividualEndpoints = options?.fallbackToIndividualEndpoints ?? true;
    this.customBatchTransport = options?.batchTransport;
    this.useWebWorker = options?.useWebWorker ?? true;
    this.workerScriptUrl = options?.workerScriptUrl ?? "/sync-worker.js";
  }

  getSnapshot(): BackgroundSyncSnapshot {
    return {
      state: this.state,
      mode: this.mode,
      online: this.engine.isOnline(),
      running: this.activeFlushPromise !== null,
      lastRecoveryAtMs: this.lastRecoveryAtMs,
      lastSyncedAtMs: this.lastSyncedAtMs,
      totalBatchesFlushed: this.totalBatchesFlushed,
      totalMutationsSynced: this.totalMutationsSynced,
      lastError: this.lastError,
    };
  }

  subscribe(listener: BackgroundSyncListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch {
        /* isolate subscriber errors */
      }
    }
  }

  start(): () => void {
    if (this.started) {
      return () => this.stop();
    }
    this.started = true;
    this.state = this.engine.isOnline() ? "idle" : "offline";
    this.mode = "background-loop";

    this.initDedicatedWebWorker();
    this.initCrossTabChannel();
    this.initNetworkRecoveryListeners();
    this.initAdaptiveBackgroundLoop();
    this.emit();

    return () => this.stop();
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;

    for (const cleanup of this.cleanupFns.splice(0, this.cleanupFns.length)) {
      try {
        cleanup();
      } catch {
        /* ignore cleanup errors */
      }
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.webWorker) {
      try {
        this.webWorker.terminate();
      } catch {
        /* ignore */
      }
      this.webWorker = null;
    }
    for (const [id, pending] of this.pendingWorkerRequests.entries()) {
      clearTimeout(pending.timer);
      pending.resolve({ ok: false, status: 0, error: "Background sync worker stopped" });
      this.pendingWorkerRequests.delete(id);
    }
    if (this.channel) {
      try {
        this.channel.close();
      } catch {
        /* ignore */
      }
      this.channel = null;
    }
    this.state = "stopped";
    this.emit();
  }

  private initDedicatedWebWorker(): void {
    if (!this.useWebWorker || this.customBatchTransport || typeof window === "undefined" || typeof Worker === "undefined") {
      return;
    }
    try {
      const worker = new Worker(this.workerScriptUrl);
      worker.onmessage = (event: MessageEvent<SyncWorkerResponse>) => {
        const msg = event.data;
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "FLUSH_RESULT") {
          const pending = this.pendingWorkerRequests.get(msg.requestId);
          if (pending) {
            clearTimeout(pending.timer);
            this.pendingWorkerRequests.delete(msg.requestId);
            pending.resolve(msg.response);
          }
        }
      };
      worker.onerror = () => {
        // Gracefully degrade to main-thread async fetch transport if worker fails to load.
        if (this.webWorker === worker) {
          this.webWorker = null;
          this.mode = "background-loop";
          this.emit();
        }
      };
      this.webWorker = worker;
      this.mode = "web-worker";
    } catch {
      this.webWorker = null;
      this.mode = "background-loop";
    }
  }

  private initCrossTabChannel(): void {
    if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
    try {
      const ch = new BroadcastChannel(SYNC_BROADCAST_CHANNEL);
      ch.onmessage = (ev: MessageEvent<{ type?: string; syncedAtMs?: number }>) => {
        if (ev.data?.type === "SYNC_COMPLETED") {
          if (typeof ev.data.syncedAtMs === "number") {
            this.lastSyncedAtMs = ev.data.syncedAtMs;
          }
          this.emit();
        }
      };
      this.channel = ch;
    } catch {
      this.channel = null;
    }
  }

  private initNetworkRecoveryListeners(): void {
    if (typeof window === "undefined") return;

    const onOnline = () => {
      this.lastRecoveryAtMs = Date.now();
      this.state = "recovering";
      this.emit();
      void this.triggerSync({ reason: "network-recovery" });
    };

    const onOffline = () => {
      this.state = "offline";
      this.emit();
      void this.registerServiceWorkerBackgroundSync();
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible" && this.engine.isOnline()) {
        void this.triggerSync({ reason: "visibility-resume" });
      }
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibility);
    this.cleanupFns.push(() => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibility);
    });

    const nav = navigator as NavigatorWithLocksAndConnection;
    if (nav.connection?.addEventListener && nav.connection?.removeEventListener) {
      const onConnChange = () => {
        if (this.engine.isOnline()) {
          this.lastRecoveryAtMs = Date.now();
          void this.triggerSync({ reason: "connection-change" });
        } else {
          this.state = "offline";
          this.emit();
        }
      };
      nav.connection.addEventListener("change", onConnChange);
      this.cleanupFns.push(() => nav.connection?.removeEventListener?.("change", onConnChange));
    }

    if ("serviceWorker" in navigator) {
      const onSwMessage = (ev: MessageEvent<{ type?: string }>) => {
        if (ev.data?.type === "CW_BG_SYNC_FLUSH") {
          this.lastRecoveryAtMs = Date.now();
          void this.triggerSync({ reason: "service-worker-sync" });
        }
      };
      navigator.serviceWorker.addEventListener("message", onSwMessage);
      this.cleanupFns.push(() => navigator.serviceWorker.removeEventListener("message", onSwMessage));
    }
  }

  private initAdaptiveBackgroundLoop(): void {
    this.pollTimer = setInterval(() => {
      if (!this.started || !this.engine.isOnline() || this.activeFlushPromise) return;
      void this.engine.getStats().then((stats) => {
        if (stats.totalQueued > 0) {
          void this.triggerSync({ reason: "background-poll" });
        }
      });
    }, this.pollIntervalMs);
    if (typeof (this.pollTimer as unknown as { unref?: () => void }).unref === "function") {
      (this.pollTimer as unknown as { unref: () => void }).unref();
    }
  }

  private async registerServiceWorkerBackgroundSync(): Promise<void> {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    try {
      const reg = (await navigator.serviceWorker.getRegistration("/sw-sync.js")) as
        | (ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } })
        | undefined;
      if (reg?.sync) {
        await reg.sync.register(SYNC_SW_TAG);
      }
    } catch {
      /* Service Worker Background Sync API is optional */
    }
  }

  private async sendBatch(items: OfflineSyncQueueItem[]): Promise<BatchSyncResponse> {
    const mutations = toBatchPayload(items);
    if (this.customBatchTransport) {
      return this.customBatchTransport(mutations, this.syncEndpoint);
    }

    if (this.webWorker) {
      return new Promise<BatchSyncResponse>((resolve) => {
        const requestId = generateQueueId("req");
        const timer = setTimeout(() => {
          this.pendingWorkerRequests.delete(requestId);
          // Fallback to direct fetch if worker timed out.
          void defaultBatchFetchTransport(mutations, this.syncEndpoint).then(resolve);
        }, 12_000);

        this.pendingWorkerRequests.set(requestId, { resolve, timer });
        const payload: SyncWorkerRequest = {
          type: "FLUSH_BATCH",
          requestId,
          endpoint: this.syncEndpoint,
          mutations,
        };
        try {
          this.webWorker!.postMessage(payload);
        } catch {
          clearTimeout(timer);
          this.pendingWorkerRequests.delete(requestId);
          void defaultBatchFetchTransport(mutations, this.syncEndpoint).then(resolve);
        }
      });
    }

    return defaultBatchFetchTransport(mutations, this.syncEndpoint);
  }

  private async withLeaderLease<T>(work: () => Promise<T>, onSkipped: () => Promise<T>): Promise<T> {
    const nav = typeof navigator !== "undefined" ? (navigator as NavigatorWithLocksAndConnection) : null;
    if (nav?.locks?.request) {
      return nav.locks.request("cw_sqlite_neon_sync_leader", { ifAvailable: true }, async (lock) => {
        if (!lock) return onSkipped();
        return work();
      });
    }

    // Fallback cooperative lease persisted in SQLite `offline_sync_meta`
    const driver = await this.engine.ready();
    const now = Date.now();
    const rawLease = await driver.getMeta(LEASE_META_KEY);
    if (rawLease) {
      try {
        const parsed = JSON.parse(rawLease) as { holder?: string; expiresAtMs?: number };
        if (parsed.holder && parsed.holder !== this.workerId && (parsed.expiresAtMs ?? 0) > now) {
          return onSkipped();
        }
      } catch {
        /* overwrite malformed lease */
      }
    }

    await driver.setMeta(LEASE_META_KEY, JSON.stringify({ holder: this.workerId, expiresAtMs: now + LEASE_TTL_MS }), now);
    try {
      return await work();
    } finally {
      await driver.setMeta(LEASE_META_KEY, JSON.stringify({ holder: this.workerId, expiresAtMs: 0 }), Date.now());
    }
  }

  async triggerSync(options?: {
    reason?: string;
    nowMs?: number;
    force?: boolean;
  }): Promise<BackgroundSyncFlushReport> {
    if (this.activeFlushPromise) {
      return this.activeFlushPromise;
    }

    const execute = async (): Promise<BackgroundSyncFlushReport> => {
      const driver = await this.engine.ready();
      const nowMs = options?.nowMs ?? Date.now();

      if (!options?.force && !this.engine.isOnline()) {
        this.state = "offline";
        this.emit();
        const stats = await driver.getStats();
        return {
          skippedOffline: true,
          usedBatchEndpoint: false,
          batches: 0,
          synced: 0,
          duplicates: 0,
          failed: 0,
          deadLettered: 0,
          remaining: stats.totalQueued,
        };
      }

      const skippedReport = async (): Promise<BackgroundSyncFlushReport> => {
        const stats = await driver.getStats();
        return {
          skippedOffline: false,
          usedBatchEndpoint: false,
          batches: 0,
          synced: 0,
          duplicates: 0,
          failed: 0,
          deadLettered: 0,
          remaining: stats.totalQueued,
        };
      };

      return this.withLeaderLease(
        async () => {
          this.state = "running";
          this.lastError = null;
          this.emit();

          let batches = 0;
          let synced = 0;
          let duplicates = 0;
          let failed = 0;
          let deadLettered = 0;
          let usedBatchEndpoint = false;

          while (options?.force || this.engine.isOnline()) {
            const due = await driver.getDueItems(nowMs, this.batchSize);
            if (due.length === 0) break;

            for (const item of due) {
              await driver.markSyncing(item.id, Date.now());
            }

            const batchRes = await this.sendBatch(due);

            // If batch endpoint is absent or unauthenticated while individual route mocks/endpoints exist,
            // reset items to pending and delegate cleanly to OfflineSyncEngine per-item flush.
            if (!batchRes.ok && (batchRes.status === 404 || batchRes.status === 401) && this.fallbackToIndividualEndpoints) {
              for (const item of due) {
                await driver.upsertItem({ ...item, status: "pending", nextRetryAtMs: 0, updatedAtMs: Date.now() });
              }
              const fallbackRes = await this.engine.flush({ nowMs, force: options?.force });
              synced += fallbackRes.synced;
              failed += fallbackRes.failed;
              deadLettered += fallbackRes.deadLettered;
              if (fallbackRes.synced > 0) {
                this.lastSyncedAtMs = Date.now();
                this.totalMutationsSynced += fallbackRes.synced;
              }
              break;
            }

            usedBatchEndpoint = true;
            batches += 1;

            if (batchRes.ok && Array.isArray(batchRes.results)) {
              const receiptById = new Map(batchRes.results.map((r) => [r.id, r]));
              const completedAt = Date.now();
              for (const item of due) {
                const receipt = receiptById.get(item.id);
                if (!receipt || receipt.status === "synced") {
                  await driver.markSynced(item.id, completedAt);
                  synced += 1;
                } else if (receipt.status === "duplicate") {
                  await driver.markSynced(item.id, completedAt);
                  duplicates += 1;
                } else {
                  await driver.markFailed(
                    item.id,
                    receipt.error || "Rejected by Neon PostgreSQL sync endpoint",
                    0,
                    true,
                    completedAt,
                  );
                  deadLettered += 1;
                }
              }

              this.totalBatchesFlushed += 1;
              this.totalMutationsSynced += synced + duplicates;
              this.lastSyncedAtMs = completedAt;
              await driver.setMeta("last_flush_at_ms", String(completedAt), completedAt);
              this.channel?.postMessage({ type: "SYNC_COMPLETED", syncedAtMs: completedAt });
              continue;
            }

            // Transient batch failure (5xx, 429, or network drop) -> schedule exponential backoff for batch items.
            const errMsg = batchRes.error || `Batch sync failed (HTTP ${batchRes.status})`;
            this.lastError = errMsg;
            const failedAt = Date.now();
            const isPermanentBatchValidation = batchRes.status === 400 || batchRes.status === 413;
            for (const item of due) {
              const nextAttempt = item.attemptCount + 1;
              const isDead = isPermanentBatchValidation || nextAttempt >= item.maxAttempts;
              const nextRetry = isDead ? 0 : failedAt + computeRetryDelayMs(nextAttempt);
              await driver.markFailed(item.id, errMsg, nextRetry, isDead, failedAt);
              if (isDead) deadLettered += 1;
              else failed += 1;
            }
            break;
          }

          const finalStats = await driver.getStats();
          this.state = this.engine.isOnline() ? "idle" : "offline";
          this.emit();
          // Notify engine listeners so UI badges update immediately
          await this.engine.pruneSynced(24 * 60 * 60 * 1000);

          return {
            skippedOffline: false,
            usedBatchEndpoint,
            batches,
            synced,
            duplicates,
            failed,
            deadLettered,
            remaining: finalStats.totalQueued,
          };
        },
        () => skippedReport(),
      );
    };

    this.activeFlushPromise = execute().finally(() => {
      this.activeFlushPromise = null;
      this.emit();
    });

    return this.activeFlushPromise;
  }
}

const globalBgWorkerKey = "__cwBackgroundSyncWorker__";

export function getBackgroundSyncWorker(): BackgroundSyncWorker {
  const g = globalThis as Record<string, unknown>;
  if (!(g[globalBgWorkerKey] instanceof BackgroundSyncWorker)) {
    const worker = new BackgroundSyncWorker({ engine: getOfflineSyncEngine() });
    if (typeof window !== "undefined") {
      worker.start();
    }
    g[globalBgWorkerKey] = worker;
  }
  return g[globalBgWorkerKey] as BackgroundSyncWorker;
}
