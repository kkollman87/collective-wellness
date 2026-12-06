import { neon, neonConfig, Pool, type NeonQueryFunction, type PoolClient } from "@neondatabase/serverless";

// Route one-shot Pool queries over HTTP fetch pooling in serverless runtimes.
neonConfig.poolQueryViaFetch = true;

const TRANSIENT_PG_CODES = new Set([
  "40001", // serialization_failure
  "40P01", // deadlock_detected
  "53300", // too_many_connections
  "53400", // configuration_limit_exceeded
  "55P03", // lock_not_available
  "57014", // query_canceled / statement_timeout
  "57P01", // admin_shutdown
  "57P02", // crash_shutdown
  "57P03", // cannot_connect_now
  "08000", // connection_exception
  "08001", // sqlclient_unable_to_establish_sqlconnection
  "08003", // connection_does_not_exist
  "08004", // sqlserver_rejected_establishment_of_sqlconnection
  "08006", // connection_failure
  "08P01", // protocol_violation
]);

const TRANSIENT_NETWORK_PATTERNS =
  /ECONNRESET|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED|EPIPE|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET|UND_ERR_HEADERS_TIMEOUT|fetch failed|socket|connection terminated|timeout|aborted|network error/i;

export class DatabaseUnavailableError extends Error {
  readonly code = "DB_UNAVAILABLE";
  constructor(message = "Database connection is not configured or temporarily unavailable.") {
    super(message);
    this.name = "DatabaseUnavailableError";
  }
}

export class DatabaseTimeoutError extends Error {
  readonly code = "DB_TIMEOUT";
  constructor(message = "Database query timed out.") {
    super(message);
    this.name = "DatabaseTimeoutError";
  }
}

export class DatabaseBusyError extends Error {
  readonly code = "DB_BUSY";
  constructor(message = "Database concurrency queue is saturated. Please retry shortly.") {
    super(message);
    this.name = "DatabaseBusyError";
  }
}

type GlobalDbCache = {
  __cwNeonSql?: NeonQueryFunction<false, false>;
  __cwNeonSqlUrl?: string;
  __cwNeonPool?: Pool;
  __cwNeonPoolUrl?: string;
};

const globalCache = globalThis as unknown as GlobalDbCache;

function parseBoundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new DatabaseUnavailableError("DATABASE_URL is required to use the database.");
  }
  return url;
}

function getRawSqlClient(): NeonQueryFunction<false, false> {
  const url = requireDatabaseUrl();
  if (!globalCache.__cwNeonSql || globalCache.__cwNeonSqlUrl !== url) {
    globalCache.__cwNeonSql = neon(url, {
      fetchOptions: { cache: "no-store" },
    });
    globalCache.__cwNeonSqlUrl = url;
  }
  return globalCache.__cwNeonSql;
}

/**
 * Bounded singleton Neon Pool for callers needing interactive transactions.
 * Reused across hot reloads and concurrent invocations to prevent connection exhaustion.
 */
export function getDbPool(): Pool {
  const url = requireDatabaseUrl();
  if (!globalCache.__cwNeonPool || globalCache.__cwNeonPoolUrl !== url) {
    const previousPool = globalCache.__cwNeonPool;
    const pool = new Pool({
      connectionString: url,
      max: parseBoundedInt(process.env.DB_POOL_MAX, 10, 1, 25),
      idleTimeoutMillis: parseBoundedInt(process.env.DB_POOL_IDLE_TIMEOUT_MS, 20_000, 1_000, 120_000),
      connectionTimeoutMillis: parseBoundedInt(process.env.DB_POOL_CONNECT_TIMEOUT_MS, 8_000, 1_000, 30_000),
      maxUses: 7_500,
      allowExitOnIdle: true,
    });
    // Prevent unhandled 'error' events on idle clients from crashing the Node.js process.
    pool.on("error", (error: unknown) => {
      const code = typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : "unknown";
      console.error("[db:pool]", code);
    });
    globalCache.__cwNeonPool = pool;
    globalCache.__cwNeonPoolUrl = url;
    if (previousPool) {
      void previousPool.end().catch(() => undefined);
    }
  }
  return globalCache.__cwNeonPool;
}

