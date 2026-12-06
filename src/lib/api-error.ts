import { DatabaseBusyError, DatabaseTimeoutError, DatabaseUnavailableError, isTransientDbError } from "./db";

export const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

const DEFAULT_MAX_JSON_BYTES = 131_072; // 128 KiB

export type ClassifiedApiError = {
  status: number;
  message: string;
  retryAfterSeconds?: number;
};

export function extractPgCode(error: unknown, depth = 0): string | null {
  if (depth > 4 || typeof error !== "object" || error === null) return null;
  if ("code" in error && typeof (error as { code?: unknown }).code === "string") {
    return (error as { code: string }).code;
  }
  if ("cause" in error && (error as { cause?: unknown }).cause !== undefined) {
    return extractPgCode((error as { cause?: unknown }).cause, depth + 1);
  }
  return null;
}

export function isInvalidUuidError(error: unknown): boolean {
  return extractPgCode(error) === "22P02";
}

export function isSchemaDriftError(error: unknown): boolean {
  const code = extractPgCode(error);
  return code === "42P01" || code === "42703" || code === "42P10";
}

export function isConcurrentDdlError(error: unknown): boolean {
  const code = extractPgCode(error);
  // Concurrent CREATE TABLE/INDEX/ADD COLUMN IF NOT EXISTS across serverless instances
  // can raise pg_type unique constraint (23505) or duplicate object errors (42P07/42701/42710).
  return code === "23505" || code === "42P07" || code === "42701" || code === "42710";
}

/**
 * Deduplicates in-process lazy schema-heal DDL and ignores harmless cross-instance
 * concurrent DDL race codes so cold-start bursts never fail with 500/409.
 */
export function createSchemaHealer(migrate: () => Promise<void>) {
  let migrationPromise: Promise<void> | null = null;

  const ensureSchema = (): Promise<void> => {
    if (!migrationPromise) {
      migrationPromise = migrate().catch((error) => {
        if (isConcurrentDdlError(error)) {
          return;
        }
        migrationPromise = null;
        throw error;
      });
    }
    return migrationPromise;
  };

  return async function withSchemaHeal<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (!isSchemaDriftError(error)) throw error;
      await ensureSchema();
      return operation();
    }
  };
}

export async function parseJsonObject(
  request: Request,
  invalidMessage = "Invalid request body.",
  maxBytes = DEFAULT_MAX_JSON_BYTES,
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: Response }> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return {
        ok: false,
        response: Response.json(
          { error: "Request payload is too large." },
          { status: 413, headers: NO_STORE_HEADERS },
        ),
      };
    }
  }

  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > maxBytes) {
      return {
        ok: false,
        response: Response.json(
          { error: "Request payload is too large." },
          { status: 413, headers: NO_STORE_HEADERS },
        ),
      };
    }
    if (!raw.trim()) {
      return {
        ok: false,
        response: Response.json({ error: invalidMessage }, { status: 400, headers: NO_STORE_HEADERS }),
      };
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {
        ok: false,
        response: Response.json({ error: invalidMessage }, { status: 400, headers: NO_STORE_HEADERS }),
      };
    }
    return { ok: true, body: parsed as Record<string, unknown> };
  } catch {
    return {
      ok: false,
      response: Response.json({ error: invalidMessage }, { status: 400, headers: NO_STORE_HEADERS }),
    };
  }
}

export function classifyApiError(
  error: unknown,
  fallbackMessage = "The request could not be completed right now. Please try again.",
): ClassifiedApiError {
  if (typeof DatabaseUnavailableError === "function" && error instanceof DatabaseUnavailableError) {
    return {
      status: 503,
      message: "Service is temporarily unavailable. Please try again shortly.",
      retryAfterSeconds: 2,
    };
  }
  if (typeof DatabaseBusyError === "function" && error instanceof DatabaseBusyError) {
    return {
      status: 503,
      message: "Service is temporarily busy under high load. Please retry in a moment.",
      retryAfterSeconds: 2,
    };
  }
  if (typeof DatabaseTimeoutError === "function" && error instanceof DatabaseTimeoutError) {
    return {
      status: 503,
      message: "Database request timed out. Please retry in a moment.",
      retryAfterSeconds: 2,
    };
  }

  const code = extractPgCode(error);
  switch (code) {
    case "DB_UNAVAILABLE":
    case "DB_BUSY":
    case "DB_TIMEOUT":
      return {
        status: 503,
        message: "Service is temporarily busy. Please retry in a moment.",
        retryAfterSeconds: 2,
      };
    case "23505":
      return { status: 409, message: "A conflicting record already exists." };
    case "40001":
    case "40P01":
    case "55P03":
      return {
        status: 409,
        message: "Concurrent update conflict. Please retry your request.",
        retryAfterSeconds: 1,
      };
    case "22P02":
    case "22001":
    case "22003":
    case "22007":
    case "22008":
    case "22023":
    case "23502":
    case "23514":
      return { status: 400, message: "Invalid input supplied." };
    case "23503":
      return { status: 401, message: "Session account is no longer valid. Please sign in again." };
    case "53300":
    case "53400":
    case "57014":
    case "57P01":
    case "57P02":
    case "57P03":
    case "08000":
    case "08001":
    case "08003":
    case "08004":
    case "08006":
    case "08P01":
      return {
        status: 503,
        message: "Database is temporarily busy. Please retry in a moment.",
        retryAfterSeconds: 2,
      };
    default:
      if (error instanceof Error && /NEXTAUTH_SECRET is required/i.test(error.message)) {
        return {
          status: 503,
          message: "Authentication service is temporarily unavailable. Please try again shortly.",
          retryAfterSeconds: 5,
        };
      }
      if (typeof isTransientDbError === "function" && isTransientDbError(error)) {
        return {
          status: 503,
          message: "Service is temporarily busy. Please retry in a moment.",
          retryAfterSeconds: 2,
        };
      }
      return { status: 500, message: fallbackMessage };
  }
}

export function handleApiError(
  error: unknown,
  context: string,
  fallbackMessage?: string,
): Response {
  const classified = classifyApiError(error, fallbackMessage);
  const code = extractPgCode(error);
  if (classified.status >= 500) {
    console.error(`[api:${context}]`, code ?? (error instanceof Error ? error.name : "unknown"));
  }
  const headers: Record<string, string> = { ...NO_STORE_HEADERS };
  if (classified.retryAfterSeconds) {
    headers["Retry-After"] = String(classified.retryAfterSeconds);
  }
  return Response.json({ error: classified.message }, { status: classified.status, headers });
}
