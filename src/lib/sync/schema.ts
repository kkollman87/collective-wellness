export const OFFLINE_SQLITE_SCHEMA_VERSION = 1;
export const OFFLINE_SQLITE_DB_NAME = "cw_offline_sqlite_v1";

export type OfflineSyncEntityType =
  | "workout_log"
  | "telemetry_sample"
  | "telemetry_session"
  | "coaching_event";

export type OfflineSyncStatus = "pending" | "syncing" | "synced" | "failed" | "dead_letter";

export type SqliteDriverKind = "node-sqlite" | "browser-sqlite-idb" | "memory-sqlite";

export type OfflineSyncQueueItem = {
  id: string;
  entityType: OfflineSyncEntityType;
  idempotencyKey: string;
  endpoint: string;
  method: "POST" | "PUT" | "PATCH";
  payloadJson: string;
  priority: number;
  status: OfflineSyncStatus;
  attemptCount: number;
  maxAttempts: number;
  createdAtMs: number;
  updatedAtMs: number;
  nextRetryAtMs: number;
  lastError: string | null;
};

export type EnqueueSyncInput = {
  entityType: OfflineSyncEntityType;
  idempotencyKey: string;
  endpoint: string;
  method?: "POST" | "PUT" | "PATCH";
  payload: Record<string, unknown>;
  priority?: number;
  maxAttempts?: number;
  nowMs?: number;
};

export type OfflineSyncStats = {
  driverKind: SqliteDriverKind;
  pending: number;
  syncing: number;
  failed: number;
  synced: number;
  deadLetter: number;
  totalQueued: number;
  lastFlushAtMs: number | null;
};

export type SyncFlushResult = {
  skippedOffline: boolean;
  attempted: number;
  synced: number;
  failed: number;
  deadLettered: number;
  remaining: number;
};

export const VALID_ENTITY_TYPES: ReadonlySet<OfflineSyncEntityType> = new Set([
  "workout_log",
  "telemetry_sample",
  "telemetry_session",
  "coaching_event",
]);

export const VALID_STATUSES: ReadonlySet<OfflineSyncStatus> = new Set([
  "pending",
  "syncing",
  "synced",
  "failed",
  "dead_letter",
]);

/**
 * Canonical SQLite 3 schema DDL for the Collective Wellness offline-first sync queue.
 * Executed verbatim on native `node:sqlite` (WAL mode) and mirrored identically by
 * the browser IndexedDB-backed SQLite engine.
 */
export const OFFLINE_SQLITE_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS offline_sync_queue (
    id TEXT PRIMARY KEY,
    entity_type TEXT NOT NULL CHECK(entity_type IN ('workout_log', 'telemetry_sample', 'telemetry_session', 'coaching_event')),
    idempotency_key TEXT NOT NULL UNIQUE,
    endpoint TEXT NOT NULL,
    method TEXT NOT NULL DEFAULT 'POST' CHECK(method IN ('POST', 'PUT', 'PATCH')),
    payload_json TEXT NOT NULL,
    priority INTEGER NOT NULL DEFAULT 10,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'syncing', 'synced', 'failed', 'dead_letter')),
    attempt_count INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    next_retry_at_ms INTEGER NOT NULL DEFAULT 0,
    last_error TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sync_queue_status_retry
    ON offline_sync_queue (status, next_retry_at_ms, priority DESC, created_at_ms ASC)`,
  `CREATE INDEX IF NOT EXISTS idx_sync_queue_entity
    ON offline_sync_queue (entity_type, created_at_ms DESC)`,
  `CREATE TABLE IF NOT EXISTS offline_sync_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at_ms INTEGER NOT NULL
  )`,
];

export const DEFAULT_PRIORITY_BY_ENTITY: Record<OfflineSyncEntityType, number> = {
  workout_log: 20,
  telemetry_session: 15,
  coaching_event: 12,
  telemetry_sample: 10,
};

/**
 * Deterministic exponential backoff (2s, 4s, 8s, 16s, 32s, capped at 60s).
 */
export function computeRetryDelayMs(attemptCount: number): number {
  const safeAttempt = Math.max(1, Math.floor(attemptCount));
  return Math.min(60_000, 1_000 * Math.pow(2, safeAttempt));
}

export function generateQueueId(prefix = "sq"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
