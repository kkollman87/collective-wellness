import { describe, expect, test } from "vitest";
import { buildWorkoutProgram, calculateDayVolume } from "../../src/lib/workouts";
import {
  computeRealtimeAnalytics,
  createEmptyWorkoutAnalytics,
} from "../../src/lib/realtime-analytics";

describe("real-time interaction analytics engine", () => {
  test("computes clean baseline metrics and 7-day Monday-Sunday breakdown when empty", () => {
    const snap = computeRealtimeAnalytics({
      workoutAnalytics: createEmptyWorkoutAnalytics(),
      habitLogs: [],
      todayDateKey: "2026-12-09", // Wednesday
      weeklyWorkoutGoal: 3,
      trackedHabits: ["meditation", "hydration", "sleep"],
    });

    expect(snap.totalWorkoutVolumeLb).toBe(0);
    expect(snap.volumeProgressPercent).toBe(0);
    expect(snap.longestActiveStreak).toBe(0);
    expect(snap.habitsCompletedToday).toBe(0);
    expect(snap.weeklyHabitConsistencyPercent).toBe(0);
    expect(snap.weeklyWorkoutConsistencyPercent).toBe(0);
    expect(snap.overallWeeklyConsistencyPercent).toBe(0);
    expect(snap.dailyBars).toHaveLength(7);
    expect(snap.dailyBars.map((b) => b.weekdayShort)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(snap.dailyBars.find((b) => b.isToday)?.weekdayShort).toBe("Wed");
  });

  test("instantly updates habit streaks, weekly consistency, and workout volume from live interactions without double counting", () => {
    const program = buildWorkoutProgram({
      frequency: 3,
      targetMuscles: ["Chest", "Back", "Thighs", "Core"],
      experience: "Intermediate",
      week: 1,
    });

    // Complete first exercise of Day 1 live (unsaved) + seed 1 persisted session on Monday.
    const liveDays = program.days.map((day, idx) => {
      if (idx !== 0) return day;
      const updatedExercises = day.exercises.map((ex, exIdx) =>
        exIdx === 0
          ? {
              ...ex,
              completed: true,
              loggedSets: Array.from({ length: ex.sets }, () => ({
                reps: ex.reps,
                weightLb: ex.weightLb,
                completed: true,
              })),
            }
          : ex,
      );
      return {
        ...day,
        exercises: updatedExercises,
        volume: calculateDayVolume(updatedExercises),
      };
    });

    const firstExVolume = liveDays[0].volume.completedStrengthVolumeLb;
    expect(firstExVolume).toBeGreaterThan(0);

    const persistedAnalytics = {
      totalSessionsCompleted: 1,
      totalVolumeLb: 4500,
      totalSetsCompleted: 12,
      totalRepsCompleted: 100,
      totalCardioMinutes: 20,
      lastCompletedDate: "2026-12-07",
      sessions: [
        {
          id: "day-2:2026-12-07",
          dayKey: "day-2",
          title: "Lower Body",
          localDate: "2026-12-07", // Monday of same week
          week: 1,
          completedAtIso: "2026-12-07T15:00:00Z",
          completedStrengthVolumeLb: 4500,
          completedSets: 12,
          completedReps: 100,
          completedCardioMinutes: 20,
          cardioLoadScore: 20,
        },
      ],
    };

    const habitLogs = [
      { habitKey: "meditation" as const, localDate: "2026-12-07", completed: true },
      { habitKey: "meditation" as const, localDate: "2026-12-08", completed: true },
      { habitKey: "meditation" as const, localDate: "2026-12-09", completed: true },
      { habitKey: "hydration" as const, localDate: "2026-12-09", completed: true },
    ];

    const snap = computeRealtimeAnalytics({
      workoutAnalytics: persistedAnalytics,
      liveWorkoutDays: liveDays,
      habitLogs,
      todayDateKey: "2026-12-09", // Wednesday (3 days elapsed in week)
      weeklyWorkoutGoal: 3,
      trackedHabits: ["meditation", "hydration", "sleep"],
    });

    // Total volume includes both persisted 4500 lb + live checked exercise volume!
    expect(snap.totalWorkoutVolumeLb).toBe(4500 + firstExVolume);
    expect(snap.weeklyWorkoutVolumeLb).toBe(4500 + firstExVolume);
    expect(snap.volumeProgressPercent).toBeGreaterThan(0);
    expect(snap.sessionsCompletedThisWeek).toBe(1);
    expect(snap.weeklyWorkoutConsistencyPercent).toBe(33); // 1/3

    // Habit streaks & weekly habit consistency (4 completed / 9 possible across Mon-Wed = 44%).
    expect(snap.longestActiveStreak).toBe(3);
    expect(snap.topStreakHabitLabel).toBe("Daily meditation");
    expect(snap.habitsCompletedToday).toBe(2);
    expect(snap.todayHabitPercent).toBe(67);
    expect(snap.weeklyHabitCompleted).toBe(4);
    expect(snap.weeklyHabitPossible).toBe(9);
    expect(snap.weeklyHabitConsistencyPercent).toBe(44);
    expect(snap.overallWeeklyConsistencyPercent).toBe(Math.round((44 + 33) / 2));

    // If the same day-1 session IS already persisted for 2026-12-09 with identical volume, do not double count it.
    const alreadySavedAnalytics = {
      ...persistedAnalytics,
      totalSessionsCompleted: 2,
      totalVolumeLb: 4500 + firstExVolume,
      sessions: [
        ...persistedAnalytics.sessions,
        {
          id: "day-1:2026-12-09",
          dayKey: "day-1",
          title: liveDays[0].title,
          localDate: "2026-12-09",
          week: 1,
          completedAtIso: "2026-12-09T12:00:00Z",
          completedStrengthVolumeLb: firstExVolume,
          completedSets: liveDays[0].volume.completedSets,
          completedReps: liveDays[0].volume.completedReps,
          completedCardioMinutes: 0,
          cardioLoadScore: 0,
        },
      ],
    };
    const dedupSnap = computeRealtimeAnalytics({
      workoutAnalytics: alreadySavedAnalytics,
      liveWorkoutDays: liveDays,
      habitLogs,
      todayDateKey: "2026-12-09",
      weeklyWorkoutGoal: 3,
      trackedHabits: ["meditation", "hydration", "sleep"],
    });
    expect(dedupSnap.totalWorkoutVolumeLb).toBe(4500 + firstExVolume);
    expect(dedupSnap.sessionsCompletedThisWeek).toBe(2);
  });
});
