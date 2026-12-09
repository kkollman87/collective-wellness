export type WearableProviderId =
  | "apple-health"
  | "garmin"
  | "samsung-health"
  | "nothing-x"
  | "google-fit"
  | "oura"
  | "whoop"
  | "strava"
  | "withings"
  | "fitbit"
  | "polar-flow";

export type WearableProviderSpec = {
  readonly id: WearableProviderId;
  readonly name: string;
  readonly shortName: string;
  readonly signatureHeaders: readonly string[];
  readonly timestampHeaders: readonly string[];
  readonly envSecretKey: string;
  readonly webhookPath: string;
  readonly supportedMetrics: readonly string[];
  readonly tone: "green" | "teal" | "honey" | "terracotta" | "plum";
};

export const WEARABLE_PROVIDERS: readonly WearableProviderSpec[] = [
  {
    id: "apple-health",
    name: "Apple Health",
    shortName: "Apple Health",
    signatureHeaders: ["x-apple-health-signature", "x-cw-signature"],
    timestampHeaders: ["x-webhook-timestamp", "x-cw-timestamp"],
    envSecretKey: "WEARABLE_WEBHOOK_SECRET_APPLE_HEALTH",
    webhookPath: "/api/wearables/webhook/apple-health",
    supportedMetrics: ["Steps", "Active kcal", "Active min", "Sleep", "HRV"],
    tone: "terracotta",
  },
  {
    id: "garmin",
    name: "Garmin",
    shortName: "Garmin",
    signatureHeaders: ["x-garmin-signature", "x-cw-signature"],
    timestampHeaders: ["x-webhook-timestamp", "x-cw-timestamp"],
    envSecretKey: "WEARABLE_WEBHOOK_SECRET_GARMIN",
    webhookPath: "/api/wearables/webhook/garmin",
    supportedMetrics: ["Steps", "Active kcal", "Active min", "Sleep", "Recovery"],
    tone: "teal",
  },
  {
    id: "samsung-health",
    name: "Samsung Health",
    shortName: "Samsung Health",
    signatureHeaders: ["x-samsung-health-signature", "x-cw-signature"],
    timestampHeaders: ["x-webhook-timestamp", "x-cw-timestamp"],
    envSecretKey: "WEARABLE_WEBHOOK_SECRET_SAMSUNG_HEALTH",
    webhookPath: "/api/wearables/webhook/samsung-health",
    supportedMetrics: ["Steps", "Active kcal", "Sleep Score", "Active min"],
    tone: "green",
  },
  {
    id: "nothing-x",
    name: "Nothing X",
    shortName: "Nothing X",
    signatureHeaders: ["x-nothing-x-signature", "x-cw-signature"],
    timestampHeaders: ["x-webhook-timestamp", "x-cw-timestamp"],
    envSecretKey: "WEARABLE_WEBHOOK_SECRET_NOTHING_X",
    webhookPath: "/api/wearables/webhook/nothing-x",
    supportedMetrics: ["Steps", "Active min", "Sleep", "Active kcal"],
    tone: "plum",
  },
  {
    id: "google-fit",
    name: "Google Fit",
    shortName: "Google Fit",
    signatureHeaders: ["x-goog-signature", "x-google-fit-signature", "x-cw-signature"],
    timestampHeaders: ["x-webhook-timestamp", "x-cw-timestamp"],
    envSecretKey: "WEARABLE_WEBHOOK_SECRET_GOOGLE_FIT",
    webhookPath: "/api/wearables/webhook/google-fit",
    supportedMetrics: ["Steps", "Move min", "Active kcal", "Distance"],
    tone: "green",
  },
  {
    id: "oura",
    name: "Oura",
    shortName: "Oura",
    signatureHeaders: ["x-oura-signature", "x-cw-signature"],
    timestampHeaders: ["x-oura-timestamp", "x-webhook-timestamp", "x-cw-timestamp"],
    envSecretKey: "WEARABLE_WEBHOOK_SECRET_OURA",
    webhookPath: "/api/wearables/webhook/oura",
    supportedMetrics: ["Sleep Score", "Recovery", "HRV", "Steps"],
    tone: "plum",
  },
  {
    id: "whoop",
    name: "WHOOP",
    shortName: "WHOOP",
    signatureHeaders: ["x-whoop-signature", "x-cw-signature"],
    timestampHeaders: ["x-whoop-signature-timestamp", "x-webhook-timestamp", "x-cw-timestamp"],
    envSecretKey: "WEARABLE_WEBHOOK_SECRET_WHOOP",
    webhookPath: "/api/wearables/webhook/whoop",
    supportedMetrics: ["Recovery", "HRV", "Active kcal", "Sleep"],
    tone: "terracotta",
  },
  {
    id: "strava",
    name: "Strava",
    shortName: "Strava",
    signatureHeaders: ["x-strava-signature", "x-cw-signature"],
    timestampHeaders: ["x-webhook-timestamp", "x-cw-timestamp"],
    envSecretKey: "WEARABLE_WEBHOOK_SECRET_STRAVA",
    webhookPath: "/api/wearables/webhook/strava",
    supportedMetrics: ["Distance", "Active min", "Active kcal", "Activities"],
    tone: "honey",
  },
  {
    id: "withings",
    name: "Withings",
    shortName: "Withings",
    signatureHeaders: ["x-withings-signature", "x-cw-signature"],
    timestampHeaders: ["x-webhook-timestamp", "x-cw-timestamp"],
    envSecretKey: "WEARABLE_WEBHOOK_SECRET_WITHINGS",
    webhookPath: "/api/wearables/webhook/withings",
    supportedMetrics: ["Steps", "Sleep", "Active min", "Active kcal"],
    tone: "teal",
  },
  {
    id: "fitbit",
    name: "Fitbit",
    shortName: "Fitbit",
    signatureHeaders: ["x-fitbit-signature", "x-cw-signature"],
    timestampHeaders: ["x-webhook-timestamp", "x-cw-timestamp"],
    envSecretKey: "WEARABLE_WEBHOOK_SECRET_FITBIT",
    webhookPath: "/api/wearables/webhook/fitbit",
    supportedMetrics: ["Steps", "Active min", "Active kcal", "Sleep"],
    tone: "teal",
  },
  {
    id: "polar-flow",
    name: "Polar Flow",
    shortName: "Polar Flow",
    signatureHeaders: ["polar-webhook-signature", "x-polar-signature", "x-cw-signature"],
    timestampHeaders: ["x-webhook-timestamp", "x-cw-timestamp"],
    envSecretKey: "WEARABLE_WEBHOOK_SECRET_POLAR_FLOW",
    webhookPath: "/api/wearables/webhook/polar-flow",
    supportedMetrics: ["Steps", "Active kcal", "Active min", "Recovery", "Sleep"],
    tone: "green",
  },
] as const;

