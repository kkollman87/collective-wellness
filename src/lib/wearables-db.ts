import { createSchemaHealer } from "./api-error";
import { sql } from "./db";
import {
  detectWearablePartnerApp,
  resolveWearableSyncMethod,
  type WearableConnectionRecord,
  type WearableConnectionStatus,
} from "./wearable-partners";
import {
  DEFAULT_WEARABLE_REMINDER_STATE,
  normalizeWearableReminderState,
  type WearableReminderState,
} from "./wearable-reminders";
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

type WearableConnectionRow = {
  device_name: string;
  partner_app: string;
  sync_method: string | null;
  status: string;
  updated_at: string | null;
};

export const withWearableConnectionsSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS wearable_connections (
    user_id TEXT NOT NULL,
    device_name TEXT NOT NULL,
    partner_app TEXT NOT NULL,
    sync_method TEXT NOT NULL DEFAULT 'OAuth/API',
    status TEXT NOT NULL DEFAULT 'not_connected',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, device_name)
  )`;
  await sql`ALTER TABLE wearable_connections ADD COLUMN IF NOT EXISTS partner_app TEXT NOT NULL DEFAULT 'Google Fit / Health Connect'`;
  await sql`ALTER TABLE wearable_connections ADD COLUMN IF NOT EXISTS sync_method TEXT NOT NULL DEFAULT 'OAuth/API'`;
  await sql`ALTER TABLE wearable_connections ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'not_connected'`;
  await sql`ALTER TABLE wearable_connections ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`;
});

export async function loadUserWearableConnections(userId: string): Promise<WearableConnectionRecord[]> {
  const rows = await withWearableConnectionsSchemaHeal(
    () => sql`SELECT device_name,
        partner_app,
        sync_method,
        status,
        updated_at::text AS updated_at
      FROM wearable_connections
      WHERE user_id = ${userId}
      ORDER BY device_name ASC`,
  ) as WearableConnectionRow[];

  return rows.map((row) => {
    const detection = detectWearablePartnerApp(row.device_name, row.partner_app);
    const partner = detection.partner;
    const syncMethod = resolveWearableSyncMethod(row.device_name, partner.name, row.sync_method);
    return {
      deviceName: row.device_name,
      partnerApp: partner.name,
      partnerUrl: partner.connectUrl,
      syncMethod,
      status: row.status === "connected" ? "connected" : "not_connected",
      supported: detection.supported,
      unsupportedAlert: detection.alertMessage,
      updatedAt: row.updated_at ?? null,
    };
  });
}

export async function upsertWearableConnection(input: {
  userId: string;
  deviceName: string;
  partnerApp?: string | null;
  syncMethod?: string | null;
  status: WearableConnectionStatus;
}): Promise<WearableConnectionRecord> {
  const cleanName = input.deviceName.trim().slice(0, 60);
  const detection = detectWearablePartnerApp(cleanName, input.partnerApp);
  const partner = detection.partner;
  const syncMethod = resolveWearableSyncMethod(cleanName, partner.name, input.syncMethod);
  const status: WearableConnectionStatus = input.status === "connected" ? "connected" : "not_connected";

  const rows = await withWearableConnectionsSchemaHeal(
    () => sql`INSERT INTO wearable_connections (
        user_id,
        device_name,
        partner_app,
        sync_method,
        status,
        updated_at
      )
      VALUES (
        ${input.userId},
        ${cleanName},
        ${partner.name},
        ${syncMethod},
        ${status},
        NOW()
      )
      ON CONFLICT (user_id, device_name) DO UPDATE SET
        partner_app = EXCLUDED.partner_app,
        sync_method = EXCLUDED.sync_method,
        status = EXCLUDED.status,
        updated_at = NOW()
      RETURNING device_name, partner_app, sync_method, status, updated_at::text AS updated_at`,
  ) as WearableConnectionRow[];

  const saved = rows[0];
  return {
    deviceName: saved?.device_name ?? cleanName,
    partnerApp: partner.name,
    partnerUrl: partner.connectUrl,
    syncMethod: resolveWearableSyncMethod(cleanName, partner.name, saved?.sync_method ?? syncMethod),
    status: saved?.status === "connected" ? "connected" : status,
    supported: detection.supported,
    unsupportedAlert: detection.alertMessage,
    updatedAt: saved?.updated_at ?? new Date().toISOString(),
  };
}

type WearableReminderRow = {
  app_open_count: number | null;
  wearable_prompt_shown_first: boolean | null;
  wearable_reminders_disabled: boolean | null;
  last_prompt_open_count: number | null;
  updated_at: string | null;
};

export const withWearableRemindersSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS wearable_reminder_state (
    user_id TEXT PRIMARY KEY,
    app_open_count INTEGER NOT NULL DEFAULT 0,
    wearable_prompt_shown_first BOOLEAN NOT NULL DEFAULT FALSE,
    wearable_reminders_disabled BOOLEAN NOT NULL DEFAULT FALSE,
    last_prompt_open_count INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`ALTER TABLE wearable_reminder_state ADD COLUMN IF NOT EXISTS app_open_count INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE wearable_reminder_state ADD COLUMN IF NOT EXISTS wearable_prompt_shown_first BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE wearable_reminder_state ADD COLUMN IF NOT EXISTS wearable_reminders_disabled BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE wearable_reminder_state ADD COLUMN IF NOT EXISTS last_prompt_open_count INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE wearable_reminder_state ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`;
});

function rowToReminderState(row?: WearableReminderRow): WearableReminderState {
  if (!row) return { ...DEFAULT_WEARABLE_REMINDER_STATE };
  return normalizeWearableReminderState({
    appOpenCount: row.app_open_count ?? 0,
    wearablePromptShownFirst: Boolean(row.wearable_prompt_shown_first),
    wearableRemindersDisabled: Boolean(row.wearable_reminders_disabled),
    lastPromptOpenCount: row.last_prompt_open_count ?? 0,
    updatedAt: row.updated_at ?? null,
  });
}

export async function loadUserWearableReminderState(userId: string): Promise<WearableReminderState> {
  const rows = (await withWearableRemindersSchemaHeal(
    () => sql`SELECT
        app_open_count,
        wearable_prompt_shown_first,
        wearable_reminders_disabled,
        last_prompt_open_count,
        updated_at::text AS updated_at
      FROM wearable_reminder_state
      WHERE user_id = ${userId}
      LIMIT 1`,
  )) as WearableReminderRow[];
  return rowToReminderState(rows[0]);
}

export async function saveUserWearableReminderState(
  userId: string,
  state: WearableReminderState,
): Promise<WearableReminderState> {
  const normalized = normalizeWearableReminderState(state);
  const rows = (await withWearableRemindersSchemaHeal(
    () => sql`INSERT INTO wearable_reminder_state (
        user_id,
        app_open_count,
        wearable_prompt_shown_first,
        wearable_reminders_disabled,
        last_prompt_open_count,
        updated_at
      )
      VALUES (
        ${userId},
        ${normalized.appOpenCount},
        ${normalized.wearablePromptShownFirst},
        ${normalized.wearableRemindersDisabled},
        ${normalized.lastPromptOpenCount},
        NOW()
      )
      ON CONFLICT (user_id) DO UPDATE SET
        app_open_count = EXCLUDED.app_open_count,
        wearable_prompt_shown_first = EXCLUDED.wearable_prompt_shown_first,
        wearable_reminders_disabled = EXCLUDED.wearable_reminders_disabled,
        last_prompt_open_count = EXCLUDED.last_prompt_open_count,
        updated_at = NOW()
      RETURNING
        app_open_count,
        wearable_prompt_shown_first,
        wearable_reminders_disabled,
        last_prompt_open_count,
        updated_at::text AS updated_at`,
  )) as WearableReminderRow[];
  return rowToReminderState(rows[0] ?? {
    app_open_count: normalized.appOpenCount,
    wearable_prompt_shown_first: normalized.wearablePromptShownFirst,
    wearable_reminders_disabled: normalized.wearableRemindersDisabled,
    last_prompt_open_count: normalized.lastPromptOpenCount,
    updated_at: new Date().toISOString(),
  });
}
