import type { OfflineSyncEntityType, OfflineSyncQueueItem } from "./schema";

export const SYNC_BROADCAST_CHANNEL = "cw-offline-sync-v1";
export const SYNC_SW_TAG = "cw-sqlite-neon-sync";

export type BackgroundWorkerMode = "web-worker" | "service-worker" | "background-loop";

export type BackgroundWorkerState = "idle" | "running" | "offline" | "recovering" | "stopped";

export type BatchSyncReceipt = {
  id: string;
  idempotencyKey: string;
  entityType: OfflineSyncEntityType | "unknown";
  status: "synced" | "duplicate" | "rejected";
  error?: string;
};

export type BatchSyncResponse = {
  ok: boolean;
  status: number;
  results?: BatchSyncReceipt[];
  syncedAt?: string;
  error?: string;
};

export type SyncWorkerRequest =
  | {
      type: "FLUSH_BATCH";
      requestId: string;
      endpoint: string;
      mutations: Array<{
        id: string;
        entityType: OfflineSyncEntityType;
        idempotencyKey: string;
        endpoint: string;
        payloadJson: string;
        createdAtMs: number;
      }>;
    }
  | {
      type: "PING";
      requestId: string;
    };

export type SyncWorkerResponse =
  | {
      type: "FLUSH_RESULT";
      requestId: string;
      response: BatchSyncResponse;
    }
  | {
      type: "PONG";
      requestId: string;
      workerTs: number;
    };

export type BackgroundSyncSnapshot = {
  state: BackgroundWorkerState;
  mode: BackgroundWorkerMode;
  online: boolean;
  running: boolean;
  lastRecoveryAtMs: number | null;
  lastSyncedAtMs: number | null;
  totalBatchesFlushed: number;
  totalMutationsSynced: number;
  lastError: string | null;
};

export function toBatchPayload(items: OfflineSyncQueueItem[]) {
  return items.map((item) => ({
    id: item.id,
    entityType: item.entityType,
    idempotencyKey: item.idempotencyKey,
    endpoint: item.endpoint,
    payloadJson: item.payloadJson,
    createdAtMs: item.createdAtMs,
  }));
}
