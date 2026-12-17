"use client";

import Link from "next/link";
import {
  EVENING_ROUTINE_STEPS,
  formatSleepDuration,
  sleepScoreTone,
  type SleepLogRecord,
} from "../../lib/sleep";
import { formatClockTime } from "../../lib/time-format";
import { useTimeFormat } from "../../lib/use-time-format";
import { PillarMiniIcon, ProgressRing } from "../dashboard/visual-primitives";

type TodaySleepCardProps = {
  latestLog: SleepLogRecord | null;
  averageScore: number;
};

export default function TodaySleepCard({ latestLog, averageScore }: TodaySleepCardProps) {
  const timeFormat = useTimeFormat();
  const score = latestLog?.sleepScore ?? 0;
  const band = latestLog?.scoreBand ?? null;
  const badgeTone = band ? sleepScoreTone(band) : "plum";
  const ringColor = band === "Optimal" ? "var(--green)" : band === "Good" ? "var(--teal)" : "var(--plum)";

  const routineCount = latestLog?.eveningRoutineCompleted.length ?? 0;
  const totalSteps = EVENING_ROUTINE_STEPS.length;

  let cpapRoutineSummary = "Log bedtime, CPAP & wind-down";
  if (latestLog) {
    if (latestLog.cpapEnabled) {
      if (latestLog.cpapUsed) {
        const hrs = latestLog.cpapHours !== null ? `${latestLog.cpapHours}h` : formatSleepDuration(latestLog.durationMinutes);
        cpapRoutineSummary = `CPAP ${hrs} · ${latestLog.cpapMaskSeal ?? "Good"} seal · Routine ${routineCount}/${totalSteps}`;
      } else {
        cpapRoutineSummary = `CPAP skipped · Routine ${routineCount}/${totalSteps}`;
      }
    } else {
      cpapRoutineSummary = `Evening routine ${routineCount}/${totalSteps} completed`;
    }
  }

  return (
    <section
      className="today-sleep-card sh-card"
      aria-label="Sleep summary"
      data-testid="today-sleep-card"
    >
      <div className="today-sleep-left">
        <span className="sh-mini-icon-box tone-plum" aria-hidden="true">
          <PillarMiniIcon name="sleep" size={16} />
        </span>
        <div className="today-sleep-meta">
          <div className="today-sleep-eyebrow-row">
            <span className="eyebrow">SLEEP</span>
            <span
              className={`sh-status-badge tone-${badgeTone}`}
              data-testid="today-sleep-score-badge"
            >
              {latestLog ? `Score ${score} · ${band}` : "No sleep logged"}
            </span>
          </div>
          <div className="today-sleep-values">
            <strong data-testid="today-sleep-duration">
              {latestLog ? formatSleepDuration(latestLog.durationMinutes) : "Target 8h 0m"}
            </strong>
            <span className="today-sleep-window" data-testid="today-sleep-window">
              {latestLog
                ? `${formatClockTime(latestLog.bedtime, timeFormat)} → ${formatClockTime(latestLog.wakeTime, timeFormat)}`
                : `${formatClockTime("22:30", timeFormat)} → ${formatClockTime("06:30", timeFormat)}`}
            </span>
          </div>
          <small className="today-sleep-cpap" data-testid="today-sleep-cpap-badge">
            {cpapRoutineSummary}
            {averageScore > 0 ? ` · 7d avg ${averageScore}` : ""}
          </small>
        </div>
      </div>

      <div className="today-sleep-right">
        <ProgressRing
          percent={score}
          size={40}
          strokeWidth={4.5}
          color={ringColor}
          centerLabel={latestLog ? `${score}` : "--"}
          ariaLabel="Sleep score"
          testId="today-sleep-score-ring"
        />
        <Link className="today-tile-link today-sleep-cta" href="/sleep">
          {latestLog ? "Sleep →" : "Log sleep →"}
        </Link>
      </div>
    </section>
  );
}
