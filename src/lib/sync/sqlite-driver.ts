import {
  OFFLINE_SQLITE_DB_NAME,
  OFFLINE_SQLITE_DDL,
  OFFLINE_SQLITE_SCHEMA_VERSION,
  VALID_ENTITY_TYPES,
  type OfflineSyncEntityType,
  type OfflineSyncQueueItem,
  type OfflineSyncStats,
  type OfflineSyncStatus,
  type SqliteDriverKind,
} from "./schema";

export interface SqliteQueueDriver {
  readonly driverKind: SqliteDriverKind;
  init(): Promise<void>;
  upsertItem(item: OfflineSyncQueueItem): Promise<OfflineSyncQueueItem>;
  listItems(options?: {
    status?: OfflineSyncStatus | OfflineSyncStatus[];
    entityType?: OfflineSyncEntityType;
    limit?: number;
  }): Promise<OfflineSyncQueueItem[]>;
  getDueItems(nowMs: number, limit?: number): Promise<OfflineSyncQueueItem[]>;
  markSyncing(id: string, nowMs: number): Promise<void>;
  markSynced(id: string, nowMs: number): Promise<void>;
  markFailed(
    id: string,
    errorMessage: string,
    nextRetryAtMs: number,
    deadLetter: boolean,
    nowMs: number,
  ): Promise<void>;
  resetFailedToPending(nowMs: number): Promise<number>;
  deleteSyncedBefore(cutoffMs: number): Promise<number>;
  getStats(): Promise<OfflineSyncStats>;
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string, nowMs: number): Promise<void>;
  clear(): Promise<void>;
  close(): Promise<void>;
}

type NodeSqliteStatement = {
  run: (...params: unknown[]) => { changes?: number };
  get: (...params: unknown[]) => Record<string, unknown> | undefined;
  all: (...params: unknown[]) => Array<Record<string, unknown>>;
};

type NodeSqliteDatabase = {
  exec: (sql: string) => void;
  prepare: (sql: string) => NodeSqliteStatement;
  close: () => void;
};

type NodeSqliteModule = {
  DatabaseSync: new (location: string) => NodeSqliteDatabase;
};

type RawSqliteRow = {
  id: string;
  entity_type: OfflineSyncEntityType;
  idempotency_key: string;
  endpoint: string;
  method: "POST" | "PUT" | "PATCH";
  payload_json: string;
  priority: number;
  status: OfflineSyncStatus;
  attempt_count: number;
  max_attempts: number;
  created_at_ms: number;
  updated_at_ms: number;
  next_retry_at_ms: number;
  last_error: string | null;
};

function rowToItem(row: RawSqliteRow): OfflineSyncQueueItem {
  return {
    id: String(row.id),
    entityType: row.entity_type,
    idempotencyKey: String(row.idempotency_key),
    endpoint: String(row.endpoint),
    method: row.method,
    payloadJson: String(row.payload_json),
    priority: Number(row.priority),
    status: row.status,
    attemptCount: Number(row.attempt_count),
    maxAttempts: Number(row.max_attempts),
    createdAtMs: Number(row.created_at_ms),
    updatedAtMs: Number(row.updated_at_ms),
    nextRetryAtMs: Number(row.next_retry_at_ms),
    lastError: row.last_error === null || row.last_error === undefined ? null : String(row.last_error),
  };
}

/**
 * Runtime loader for Node.js built-in `node:sqlite` (Node >= 22.5).
 * Avoids static bundling by Turbopack/Webpack and remains cleanly compatible with Node 20 CI.
 */
