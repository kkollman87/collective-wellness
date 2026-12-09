import { createSchemaHealer } from "./api-error";
import { sql } from "./db";
import {
  deduplicateWearableSnapshots,
  getWearableProvider,
  type WearableBiometricSnapshot,
  type WearableProviderId,
} from "./wearables";

type WearableEventRow = {
  event_id: string;
  provider: string;
  local_date: string;
  recorded_at: string;
  metrics: Record<string, unknown> | null;
};

export const withWearablesSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS wearable_biometric_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    event_id TEXT NOT NULL,
    local_date DATE NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL,
    metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
    signature_verified BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, provider, event_id)
  )`;
  await sql`ALTER TABLE wearable_biometric_events ADD COLUMN IF NOT EXISTS signature_verified BOOLEAN NOT NULL DEFAULT TRUE`;
  await sql`ALTER TABLE wearable_biometric_events ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS wearable_biometric_events_user_provider_event_unique ON wearable_biometric_events (user_id, provider, event_id)`;
  await sql`CREATE INDEX IF NOT EXISTS wearable_biometric_events_user_date_idx ON wearable_biometric_events (user_id, local_date DESC)`;
});

function rowToSnapshot(row: WearableEventRow): WearableBiometricSnapshot | null {
  const spec = getWearableProvider(row.provider);
  if (!spec) return null;
  const m = (row.metrics ?? {}) as Record<string, unknown>;
  const numOrNull = (val: unknown): number | null => {
    if (val === null || val === undefined) return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  };
  return {
    eventId: row.event_id,
    provider: spec.id as WearableProviderId,
    providerName: spec.name,
    localDate: row.local_date,
    recordedAt: row.recorded_at,
    steps: numOrNull(m.steps),
    activeMinutes: numOrNull(m.activeMinutes),
    activeCalories: numOrNull(m.activeCalories),
    sleepDurationMinutes: numOrNull(m.sleepDurationMinutes),
    sleepScore: numOrNull(m.sleepScore),
    recoveryScore: numOrNull(m.recoveryScore),
    hrvMs: numOrNull(m.hrvMs),
    restingHeartRateBpm: numOrNull(m.restingHeartRateBpm),
    distanceMeters: numOrNull(m.distanceMeters),
    activityType: typeof m.activityType === "string" ? m.activityType : null,
  };
}

export async function loadUserWearableSnapshots(userId: string): Promise<WearableBiometricSnapshot[]> {
  const rows = await withWearablesSchemaHeal(
    () => sql`SELECT event_id,
        provider,
        local_date::text AS local_date,
        recorded_at::text AS recorded_at,
        metrics
      FROM wearable_biometric_events
      WHERE user_id = ${userId}
      ORDER BY local_date DESC, recorded_at DESC, provider ASC, event_id ASC
      LIMIT 120`,
  ) as WearableEventRow[];

  return deduplicateWearableSnapshots(
    rows.map(rowToSnapshot).filter((item): item is WearableBiometricSnapshot => item !== null),
  );
}

export async function upsertWearableSnapshot(input: {
  userId: string;
  snapshot: WearableBiometricSnapshot;
  signatureVerified: boolean;
}): Promise<{ snapshot: WearableBiometricSnapshot; deduplicated: boolean }> {
  const { userId, snapshot, signatureVerified } = input;
  const metricsJson = JSON.stringify({
    steps: snapshot.steps,
    activeMinutes: snapshot.activeMinutes,
    activeCalories: snapshot.activeCalories,
    sleepDurationMinutes: snapshot.sleepDurationMinutes,
    sleepScore: snapshot.sleepScore,
    recoveryScore: snapshot.recoveryScore,
    hrvMs: snapshot.hrvMs,
    restingHeartRateBpm: snapshot.restingHeartRateBpm,
    distanceMeters: snapshot.distanceMeters,
    activityType: snapshot.activityType,
  });

  const existingRows = await withWearablesSchemaHeal(
    () => sql`SELECT event_id FROM wearable_biometric_events
      WHERE user_id = ${userId} AND provider = ${snapshot.provider} AND event_id = ${snapshot.eventId}
      LIMIT 1`,
  ) as Array<{ event_id: string }>;
  const deduplicated = existingRows.length > 0;

  await withWearablesSchemaHeal(
    () => sql`INSERT INTO wearable_biometric_events (
        user_id,
        provider,
        event_id,
        local_date,
        recorded_at,
        metrics,
        signature_verified,
        updated_at
      )
      VALUES (
        ${userId},
        ${snapshot.provider},
        ${snapshot.eventId},
        ${snapshot.localDate}::date,
        ${snapshot.recordedAt}::timestamptz,
        ${metricsJson}::jsonb,
        ${signatureVerified},
        NOW()
      )
      ON CONFLICT (user_id, provider, event_id) DO UPDATE SET
        local_date = EXCLUDED.local_date,
        recorded_at = GREATEST(wearable_biometric_events.recorded_at, EXCLUDED.recorded_at),
        metrics = EXCLUDED.metrics,
        signature_verified = EXCLUDED.signature_verified,
        updated_at = NOW()`,
  );

  return { snapshot, deduplicated };
}
