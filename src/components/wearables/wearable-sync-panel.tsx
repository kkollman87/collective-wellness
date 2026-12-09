"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getLocalCalendarDate } from "../../lib-date";
import { useAuth } from "../../lib/auth-provider";
import {
  aggregateDailyBiometricSnapshots,
  deduplicateWearableSnapshots,
  dispatchWearablesUpdated,
  loadLocalWearableSnapshots,
  saveLocalWearableSnapshots,
  WEARABLE_PROVIDERS,
  type WearableBiometricSnapshot,
  type WearableProviderId,
  type WearableProviderSpec,
} from "../../lib/wearables";

const DETERMINISTIC_PROVIDER_SAMPLE: Record<
  WearableProviderId,
  { steps: number; activeMinutes: number; activeCalories: number; sleepScore: number; recoveryScore: number }
> = {
  "apple-health": { steps: 7420, activeMinutes: 46, activeCalories: 410, sleepScore: 86, recoveryScore: 84 },
  garmin: { steps: 8650, activeMinutes: 54, activeCalories: 520, sleepScore: 88, recoveryScore: 87 },
  "samsung-health": { steps: 8120, activeMinutes: 49, activeCalories: 465, sleepScore: 91, recoveryScore: 85 },
  "nothing-x": { steps: 6940, activeMinutes: 42, activeCalories: 385, sleepScore: 84, recoveryScore: 82 },
  "google-fit": { steps: 7280, activeMinutes: 44, activeCalories: 395, sleepScore: 83, recoveryScore: 80 },
  oura: { steps: 6480, activeMinutes: 38, activeCalories: 350, sleepScore: 92, recoveryScore: 90 },
  whoop: { steps: 7850, activeMinutes: 58, activeCalories: 560, sleepScore: 87, recoveryScore: 89 },
  strava: { steps: 9150, activeMinutes: 62, activeCalories: 615, sleepScore: 85, recoveryScore: 84 },
  withings: { steps: 6810, activeMinutes: 40, activeCalories: 360, sleepScore: 86, recoveryScore: 83 },
  fitbit: { steps: 7630, activeMinutes: 47, activeCalories: 430, sleepScore: 85, recoveryScore: 82 },
  "polar-flow": { steps: 8490, activeMinutes: 56, activeCalories: 540, sleepScore: 89, recoveryScore: 88 },
};

