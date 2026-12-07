import {
  loadUserWorkoutAnalytics,
  type UserWorkoutAnalytics,
} from "./exercise-guides";
import {
  buildHabitCompletionLookup,
  calculateAllHabitStreaks,
  getCurrentWeekDays,
  HABIT_BASELINE_KEYS,
  type HabitBaselineKey,
  type HabitCheckInRecord,
  type HabitStreakSummary,
} from "./habits";
import type { WorkoutDayPlan } from "./workouts";

export const HABITS_UPDATED_EVENT = "collective-wellness:habits-updated";
export const WORKOUT_ANALYTICS_UPDATED_EVENT = "collective-wellness:workout-analytics-updated";

export type DailyConsistencyBar = {
  dateKey: string;
  weekdayShort: string;
  weekdayName: string;
  isToday: boolean;
  isFuture: boolean;
  habitCompleted: number;
  habitTotal: number;
  workoutLogged: boolean;
  dayPercent: number;
};

export type RealtimeAnalyticsInput = {
  workoutAnalytics: UserWorkoutAnalytics;
  liveWorkoutDays?: readonly WorkoutDayPlan[];
  habitLogs: readonly HabitCheckInRecord[];
  todayDateKey: string;
  weeklyWorkoutGoal: number;
  trackedHabits?: readonly HabitBaselineKey[];
};

export type RealtimeAnalyticsSnapshot = {
  totalWorkoutVolumeLb: number;
  weeklyWorkoutVolumeLb: number;
  plannedWeeklyVolumeLb: number;
  volumeProgressPercent: number;
  sessionsCompletedThisWeek: number;
  weeklyWorkoutGoal: number;
  totalSessionsCompleted: number;
  totalSetsCompleted: number;
  totalRepsCompleted: number;
  totalCardioMinutes: number;

  longestActiveStreak: number;
  combinedActiveStreakDays: number;
  bestEverStreak: number;
  topStreakHabitLabel: string;
  habitsCompletedToday: number;
  totalTrackedHabits: number;
  todayHabitPercent: number;
  habitStreaks: HabitStreakSummary[];

  weeklyHabitCompleted: number;
  weeklyHabitPossible: number;
  weeklyHabitConsistencyPercent: number;
  weeklyWorkoutConsistencyPercent: number;
  overallWeeklyConsistencyPercent: number;
  dailyBars: DailyConsistencyBar[];
};

const DEFAULT_WEEKLY_VOLUME_TARGET_LB = 12_000;

export function dispatchHabitsUpdated(logs: readonly HabitCheckInRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent<HabitCheckInRecord[]>(HABITS_UPDATED_EVENT, { detail: [...logs] }));
  } catch {
    /* ignore event dispatch failures */
  }
}

export function dispatchWorkoutAnalyticsUpdated(analytics: UserWorkoutAnalytics): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent<UserWorkoutAnalytics>(WORKOUT_ANALYTICS_UPDATED_EVENT, { detail: analytics }));
  } catch {
    /* ignore event dispatch failures */
  }
}

export function createEmptyWorkoutAnalytics(): UserWorkoutAnalytics {
  return {
    totalSessionsCompleted: 0,
    totalVolumeLb: 0,
    totalSetsCompleted: 0,
    totalRepsCompleted: 0,
    totalCardioMinutes: 0,
    lastCompletedDate: null,
    sessions: [],
  };
}

export function safeLoadWorkoutAnalytics(
  storage: Pick<Storage, "getItem" | "setItem">,
  scope?: string | null,
): UserWorkoutAnalytics {
  try {
    return loadUserWorkoutAnalytics(storage, scope);
  } catch {
    return createEmptyWorkoutAnalytics();
  }
}

/**
 * Pure, instantaneous computation of total workout volume, habit completion streaks,
 * and weekly consistency percentages from persisted + live in-progress user interactions.
 */