const PROVIDER_MAP = new Map<string, WearableProviderSpec>(
  WEARABLE_PROVIDERS.map((spec) => [spec.id, spec]),
);

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const WEARABLES_STORAGE_KEY = "collective-wellness:wearable-snapshots:v1";
export const WEARABLES_SYNC_UPDATED_EVENT = "collective-wellness:wearables-updated";

export type WearableBiometricSnapshot = {
  eventId: string;
  provider: WearableProviderId;
  providerName: string;
  localDate: string;
  recordedAt: string;
  steps: number | null;
  activeMinutes: number | null;
  activeCalories: number | null;
  sleepDurationMinutes: number | null;
  sleepScore: number | null;
  recoveryScore: number | null;
  hrvMs: number | null;
  restingHeartRateBpm: number | null;
  distanceMeters: number | null;
  activityType: string | null;
};

export type DailyWearableSyncSummary = {
  localDate: string;
  steps: number;
  activeMinutes: number;
  activeCalories: number;
  sleepDurationMinutes: number | null;
  sleepScore: number | null;
  recoveryScore: number | null;
  syncedProviders: WearableProviderId[];
  primaryProviderName: string | null;
  eventCount: number;
  lastSyncedAt: string | null;
};

export function getWearableProvider(raw: unknown): WearableProviderSpec | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toLowerCase().replace(/[\s_]+/g, "-");
  return PROVIDER_MAP.get(normalized) ?? null;
}

