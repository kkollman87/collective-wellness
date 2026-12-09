"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { getLocalCalendarDate } from "../../lib-date";
import { useAuth } from "../../lib/auth-provider";
import {
  buildSleepLogRecord,
  calculateSleepDurationMinutes,
  computeSleepScore,
  computeSleepSummary,
  deduplicateSleepLogs,
  dispatchSleepLogsUpdated,
  EVENING_ROUTINE_STEPS,
  formatSleepClockTime,
  formatSleepDuration,
  loadLocalSleepLogs,
  saveLocalSleepLogs,
  sleepScoreTone,
  TARGET_SLEEP_MINUTES,
  type CpapMaskSeal,
  type EveningRoutineStepId,
  type SleepLogRecord,
} from "../../lib/sleep";
import { HorizontalProgressBar, PillarMiniIcon, ProgressRing } from "../dashboard/visual-primitives";

const MASK_SEALS: readonly CpapMaskSeal[] = ["Great", "Good", "Adjust"];

export default function SleepTracker() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;
  const today = useMemo(() => getLocalCalendarDate(), []);

  const [logs, setLogs] = useState<SleepLogRecord[]>([]);
  const [localDate, setLocalDate] = useState<string>(today.dateKey);
  const [bedtime, setBedtime] = useState<string>("22:30");
  const [wakeTime, setWakeTime] = useState<string>("06:45");
  const [cpapEnabled, setCpapEnabled] = useState<boolean>(false);
  const [cpapUsed, setCpapUsed] = useState<boolean>(true);
  const [cpapHours, setCpapHours] = useState<string>("7.8");
  const [cpapMaskSeal, setCpapMaskSeal] = useState<CpapMaskSeal>("Great");
  const [eveningRoutine, setEveningRoutine] = useState<EveningRoutineStepId[]>([
    "dim_lights",
    "no_screens",
  ]);
  const [notes, setNotes] = useState<string>("");
  const [saving, setSaving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [statusWarning, setStatusWarning] = useState<boolean>(false);

  const logsRef = useRef<SleepLogRecord[]>(logs);
  const userEditedRef = useRef<boolean>(false);

  useEffect(() => {
    logsRef.current = logs;
  }, [logs]);

  // Hydrate sleep logs from scoped localStorage and Neon Postgres (/api/sleep).
  useEffect(() => {
    if (!ready) return;
    let active = true;
    const controller = new AbortController();

    async function hydrate() {
      const localLogs = loadLocalSleepLogs(window.localStorage, userScope);
      let resolvedLogs = localLogs;

      if (userScope) {
        try {
          const response = await fetch(
            `/api/sleep?timezone=${encodeURIComponent(today.timeZone)}&localDate=${encodeURIComponent(today.dateKey)}`,
            {
              credentials: "same-origin",
              cache: "no-store",
              signal: controller.signal,
            },
          );
          if (response.ok) {
            const data = await response.json() as { logs?: SleepLogRecord[] };
            if (Array.isArray(data.logs)) {
              resolvedLogs = saveLocalSleepLogs(
                deduplicateSleepLogs([...data.logs, ...localLogs]),
                window.localStorage,
                userScope,
              );
            }
          }
        } catch {
          /* fall back to local sleep logs */
        }
      }

      if (!active || controller.signal.aborted) return;
      logsRef.current = resolvedLogs;
      setLogs(resolvedLogs);

      if (!userEditedRef.current) {
        const latest = resolvedLogs[0];
        if (latest) {
          setBedtime(latest.bedtime);
          setWakeTime(latest.wakeTime);
          setCpapEnabled(latest.cpapEnabled);
          setCpapUsed(latest.cpapEnabled ? latest.cpapUsed : true);
          if (latest.cpapHours !== null) setCpapHours(String(latest.cpapHours));
          if (latest.cpapMaskSeal) setCpapMaskSeal(latest.cpapMaskSeal);
          setEveningRoutine(latest.eveningRoutineCompleted);
        }
      }
    }

    void hydrate();
    return () => {
      active = false;
      controller.abort();
    };
  }, [ready, today.dateKey, today.timeZone, userScope]);

  const summary = useMemo(() => computeSleepSummary(logs, today.dateKey), [logs, today.dateKey]);

  const previewDuration = useMemo(
    () => calculateSleepDurationMinutes(bedtime, wakeTime),
    [bedtime, wakeTime],
  );

  const parsedCpapHours = useMemo(() => {
    const n = Number(cpapHours);
    return Number.isFinite(n) && n >= 0 ? Math.min(16, Math.round(n * 10) / 10) : null;
  }, [cpapHours]);

  const previewScore = useMemo(
    () =>
      computeSleepScore({
        durationMinutes: previewDuration,
        bedtime,
        cpapEnabled,
        cpapUsed: cpapEnabled && cpapUsed,
        cpapHours: cpapEnabled && cpapUsed ? parsedCpapHours : null,
        cpapMaskSeal: cpapEnabled && cpapUsed ? cpapMaskSeal : null,
        eveningRoutineCompleted: eveningRoutine,
      }),
    [bedtime, cpapEnabled, cpapMaskSeal, cpapUsed, eveningRoutine, parsedCpapHours, previewDuration],
  );

  const routinePercent = Math.round((eveningRoutine.length / EVENING_ROUTINE_STEPS.length) * 100);
  const heroLog = summary.latestLog;
  const heroScore = heroLog?.sleepScore ?? previewScore.score;
  const heroBand = heroLog?.scoreBand ?? previewScore.band;
  const heroTone = sleepScoreTone(heroBand);
  const heroDuration = heroLog?.durationMinutes ?? previewDuration;
  const durationGoalPercent = Math.min(100, Math.round((heroDuration / TARGET_SLEEP_MINUTES) * 100));

  function toggleRoutineStep(stepId: EveningRoutineStepId) {
    userEditedRef.current = true;
    setEveningRoutine((prev) =>
      prev.includes(stepId) ? prev.filter((item) => item !== stepId) : [...prev, stepId],
    );
  }

  async function handleSaveSleep(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    userEditedRef.current = true;
    setSaving(true);
    setStatusWarning(false);

    const payload = {
      localDate,
      bedtime,
      wakeTime,
      cpapEnabled,
      cpapUsed: cpapEnabled && cpapUsed,
      cpapHours: cpapEnabled && cpapUsed ? parsedCpapHours : null,
      cpapMaskSeal: cpapEnabled && cpapUsed ? cpapMaskSeal : null,
      eveningRoutineCompleted: eveningRoutine,
      notes: notes.trim() || undefined,
      timezone: today.timeZone,
    };

    const optimistic = buildSleepLogRecord(payload);
    const nextLocal = saveLocalSleepLogs([optimistic, ...logsRef.current], window.localStorage, userScope);
    logsRef.current = nextLocal;
    setLogs(nextLocal);
    dispatchSleepLogsUpdated(nextLocal);

    if (!userScope) {
      setStatusMessage(
        `Saved ${formatSleepDuration(optimistic.durationMinutes)} (Score ${optimistic.sleepScore} · ${optimistic.scoreBand}) on this device.`,
      );
      setSaving(false);
      return;
    }

    try {
      const response = await fetch("/api/sleep", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        setStatusWarning(true);
        setStatusMessage("Sleep log saved locally. Cloud sync failed — try again.");
        return;
      }
      const data = await response.json() as { log?: SleepLogRecord; logs?: SleepLogRecord[] };
      if (Array.isArray(data.logs)) {
        const synced = saveLocalSleepLogs(data.logs, window.localStorage, userScope);
        logsRef.current = synced;
        setLogs(synced);
        dispatchSleepLogsUpdated(synced);
      }
      const finalLog = data.log ?? optimistic;
      setStatusMessage(
        `Synced ${formatSleepDuration(finalLog.durationMinutes)} (Score ${finalLog.sleepScore} · ${finalLog.scoreBand}) to your profile.`,
      );
    } catch {
      setStatusWarning(true);
      setStatusMessage("Sleep log saved locally. Cloud sync unavailable.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteNight(dateToRemove: string) {
    const nextLocal = saveLocalSleepLogs(
      logsRef.current.filter((item) => item.localDate !== dateToRemove),
      window.localStorage,
      userScope,
    );
    logsRef.current = nextLocal;
    setLogs(nextLocal);
    dispatchSleepLogsUpdated(nextLocal);
    setStatusMessage(`Removed sleep log for ${dateToRemove}.`);

    if (userScope) {
      void fetch(`/api/sleep?localDate=${encodeURIComponent(dateToRemove)}`, {
        method: "DELETE",
        credentials: "same-origin",
      }).catch(() => {
        /* local delete already persisted */
      });
    }
  }

  return (
    <main className="page-shell subpage-shell">
      <section className="subpage-panel sleep-tracker-panel" data-testid="sleep-tracker-page">
        <p className="eyebrow">SLEEP &amp; EVENING RECOVERY</p>
        <h1>Rest deeper, wake restored.</h1>
        <p className="hero-copy">
          Track bedtime, wake time, total sleep duration, Samsung Health-style sleep score, CPAP therapy adherence, and your evening wind-down routine in one calm space.
        </p>

        {/* Samsung Health-style Hero Sleep Score Card */}
        <section className="sleep-hero-card sh-card" aria-label="Latest sleep score overview" data-testid="sleep-score-hero">
          <div className="sleep-hero-top">
            <div className="sleep-hero-ring-wrap">
              <ProgressRing
                percent={heroScore}
                size={76}
                strokeWidth={7}
                color={heroBand === "Optimal" ? "var(--green)" : heroBand === "Good" ? "var(--teal)" : "var(--plum)"}
                centerLabel={`${heroScore}`}
                ariaLabel="Latest sleep score"
                testId="sleep-hero-ring"
              />
              <div>
                <div className="sleep-hero-badges">
                  <span className="eyebrow">{heroLog ? `LATEST NIGHT · ${heroLog.localDate}` : "LIVE SCORE PREVIEW"}</span>
                  <span className={`sh-status-badge tone-${heroTone}`} data-testid="sleep-hero-band">
                    {heroBand}
                  </span>
                </div>
                <h2 className="sleep-hero-duration" data-testid="sleep-hero-duration">
                  {formatSleepDuration(heroDuration)}
                </h2>
                <p className="sleep-hero-window" data-testid="sleep-hero-window">
                  {formatSleepClockTime(heroLog?.bedtime ?? bedtime)} → {formatSleepClockTime(heroLog?.wakeTime ?? wakeTime)}
                </p>
              </div>
            </div>

            <div className="sleep-hero-stats">
              <div className="sleep-stat-pill">
                <span className="eyebrow">7-NIGHT AVG</span>
                <strong data-testid="sleep-7day-avg">
                  {summary.loggedNightsLast7 > 0
                    ? `${summary.averageScore} · ${formatSleepDuration(summary.averageDurationMinutes)}`
                    : "Log 1st night"}
                </strong>
              </div>
              <div className="sleep-stat-pill" data-testid="sleep-hero-cpap">
                <span className="eyebrow">CPAP &amp; ROUTINE</span>
                <strong>
                  {summary.cpapAdherencePercent !== null
                    ? `CPAP ${summary.cpapAdherencePercent}%`
                    : heroLog?.cpapEnabled
                      ? heroLog.cpapUsed
                        ? `CPAP ${heroLog.cpapHours ?? "--"}h`
                        : "CPAP skipped"
                      : `Routine ${heroLog ? heroLog.eveningRoutineCompleted.length : eveningRoutine.length}/${EVENING_ROUTINE_STEPS.length}`}
                </strong>
              </div>
            </div>
          </div>

          <div className="sleep-duration-goal-bar">
            <div className="sleep-bar-labels">
              <span>Sleep duration goal (8h target)</span>
              <strong>{durationGoalPercent}%</strong>
            </div>
            <HorizontalProgressBar
              percent={durationGoalPercent}
              tone={heroTone}
              ariaLabel="Sleep duration target progress"
            />
          </div>
        </section>

        {/* Interactive Sleep Log + CPAP + Evening Routine Form */}
        <form className="sleep-log-form sh-card" onSubmit={(e) => void handleSaveSleep(e)} data-testid="sleep-log-form">
          <div className="sleep-form-header">
            <div className="sh-card-title-group">
              <span className="sh-mini-icon-box tone-plum" aria-hidden="true">
                <PillarMiniIcon name="sleep" size={18} />
              </span>
              <div>
                <span className="eyebrow">LOG NIGHT&apos;S SLEEP</span>
                <h2>Bedtime, wake time &amp; CPAP routine</h2>
              </div>
            </div>
            <span className={`sh-status-badge tone-${sleepScoreTone(previewScore.band)}`} data-testid="sleep-preview-chip">
              Preview: {formatSleepDuration(previewDuration)} · Score {previewScore.score} ({previewScore.band})
            </span>
          </div>

          <div className="sleep-time-grid">
            <label className="fasting-picker">
              Morning date
              <input
                type="date"
                value={localDate}
                required
                aria-label="Sleep morning date"
                data-testid="sleep-date-input"
                onChange={(e) => {
                  userEditedRef.current = true;
                  setLocalDate(e.target.value);
                }}
              />
            </label>
            <label className="fasting-picker">
              Bedtime
              <input
                type="time"
                value={bedtime}
                required
                aria-label="Bedtime"
                data-testid="sleep-bedtime-input"
                onChange={(e) => {
                  userEditedRef.current = true;
                  setBedtime(e.target.value);
                }}
              />
            </label>
            <label className="fasting-picker">
              Wake time
              <input
                type="time"
                value={wakeTime}
                required
                aria-label="Wake time"
                data-testid="sleep-waketime-input"
                onChange={(e) => {
                  userEditedRef.current = true;
                  setWakeTime(e.target.value);
                }}
              />
            </label>
          </div>

          {/* CPAP Therapy Integration */}
          <div className="sleep-subpanel" data-testid="sleep-cpap-section">
            <div className="sleep-subpanel-head">
              <div>
                <span className="eyebrow">CPAP THERAPY INTEGRATION</span>
                <h3>Track nightly therapy hours &amp; mask seal</h3>
              </div>
              <label className="sleep-toggle-label">
                <input
                  type="checkbox"
                  checked={cpapEnabled}
                  data-testid="sleep-cpap-enabled"
                  onChange={(e) => {
                    userEditedRef.current = true;
                    setCpapEnabled(e.target.checked);
                  }}
                />
                <span>Use CPAP therapy</span>
              </label>
            </div>

            {cpapEnabled && (
              <div className="sleep-cpap-fields">
                <label className="sleep-toggle-label">
                  <input
                    type="checkbox"
                    checked={cpapUsed}
                    data-testid="sleep-cpap-used"
                    onChange={(e) => {
                      userEditedRef.current = true;
                      setCpapUsed(e.target.checked);
                    }}
                  />
                  <span>Used CPAP last night</span>
                </label>

                {cpapUsed && (
                  <div className="sleep-cpap-metrics">
                    <label className="fasting-picker">
                      CPAP therapy hours
                      <input
                        type="number"
                        min={0}
                        max={16}
                        step="0.1"
                        value={cpapHours}
                        aria-label="CPAP therapy hours"
                        data-testid="sleep-cpap-hours"
                        onChange={(e) => {
                          userEditedRef.current = true;
                          setCpapHours(e.target.value);
                        }}
                      />
                    </label>

                    <div className="sleep-seal-group">
                      <span className="sleep-seal-label">Mask seal quality</span>
                      <div className="frequency-options" role="group" aria-label="CPAP mask seal quality">
                        {MASK_SEALS.map((seal) => (
                          <button
                            key={seal}
                            type="button"
                            aria-pressed={cpapMaskSeal === seal}
                            className={cpapMaskSeal === seal ? "frequency-option selected" : "frequency-option"}
                            data-testid={`sleep-cpap-seal-${seal.toLowerCase()}`}
                            onClick={() => {
                              userEditedRef.current = true;
                              setCpapMaskSeal(seal);
                            }}
                          >
                            {seal}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Evening Wind-Down Routine Checklist */}
          <div className="sleep-subpanel" data-testid="sleep-evening-routine">
            <div className="sleep-subpanel-head">
              <div>
                <span className="eyebrow">EVENING WIND-DOWN ROUTINE</span>
                <h3>Prepare your nervous system for deep sleep</h3>
              </div>
              <span className="habit-count-pill" data-testid="sleep-routine-count">
                {eveningRoutine.length}/{EVENING_ROUTINE_STEPS.length} done
              </span>
            </div>

            <HorizontalProgressBar
              percent={routinePercent}
              tone="plum"
              ariaLabel="Evening routine completion"
              compact
            />

            <ul className="sleep-routine-list">
              {EVENING_ROUTINE_STEPS.map((step) => {
                const checked = eveningRoutine.includes(step.id);
                return (
                  <li key={step.id} className={checked ? "sleep-routine-item done" : "sleep-routine-item"}>
                    <label className="sleep-routine-check">
                      <input
                        type="checkbox"
                        checked={checked}
                        data-testid={`sleep-routine-${step.id}`}
                        onChange={() => toggleRoutineStep(step.id)}
                      />
                      <div>
                        <strong>{step.label}</strong>
                        <small>{step.description}</small>
                      </div>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="sleep-form-footer">
            <label className="fasting-picker sleep-notes-picker">
              Sleep notes (optional)
              <input
                type="text"
                placeholder="Woke refreshed, adjusted mask strap, quiet night..."
                value={notes}
                aria-label="Sleep notes"
                data-testid="sleep-notes-input"
                onChange={(e) => {
                  userEditedRef.current = true;
                  setNotes(e.target.value);
                }}
              />
            </label>

            <button
              type="submit"
              className="primary-link sleep-save-btn"
              disabled={saving}
              data-testid="sleep-save-button"
            >
              {saving ? "Saving..." : "Save sleep log"} <span aria-hidden="true">✓</span>
            </button>
          </div>

          {statusMessage && (
            <p
              className={statusWarning ? "save-warning" : "save-confirmation"}
              aria-live="polite"
              data-testid="sleep-save-status"
            >
              {statusMessage}
            </p>
          )}
        </form>

        {/* 7-Night Sleep History */}
        <section className="sleep-history-section sh-card" aria-label="Recent sleep history" data-testid="sleep-history-section">
          <div className="sleep-subpanel-head">
            <div>
              <span className="eyebrow">RECENT NIGHTS</span>
              <h2>7-night sleep &amp; CPAP history</h2>
            </div>
            <span className="sh-status-badge tone-plum">
              {summary.loggedNightsLast7} {summary.loggedNightsLast7 === 1 ? "night" : "nights"} logged
            </span>
          </div>

          {summary.last7Nights.length === 0 ? (
            <p className="group-hint">
              Log your first night above to build your 7-night sleep score trend and CPAP adherence summary.
            </p>
          ) : (
            <>
              <div className="sleep-7day-bars" aria-label="7-night sleep score trend">
                {[...summary.last7Nights].reverse().map((night) => (
                  <div key={night.localDate} className="sleep-bar-col">
                    <span className="sleep-bar-score">{night.sleepScore}</span>
                    <div className="sleep-bar-track">
                      <div
                        className={`sleep-bar-fill tone-${sleepScoreTone(night.scoreBand)}`}
                        style={{ height: `${Math.max(12, night.sleepScore)}%` }}
                      />
                    </div>
                    <span className="sleep-bar-date">{night.localDate.slice(5)}</span>
                  </div>
                ))}
              </div>

              <ul className="sleep-history-list" data-testid="sleep-history-list">
                {summary.last7Nights.map((night) => (
                  <li key={night.localDate} className="sleep-history-item" data-testid={`sleep-log-${night.localDate}`}>
                    <div className="sleep-history-main">
                      <span className={`sh-status-badge tone-${sleepScoreTone(night.scoreBand)}`}>
                        Score {night.sleepScore} · {night.scoreBand}
                      </span>
                      <strong>
                        {night.localDate} · {formatSleepDuration(night.durationMinutes)}
                      </strong>
                      <small>
                        {formatSleepClockTime(night.bedtime)} → {formatSleepClockTime(night.wakeTime)}
                        {night.cpapEnabled
                          ? night.cpapUsed
                            ? ` · CPAP ${night.cpapHours ?? "--"}h (${night.cpapMaskSeal ?? "Good"} seal)`
                            : " · CPAP skipped"
                          : ""}
                        {` · Routine ${night.eveningRoutineCompleted.length}/${EVENING_ROUTINE_STEPS.length}`}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="logged-meal-remove"
                      aria-label={`Remove sleep log for ${night.localDate}`}
                      onClick={() => void handleDeleteNight(night.localDate)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <div className="subpage-footer-link">
          <Link className="text-link" href="/">← Back to Today Hub</Link>
        </div>
      </section>
    </main>
  );
}
