"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getLocalCalendarDate } from "../../lib-date";
import { useAuth } from "../../lib/auth-provider";
import { loadOnboardingProfile } from "../../lib/onboarding-profile";
import {
  buildWorkoutProgram,
  calculateDayVolume,
  calculateExerciseVolume,
  calculateProgramVolume,
  getSubstitutesForExercise,
  recommendNextProgression,
  substituteExercise,
  type CardioZone,
  type ExperienceLevel,
  type WorkoutDayPlan,
  type WorkoutExercise,
} from "../../lib/workouts";

const EXPERIENCES: readonly ExperienceLevel[] = ["Beginner", "Intermediate", "Advanced"];
const CARDIO_ZONES: readonly CardioZone[] = ["Zone 2", "Tempo", "HIIT"];
const SPLIT_FREQUENCIES = [3, 4, 5] as const;

function loadModeHint(exercise: WorkoutExercise): string {
  if (exercise.loadMode === "per_dumbbell") return "per dumbbell (×2)";
  if (exercise.loadMode === "single_dumbbell") return "single dumbbell";
  if (exercise.loadMode === "total_load") return "total bench load";
  if (exercise.loadMode === "cardio") return exercise.cardioZone ?? "Zone 2";
  return "bodyweight";
}

export default function WorkoutPlanner() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;
  const [frequency, setFrequency] = useState<number>(3);
  const [week, setWeek] = useState<number>(1);
  const [experience, setExperience] = useState<ExperienceLevel>("Intermediate");
  const [targetMuscles, setTargetMuscles] = useState<string[]>(["Chest", "Back", "Thighs", "Core"]);
  const [days, setDays] = useState<WorkoutDayPlan[]>(() =>
    buildWorkoutProgram({ frequency: 3, targetMuscles: ["Chest", "Back", "Thighs", "Core"], experience: "Intermediate", week: 1 }).days,
  );
  const [dayStatus, setDayStatus] = useState<Record<string, string>>({});
  const [dayStatusWarning, setDayStatusWarning] = useState<Record<string, boolean>>({});
  const savingDaysRef = useRef<Set<string>>(new Set());
  const userEditedRef = useRef(false);

  const rebuildProgram = useCallback(
    (nextFreq: number, nextWeek: number, nextExp: ExperienceLevel, nextMuscles: string[]) => {
      const built = buildWorkoutProgram({
        frequency: nextFreq,
        targetMuscles: nextMuscles.length > 0 ? nextMuscles : ["Chest", "Back", "Thighs", "Core"],
        experience: nextExp,
        week: nextWeek,
      });
      setDays(built.days);
    },
    [],
  );

  useEffect(() => {
    if (!ready || userEditedRef.current) return;
    const controller = new AbortController();

    async function hydrate() {
      const localProfile = loadOnboardingProfile(localStorage, userScope);
      const localFreq = [2, 3, 4, 5].includes(localProfile.workoutDays) ? localProfile.workoutDays : 3;
      const localZones = localProfile.targetZones.length > 0 ? localProfile.targetZones : ["Chest", "Back", "Thighs", "Core"];

      if (userScope) {
        try {
          const response = await fetch(`/api/workouts?frequency=${localFreq}&week=1&experience=Intermediate`, {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (response.ok) {
            const data = await response.json() as {
              frequency?: number;
              week?: number;
              experience?: ExperienceLevel;
              days?: WorkoutDayPlan[];
            };
            if (!controller.signal.aborted && !userEditedRef.current && data.days?.length) {
              if (typeof data.frequency === "number") setFrequency(data.frequency);
              if (typeof data.week === "number") setWeek(data.week);
              if (data.experience) setExperience(data.experience);
              setTargetMuscles(localZones);
              setDays(data.days);
              return;
            }
          }
        } catch {
          /* fall back to local profile */
        }
      }

      if (controller.signal.aborted || userEditedRef.current) return;
      setFrequency(localFreq);
      setTargetMuscles(localZones);
      rebuildProgram(localFreq, 1, "Intermediate", localZones);
    }

    void hydrate();
    return () => {
      controller.abort();
    };
  }, [ready, rebuildProgram, userScope]);

  const programVolume = useMemo(() => calculateProgramVolume(days), [days]);

  function handleConfigChange(nextFreq: number, nextWeek: number, nextExp: ExperienceLevel) {
    userEditedRef.current = true;
    setFrequency(nextFreq);
    setWeek(nextWeek);
    setExperience(nextExp);
    setDayStatus({});
    setDayStatusWarning({});
    rebuildProgram(nextFreq, nextWeek, nextExp, targetMuscles);
  }

  function updateExercise(dayKey: string, exerciseIndex: number, updater: (current: WorkoutExercise) => WorkoutExercise) {
    userEditedRef.current = true;
    setDays((currentDays) =>
      currentDays.map((day) => {
        if (day.dayKey !== dayKey) return day;
        const nextExercises = day.exercises.map((exercise, index) => (index === exerciseIndex ? updater(exercise) : exercise));
        return {
          ...day,
          exercises: nextExercises,
          volume: calculateDayVolume(nextExercises),
        };
      }),
    );
    setDayStatus((current) => ({ ...current, [dayKey]: "" }));
    setDayStatusWarning((current) => ({ ...current, [dayKey]: false }));
  }

  async function saveDay(day: WorkoutDayPlan) {
    if (savingDaysRef.current.has(day.dayKey)) return;
    savingDaysRef.current.add(day.dayKey);
    setDayStatusWarning((current) => ({ ...current, [day.dayKey]: false }));
    setDayStatus((current) => ({ ...current, [day.dayKey]: "Saving..." }));

    const localDate = getLocalCalendarDate().dateKey;
    const storageKey = `collective-wellness:workout:${userScope ?? "guest"}:${day.dayKey}`;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ localDate, week, experience, exercises: day.exercises, volume: day.volume }));
    } catch {
      /* ignore local storage quota failures */
    }

    try {
      if (!userScope) {
        setDayStatus((current) => ({ ...current, [day.dayKey]: "Workout log saved on this device." }));
        return;
      }

      const response = await fetch("/api/workouts", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dayKey: day.dayKey,
          localDate,
          week,
          experience,
          exercises: day.exercises,
          completed: day.exercises.every((exercise) => exercise.completed),
        }),
      });
      if (!response.ok) {
        setDayStatusWarning((current) => ({ ...current, [day.dayKey]: true }));
        setDayStatus((current) => ({ ...current, [day.dayKey]: "Saved locally. Cloud sync failed — try again." }));
        return;
      }
      const saved = await response.json() as { exercises?: WorkoutExercise[]; volume?: WorkoutDayPlan["volume"] };
      if (saved.exercises && saved.volume) {
        setDays((currentDays) =>
          currentDays.map((item) =>
            item.dayKey === day.dayKey ? { ...item, exercises: saved.exercises!, volume: saved.volume! } : item,
          ),
        );
      }
      setDayStatusWarning((current) => ({ ...current, [day.dayKey]: false }));
      setDayStatus((current) => ({ ...current, [day.dayKey]: "Workout log synced." }));
    } catch {
      setDayStatusWarning((current) => ({ ...current, [day.dayKey]: true }));
      setDayStatus((current) => ({ ...current, [day.dayKey]: "Saved locally. Cloud sync unavailable." }));
    } finally {
      savingDaysRef.current.delete(day.dayKey);
    }
  }

  return (
    <main className="page-shell subpage-shell">
      <section className="subpage-panel workout-planner-panel">
        <p className="eyebrow">FITNESS</p>
        <h1>Move with intention.</h1>
        <p className="hero-copy">
          Generate your 3-to-5-day split with dumbbell, bench, and cardio progression, swap exercises cleanly, and track exact training volume.
        </p>

        <div className="workout-controls">
          <div>
            <span className="eyebrow">WEEKLY SPLIT</span>
            <div className="frequency-options" role="group" aria-label="Workout split days">
              {SPLIT_FREQUENCIES.map((count) => (
                <button
                  key={count}
                  type="button"
                  aria-pressed={frequency === count}
                  className={frequency === count ? "frequency-option selected" : "frequency-option"}
                  onClick={() => handleConfigChange(count, week, experience)}
                >
                  {count} days
                </button>
              ))}
            </div>
          </div>

          <label className="fasting-picker">
            Cycle week
            <select
              aria-label="Cycle week"
              value={week}
              onChange={(event) => handleConfigChange(frequency, Number(event.target.value), experience)}
            >
              {[1, 2, 3, 4, 5].map((wk) => (
                <option key={wk} value={wk}>
                  {wk === 5 ? "Week 5 (Deload)" : `Week ${wk}`}
                </option>
              ))}
            </select>
          </label>

          <label className="fasting-picker">
            Experience
            <select
              aria-label="Experience level"
              value={experience}
              onChange={(event) => handleConfigChange(frequency, week, event.target.value as ExperienceLevel)}
            >
              {EXPERIENCES.map((level) => (
                <option key={level} value={level}>{level}</option>
              ))}
            </select>
          </label>
        </div>

        <section className="volume-summary-grid" aria-label="Weekly training volume" aria-live="polite">
          <div className="volume-card">
            <span className="module-tag">STRENGTH TONNAGE</span>
            <strong data-testid="weekly-planned-volume">{programVolume.plannedStrengthVolumeLb.toLocaleString()} lb</strong>
            <small data-testid="weekly-completed-volume">
              Completed: {programVolume.completedStrengthVolumeLb.toLocaleString()} lb ({programVolume.completedSets}/{programVolume.plannedSets} sets)
            </small>
          </div>
          <div className="volume-card">
            <span className="module-tag">DUMBBELL & BENCH</span>
            <strong>{programVolume.byCategory.dumbbell.toLocaleString()} lb DB</strong>
            <small>{programVolume.byCategory.bench.toLocaleString()} lb Bench</small>
          </div>
          <div className="volume-card">
            <span className="module-tag">CARDIO LOAD</span>
            <strong data-testid="weekly-cardio-minutes">{programVolume.plannedCardioMinutes} min</strong>
            <small>Load score: {programVolume.cardioLoadScore} · Completed: {programVolume.completedCardioMinutes} min</small>
          </div>
        </section>

        <div className="workout-day-list">
          {days.map((day) => (
            <article
              key={day.dayKey}
              className="workout-day-card"
              data-testid={`workout-${day.dayKey}`}
              aria-labelledby={`workout-title-${day.dayKey}`}
            >
              <header className="workout-day-header">
                <div>
                  <span className="module-tag">DAY {day.day} · WEEK {day.week}</span>
                  <h2 id={`workout-title-${day.dayKey}`}>{day.title}</h2>
                  <p className="group-hint">Focus: {day.focusAreas.join(", ")}</p>
                </div>
                <div className="day-volume-badge">
                  <span>{day.volume.plannedStrengthVolumeLb.toLocaleString()} lb</span>
                  <small>{day.volume.plannedCardioMinutes} min cardio</small>
                </div>
              </header>

              <div className="exercise-list">
                {day.exercises.map((exercise, index) => {
                  const substitutes = getSubstitutesForExercise(exercise.id);
                  const exVol = calculateExerciseVolume(exercise);
                  const progression = recommendNextProgression(exercise, Math.min(5, week + 1));

                  return (
                    <div key={`${day.dayKey}-${exercise.id}-${index}`} className="exercise-row">
                      <div className="exercise-head">
                        <label className="exercise-check">
                          <input
                            type="checkbox"
                            checked={exercise.completed}
                            aria-label={`Complete ${exercise.name}`}
                            onChange={(event) =>
                              updateExercise(day.dayKey, index, (current) => ({ ...current, completed: event.target.checked }))
                            }
                          />
                          <span>
                            <strong>{exercise.name}</strong>
                            <small className="exercise-meta">
                              {exercise.category.toUpperCase()} · {loadModeHint(exercise)}
                              {exercise.substitutedFrom ? ` · Swapped from ${exercise.substitutedFrom}` : ""}
                            </small>
                          </span>
                        </label>

                        {substitutes.length > 0 && (
                          <label className="substitute-picker">
                            <span>Substitute</span>
                            <select
                              aria-label={`Substitute ${exercise.name}`}
                              value={exercise.id}
                              onChange={(event) => {
                                const nextId = event.target.value;
                                updateExercise(day.dayKey, index, (current) =>
                                  substituteExercise(current, nextId, week, experience),
                                );
                              }}
                            >
                              <option value={exercise.id}>Keep: {exercise.name}</option>
                              {substitutes.map((sub) => (
                                <option key={sub.id} value={sub.id}>
                                  Swap to: {sub.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>

                      <div className="exercise-inputs">
                        {exercise.category === "cardio" ? (
                          <>
                            <label>
                              Minutes
                              <input
                                type="number"
                                min={5}
                                max={180}
                                value={exercise.durationMinutes}
                                aria-label={`${exercise.name} minutes`}
                                onChange={(event) =>
                                  updateExercise(day.dayKey, index, (current) => ({
                                    ...current,
                                    durationMinutes: Math.max(0, Number(event.target.value) || 0),
                                  }))
                                }
                              />
                            </label>
                            <label>
                              Zone
                              <select
                                aria-label={`${exercise.name} zone`}
                                value={exercise.cardioZone ?? "Zone 2"}
                                onChange={(event) =>
                                  updateExercise(day.dayKey, index, (current) => ({
                                    ...current,
                                    cardioZone: event.target.value as CardioZone,
                                  }))
                                }
                              >
                                {CARDIO_ZONES.map((zone) => (
                                  <option key={zone} value={zone}>{zone}</option>
                                ))}
                              </select>
                            </label>
                            <div className="exercise-volume-stat">
                              <span>Cardio load</span>
                              <strong>{exVol.cardioLoadScore} pts</strong>
                            </div>
                          </>
                        ) : (
                          <>
                            <label>
                              Sets
                              <input
                                type="number"
                                min={1}
                                max={12}
                                value={exercise.sets}
                                aria-label={`${exercise.name} sets`}
                                onChange={(event) =>
                                  updateExercise(day.dayKey, index, (current) => ({
                                    ...current,
                                    sets: Math.max(1, Math.round(Number(event.target.value) || 1)),
                                  }))
                                }
                              />
                            </label>
                            <label>
                              Reps
                              <input
                                type="number"
                                min={1}
                                max={50}
                                value={exercise.reps}
                                aria-label={`${exercise.name} reps`}
                                onChange={(event) =>
                                  updateExercise(day.dayKey, index, (current) => ({
                                    ...current,
                                    reps: Math.max(1, Math.round(Number(event.target.value) || 1)),
                                  }))
                                }
                              />
                            </label>
                            <label>
                              Weight (lb)
                              <input
                                type="number"
                                min={0}
                                max={1000}
                                step={exercise.loadMode === "total_load" ? 5 : 2.5}
                                disabled={exercise.loadMode === "bodyweight"}
                                title={exercise.loadMode === "bodyweight" ? "Bodyweight exercise — external load not applicable" : undefined}
                                value={exercise.weightLb}
                                aria-label={`${exercise.name} weight`}
                                onChange={(event) =>
                                  updateExercise(day.dayKey, index, (current) => ({
                                    ...current,
                                    weightLb: Math.max(0, Number(event.target.value) || 0),
                                  }))
                                }
                              />
                            </label>
                            <div className="exercise-volume-stat">
                              <span>Volume</span>
                              <strong>{exVol.plannedVolumeLb.toLocaleString()} lb</strong>
                            </div>
                          </>
                        )}
                      </div>

                      <p className="progression-hint">Next target: {progression.rationale}</p>
                    </div>
                  );
                })}
              </div>

              <div className="workout-day-actions">
                <button type="button" className="primary-link" onClick={() => saveDay(day)}>
                  Save Day {day.day} log <span aria-hidden="true">↗</span>
                </button>
                {dayStatus[day.dayKey] && (
                  <span role="status" className={dayStatusWarning[day.dayKey] ? "save-warning" : "save-confirmation"}>
                    {dayStatus[day.dayKey]}
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>

        <Link className="text-link" href="/">← Back to dashboard</Link>
      </section>
    </main>
  );
}
