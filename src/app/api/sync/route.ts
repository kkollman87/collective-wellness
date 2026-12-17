import { cookies } from "next/headers";
import {
  createSchemaHealer,
  handleApiError,
  NO_STORE_HEADERS,
  parseJsonObject,
} from "../../../lib/api-error";
import { sql } from "../../../lib/db";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";
import { VALID_ENTITY_TYPES, type OfflineSyncEntityType } from "../../../lib/sync/schema";
import { classifyHeartRateZone, validateTelemetryClientMessage } from "../../../lib/telemetry";
import { getTelemetrySessionHub } from "../../../lib/telemetry-ws";

const MAX_BATCH_MUTATIONS = 50;
const MAX_SYNC_BODY_BYTES = 256 * 1024;

type BatchMutationInput = {
  id: string;
  entityType: OfflineSyncEntityType;
  idempotencyKey: string;
  endpoint?: string;
  payload: Record<string, unknown>;
  createdAtMs?: number;
};

export type BatchMutationReceipt = {
  id: string;
  idempotencyKey: string;
  entityType: OfflineSyncEntityType | "unknown";
  status: "synced" | "duplicate" | "rejected";
  error?: string;
};

const withSyncSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS workout_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day_key TEXT NOT NULL,
    local_date DATE NOT NULL,
    notes JSONB,
    completed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS workout_logs_user_day_date_unique ON workout_logs (user_id, day_key, local_date)`;

  await sql`CREATE TABLE IF NOT EXISTS workout_telemetry_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    bpm SMALLINT,
    zone_number SMALLINT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS workout_telemetry_events_user_idem_unique ON workout_telemetry_events (user_id, idempotency_key)`;

  await sql`CREATE TABLE IF NOT EXISTS offline_sync_receipts (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    idempotency_key TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, idempotency_key)
  )`;
});

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function parseBatchMutation(raw: unknown): BatchMutationInput | { error: string; id: string; idempotencyKey: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { id: "unknown", idempotencyKey: "", error: "Mutation entry must be a JSON object." };
  }
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim().slice(0, 80) : "unknown";
  const idempotencyKey =
    typeof obj.idempotencyKey === "string" ? obj.idempotencyKey.trim().slice(0, 128) : "";
  const entityType = obj.entityType as OfflineSyncEntityType;

  if (!idempotencyKey) {
    return { id, idempotencyKey: "", error: "idempotencyKey is required." };
  }
  if (!VALID_ENTITY_TYPES.has(entityType)) {
    return { id, idempotencyKey, error: `Unsupported entityType: ${String(obj.entityType)}` };
  }
  let payload: Record<string, unknown> | null = null;
  if (obj.payload && typeof obj.payload === "object" && !Array.isArray(obj.payload)) {
    payload = obj.payload as Record<string, unknown>;
  } else if (typeof obj.payloadJson === "string") {
    try {
      const parsed = JSON.parse(obj.payloadJson) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      return { id, idempotencyKey, error: "Malformed payloadJson." };
    }
  }
  if (!payload) {
    return { id, idempotencyKey, error: "Mutation payload must be a JSON object." };
  }

  return {
    id,
    entityType,
    idempotencyKey,
    endpoint: typeof obj.endpoint === "string" ? obj.endpoint.slice(0, 120) : undefined,
    payload,
    createdAtMs: typeof obj.createdAtMs === "number" && Number.isFinite(obj.createdAtMs) ? obj.createdAtMs : Date.now(),
  };
}

export async function GET() {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to view Neon PostgreSQL sync status." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const rows = await withSyncSchemaHeal(async () => {
      return (await sql`
        SELECT idempotency_key, entity_type, synced_at
        FROM offline_sync_receipts
        WHERE user_id = ${userId}
        ORDER BY synced_at DESC
        LIMIT 50
      `) as Array<{ idempotency_key: string; entity_type: string; synced_at: string }>;
    });

    return Response.json(
      {
        syncedCount: rows.length,
        lastSyncedAt: rows[0]?.synced_at ?? null,
        recentReceipts: rows.map((r) => ({
          idempotencyKey: r.idempotency_key,
          entityType: r.entity_type,
          syncedAt: r.synced_at,
        })),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "sync/GET", "Unable to fetch Neon sync receipts.");
  }
}

export async function POST(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to sync queued offline mutations to Neon PostgreSQL." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = await parseJsonObject(request, "Invalid sync batch payload.", MAX_SYNC_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const rawMutations = parsed.body.mutations;
    if (!Array.isArray(rawMutations)) {
      return Response.json(
        { error: "mutations must be a non-empty array." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    if (rawMutations.length === 0) {
      return Response.json(
        { ok: true, results: [], syncedCount: 0, duplicateCount: 0, rejectedCount: 0, syncedAt: new Date().toISOString() },
        { headers: NO_STORE_HEADERS },
      );
    }
    if (rawMutations.length > MAX_BATCH_MUTATIONS) {
      return Response.json(
        { error: `Maximum ${MAX_BATCH_MUTATIONS} mutations per sync batch.` },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const results: BatchMutationReceipt[] = [];
    const hub = getTelemetrySessionHub();

    await withSyncSchemaHeal(async () => {
      for (const rawItem of rawMutations) {
        const item = parseBatchMutation(rawItem);
        if ("error" in item) {
          results.push({
            id: item.id,
            idempotencyKey: item.idempotencyKey,
            entityType: "unknown",
            status: "rejected",
            error: item.error,
          });
          continue;
        }

        // Workout logs can legitimately be updated multiple times for the same dayKey+localDate,
        // so only deduplicate telemetry/coaching events by receipt; workout logs always upsert cleanly.
        if (item.entityType !== "workout_log") {
          const existing = (await sql`
            SELECT idempotency_key FROM offline_sync_receipts
            WHERE user_id = ${userId} AND idempotency_key = ${item.idempotencyKey}
            LIMIT 1
          `) as Array<{ idempotency_key: string }>;
          if (existing.length > 0) {
            results.push({
              id: item.id,
              idempotencyKey: item.idempotencyKey,
              entityType: item.entityType,
              status: "duplicate",
            });
            continue;
          }
        }

        if (item.entityType === "workout_log") {
          const dayKey = typeof item.payload.dayKey === "string" ? item.payload.dayKey.trim().slice(0, 40) : "";
          const localDate = item.payload.localDate;
          if (!dayKey || !isValidIsoDate(localDate) || !Array.isArray(item.payload.exercises)) {
            results.push({
              id: item.id,
              idempotencyKey: item.idempotencyKey,
              entityType: item.entityType,
              status: "rejected",
              error: "workout_log requires valid dayKey, YYYY-MM-DD localDate, and exercises array.",
            });
            continue;
          }

          const completed = Boolean(item.payload.completed);
          const notesPayload = JSON.stringify({
            week: typeof item.payload.week === "number" ? item.payload.week : 1,
            experience: typeof item.payload.experience === "string" ? item.payload.experience : "Intermediate",
            exercises: item.payload.exercises,
            syncedFromOfflineSqlite: true,
          });

          await sql`
            INSERT INTO workout_logs (user_id, day_key, local_date, notes, completed, updated_at)
            VALUES (${userId}, ${dayKey}, ${localDate}, ${notesPayload}::jsonb, ${completed}, NOW())
            ON CONFLICT (user_id, day_key, local_date)
            DO UPDATE SET notes = EXCLUDED.notes, completed = EXCLUDED.completed, updated_at = NOW()
          `;
          await sql`
            INSERT INTO offline_sync_receipts (user_id, idempotency_key, entity_type, synced_at)
            VALUES (${userId}, ${item.idempotencyKey}, ${item.entityType}, NOW())
            ON CONFLICT (user_id, idempotency_key)
            DO UPDATE SET synced_at = NOW()
          `;

          results.push({
            id: item.id,
            idempotencyKey: item.idempotencyKey,
            entityType: item.entityType,
            status: "synced",
          });
          continue;
        }

        // Telemetry sample / telemetry session / coaching event
        const validated = validateTelemetryClientMessage(item.payload);
        if (!validated.ok) {
          results.push({
            id: item.id,
            idempotencyKey: item.idempotencyKey,
            entityType: item.entityType,
            status: "rejected",
            error: validated.error,
          });
          continue;
        }

        const msg = validated.message;
        const sessionId = "sessionId" in msg ? msg.sessionId : "active-workout";
        const bpm = msg.type === "metric:sample" ? msg.bpm : null;
        const zoneNumber = bpm !== null ? classifyHeartRateZone(bpm).zone : null;
        const recordedAt = new Date(item.createdAtMs ?? Date.now()).toISOString();

        await sql`
          INSERT INTO workout_telemetry_events (
            user_id, session_id, event_type, idempotency_key, bpm, zone_number, payload, recorded_at, synced_at
          )
          VALUES (
            ${userId},
            ${sessionId},
            ${msg.type},
            ${item.idempotencyKey},
            ${bpm},
            ${zoneNumber},
            ${JSON.stringify(item.payload)}::jsonb,
            ${recordedAt}::timestamptz,
            NOW()
          )
          ON CONFLICT (user_id, idempotency_key) DO NOTHING
        `;
        await sql`
          INSERT INTO offline_sync_receipts (user_id, idempotency_key, entity_type, synced_at)
          VALUES (${userId}, ${item.idempotencyKey}, ${item.entityType}, NOW())
          ON CONFLICT (user_id, idempotency_key) DO NOTHING
        `;

        // Mirror recovered telemetry event into live hub so any open session reflects the synced state.
        hub.processMessage(userId, msg, "sse-duplex", item.createdAtMs ?? Date.now());

        results.push({
          id: item.id,
          idempotencyKey: item.idempotencyKey,
          entityType: item.entityType,
          status: "synced",
        });
      }
    });

    const syncedCount = results.filter((r) => r.status === "synced").length;
    const duplicateCount = results.filter((r) => r.status === "duplicate").length;
    const rejectedCount = results.filter((r) => r.status === "rejected").length;

    return Response.json(
      {
        ok: true,
        results,
        syncedCount,
        duplicateCount,
        rejectedCount,
        syncedAt: new Date().toISOString(),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "sync/POST", "Unable to flush offline mutations to Neon PostgreSQL.");
  }
}
