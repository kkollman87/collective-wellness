"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BREATHING_CYCLE_OPTIONS,
  BREATHING_PATTERNS,
  resolveBreathingTick,
  type BreathingPatternId,
} from "../../lib/breathing";

type BreathingExerciseProps = {
  initialPattern?: BreathingPatternId;
  autoStart?: boolean;
  compact?: boolean;
  onCompleteSession?: () => void;
  testIdPrefix?: string;
};

export function BreathingExercise({
  initialPattern = "4-7-8",
  autoStart = false,
  compact = false,
  onCompleteSession,
  testIdPrefix = "breathing",
}: BreathingExerciseProps) {
  const [patternId, setPatternId] = useState<BreathingPatternId>(initialPattern);
  const [totalCycles, setTotalCycles] = useState<number>(4);
  const [running, setRunning] = useState<boolean>(autoStart);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  const tick = useMemo(
    () => resolveBreathingTick(patternId, elapsedSeconds, totalCycles),
    [elapsedSeconds, patternId, totalCycles],
  );

  useEffect(() => {
    if (!running || tick.isComplete) return;
    const interval = window.setInterval(() => {
      setElapsedSeconds((prev) => {
        const next = Math.round((prev + 0.25) * 100) / 100;
        const nextTick = resolveBreathingTick(patternId, next, totalCycles);
        if (nextTick.isComplete) {
          setRunning(false);
        }
        return next;
      });
    }, 250);
    return () => window.clearInterval(interval);
  }, [patternId, running, tick.isComplete, totalCycles]);

  function selectPattern(nextId: BreathingPatternId) {
    setPatternId(nextId);
    setElapsedSeconds(0);
    setRunning(false);
  }

  function selectCycles(nextCycles: number) {
    setTotalCycles(nextCycles);
    setElapsedSeconds(0);
    setRunning(false);
  }

  function handleStartOrToggle() {
    if (tick.isComplete) {
      setElapsedSeconds(0);
      setRunning(true);
      return;
    }
    setRunning((prev) => !prev);
  }

  function handleReset() {
    setRunning(false);
    setElapsedSeconds(0);
  }

  const orbPhaseClass = tick.isComplete
    ? "phase-complete"
    : !running && elapsedSeconds === 0
      ? "phase-idle"
      : `phase-${tick.phase.key}`;

  return (
    <div
      className={compact ? "breathing-exercise compact" : "breathing-exercise"}
      data-testid={`${testIdPrefix}-widget`}
    >
      <div className="breathing-controls-top">
        <div className="frequency-options" role="group" aria-label="Breathing technique">
          {BREATHING_PATTERNS.map((pattern) => (
            <button
              key={pattern.id}
              type="button"
              aria-pressed={patternId === pattern.id}
              className={patternId === pattern.id ? "frequency-option selected" : "frequency-option"}
              data-testid={`${testIdPrefix}-pattern-${pattern.id}`}
              onClick={() => selectPattern(pattern.id)}
            >
              {pattern.shortName}
            </button>
          ))}
        </div>

        <div className="breathing-cycle-pills" role="group" aria-label="Breathing rounds">
          {BREATHING_CYCLE_OPTIONS.map((count) => (
            <button
              key={count}
              type="button"
              aria-pressed={totalCycles === count}
              className={totalCycles === count ? "breathing-cycle-btn selected" : "breathing-cycle-btn"}
              data-testid={`${testIdPrefix}-cycles-${count}`}
              onClick={() => selectCycles(count)}
            >
              {count} rounds
            </button>
          ))}
        </div>
      </div>

      <p className="breathing-cadence-note">
        <strong>{tick.pattern.name}</strong> · {tick.pattern.cadenceLabel}
      </p>

      {/* Visual Inhale–Hold–Exhale Pacing Stage */}
      <div className="breathing-stage">
        <div className="breathing-orb-shell" aria-hidden="true">
          <div
            className={`breathing-orb-halo ${orbPhaseClass}`}
            style={{ transform: `scale(${tick.orbScale})` }}
          />
          <div
            className={`breathing-orb-core ${orbPhaseClass}`}
            style={{ transform: `scale(${tick.orbScale})` }}
            data-testid={`${testIdPrefix}-orb`}
          >
            <span className="breathing-orb-phase" data-testid={`${testIdPrefix}-phase-label`}>
              {tick.isComplete ? "Complete" : running || elapsedSeconds > 0 ? tick.phase.label : "Ready"}
            </span>
            <strong className="breathing-orb-seconds" data-testid={`${testIdPrefix}-countdown`}>
              {tick.isComplete
                ? "✓"
                : running || elapsedSeconds > 0
                  ? `${tick.phaseSecondsRemaining}s`
                  : `${tick.pattern.phases[0].durationSeconds}s`}
            </strong>
          </div>
        </div>

        <div className="breathing-readout" aria-live="polite">
          <span className="sh-status-badge tone-teal" data-testid={`${testIdPrefix}-round-badge`}>
            {tick.isComplete
              ? `Completed ${tick.totalCycles} rounds`
              : `Round ${tick.currentCycle} of ${tick.totalCycles}`}
          </span>
          <p className="breathing-instruction" data-testid={`${testIdPrefix}-instruction`}>
            {tick.isComplete
              ? "Nice work — notice how your breath and shoulders feel right now."
              : running || elapsedSeconds > 0
                ? tick.phase.instruction
                : tick.pattern.benefit}
          </p>

          <div className="breathing-phase-steps" aria-label="Breathing phases">
            {tick.pattern.phases.map((phase, idx) => {
              const isActive = (running || elapsedSeconds > 0) && !tick.isComplete && tick.phaseIndex === idx;
              return (
                <span
                  key={`${phase.key}-${idx}`}
                  className={isActive ? "breathing-phase-pill active" : "breathing-phase-pill"}
                >
                  {phase.label} {phase.durationSeconds}s
                </span>
              );
            })}
          </div>

          <div
            className="cw-hbar-track compact"
            role="progressbar"
            aria-label="Guided breathing session progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={tick.sessionProgressPercent}
          >
            <span className="cw-hbar-fill tone-teal" style={{ width: `${tick.sessionProgressPercent}%` }} />
          </div>
        </div>
      </div>

      <div className="breathing-actions">
        <button
          type="button"
          className="primary-link breathing-start-btn"
          data-testid={`${testIdPrefix}-toggle-btn`}
          onClick={handleStartOrToggle}
        >
          {tick.isComplete ? "Restart session" : running ? "Pause" : elapsedSeconds > 0 ? "Resume" : "Start breathing"}
        </button>
        <button
          type="button"
          className="secondary-button"
          data-testid={`${testIdPrefix}-reset-btn`}
          onClick={handleReset}
        >
          Reset
        </button>
        {tick.isComplete && onCompleteSession && (
          <button
            type="button"
            className="secondary-button"
            data-testid={`${testIdPrefix}-log-complete-btn`}
            onClick={onCompleteSession}
          >
            Mark mindful pause done ✓
          </button>
        )}
      </div>
    </div>
  );
}

type BreathingExerciseModalProps = {
  open: boolean;
  onClose: () => void;
  initialPattern?: BreathingPatternId;
  onCompleteSession?: () => void;
};

export function BreathingExerciseModal({
  open,
  onClose,
  initialPattern = "4-7-8",
  onCompleteSession,
}: BreathingExerciseModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="breathing-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="breathing-modal-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Guided breathing exercise"
        data-testid="breathing-exercise-modal"
      >
        <div className="breathing-modal-head">
          <div>
            <p className="eyebrow">INSTANT BREATHING RESET</p>
            <h2>Guided 4-7-8 &amp; Box Breathing</h2>
          </div>
          <button
            type="button"
            className="secondary-button breathing-modal-close"
            aria-label="Close guided breathing exercise"
            data-testid="breathing-modal-close"
            onClick={onClose}
          >
            Close ✕
          </button>
        </div>

        <BreathingExercise
          initialPattern={initialPattern}
          autoStart
          onCompleteSession={onCompleteSession}
          testIdPrefix="modal-breathing"
        />
      </div>
    </div>
  );
}
