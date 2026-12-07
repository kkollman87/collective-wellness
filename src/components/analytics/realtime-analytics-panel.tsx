"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { getLocalCalendarDate } from "../../lib-date";
import { useAuth } from "../../lib/auth-provider";
import type { UserWorkoutAnalytics } from "../../lib/exercise-guides";
import {
  deduplicateHabitLogs,
  loadLocalHabitLogs,
  type HabitBaselineKey,
  type HabitCheckInRecord,
} from "../../lib/habits";
import {
  HABIT_BASELINE_KEYS,
  loadOnboardingProfile,
  normalizeOnboardingProfile,
  type OnboardingProfile,
} from "../../lib/onboarding-profile";
import {
  computeRealtimeAnalytics,
  createEmptyWorkoutAnalytics,
  HABITS_UPDATED_EVENT,
  safeLoadWorkoutAnalytics,
  WORKOUT_ANALYTICS_UPDATED_EVENT,
} from "../../lib/realtime-analytics";
import type { WorkoutDayPlan } from "../../lib/workouts";

type RealtimeAnalyticsPanelProps = {
  liveWorkoutDays?: readonly WorkoutDayPlan[];
  liveAnalytics?: UserWorkoutAnalytics;
  liveHabitLogs?: readonly HabitCheckInRecord[];
  todayDateKey?: string;
  weeklyWorkoutGoal?: number;
  trackedHabits?: readonly HabitBaselineKey[];
  compact?: boolean;
};

