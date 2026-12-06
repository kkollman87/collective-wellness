"use client";

import { useMemo } from "react";
import { computeFiveWeekCycleProgress } from "../../lib-date";

export type FiveWeekTrackerProps = {
  cycleStartDate: string;
  todayDateKey: string;
  ready?: boolean;
  selectedWeek?: number;
  statusMessage?: string;
  statusWarning?: boolean;
  onChangeStartDate: (nextDateKey: string) => void;
  onSelectWeek?: (week: number) => void;
};

export default function FiveWeekTracker({
  cycleStartDate,
  todayDateKey,
  ready = true,
  selectedWeek,
  statusMessage,
  statusWarning = false,
  onChangeStartDate,
  onSelectWeek,
}: FiveWeekTrackerProps) {
  const progress = useMemo(
    () => computeFiveWeekCycleProgress(cycleStartDate, todayDateKey),
    [cycleStartDate, todayDateKey],
  );

  const highlightedWeek = selectedWeek ?? (progress.isFuture ? null : progress.currentWeek);

  return (
    <div className="cycle-card" data-testid="five-week-tracker">
      <div className="cycle-heading">
        <div>
          <p className="eyebrow">FIVE-WEEK TRACKER</p>
          <h3>Choose your cycle start</h3>
        </div>
        <label className="cycle-date-label">
          Week 1 · Day 1
          <input
            type="date"
            data-testid="cycle-start-date-input"
            value={cycleStartDate}
            disabled={!ready}
            onChange={(event) => onChangeStartDate(event.target.value)}
          />
        </label>
      </div>

      <p className="cycle-progress" data-testid="cycle-progress-summary" aria-live="polite">
        {progress.progressLabel}
      </p>

      {statusMessage && (
        <p
          role="status"
          className={statusWarning ? "save-warning cycle-status" : "save-confirmation cycle-status"}
        >
          {statusMessage}
        </p>
      )}

      <div
        className="cycle-milestones"
        role={onSelectWeek ? "group" : "list"}
        aria-label="Five-week cycle milestones"
      >
        {progress.milestones.map((milestone) => {
          const isCurrent = highlightedWeek === milestone.week && !progress.isFuture;
          const className = [
            "milestone",
            milestone.status === "completed" ? "completed" : "",
            isCurrent ? "active" : "",
          ]
            .filter(Boolean)
            .join(" ");

          if (onSelectWeek) {
            return (
              <button
                key={milestone.week}
                type="button"
                data-testid={`cycle-milestone-week-${milestone.week}`}
                data-status={milestone.status}
                aria-label={`Week ${milestone.week}${milestone.week === 5 ? " (Deload)" : ""}: ${milestone.relativeDayLabel}, ${milestone.dateRangeLabel}`}
                aria-current={isCurrent ? "step" : undefined}
                aria-pressed={selectedWeek === milestone.week}
                className={`${className} milestone-button`}
                onClick={() => onSelectWeek(milestone.week)}
              >
                <span className="milestone-title">
                  Week {milestone.week}
                  {milestone.week === 5 ? " · Deload" : ""}
                </span>
                <small className="milestone-days">{milestone.relativeDayLabel}</small>
                <small className="milestone-dates">{milestone.dateRangeLabel}</small>
              </button>
            );
          }

          return (
            <div
              key={milestone.week}
              role="listitem"
              data-testid={`cycle-milestone-week-${milestone.week}`}
              data-status={milestone.status}
              aria-current={isCurrent ? "step" : undefined}
              className={className}
            >
              <span className="milestone-title">
                Week {milestone.week}
                {milestone.week === 5 ? " · Deload" : ""}
              </span>
              <small className="milestone-days">{milestone.relativeDayLabel}</small>
              <small className="milestone-dates">{milestone.dateRangeLabel}</small>
            </div>
          );
        })}
      </div>
    </div>
  );
}