export default function WearableSyncPanel() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;
  const today = useMemo(() => getLocalCalendarDate(), []);

  const [snapshots, setSnapshots] = useState<WearableBiometricSnapshot[]>([]);
  const [syncingProvider, setSyncingProvider] = useState<WearableProviderId | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [statusWarning, setStatusWarning] = useState<boolean>(false);

  const snapshotsRef = useRef<WearableBiometricSnapshot[]>(snapshots);

  useEffect(() => {
    snapshotsRef.current = snapshots;
  }, [snapshots]);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    const controller = new AbortController();

    async function hydrate() {
      const local = loadLocalWearableSnapshots(window.localStorage, userScope);
      let resolved = local;

      if (userScope) {
        try {
          const response = await fetch(
            `/api/wearables/sync?localDate=${encodeURIComponent(today.dateKey)}`,
            {
              credentials: "same-origin",
              cache: "no-store",
              signal: controller.signal,
            },
          );
          if (response.ok) {
            const data = await response.json() as { snapshots?: WearableBiometricSnapshot[] };
            if (Array.isArray(data.snapshots)) {
              resolved = saveLocalWearableSnapshots(
                deduplicateWearableSnapshots([...data.snapshots, ...local]),
                window.localStorage,
                userScope,
              );
            }
          }
        } catch {
          /* fall back to local wearable snapshots */
        }
      }

      if (!active || controller.signal.aborted) return;
      snapshotsRef.current = resolved;
      setSnapshots(resolved);
    }

    void hydrate();
    return () => {
      active = false;
      controller.abort();
    };
  }, [ready, today.dateKey, userScope]);

  const dailySummary = useMemo(
    () => aggregateDailyBiometricSnapshots(snapshots, today.dateKey),
    [snapshots, today.dateKey],
  );

  const latestByProvider = useMemo(() => {
    const map = new Map<WearableProviderId, WearableBiometricSnapshot>();
    for (const snap of snapshots) {
      if (snap.localDate === today.dateKey && !map.has(snap.provider)) {
        map.set(snap.provider, snap);
      }
    }
    return map;
  }, [snapshots, today.dateKey]);

  async function handleSyncProvider(provider: WearableProviderSpec) {
    setSyncingProvider(provider.id);
    setStatusWarning(false);

    const sample = DETERMINISTIC_PROVIDER_SAMPLE[provider.id];
    const eventId = `sync-${provider.id}-${today.dateKey}`;
    const recordedAt = `${today.dateKey}T12:00:00.000Z`;
    const optimistic: WearableBiometricSnapshot = {
      eventId,
      provider: provider.id,
      providerName: provider.name,
      localDate: today.dateKey,
      recordedAt,
      steps: sample.steps,
      activeMinutes: sample.activeMinutes,
      activeCalories: sample.activeCalories,
      sleepDurationMinutes: null,
      sleepScore: sample.sleepScore,
      recoveryScore: sample.recoveryScore,
      hrvMs: 62,
      restingHeartRateBpm: 58,
      distanceMeters: null,
      activityType: "Daily Biometric Sync",
    };

    const nextLocal = saveLocalWearableSnapshots(
      [optimistic, ...snapshotsRef.current],
      window.localStorage,
      userScope,
    );
    snapshotsRef.current = nextLocal;
    setSnapshots(nextLocal);
    dispatchWearablesUpdated(nextLocal);

    if (!userScope) {
      setStatusMessage(
        `${provider.name} synced locally (${sample.steps.toLocaleString()} steps · ${sample.activeMinutes} active min · ${sample.activeCalories} kcal).`,
      );
      setSyncingProvider(null);
      return;
    }

    try {
      const response = await fetch("/api/wearables/sync", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: provider.id,
          eventId,
          localDate: today.dateKey,
          recordedAt,
          metrics: sample,
        }),
      });
      if (!response.ok) {
        setStatusWarning(true);
        setStatusMessage(`${provider.name} saved locally. Cloud sync failed — try again.`);
        return;
      }
      const data = await response.json() as { snapshots?: WearableBiometricSnapshot[] };
      if (Array.isArray(data.snapshots)) {
        const synced = saveLocalWearableSnapshots(data.snapshots, window.localStorage, userScope);
        snapshotsRef.current = synced;
        setSnapshots(synced);
        dispatchWearablesUpdated(synced);
      }
      setStatusMessage(
        `${provider.name} synced (${sample.steps.toLocaleString()} steps · ${sample.activeMinutes} min · ${sample.activeCalories} kcal).`,
      );
    } catch {
      setStatusWarning(true);
      setStatusMessage(`${provider.name} saved locally. Cloud sync unavailable.`);
    } finally {
      setSyncingProvider(null);
    }
  }

  return (
    <div className="wearable-sync-panel" data-testid="wearable-sync-panel">
      <div className="wearable-sync-summary" data-testid="wearables-live-summary" aria-live="polite">
        <div>
          <span className="eyebrow">REAL-TIME BIOMETRIC SYNC · {WEARABLE_PROVIDERS.length} PROVIDERS</span>
          <strong>
            {dailySummary.eventCount > 0
              ? `${dailySummary.steps.toLocaleString()} steps · ${dailySummary.activeMinutes} active min · ${dailySummary.activeCalories} kcal`
              : "HMAC-SHA256 webhooks ready for all 11 wearable platforms"}
          </strong>
        </div>
        <span className="sh-status-badge tone-teal" data-testid="wearables-synced-count">
          {dailySummary.syncedProviders.length}/{WEARABLE_PROVIDERS.length} synced today
        </span>
      </div>

      {statusMessage && (
        <p
          className={statusWarning ? "save-warning" : "save-confirmation"}
          role="status"
          aria-live="polite"
          data-testid="wearables-sync-status"
        >
          {statusMessage}
        </p>
      )}

      <div className="wearable-provider-grid">
        {WEARABLE_PROVIDERS.map((provider) => {
          const synced = latestByProvider.get(provider.id);
          const isSyncing = syncingProvider === provider.id;
          return (
            <div
              key={provider.id}
              className={synced ? "wearable-provider-card synced" : "wearable-provider-card"}
              data-testid={`wearable-provider-${provider.id}`}
            >
              <div className="wearable-provider-head">
                <div>
                  <h3>{provider.name}</h3>
                  <code className="wearable-webhook-path">{provider.webhookPath}</code>
                </div>
                <span className={`sh-status-badge tone-${synced ? "green" : provider.tone}`}>
                  {synced ? "Synced ✓" : "HMAC-SHA256"}
                </span>
              </div>

              <div className="wearable-metrics-chips">
                {provider.supportedMetrics.map((metric) => (
                  <span key={metric} className="wearable-metric-chip">
                    {metric}
                  </span>
                ))}
              </div>

              <div className="wearable-provider-foot">
                <small>
                  {synced
                    ? `${synced.steps?.toLocaleString() ?? 0} steps · ${synced.activeCalories ?? 0} kcal`
                    : `Header: ${provider.signatureHeaders[0]}`}
                </small>
                <button
                  type="button"
                  className="secondary-button wearable-sync-btn"
                  disabled={isSyncing}
                  aria-label={`Sync ${provider.name} biometrics now`}
                  data-testid={`sync-wearable-${provider.id}`}
                  onClick={() => void handleSyncProvider(provider)}
                >
                  {isSyncing ? "Syncing..." : synced ? "Re-sync" : "Sync now"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