function readBoundedNumber(value: unknown, min: number, max: number): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Math.round(num * 100) / 100;
}

function firstNumber(obj: Record<string, unknown>, keys: readonly string[], min: number, max: number): number | null {
  for (const key of keys) {
    const value = readBoundedNumber(obj[key], min, max);
    if (value !== null) return value;
  }
  return null;
}

function resolveDateKey(rawDate: unknown, fallbackIso: string): string {
  if (typeof rawDate === "string" && DATE_PATTERN.test(rawDate.trim())) {
    return rawDate.trim();
  }
  return fallbackIso.slice(0, 10);
}

/**
 * Normalizes provider-specific webhook payloads from any of the 11 wearable platforms
 * into a canonical, deterministic WearableBiometricSnapshot.
 */
export function normalizeWearableWebhookPayload(
  provider: WearableProviderSpec,
  body: Record<string, unknown>,
  fallbackDateKey?: string,
): { ok: true; snapshot: WearableBiometricSnapshot; userId: string | null } | { ok: false; error: string } {
  const metricsObj = (
    typeof body.metrics === "object" && body.metrics !== null && !Array.isArray(body.metrics)
      ? body.metrics
      : typeof body.data === "object" && body.data !== null && !Array.isArray(body.data)
        ? body.data
        : body
  ) as Record<string, unknown>;

  const merged: Record<string, unknown> = { ...body, ...metricsObj };

  const rawRecorded =
    typeof merged.recordedAt === "string" && !Number.isNaN(Date.parse(merged.recordedAt))
      ? new Date(merged.recordedAt).toISOString()
      : typeof merged.timestamp === "string" && !Number.isNaN(Date.parse(merged.timestamp))
        ? new Date(merged.timestamp).toISOString()
        : new Date().toISOString();

  const localDate = resolveDateKey(
    merged.localDate ?? merged.date ?? merged.summaryDate ?? fallbackDateKey,
    rawRecorded,
  );
  if (!DATE_PATTERN.test(localDate)) {
    return { ok: false, error: "localDate must be a valid YYYY-MM-DD date." };
  }

  const steps = firstNumber(merged, ["steps", "stepCount", "step_count", "totalSteps"], 0, 250_000);

  let activeMinutes = firstNumber(
    merged,
    ["activeMinutes", "active_minutes", "active_min", "moveMinutes", "move_minutes", "minutesFairlyActive", "active_time"],
    0,
    1440,
  );
  if (activeMinutes === null) {
    const movingSec = firstNumber(merged, ["moving_time", "moderateIntensityDurationInSeconds", "durationSeconds"], 0, 86_400);
    if (movingSec !== null) activeMinutes = Math.round(movingSec / 60);
  }

  let activeCalories = firstNumber(
    merged,
    ["activeCalories", "active_calories", "activeEnergyBurned", "activeKilocalories", "caloriesOut", "calories", "calorie"],
    0,
    15_000,
  );
  if (activeCalories === null) {
    const kj = firstNumber(merged, ["kilojoule", "kilojoules"], 0, 60_000);
    if (kj !== null) activeCalories = Math.round(kj / 4.184);
  }

  const sleepDurationMinutes = firstNumber(
    merged,
    ["sleepDurationMinutes", "sleep_duration_minutes", "sleep_minutes", "totalSleepMinutes"],
    0,
    1200,
  );
  const sleepScore = firstNumber(merged, ["sleepScore", "sleep_score"], 0, 100);
  const recoveryScore = firstNumber(merged, ["recoveryScore", "recovery_score", "readiness_score", "readinessScore"], 0, 100);
  const hrvMs = firstNumber(merged, ["hrvMs", "hrv_ms", "hrv_rmssd_milli", "hrv"], 1, 400);
  const restingHeartRateBpm = firstNumber(merged, ["restingHeartRateBpm", "resting_heart_rate", "restingHeartRate"], 25, 220);
  const distanceMeters = firstNumber(merged, ["distanceMeters", "distance_meters", "distance"], 0, 500_000);

  const hasAnyMetric = [
    steps,
    activeMinutes,
    activeCalories,
    sleepDurationMinutes,
    sleepScore,
    recoveryScore,
    hrvMs,
    restingHeartRateBpm,
    distanceMeters,
  ].some((val) => val !== null);

  if (!hasAnyMetric) {
    return { ok: false, error: "Webhook payload must include at least one recognized biometric metric." };
  }

  const rawEventId =
    typeof body.eventId === "string" && body.eventId.trim()
      ? body.eventId.trim()
      : typeof body.event_id === "string" && body.event_id.trim()
        ? body.event_id.trim()
        : typeof body.id === "string" && body.id.trim()
          ? body.id.trim()
          : `${provider.id}-${localDate}-${steps ?? 0}-${activeMinutes ?? 0}-${activeCalories ?? 0}`;

  const userId =
    typeof body.userId === "string" && body.userId.trim()
      ? body.userId.trim()
      : typeof body.user_id === "string" && body.user_id.trim()
        ? body.user_id.trim()
        : null;

  const activityType =
    typeof merged.activityType === "string" && merged.activityType.trim()
      ? merged.activityType.trim().slice(0, 60)
      : typeof merged.sport_type === "string" && merged.sport_type.trim()
        ? merged.sport_type.trim().slice(0, 60)
        : null;

  return {
    ok: true,
    userId,
    snapshot: {
      eventId: rawEventId.slice(0, 120),
      provider: provider.id,
      providerName: provider.name,
      localDate,
      recordedAt: rawRecorded,
      steps: steps !== null ? Math.round(steps) : null,
      activeMinutes: activeMinutes !== null ? Math.round(activeMinutes) : null,
      activeCalories: activeCalories !== null ? Math.round(activeCalories) : null,
      sleepDurationMinutes: sleepDurationMinutes !== null ? Math.round(sleepDurationMinutes) : null,
      sleepScore: sleepScore !== null ? Math.round(sleepScore) : null,
      recoveryScore: recoveryScore !== null ? Math.round(recoveryScore) : null,
      hrvMs,
      restingHeartRateBpm: restingHeartRateBpm !== null ? Math.round(restingHeartRateBpm) : null,
      distanceMeters: distanceMeters !== null ? Math.round(distanceMeters) : null,
      activityType,
    },
  };
}