export function isTransientDbError(error: unknown, depth = 0): boolean {
  if (depth > 4 || typeof error !== "object" || error === null) return false;
  if (error instanceof DatabaseUnavailableError || error instanceof DatabaseBusyError) {
    return false;
  }
  if (error instanceof DatabaseTimeoutError) {
    return true;
  }
  if ("code" in error && typeof (error as { code?: unknown }).code === "string") {
    if (TRANSIENT_PG_CODES.has((error as { code: string }).code)) return true;
  }
  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") return true;
    if (TRANSIENT_NETWORK_PATTERNS.test(error.message)) return true;
  }
  if ("cause" in error && (error as { cause?: unknown }).cause !== undefined) {
    return isTransientDbError((error as { cause?: unknown }).cause, depth + 1);
  }
  return false;
}

type QueueWaiter = {
  resolve: () => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

let activeQueries = 0;
const queryWaitQueue: QueueWaiter[] = [];

/**
 * In-process bounded concurrency semaphore that sheds excess burst load with
 * DatabaseBusyError (503 + Retry-After) instead of saturating sockets or OOMing.
 */
export async function withDbConcurrencyLimit<T>(
  operation: () => Promise<T>,
  options?: { maxConcurrent?: number; maxQueued?: number; queueTimeoutMs?: number },
): Promise<T> {
  const maxConcurrent = options?.maxConcurrent ?? parseBoundedInt(process.env.DB_MAX_CONCURRENT_QUERIES, 25, 1, 100);
  const maxQueued = options?.maxQueued ?? parseBoundedInt(process.env.DB_MAX_QUEUED_QUERIES, 100, 0, 500);
  const queueTimeoutMs = options?.queueTimeoutMs ?? parseBoundedInt(process.env.DB_QUEUE_TIMEOUT_MS, 5_000, 100, 30_000);

  if (activeQueries >= maxConcurrent) {
    if (queryWaitQueue.length >= maxQueued) {
      throw new DatabaseBusyError();
    }
    await new Promise<void>((resolve, reject) => {
      const waiter: QueueWaiter = {
        resolve: () => {
          clearTimeout(waiter.timer);
          resolve();
        },
        reject: (err: Error) => {
          clearTimeout(waiter.timer);
          reject(err);
        },
        timer: setTimeout(() => {
          const idx = queryWaitQueue.indexOf(waiter);
          if (idx >= 0) queryWaitQueue.splice(idx, 1);
          reject(new DatabaseBusyError("Timed out waiting for a database connection slot."));
        }, queueTimeoutMs),
      };
      queryWaitQueue.push(waiter);
    });
  }

  activeQueries += 1;
  try {
    return await operation();
  } finally {
    activeQueries = Math.max(0, activeQueries - 1);
    const next = queryWaitQueue.shift();
    if (next) {
      next.resolve();
    }
  }
}

export async function withQueryTimeout<T>(
  operation: () => Promise<T>,
  timeoutMs = parseBoundedInt(process.env.DB_QUERY_TIMEOUT_MS, 10_000, 500, 60_000),
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DatabaseTimeoutError()), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function withDbRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 3,
): Promise<T> {
  const boundedAttempts = Math.max(1, Math.min(5, Math.floor(maxAttempts)));
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await operation();
    } catch (error) {
      if (attempt >= boundedAttempts || !isTransientDbError(error)) {
        throw error;
      }
      const baseDelay = Math.min(400, 40 * 2 ** (attempt - 1));
      const backoffMs = baseDelay + Math.floor(Math.random() * 35);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
}

/**
 * Runs an interactive PostgreSQL transaction using the bounded Pool with automatic
 * ROLLBACK on failure, guaranteed client release, and retry on serialization/deadlock errors.
 */
export async function withDbTransaction<T>(
  operation: (client: PoolClient) => Promise<T>,
  maxAttempts = 3,
): Promise<T> {
  return withDbRetry(
    () =>
      withDbConcurrencyLimit(async () => {
        const client = await getDbPool().connect();
        try {
          await client.query("BEGIN");
          const result = await operation(client);
          await client.query("COMMIT");
          return result;
        } catch (error) {
          try {
            await client.query("ROLLBACK");
          } catch {
            // Connection may already be closed; ignore rollback error and surface original failure.
          }
          throw error;
        } finally {
          client.release();
        }
      }),
    maxAttempts,
  );
}

/**
 * Tagged-template Neon SQL runner with lazy initialization, bounded concurrency,
 * per-attempt timeout, and automatic bounded retries for transient errors.
 */
export function sql(
  strings: TemplateStringsArray,
  ...values: unknown[]
): Promise<Record<string, unknown>[]> {
  return withDbRetry(() =>
    withDbConcurrencyLimit(() =>
      withQueryTimeout(() => getRawSqlClient()(strings, ...values)),
    ),
  );
}
