"use client";

import { useState } from "react";
import { useOfflineSync } from "../../lib/sync";
import { type HeartRateZoneNumber } from "../../lib/telemetry";
import { useWorkoutTelemetry } from "../../lib/use-workout-telemetry";
import { CoachingNotificationCenter } from "../coaching";

const QUICK_HR_SAMPLES: ReadonlyArray<{ label: string; bpm: number; cadenceRpm: number }> = [
  { label: "Warm-up (112 bpm)", bpm: 112, cadenceRpm: 72 },
  { label: "Zone 2 Base (128 bpm)", bpm: 128, cadenceRpm: 84 },
  { label: "Zone 3 Tempo (146 bpm)", bpm: 146, cadenceRpm: 92 },
  { label: "Zone 4 Threshold (164 bpm)", bpm: 164, cadenceRpm: 98 },
  { label: "Zone 5 Peak (178 bpm)", bpm: 178, cadenceRpm: 106 },
];

export default function LiveTelemetryPanel({ activityType = "Strength & Conditioning" }: { activityType?: string }) {
  const [targetZone, setSelectedTargetZone] = useState<HeartRateZoneNumber>(2);
  const { online, syncing: offlineSyncing, stats: offlineStats, worker: bgWorker, flushNow } = useOfflineSync();
  const {
    transport,
    connected,
    summary,
    zones,
    activeZone,
    guidance,
    notifications,
    unreadNotificationCount,
    latencyMs,
    errorMessage,
    startSession,
    sendSample,
    setTargetZone,
    sendCoachingNotification,
    acknowledgeNotification,
    clearNotifications,
    togglePause,
    endSession,
  } = useWorkoutTelemetry({ activityType, targetZone });

  const totalZoneSeconds = summary
    ? Object.values(summary.zoneSeconds).reduce((acc, sec) => acc + sec, 0)
    : 0;

  const transportLabel =
    transport === "websocket"
      ? "Live WebSocket"
      : transport === "sse-duplex"
        ? "Live Duplex Stream"
        : transport === "local"
          ? "Local Stream"
          : transport === "connecting"
            ? "Connecting..."
            : "Standby";

  return (
    <section
      className="telemetry-card sh-card"
      aria-label="Live workout telemetry and heart rate zones"
      data-testid="live-telemetry-panel"
    >
      <div className="telemetry-head">
        <div>
          <p className="eyebrow">LIVE WORKOUT TELEMETRY · HEART RATE ZONES</p>
          <h2>Real-time effort &amp; zone coaching</h2>
          <p className="group-hint">
            Bi-directional streaming via <code>/api/telemetry</code> tracks live BPM, zone time distribution, and target-zone coaching cues.
          </p>
        </div>
        <div className="telemetry-head-controls">
          <span
            className={connected ? "sh-status-badge tone-green" : "sh-status-badge tone-honey"}
            data-testid="telemetry-transport-badge"
          >
            {transportLabel}
            {latencyMs !== null && connected ? ` · ${latencyMs}ms` : ""}
          </span>
          {(!online || offlineStats.totalQueued > 0) && (
            <span
              className={!online ? "sh-status-badge tone-terracotta" : "sh-status-badge tone-honey"}
              data-testid="offline-sync-badge"
              data-worker-mode={bgWorker.mode}
              data-worker-state={bgWorker.state}
            >
              {!online ? "Offline · " : ""}
              SQLite Queue: {offlineStats.totalQueued} pending
            </span>
          )}
          {online && offlineStats.totalQueued === 0 && bgWorker.totalMutationsSynced > 0 && (
            <span
              className="sh-status-badge tone-green"
              data-testid="bg-sync-synced-badge"
              data-worker-mode={bgWorker.mode}
            >
              Neon Synced ({bgWorker.totalMutationsSynced})
            </span>
          )}
          {online && offlineStats.totalQueued > 0 && (
            <button
              type="button"
              className="secondary-button compact-log-btn"
              data-testid="offline-sync-flush-btn"
              disabled={offlineSyncing}
              onClick={() => void flushNow()}
            >
              {offlineSyncing ? "Syncing..." : "Sync queue ↻"}
            </button>
          )}
          {!connected ? (
            <button
              type="button"
              className="primary-link compact-log-btn"
              data-testid="telemetry-start-btn"
              onClick={() => startSession({ activityType, targetZone })}
            >
              Start live stream ↗
            </button>
          ) : (
            <>
              <button
                type="button"
                className="secondary-button compact-log-btn"
                data-testid="telemetry-pause-btn"
                onClick={togglePause}
              >
                {summary?.status === "paused" ? "Resume" : "Pause"}
              </button>
              <button
                type="button"
                className="secondary-button compact-log-btn"
                data-testid="telemetry-end-btn"
                onClick={endSession}
              >
                End stream
              </button>
            </>
          )}
        </div>
      </div>

      {errorMessage && (
        <p className="save-warning" role="alert" data-testid="telemetry-error">
          {errorMessage}
        </p>
      )}

      <div className="telemetry-metrics-grid">
        <div className="telemetry-kpi">
          <span className="eyebrow">HEART RATE</span>
          <strong data-testid="telemetry-current-bpm">
            {summary?.currentBpm !== null && summary?.currentBpm !== undefined ? `${summary.currentBpm} bpm` : "-- bpm"}
          </strong>
          <small>
            Avg {summary?.avgBpm ?? "--"} · Peak {summary?.peakBpm ?? "--"}
          </small>
        </div>
        <div className="telemetry-kpi">
          <span className="eyebrow">ACTIVE ZONE</span>
          <strong data-testid="telemetry-active-zone">
            {activeZone ? `Zone ${activeZone.zone} · ${activeZone.name}` : "Waiting for signal"}
          </strong>
          <small>
            {activeZone ? `${activeZone.percentMaxHr}% max HR (${activeZone.minBpm}–${activeZone.maxBpm} bpm)` : "Target Zone " + targetZone}
          </small>
        </div>
        <div className="telemetry-kpi">
          <span className="eyebrow">WORKOUT OUTPUT</span>
          <strong data-testid="telemetry-calories">
            {summary ? `${Math.round(summary.totalCalories)} kcal` : "0 kcal"}
          </strong>
          <small>
            {summary?.latestCadenceRpm ? `${summary.latestCadenceRpm} rpm` : "0 samples"} ·{" "}
            {summary?.sampleCount ?? 0} frames
          </small>
        </div>
      </div>

      {guidance && (
        <div
          className={`telemetry-guidance-bar status-${guidance.status}`}
          data-testid="telemetry-guidance-cue"
          aria-live="polite"
        >
          <strong>Target Zone {guidance.targetZone}:</strong> {guidance.cue}
        </div>
      )}

      <div className="telemetry-zones-bars" data-testid="telemetry-zones-bars">
        {zones.map((z) => {
          const sec = summary?.zoneSeconds[z.zone] ?? 0;
          const pct = totalZoneSeconds > 0 ? Math.round((sec / totalZoneSeconds) * 100) : 0;
          const isCurrent = activeZone?.zone === z.zone;
          const isTarget = targetZone === z.zone;
          return (
            <div
              key={z.zone}
              className={isCurrent ? "telemetry-zone-row active" : "telemetry-zone-row"}
              data-testid={`telemetry-zone-row-${z.zone}`}
            >
              <button
                type="button"
                className={isTarget ? "fitness-sync-chip selected" : "fitness-sync-chip"}
                aria-pressed={isTarget}
                data-testid={`telemetry-target-zone-${z.zone}`}
                onClick={() => {
                  setSelectedTargetZone(z.zone);
                  if (connected) setTargetZone(z.zone);
                }}
              >
                Z{z.zone} {z.name}
              </button>
              <div className="telemetry-zone-track" aria-hidden="true">
                <span className={`telemetry-zone-fill tone-${z.tone}`} style={{ width: `${pct}%` }} />
              </div>
              <small className="telemetry-zone-meta">
                {z.minBpm}–{z.maxBpm} · {sec}s
              </small>
            </div>
          );
        })}
      </div>

      {connected && (
        <div className="telemetry-sample-bar" data-testid="telemetry-sample-controls">
          <span className="unlisted-suggestions-label">Stream sensor sample:</span>
          {QUICK_HR_SAMPLES.map((preset) => (
            <button
              key={preset.bpm}
              type="button"
              className="fitness-sync-chip"
              data-testid={`telemetry-sample-${preset.bpm}`}
              onClick={() => sendSample({ bpm: preset.bpm, cadenceRpm: preset.cadenceRpm })}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      <CoachingNotificationCenter
        notifications={notifications}
        unreadCount={unreadNotificationCount}
        connected={connected}
        activityType={activityType}
        targetZone={targetZone}
        onSendNotification={sendCoachingNotification}
        onAcknowledge={acknowledgeNotification}
        onClear={clearNotifications}
      />
    </section>
  );
}