/**
 * Deterministically deduplicates snapshots by `(provider, eventId)` and orders by
 * `(localDate DESC, recordedAt DESC, provider ASC, eventId ASC)`.
 */
export function deduplicateWearableSnapshots(
  snapshots: readonly WearableBiometricSnapshot[],
): WearableBiometricSnapshot[] {
  const byKey = new Map<string, WearableBiometricSnapshot>();
  for (const snap of snapshots) {
    if (!snap || typeof snap.provider !== "string" || typeof snap.eventId !== "string") continue;
    const key = `${snap.provider}:${snap.eventId}`;
    const existing = byKey.get(key);
    if (!existing || snap.recordedAt >= existing.recordedAt) {
      byKey.set(key, snap);
    }
  }
  return [...byKey.values()].sort((a, b) => {
    const byDate = b.localDate.localeCompare(a.localDate);
    if (byDate !== 0) return byDate;
    const byTime = b.recordedAt.localeCompare(a.recordedAt);
    if (byTime !== 0) return byTime;
    const byProvider = a.provider.localeCompare(b.provider);
    if (byProvider !== 0) return byProvider;
    return a.eventId.localeCompare(b.eventId);
  });
}

/**
 * Deterministically aggregates today's biometric snapshots across all connected wearables.
 * Taking the maximum step total across concurrent step-counting wearables prevents double-counting,
 * while retaining the latest sleep and recovery scores.
 */