export default function RealtimeAnalyticsPanel({
  liveWorkoutDays,
  liveAnalytics,
  liveHabitLogs,
  todayDateKey,
  weeklyWorkoutGoal,
  trackedHabits,
  compact = false,
}: RealtimeAnalyticsPanelProps) {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;

  const [storedAnalytics, setStoredAnalytics] = useState<UserWorkoutAnalytics>(() => createEmptyWorkoutAnalytics());
  const [storedHabitLogs, setStoredHabitLogs] = useState<HabitCheckInRecord[]>([]);
  const [profileWorkoutGoal, setProfileWorkoutGoal] = useState<number>(3);
  const [profileHabits, setProfileHabits] = useState<HabitBaselineKey[]>([...HABIT_BASELINE_KEYS]);
  const [localTodayKey, setLocalTodayKey] = useState<string>(() => getLocalCalendarDate().dateKey);

  // Hydrate baseline state from scoped localStorage and listen to real-time interaction events.
  useEffect(() => {
    if (!ready) return;
    let active = true;

    const refreshFromStorage = () => {
      if (!active) return;
      setLocalTodayKey(getLocalCalendarDate().dateKey);
      setStoredAnalytics(safeLoadWorkoutAnalytics(window.localStorage, userScope));
      setStoredHabitLogs(loadLocalHabitLogs(window.localStorage, userScope));
      const profile = loadOnboardingProfile(window.localStorage, userScope);
      setProfileWorkoutGoal(profile.workoutDays || 3);
      if (profile.habitBaselines.dailyHabits.length > 0) {
        setProfileHabits(profile.habitBaselines.dailyHabits);
      }
    };

    void Promise.resolve().then(refreshFromStorage);

    const handleHabitsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<HabitCheckInRecord[]>).detail;
      if (Array.isArray(detail)) {
        setStoredHabitLogs(deduplicateHabitLogs(detail));
      } else {
        setStoredHabitLogs(loadLocalHabitLogs(window.localStorage, userScope));
      }
    };

    const handleWorkoutAnalyticsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<UserWorkoutAnalytics>).detail;
      if (detail && typeof detail === "object") {
        setStoredAnalytics(detail);
      } else {
        setStoredAnalytics(safeLoadWorkoutAnalytics(window.localStorage, userScope));
      }
    };

    const handleProfileUpdated = (event: Event) => {
      const detail = (event as CustomEvent<OnboardingProfile>).detail;
      if (detail) {
        const normalized = normalizeOnboardingProfile(detail);
        setProfileWorkoutGoal(normalized.workoutDays || 3);
        if (normalized.habitBaselines.dailyHabits.length > 0) {
          setProfileHabits(normalized.habitBaselines.dailyHabits);
        }
      }
    };

    const handleStorage = () => {
      refreshFromStorage();
    };

    window.addEventListener(HABITS_UPDATED_EVENT, handleHabitsUpdated);
    window.addEventListener(WORKOUT_ANALYTICS_UPDATED_EVENT, handleWorkoutAnalyticsUpdated);
    window.addEventListener("collective-wellness:profile-updated", handleProfileUpdated);
    window.addEventListener("storage", handleStorage);

    return () => {
      active = false;
      window.removeEventListener(HABITS_UPDATED_EVENT, handleHabitsUpdated);
      window.removeEventListener(WORKOUT_ANALYTICS_UPDATED_EVENT, handleWorkoutAnalyticsUpdated);
      window.removeEventListener("collective-wellness:profile-updated", handleProfileUpdated);
      window.removeEventListener("storage", handleStorage);
    };
  }, [ready, userScope]);

  const effectiveAnalytics = liveAnalytics ?? storedAnalytics;
  const effectiveHabitLogs = liveHabitLogs ?? storedHabitLogs;
  const effectiveTodayKey = todayDateKey ?? localTodayKey;
  const effectiveWorkoutGoal = weeklyWorkoutGoal ?? profileWorkoutGoal;
  const effectiveTrackedHabits = trackedHabits ?? profileHabits;

  const snapshot = useMemo(
    () =>
      computeRealtimeAnalytics({
        workoutAnalytics: effectiveAnalytics,
        liveWorkoutDays,
        habitLogs: effectiveHabitLogs,
        todayDateKey: effectiveTodayKey,
        weeklyWorkoutGoal: effectiveWorkoutGoal,
        trackedHabits: effectiveTrackedHabits,
      }),
    [
      effectiveAnalytics,
      effectiveHabitLogs,
      effectiveTodayKey,
      effectiveTrackedHabits,
      effectiveWorkoutGoal,
      liveWorkoutDays,
    ],
  );

  return (
    <section
      className={compact ? "realtime-analytics-panel compact" : "realtime-analytics-panel"}
      aria-label="Real-time interaction analytics"
      data-testid="realtime-analytics-panel"
    >
      <div className="analytics-panel-head">
        <div>
          <p className="eyebrow analytics-eyebrow">
            <span className="analytics-live-dot" aria-hidden="true" />
            REAL-TIME INTERACTION ANALYTICS
          </p>
          <h2>Live volume, streaks &amp; weekly consistency</h2>
        </div>
        <div className="analytics-head-right">
          <span
            className="habit-count-pill"
            data-testid="analytics-overall-consistency"
            aria-live="polite"
          >
            {snapshot.overallWeeklyConsistencyPercent}% weekly consistency
          </span>
          {!compact && (
            <div className="analytics-quick-links">
              <Link className="today-tile-link" href="/fitness">Log workout →</Link>
              <Link className="today-tile-link" href="/habits">Habits grid →</Link>
            </div>
          )}
        </div>
      </div>

      {/* 3 Clean Metric Widgets with Reactive Progress Bars */}
      <div className="analytics-widgets-grid" data-testid="realtime-analytics-widgets">
        {/* Widget 1: Total Workout Volume */}
        <div className="analytics-widget-card" data-testid="metric-workout-volume">
          <div className="analytics-widget-top">
            <span className="module-tag">TOTAL WORKOUT VOLUME</span>
            <span className="analytics-widget-pct" data-testid="metric-workout-volume-pct">
              {snapshot.volumeProgressPercent}%
            </span>
          </div>
          <strong className="analytics-widget-value" data-testid="metric-workout-volume-value" aria-live="polite">
            {snapshot.totalWorkoutVolumeLb.toLocaleString()} lb
          </strong>
          <div
            className="analytics-progress-track"
            role="progressbar"
            aria-label="Weekly workout volume progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={snapshot.volumeProgressPercent}
            data-testid="progress-workout-volume"
          >
            <span
              className="analytics-progress-fill volume"
              style={{ width: `${snapshot.volumeProgressPercent}%` }}
            />
          </div>
          <small className="analytics-widget-meta" data-testid="metric-workout-volume-meta">
            {snapshot.sessionsCompletedThisWeek}/{snapshot.weeklyWorkoutGoal} week sessions ·{" "}
            {snapshot.totalSetsCompleted} sets · {snapshot.totalCardioMinutes} min cardio
          </small>
        </div>

        {/* Widget 2: Habit Completion Streaks */}
        <div className="analytics-widget-card" data-testid="metric-habit-streaks">
          <div className="analytics-widget-top">
            <span className="module-tag">HABIT COMPLETION STREAKS</span>
            <span className="analytics-widget-pct" data-testid="metric-habit-today-pct">
              {snapshot.todayHabitPercent}% today
            </span>
          </div>
          <strong className="analytics-widget-value" data-testid="metric-habit-streak-value" aria-live="polite">
            {snapshot.longestActiveStreak} {snapshot.longestActiveStreak === 1 ? "day" : "days"} active
          </strong>
          <div
            className="analytics-progress-track"
            role="progressbar"
            aria-label="Today's habit completion progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={snapshot.todayHabitPercent}
            data-testid="progress-habit-streaks"
          >
            <span
              className="analytics-progress-fill streak"
              style={{ width: `${snapshot.todayHabitPercent}%` }}
            />
          </div>
          <small className="analytics-widget-meta" data-testid="metric-habit-streak-meta">
            Top: {snapshot.topStreakHabitLabel} · Best: {snapshot.bestEverStreak}d ·{" "}
            {snapshot.habitsCompletedToday}/{snapshot.totalTrackedHabits} done today
          </small>
        </div>

        {/* Widget 3: Weekly Consistency Percentage */}
        <div className="analytics-widget-card" data-testid="metric-weekly-consistency">
          <div className="analytics-widget-top">
            <span className="module-tag">WEEKLY CONSISTENCY</span>
            <span className="analytics-widget-pct" data-testid="metric-consistency-badge">
              Habits {snapshot.weeklyHabitConsistencyPercent}% · Split {snapshot.weeklyWorkoutConsistencyPercent}%
            </span>
          </div>
          <strong className="analytics-widget-value" data-testid="metric-weekly-consistency-value" aria-live="polite">
            {snapshot.overallWeeklyConsistencyPercent}%
          </strong>
          <div
            className="analytics-progress-track"
            role="progressbar"
            aria-label="Overall weekly consistency percentage"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={snapshot.overallWeeklyConsistencyPercent}
            data-testid="progress-weekly-consistency"
          >
            <span
              className="analytics-progress-fill consistency"
              style={{ width: `${snapshot.overallWeeklyConsistencyPercent}%` }}
            />
          </div>
          <div className="analytics-dual-subbars">
            <div className="analytics-subbar-row">
              <span>Habits ({snapshot.weeklyHabitCompleted}/{snapshot.weeklyHabitPossible})</span>
              <div
                className="analytics-progress-track thin"
                role="progressbar"
                aria-label="Weekly habit consistency"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={snapshot.weeklyHabitConsistencyPercent}
                data-testid="progress-weekly-habits"
              >
                <span
                  className="analytics-progress-fill streak"
                  style={{ width: `${snapshot.weeklyHabitConsistencyPercent}%` }}
                />
              </div>
            </div>
            <div className="analytics-subbar-row">
              <span>Workouts ({snapshot.sessionsCompletedThisWeek}/{snapshot.weeklyWorkoutGoal})</span>
              <div
                className="analytics-progress-track thin"
                role="progressbar"
                aria-label="Weekly workout consistency"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={snapshot.weeklyWorkoutConsistencyPercent}
                data-testid="progress-weekly-workouts"
              >
                <span
                  className="analytics-progress-fill volume"
                  style={{ width: `${snapshot.weeklyWorkoutConsistencyPercent}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Reactive 7-Day Monday–Sunday Consistency Strip */}
      <div className="analytics-week-strip" data-testid="analytics-weekly-bars" aria-label="Weekly daily consistency breakdown">
        {snapshot.dailyBars.map((bar) => (
          <div
            key={bar.dateKey}
            className={bar.isToday ? "analytics-day-col is-today" : "analytics-day-col"}
            data-today={bar.isToday ? "true" : "false"}
            title={`${bar.weekdayName} (${bar.dateKey}): ${bar.habitCompleted}/${bar.habitTotal} habits${bar.workoutLogged ? " · Workout logged" : ""}`}
          >
            <div className="analytics-day-bar-shell">
              <span
                className={bar.workoutLogged ? "analytics-day-bar-fill has-workout" : "analytics-day-bar-fill"}
                style={{ height: `${Math.max(bar.dayPercent > 0 ? 14 : 0, bar.dayPercent)}%` }}
              />
            </div>
            <span className="analytics-day-label">{bar.weekdayShort}</span>
            <small className="analytics-day-pct">{bar.isFuture ? "—" : `${bar.dayPercent}%`}</small>
          </div>
        ))}
      </div>
    </section>
  );
}