export function computeRealtimeAnalytics(input: RealtimeAnalyticsInput): RealtimeAnalyticsSnapshot {
  const trackedHabits =
    input.trackedHabits && input.trackedHabits.length > 0 ? input.trackedHabits : HABIT_BASELINE_KEYS;
  const weeklyWorkoutGoal = Math.min(7, Math.max(1, Math.round(Number(input.weeklyWorkoutGoal) || 3)));
  const weekDays = getCurrentWeekDays(input.todayDateKey);
  const weekDateSet = new Set(weekDays.map((day) => day.dateKey));
  const todayWeekIndex = Math.max(
    0,
    weekDays.findIndex((day) => day.isToday),
  );
  const daysElapsedInWeek = todayWeekIndex + 1;

  // --- 1. Workout Volume & Weekly Sessions ---
  const persistedSessions = Array.isArray(input.workoutAnalytics?.sessions) ? input.workoutAnalytics.sessions : [];
  const persistedSessionMap = new Map<string, (typeof persistedSessions)[number]>();
  for (const session of persistedSessions) {
    persistedSessionMap.set(`${session.dayKey}:${session.localDate}`, session);
  }

  let extraLiveVolumeLb = 0;
  let extraLiveSets = 0;
  let extraLiveReps = 0;
  let extraLiveCardioMin = 0;
  let extraLiveWeeklySessions = 0;
  let plannedWeeklyVolumeLb = 0;

  const liveDays: readonly WorkoutDayPlan[] = Array.isArray(input.liveWorkoutDays) ? input.liveWorkoutDays : [];
  if (liveDays.length > 0) {
    for (const day of liveDays) {
      plannedWeeklyVolumeLb += Math.max(0, Math.round(day.volume.plannedStrengthVolumeLb));
      const key = `${day.dayKey}:${input.todayDateKey}`;
      const saved = persistedSessionMap.get(key);
      const liveVol = Math.max(0, Math.round(day.volume.completedStrengthVolumeLb));
      const liveSets = Math.max(0, Math.round(day.volume.completedSets));
      const liveReps = Math.max(0, Math.round(day.volume.completedReps));
      const liveCardio = Math.max(0, Math.round(day.volume.completedCardioMinutes));

      if (!saved) {
        extraLiveVolumeLb += liveVol;
        extraLiveSets += liveSets;
        extraLiveReps += liveReps;
        extraLiveCardioMin += liveCardio;
        if (day.exercises.length > 0 && day.exercises.every((ex) => ex.completed)) {
          extraLiveWeeklySessions += 1;
        }
      } else {
        extraLiveVolumeLb += Math.max(0, liveVol - saved.completedStrengthVolumeLb);
        extraLiveSets += Math.max(0, liveSets - saved.completedSets);
        extraLiveReps += Math.max(0, liveReps - saved.completedReps);
        extraLiveCardioMin += Math.max(0, liveCardio - saved.completedCardioMinutes);
      }
    }
  }

  if (plannedWeeklyVolumeLb <= 0) {
    plannedWeeklyVolumeLb = Math.max(DEFAULT_WEEKLY_VOLUME_TARGET_LB, weeklyWorkoutGoal * 4_000);
  }

  const totalWorkoutVolumeLb = Math.max(0, Math.round((input.workoutAnalytics?.totalVolumeLb ?? 0) + extraLiveVolumeLb));
  const totalSetsCompleted = Math.max(0, Math.round((input.workoutAnalytics?.totalSetsCompleted ?? 0) + extraLiveSets));
  const totalRepsCompleted = Math.max(0, Math.round((input.workoutAnalytics?.totalRepsCompleted ?? 0) + extraLiveReps));
  const totalCardioMinutes = Math.max(
    0,
    Math.round((input.workoutAnalytics?.totalCardioMinutes ?? 0) + extraLiveCardioMin),
  );
  const totalSessionsCompleted = Math.max(
    0,
    (input.workoutAnalytics?.totalSessionsCompleted ?? persistedSessions.length) + extraLiveWeeklySessions,
  );

  const weekSessions = persistedSessions.filter((session) => weekDateSet.has(session.localDate));
  const weeklyWorkoutVolumeLb = Math.max(
    0,
    weekSessions.reduce((sum, session) => sum + Math.max(0, session.completedStrengthVolumeLb), 0) + extraLiveVolumeLb,
  );
  const uniqueWeekSessionKeys = new Set(weekSessions.map((session) => `${session.dayKey}:${session.localDate}`));
  const sessionsCompletedThisWeek = uniqueWeekSessionKeys.size + extraLiveWeeklySessions;
  const workoutDatesThisWeek = new Set(weekSessions.map((session) => session.localDate));
  if (extraLiveVolumeLb > 0 || extraLiveSets > 0 || extraLiveCardioMin > 0) {
    workoutDatesThisWeek.add(input.todayDateKey);
  }

  const volumeProgressPercent =
    plannedWeeklyVolumeLb > 0 ? Math.min(100, Math.round((weeklyWorkoutVolumeLb / plannedWeeklyVolumeLb) * 100)) : 0;

  // --- 2. Habit Completion Streaks ---
  const habitStreaks = calculateAllHabitStreaks(input.habitLogs, input.todayDateKey, trackedHabits);
  const habitsCompletedToday = habitStreaks.filter((item) => item.completedToday).length;
  const totalTrackedHabits = habitStreaks.length;
  const todayHabitPercent =
    totalTrackedHabits > 0 ? Math.min(100, Math.round((habitsCompletedToday / totalTrackedHabits) * 100)) : 0;

  let longestActiveStreak = 0;
  let bestEverStreak = 0;
  let combinedActiveStreakDays = 0;
  let topStreakHabitLabel = "Start a streak today";

  for (const streak of habitStreaks) {
    combinedActiveStreakDays += streak.currentStreak;
    if (streak.currentStreak > longestActiveStreak) {
      longestActiveStreak = streak.currentStreak;
      topStreakHabitLabel = streak.label;
    }
    if (streak.longestStreak > bestEverStreak) {
      bestEverStreak = streak.longestStreak;
    }
  }

  // --- 3. Weekly Consistency Percentages & 7-Day Breakdown ---
  const completionLookup = buildHabitCompletionLookup(input.habitLogs);
  let weeklyHabitCompleted = 0;
  const dailyBars: DailyConsistencyBar[] = weekDays.map((day) => {
    let dayHabitDone = 0;
    for (const habitKey of trackedHabits) {
      if (completionLookup.has(`${habitKey}:${day.dateKey}`)) {
        dayHabitDone += 1;
      }
    }
    if (!day.isFuture) {
      weeklyHabitCompleted += dayHabitDone;
    }
    const workoutLogged = workoutDatesThisWeek.has(day.dateKey);
    const habitPct = totalTrackedHabits > 0 ? (dayHabitDone / totalTrackedHabits) * 100 : 0;
    const dayPercent = Math.min(100, Math.round(workoutLogged ? Math.max(habitPct, Math.min(100, habitPct + 25)) : habitPct));

    return {
      dateKey: day.dateKey,
      weekdayShort: day.shortName,
      weekdayName: day.weekdayName,
      isToday: day.isToday,
      isFuture: day.isFuture,
      habitCompleted: dayHabitDone,
      habitTotal: totalTrackedHabits,
      workoutLogged,
      dayPercent,
    };
  });

  const weeklyHabitPossible = Math.max(1, totalTrackedHabits * daysElapsedInWeek);
  const weeklyHabitConsistencyPercent = Math.min(100, Math.round((weeklyHabitCompleted / weeklyHabitPossible) * 100));
  const weeklyWorkoutConsistencyPercent = Math.min(
    100,
    Math.round((sessionsCompletedThisWeek / Math.max(1, weeklyWorkoutGoal)) * 100),
  );
  const overallWeeklyConsistencyPercent = Math.min(
    100,
    Math.round((weeklyHabitConsistencyPercent + weeklyWorkoutConsistencyPercent) / 2),
  );

  return {
    totalWorkoutVolumeLb,
    weeklyWorkoutVolumeLb,
    plannedWeeklyVolumeLb,
    volumeProgressPercent,
    sessionsCompletedThisWeek,
    weeklyWorkoutGoal,
    totalSessionsCompleted,
    totalSetsCompleted,
    totalRepsCompleted,
    totalCardioMinutes,
    longestActiveStreak,
    combinedActiveStreakDays,
    bestEverStreak,
    topStreakHabitLabel,
    habitsCompletedToday,
    totalTrackedHabits,
    todayHabitPercent,
    habitStreaks,
    weeklyHabitCompleted,
    weeklyHabitPossible,
    weeklyHabitConsistencyPercent,
    weeklyWorkoutConsistencyPercent,
    overallWeeklyConsistencyPercent,
    dailyBars,
  };
}