export function aggregateDailyBiometricSnapshots(
  snapshots: readonly WearableBiometricSnapshot[],
  todayDateKey: string,
): DailyWearableSyncSummary {
  const deduped = deduplicateWearableSnapshots(snapshots).filter(
    (snap) => snap.localDate === todayDateKey,
  );

  if (deduped.length === 0) {
    return {
      localDate: todayDateKey,
      steps: 0,
      activeMinutes: 0,
      activeCalories: 0,
      sleepDurationMinutes: null,
      sleepScore: null,
      recoveryScore: null,
      syncedProviders: [],
      primaryProviderName: null,
      eventCount: 0,
      lastSyncedAt: null,
    };
  }

  // Group latest value per provider for cumulative daily counters (steps, activeCalories, activeMinutes)
  // and take the highest reported cumulative counter across simultaneous wearables to stay deterministic & avoid double counting.
  const maxStepsByProvider = new Map<WearableProviderId, number>();
  const maxMinByProvider = new Map<WearableProviderId, number>();
  const maxKcalByProvider = new Map<WearableProviderId, number>();

  let sleepDurationMinutes: number | null = null;
  let sleepScore: number | null = null;
  let recoveryScore: number | null = null;
  const providerOrder: WearableProviderId[] = [];

  for (const snap of deduped) {
    if (!providerOrder.includes(snap.provider)) {
      providerOrder.push(snap.provider);
    }
    if (snap.steps !== null) {
      maxStepsByProvider.set(snap.provider, Math.max(maxStepsByProvider.get(snap.provider) ?? 0, snap.steps));
    }
    if (snap.activeMinutes !== null) {
      maxMinByProvider.set(snap.provider, Math.max(maxMinByProvider.get(snap.provider) ?? 0, snap.activeMinutes));
    }
    if (snap.activeCalories !== null) {
      maxKcalByProvider.set(snap.provider, Math.max(maxKcalByProvider.get(snap.provider) ?? 0, snap.activeCalories));
    }
    if (sleepDurationMinutes === null && snap.sleepDurationMinutes !== null) {
      sleepDurationMinutes = snap.sleepDurationMinutes;
    }
    if (sleepScore === null && snap.sleepScore !== null) {
      sleepScore = snap.sleepScore;
    }
    if (recoveryScore === null && snap.recoveryScore !== null) {
      recoveryScore = snap.recoveryScore;
    }
  }

  const steps = Math.max(0, ...maxStepsByProvider.values());
  const activeMinutes = Math.max(0, ...maxMinByProvider.values());
  const activeCalories = Math.max(0, ...maxKcalByProvider.values());

  return {
    localDate: todayDateKey,
    steps,
    activeMinutes,
    activeCalories,
    sleepDurationMinutes,
    sleepScore,
    recoveryScore,
    syncedProviders: providerOrder,
    primaryProviderName: deduped[0]?.providerName ?? null,
    eventCount: deduped.length,
    lastSyncedAt: deduped[0]?.recordedAt ?? null,
  };
}

export function wearableSnapshotsStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${WEARABLES_STORAGE_KEY}:${trimmed}` : WEARABLES_STORAGE_KEY;
}

type WearableStorage = Pick<Storage, "getItem" | "setItem">;

export function loadLocalWearableSnapshots(
  storage: WearableStorage,
  scope?: string | null,
): WearableBiometricSnapshot[] {
  try {
    const raw = storage.getItem(wearableSnapshotsStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? deduplicateWearableSnapshots(parsed as WearableBiometricSnapshot[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalWearableSnapshots(
  snapshots: readonly WearableBiometricSnapshot[],
  storage: WearableStorage,
  scope?: string | null,
): WearableBiometricSnapshot[] {
  const deduped = deduplicateWearableSnapshots(snapshots).slice(0, 120);
  try {
    storage.setItem(wearableSnapshotsStorageKey(scope), JSON.stringify(deduped));
  } catch {
    /* ignore storage quota errors */
  }
  return deduped;
}

export function dispatchWearablesUpdated(snapshots: readonly WearableBiometricSnapshot[]): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<WearableBiometricSnapshot[]>(WEARABLES_SYNC_UPDATED_EVENT, {
      detail: [...snapshots],
    }),
  );
}