async function tryLoadNodeSqlite(): Promise<NodeSqliteModule | null> {
  if (typeof window !== "undefined" || typeof process === "undefined" || !process.versions?.node) {
    return null;
  }
  try {
    const specifier = ["node", "sqlite"].join(":");
    const dynamicImport = new Function("s", "return import(s)") as (s: string) => Promise<unknown>;
    const mod = (await dynamicImport(specifier)) as Partial<NodeSqliteModule>;
    if (mod && typeof mod.DatabaseSync === "function") {
      return mod as NodeSqliteModule;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Native SQLite 3 driver powered by Node's built-in `node:sqlite` (`DatabaseSync`) in WAL mode.
 */
export class NativeNodeSqliteDriver implements SqliteQueueDriver {
  readonly driverKind: SqliteDriverKind = "node-sqlite";
  private db: NodeSqliteDatabase | null = null;
  private readonly filePath: string;
  private readonly sqliteMod: NodeSqliteModule;

  constructor(sqliteMod: NodeSqliteModule, filePath = ":memory:") {
    this.sqliteMod = sqliteMod;
    this.filePath = filePath;
  }

  private requireDb(): NodeSqliteDatabase {
    if (!this.db) throw new Error("NativeNodeSqliteDriver has not been initialized.");
    return this.db;
  }

  async init(): Promise<void> {
    if (this.db) return;
    const db = new this.sqliteMod.DatabaseSync(this.filePath);
    if (this.filePath !== ":memory:") {
      db.exec("PRAGMA journal_mode = WAL;");
      db.exec("PRAGMA synchronous = NORMAL;");
    }
    for (const ddl of OFFLINE_SQLITE_DDL) {
      db.exec(ddl);
    }
    this.db = db;
    await this.setMeta("schema_version", String(OFFLINE_SQLITE_SCHEMA_VERSION), Date.now());
  }

  async upsertItem(item: OfflineSyncQueueItem): Promise<OfflineSyncQueueItem> {
    if (!VALID_ENTITY_TYPES.has(item.entityType)) {
      throw new Error(`Invalid SQLite sync entity_type: ${item.entityType}`);
    }
    const db = this.requireDb();
    db.prepare(
      `INSERT INTO offline_sync_queue (
        id, entity_type, idempotency_key, endpoint, method, payload_json,
        priority, status, attempt_count, max_attempts, created_at_ms,
        updated_at_ms, next_retry_at_ms, last_error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(idempotency_key) DO UPDATE SET
        endpoint = excluded.endpoint,
        method = excluded.method,
        payload_json = excluded.payload_json,
        priority = MAX(offline_sync_queue.priority, excluded.priority),
        status = 'pending',
        updated_at_ms = excluded.updated_at_ms,
        next_retry_at_ms = 0,
        last_error = NULL`,
    ).run(
      item.id,
      item.entityType,
      item.idempotencyKey,
      item.endpoint,
      item.method,
      item.payloadJson,
      item.priority,
      item.status,
      item.attemptCount,
      item.maxAttempts,
      item.createdAtMs,
      item.updatedAtMs,
      item.nextRetryAtMs,
      item.lastError,
    );

    const row = db
      .prepare(`SELECT * FROM offline_sync_queue WHERE idempotency_key = ? LIMIT 1`)
      .get(item.idempotencyKey) as RawSqliteRow | undefined;
    return row ? rowToItem(row) : item;
  }

  async listItems(options?: {
    status?: OfflineSyncStatus | OfflineSyncStatus[];
    entityType?: OfflineSyncEntityType;
    limit?: number;
  }): Promise<OfflineSyncQueueItem[]> {
    const db = this.requireDb();
    const where: string[] = [];
    const params: unknown[] = [];

    if (options?.status) {
      const statuses = Array.isArray(options.status) ? options.status : [options.status];
      if (statuses.length > 0) {
        where.push(`status IN (${statuses.map(() => "?").join(", ")})`);
        params.push(...statuses);
      }
    }
    if (options?.entityType) {
      where.push("entity_type = ?");
      params.push(options.entityType);
    }

    const limit = Math.max(1, Math.min(500, options?.limit ?? 200));
    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const rows = db
      .prepare(
        `SELECT * FROM offline_sync_queue ${whereSql} ORDER BY priority DESC, created_at_ms ASC LIMIT ?`,
      )
      .all(...params, limit) as RawSqliteRow[];

    return rows.map(rowToItem);
  }

  async getDueItems(nowMs: number, limit = 50): Promise<OfflineSyncQueueItem[]> {
    const db = this.requireDb();
    const safeLimit = Math.max(1, Math.min(200, limit));
    const rows = db
      .prepare(
        `SELECT * FROM offline_sync_queue
         WHERE status IN ('pending', 'failed') AND next_retry_at_ms <= ?
         ORDER BY priority DESC, created_at_ms ASC
         LIMIT ?`,
      )
      .all(nowMs, safeLimit) as RawSqliteRow[];
    return rows.map(rowToItem);
  }

  async markSyncing(id: string, nowMs: number): Promise<void> {
    this.requireDb()
      .prepare(
        `UPDATE offline_sync_queue
         SET status = 'syncing', attempt_count = attempt_count + 1, updated_at_ms = ?
         WHERE id = ?`,
      )
      .run(nowMs, id);
  }

  async markSynced(id: string, nowMs: number): Promise<void> {
    this.requireDb()
      .prepare(
        `UPDATE offline_sync_queue
         SET status = 'synced', updated_at_ms = ?, last_error = NULL
         WHERE id = ?`,
      )
      .run(nowMs, id);
  }

  async markFailed(
    id: string,
    errorMessage: string,
    nextRetryAtMs: number,
    deadLetter: boolean,
    nowMs: number,
  ): Promise<void> {
    this.requireDb()
      .prepare(
        `UPDATE offline_sync_queue
         SET status = ?, next_retry_at_ms = ?, last_error = ?, updated_at_ms = ?
         WHERE id = ?`,
      )
      .run(deadLetter ? "dead_letter" : "failed", nextRetryAtMs, errorMessage.slice(0, 300), nowMs, id);
  }

  async resetFailedToPending(nowMs: number): Promise<number> {
    const res = this.requireDb()
      .prepare(
        `UPDATE offline_sync_queue
         SET status = 'pending', next_retry_at_ms = 0, updated_at_ms = ?
         WHERE status IN ('failed', 'dead_letter')`,
      )
      .run(nowMs);
    return Number(res.changes ?? 0);
  }

  async deleteSyncedBefore(cutoffMs: number): Promise<number> {
    const res = this.requireDb()
      .prepare(`DELETE FROM offline_sync_queue WHERE status = 'synced' AND updated_at_ms <= ?`)
      .run(cutoffMs);
    return Number(res.changes ?? 0);
  }

  async getStats(): Promise<OfflineSyncStats> {
    const db = this.requireDb();
    const rows = db
      .prepare(`SELECT status, COUNT(*) as cnt FROM offline_sync_queue GROUP BY status`)
      .all() as Array<{ status: OfflineSyncStatus; cnt: number }>;
    const counts: Record<OfflineSyncStatus, number> = {
      pending: 0,
      syncing: 0,
      synced: 0,
      failed: 0,
      dead_letter: 0,
    };
    for (const r of rows) {
      counts[r.status] = Number(r.cnt);
    }
    const lastFlushRaw = await this.getMeta("last_flush_at_ms");
    return {
      driverKind: this.driverKind,
      pending: counts.pending,
      syncing: counts.syncing,
      failed: counts.failed,
      synced: counts.synced,
      deadLetter: counts.dead_letter,
      totalQueued: counts.pending + counts.syncing + counts.failed,
      lastFlushAtMs: lastFlushRaw ? Number(lastFlushRaw) : null,
    };
  }

  async getMeta(key: string): Promise<string | null> {
    const row = this.requireDb()
      .prepare(`SELECT value FROM offline_sync_meta WHERE key = ? LIMIT 1`)
      .get(key) as { value?: string } | undefined;
    return typeof row?.value === "string" ? row.value : null;
  }

  async setMeta(key: string, value: string, nowMs: number): Promise<void> {
    this.requireDb()
      .prepare(
        `INSERT INTO offline_sync_meta (key, value, updated_at_ms) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at_ms = excluded.updated_at_ms`,
      )
      .run(key, value, nowMs);
  }

  async clear(): Promise<void> {
    this.requireDb().exec("DELETE FROM offline_sync_queue;");
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}

const LOCAL_STORAGE_MIRROR_KEY = "collective-wellness:sqlite-queue-v1";

/**
 * Browser & Node-20 compatible SQLite-contract storage driver backed by IndexedDB
 * (object stores mirroring `offline_sync_queue` & `offline_sync_meta`) with
 * localStorage / in-memory fallback for restricted WebViews or SSR.
 */
export class BrowserIndexedDbSqliteDriver implements SqliteQueueDriver {
  readonly driverKind: SqliteDriverKind;
  private readonly dbName: string;
  private readonly persistBrowser: boolean;
  private idb: IDBDatabase | null = null;
  private queueMap = new Map<string, OfflineSyncQueueItem>();
  private metaMap = new Map<string, { value: string; updatedAtMs: number }>();
  private initialized = false;

  constructor(options?: { dbName?: string; persistBrowser?: boolean }) {
    this.dbName = options?.dbName || OFFLINE_SQLITE_DB_NAME;
    this.persistBrowser = options?.persistBrowser ?? typeof window !== "undefined";
    this.driverKind = this.persistBrowser ? "browser-sqlite-idb" : "memory-sqlite";
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    if (this.persistBrowser && typeof indexedDB !== "undefined") {
      try {
        this.idb = await this.openIndexedDb();
        await this.hydrateFromIndexedDb();
      } catch {
        this.idb = null;
        this.hydrateFromLocalStorage();
      }
    } else if (this.persistBrowser) {
      this.hydrateFromLocalStorage();
    }

    await this.setMeta("schema_version", String(OFFLINE_SQLITE_SCHEMA_VERSION), Date.now());
  }

  private openIndexedDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(this.dbName, OFFLINE_SQLITE_SCHEMA_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("offline_sync_queue")) {
          const store = db.createObjectStore("offline_sync_queue", { keyPath: "id" });
          store.createIndex("idempotency_key", "idempotencyKey", { unique: true });
          store.createIndex("status_retry", ["status", "nextRetryAtMs"], { unique: false });
        }
        if (!db.objectStoreNames.contains("offline_sync_meta")) {
          db.createObjectStore("offline_sync_meta", { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB SQLite store."));
    });
  }

  private async hydrateFromIndexedDb(): Promise<void> {
    if (!this.idb) return;
    const tx = this.idb.transaction(["offline_sync_queue", "offline_sync_meta"], "readonly");
    const items = await new Promise<OfflineSyncQueueItem[]>((resolve, reject) => {
      const req = tx.objectStore("offline_sync_queue").getAll();
      req.onsuccess = () => resolve((req.result as OfflineSyncQueueItem[]) || []);
      req.onerror = () => reject(req.error);
    });
    const metas = await new Promise<Array<{ key: string; value: string; updatedAtMs: number }>>((resolve, reject) => {
      const req = tx.objectStore("offline_sync_meta").getAll();
      req.onsuccess = () => resolve((req.result as Array<{ key: string; value: string; updatedAtMs: number }>) || []);
      req.onerror = () => reject(req.error);
    });
    this.queueMap.clear();
    for (const item of items) {
      this.queueMap.set(item.id, item);
    }
    this.metaMap.clear();
    for (const m of metas) {
      this.metaMap.set(m.key, { value: m.value, updatedAtMs: m.updatedAtMs });
    }
  }

  private hydrateFromLocalStorage(): void {
    try {
      const raw = window.localStorage.getItem(LOCAL_STORAGE_MIRROR_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        queue?: OfflineSyncQueueItem[];
        meta?: Record<string, { value: string; updatedAtMs: number }>;
      };
      if (Array.isArray(parsed.queue)) {
        for (const item of parsed.queue) {
          this.queueMap.set(item.id, item);
        }
      }
      if (parsed.meta && typeof parsed.meta === "object") {
        for (const [k, v] of Object.entries(parsed.meta)) {
          this.metaMap.set(k, v);
        }
      }
    } catch {
      /* ignore corrupted local mirror */
    }
  }

  private mirrorLocalStorage(): void {
    if (!this.persistBrowser || typeof window === "undefined") return;
    try {
      const metaObj: Record<string, { value: string; updatedAtMs: number }> = {};
      for (const [k, v] of this.metaMap.entries()) metaObj[k] = v;
      window.localStorage.setItem(
        LOCAL_STORAGE_MIRROR_KEY,
        JSON.stringify({ queue: Array.from(this.queueMap.values()), meta: metaObj }),
      );
    } catch {
      /* ignore quota limits */
    }
  }

  private async putIdbItem(item: OfflineSyncQueueItem): Promise<void> {
    this.mirrorLocalStorage();
    if (!this.idb) return;
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = this.idb!.transaction("offline_sync_queue", "readwrite");
        tx.objectStore("offline_sync_queue").put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      /* localStorage mirror preserves item */
    }
  }

  private async deleteIdbIds(ids: string[]): Promise<void> {
    this.mirrorLocalStorage();
    if (!this.idb || ids.length === 0) return;
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = this.idb!.transaction("offline_sync_queue", "readwrite");
        const store = tx.objectStore("offline_sync_queue");
        for (const id of ids) store.delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      /* ignore */
    }
  }

  private sortItems(items: OfflineSyncQueueItem[]): OfflineSyncQueueItem[] {
    return items.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.createdAtMs - b.createdAtMs;
    });
  }

  async upsertItem(item: OfflineSyncQueueItem): Promise<OfflineSyncQueueItem> {
    if (!VALID_ENTITY_TYPES.has(item.entityType)) {
      throw new Error(`Invalid SQLite sync entity_type: ${item.entityType}`);
    }
    let existing: OfflineSyncQueueItem | undefined;
    for (const candidate of this.queueMap.values()) {
      if (candidate.idempotencyKey === item.idempotencyKey) {
        existing = candidate;
        break;
      }
    }

    const stored: OfflineSyncQueueItem = existing
      ? {
          ...existing,
          endpoint: item.endpoint,
          method: item.method,
          payloadJson: item.payloadJson,
          priority: Math.max(existing.priority, item.priority),
          status: "pending",
          updatedAtMs: item.updatedAtMs,
          nextRetryAtMs: 0,
          lastError: null,
        }
      : { ...item };

    this.queueMap.set(stored.id, stored);
    await this.putIdbItem(stored);
    return { ...stored };
  }

  async listItems(options?: {
    status?: OfflineSyncStatus | OfflineSyncStatus[];
    entityType?: OfflineSyncEntityType;
    limit?: number;
  }): Promise<OfflineSyncQueueItem[]> {
    const statuses = options?.status
      ? new Set(Array.isArray(options.status) ? options.status : [options.status])
      : null;
    const filtered: OfflineSyncQueueItem[] = [];
    for (const item of this.queueMap.values()) {
      if (statuses && !statuses.has(item.status)) continue;
      if (options?.entityType && item.entityType !== options.entityType) continue;
      filtered.push({ ...item });
    }
    const limit = Math.max(1, Math.min(500, options?.limit ?? 200));
    return this.sortItems(filtered).slice(0, limit);
  }

  async getDueItems(nowMs: number, limit = 50): Promise<OfflineSyncQueueItem[]> {
    const due: OfflineSyncQueueItem[] = [];
    for (const item of this.queueMap.values()) {
      if ((item.status === "pending" || item.status === "failed") && item.nextRetryAtMs <= nowMs) {
        due.push({ ...item });
      }
    }
    return this.sortItems(due).slice(0, Math.max(1, Math.min(200, limit)));
  }

  async markSyncing(id: string, nowMs: number): Promise<void> {
    const item = this.queueMap.get(id);
    if (!item) return;
    const next: OfflineSyncQueueItem = {
      ...item,
      status: "syncing",
      attemptCount: item.attemptCount + 1,
      updatedAtMs: nowMs,
    };
    this.queueMap.set(id, next);
    await this.putIdbItem(next);
  }

  async markSynced(id: string, nowMs: number): Promise<void> {
    const item = this.queueMap.get(id);
    if (!item) return;
    const next: OfflineSyncQueueItem = {
      ...item,
      status: "synced",
      updatedAtMs: nowMs,
      lastError: null,
    };
    this.queueMap.set(id, next);
    await this.putIdbItem(next);
  }

  async markFailed(
    id: string,
    errorMessage: string,
    nextRetryAtMs: number,
    deadLetter: boolean,
    nowMs: number,
  ): Promise<void> {
    const item = this.queueMap.get(id);
    if (!item) return;
    const next: OfflineSyncQueueItem = {
      ...item,
      status: deadLetter ? "dead_letter" : "failed",
      nextRetryAtMs,
      lastError: errorMessage.slice(0, 300),
      updatedAtMs: nowMs,
    };
    this.queueMap.set(id, next);
    await this.putIdbItem(next);
  }

  async resetFailedToPending(nowMs: number): Promise<number> {
    let count = 0;
    for (const [id, item] of this.queueMap.entries()) {
      if (item.status === "failed" || item.status === "dead_letter") {
        const next: OfflineSyncQueueItem = {
          ...item,
          status: "pending",
          nextRetryAtMs: 0,
          updatedAtMs: nowMs,
        };
        this.queueMap.set(id, next);
        await this.putIdbItem(next);
        count += 1;
      }
    }
    return count;
  }

  async deleteSyncedBefore(cutoffMs: number): Promise<number> {
    const toDelete: string[] = [];
    for (const [id, item] of this.queueMap.entries()) {
      if (item.status === "synced" && item.updatedAtMs <= cutoffMs) {
        toDelete.push(id);
        this.queueMap.delete(id);
      }
    }
    await this.deleteIdbIds(toDelete);
    return toDelete.length;
  }

  async getStats(): Promise<OfflineSyncStats> {
    const counts: Record<OfflineSyncStatus, number> = {
      pending: 0,
      syncing: 0,
      synced: 0,
      failed: 0,
      dead_letter: 0,
    };
    for (const item of this.queueMap.values()) {
      counts[item.status] += 1;
    }
    const lastFlushRaw = await this.getMeta("last_flush_at_ms");
    return {
      driverKind: this.driverKind,
      pending: counts.pending,
      syncing: counts.syncing,
      failed: counts.failed,
      synced: counts.synced,
      deadLetter: counts.dead_letter,
      totalQueued: counts.pending + counts.syncing + counts.failed,
      lastFlushAtMs: lastFlushRaw ? Number(lastFlushRaw) : null,
    };
  }

  async getMeta(key: string): Promise<string | null> {
    return this.metaMap.get(key)?.value ?? null;
  }

  async setMeta(key: string, value: string, nowMs: number): Promise<void> {
    this.metaMap.set(key, { value, updatedAtMs: nowMs });
    this.mirrorLocalStorage();
    if (!this.idb) return;
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = this.idb!.transaction("offline_sync_meta", "readwrite");
        tx.objectStore("offline_sync_meta").put({ key, value, updatedAtMs: nowMs });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      /* ignore */
    }
  }

  async clear(): Promise<void> {
    const ids = Array.from(this.queueMap.keys());
    this.queueMap.clear();
    await this.deleteIdbIds(ids);
  }

  async close(): Promise<void> {
    if (this.idb) {
      this.idb.close();
      this.idb = null;
    }
    this.initialized = false;
  }
}

export async function createSqliteQueueDriver(options?: {
  sqliteFilePath?: string;
  preferNativeNode?: boolean;
  dbName?: string;
  persistBrowser?: boolean;
}): Promise<SqliteQueueDriver> {
  const preferNative = options?.preferNativeNode ?? typeof window === "undefined";
  if (preferNative) {
    const sqliteMod = await tryLoadNodeSqlite();
    if (sqliteMod) {
      const driver = new NativeNodeSqliteDriver(sqliteMod, options?.sqliteFilePath ?? ":memory:");
      await driver.init();
      return driver;
    }
  }
  const browserDriver = new BrowserIndexedDbSqliteDriver({
    dbName: options?.dbName,
    persistBrowser: options?.persistBrowser,
  });
  await browserDriver.init();
  return browserDriver;
}
