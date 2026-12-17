"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ActivityLogger from "./activity-logger";
import BodyCompositionCard from "./body-composition-card";
import ExerciseFormDiagram from "./exercise-form-diagram";
import FiveWeekTracker from "./five-week-tracker";
import LiveTelemetryPanel from "./live-telemetry-panel";
import RealtimeAnalyticsPanel from "../analytics/realtime-analytics-panel";
import type { LoggedActivity } from "../../lib/activities";
import {
  applyBodyCompTailoringToProgram,
  loadLocalBodyCompLogs,
  tailorTargetZonesForBodyComp,
  type BodyCompositionRecord,
} from "../../lib/body-composition";
import {
  computeFiveWeekCycleProgress,
  formatLocalDateDisplay,
  getLocalCalendarDate,
  loadCycleStartDate,
  parseLocalDateKey,
  resolveWeeklySplitSchedule,
  saveCycleStartDate,
} from "../../lib-date";
import { useAuth } from "../../lib/auth-provider";
import {
  calculateWeeklyWorkoutProgress,
  getExerciseFormGuide,
  isDayCompleted,
  loadUserWorkoutAnalytics,
  recordCompletedWorkoutSession,
  type UserWorkoutAnalytics,
} from "../../lib/exercise-guides";
import {
  DEFAULT_FITNESS_GOALS,
  FITNESS_EQUIPMENT_OPTIONS,
  FITNESS_MODALITIES,
  loadOnboardingProfile,
  normalizeFitnessGoals,
  normalizeOnboardingProfile,
  saveOnboardingProfile,
  TARGET_ZONES,
  WORKOUT_ROUTINE_PRESETS,
  type FitnessEquipment,
  type FitnessGoalConfig,
  type FitnessModality,
  type OnboardingProfile,
  type OnboardingProfileInput,
  type WorkoutRoutinePreset,
} from "../../lib/onboarding-profile";
import { useQuestionnaire } from "../../lib/questionnaire-provider";
import { getOfflineSyncEngine } from "../../lib/sync";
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
  type LoggedSet,
  type WorkoutDayPlan,
  type WorkoutExercise,
} from "../../lib/workouts";
import { dispatchWorkoutAnalyticsUpdated } from "../../lib/realtime-analytics";

const EXPERIENCES: readonly ExperienceLevel[] = ["Beginner", "Intermediate", "Advanced"];
const CARDIO_ZONES: readonly CardioZone[] = ["Zone 2", "Tempo", "HIIT"];
const SPLIT_FREQUENCIES = [2, 3, 4, 5] as const;

function loadModeHint(exercise: WorkoutExercise): string {
  if (exercise.loadMode === "per_dumbbell") return "per dumbbell (×2)";
  if (exercise.loadMode === "single_dumbbell") return "single dumbbell";
  if (exercise.loadMode === "total_load") return "total bench load";
  if (exercise.loadMode === "cardio") return exercise.cardioZone ?? "Zone 2";
  return "bodyweight";
}

function resolveExerciseSets(exercise: WorkoutExercise): LoggedSet[] {
  const targetCount = exercise.category === "cardio" ? 1 : Math.max(1, Math.min(12, Math.round(exercise.sets || 1)));
  if (Array.isArray(exercise.loggedSets) && exercise.loggedSets.length === targetCount) {
    return exercise.loggedSets;
  }
  const existing = Array.isArray(exercise.loggedSets) ? exercise.loggedSets : [];
  return Array.from({ length: targetCount }, (_, idx) => {
    const prior = existing[idx];
    return {
      reps: prior ? prior.reps : exercise.reps,
      weightLb: prior ? prior.weightLb : exercise.weightLb,
      completed: prior ? prior.completed : Boolean(exercise.completed),
    };
  });
}

export default function WorkoutPlanner() {
  const { user, ready } = useAuth();
  const { openQuestionnaire } = useQuestionnaire();
  const userScope = user?.id ?? user?.email ?? null;
  const [today, setToday] = useState(() => getLocalCalendarDate());
  const [cycleStartDate, setCycleStartDate] = useState<string>(() => getLocalCalendarDate().dateKey);
  const [cycleReady, setCycleReady] = useState(false);
  const [cycleStatus, setCycleStatus] = useState("");
  const [cycleStatusWarning, setCycleStatusWarning] = useState(false);
  const [frequency, setFrequency] = useState<number>(3);
  const [week, setWeek] = useState<number>(() => {
    const now = getLocalCalendarDate();
    return computeFiveWeekCycleProgress(now.dateKey, now.dateKey).currentWeek;
  });
  const [experience, setExperience] = useState<ExperienceLevel>("Intermediate");
  const [targetMuscles, setTargetMuscles] = useState<string[]>(["Chest", "Back", "Thighs", "Core"]);
  const [customTargetZones, setCustomTargetZones] = useState<string[]>([]);
  const [customEquipment, setCustomEquipment] = useState<string[]>([]);
  const [newCustomZone, setNewCustomZone] = useState<string>("");
  const [newCustomEquip, setNewCustomEquip] = useState<string>("");
  const [fitnessGoals, setFitnessGoals] = useState<FitnessGoalConfig>(() => ({ ...DEFAULT_FITNESS_GOALS }));
  const [syncNotice, setSyncNotice] = useState<string>("");
  const [syncWarning, setSyncWarning] = useState<boolean>(false);
  const [connectedWearables, setConnectedWearables] = useState<string[]>([]);
  const [serverActivities, setServerActivities] = useState<LoggedActivity[]>([]);
  const [bodyComp, setBodyComp] = useState<BodyCompositionRecord | null>(null);
  const [serverBodyCompHistory, setServerBodyCompHistory] = useState<BodyCompositionRecord[]>([]);
  const [days, setDays] = useState<WorkoutDayPlan[]>(() => {
    const now = getLocalCalendarDate();
    const initialWeek = computeFiveWeekCycleProgress(now.dateKey, now.dateKey).currentWeek;
    return buildWorkoutProgram({
      frequency: 3,
      targetMuscles: ["Chest", "Back", "Thighs", "Core"],
      experience: "Intermediate",
      week: initialWeek,
    }).days;
  });
  const [dayStatus, setDayStatus] = useState<Record<string, string>>({});
  const [dayStatusWarning, setDayStatusWarning] = useState<Record<string, boolean>>({});
  const [analytics, setAnalytics] = useState<UserWorkoutAnalytics>(() => ({
    totalSessionsCompleted: 0,
    totalVolumeLb: 0,
    totalSetsCompleted: 0,
    totalRepsCompleted: 0,
    totalCardioMinutes: 0,
    lastCompletedDate: null,
    sessions: [],
  }));
  const [showAllDiagrams, setShowAllDiagrams] = useState(false);
  const [openDiagrams, setOpenDiagrams] = useState<Record<string, boolean>>({});
  const savingDaysRef = useRef<Set<string>>(new Set());
  const userEditedRef = useRef(false);
  const daysRef = useRef<WorkoutDayPlan[]>(days);

  useEffect(() => {
    daysRef.current = days;
  }, [days]);

  const rebuildProgram = useCallback(
    (
      nextFreq: number,
      nextWeek: number,
      nextExp: ExperienceLevel,
      nextMuscles: string[],
      nextBodyComp: BodyCompositionRecord | null = null,
      nextFitnessGoals: FitnessGoalConfig = DEFAULT_FITNESS_GOALS,
    ) => {
      const baseZones = nextMuscles.length > 0 ? nextMuscles : ["Chest", "Back", "Thighs", "Core"];
      const tailoredZones = tailorTargetZonesForBodyComp(baseZones, nextBodyComp);
      const built = buildWorkoutProgram({
        frequency: nextFreq,
        targetMuscles: tailoredZones,
        experience: nextExp,
        week: nextWeek,
        primaryModality: nextFitnessGoals.primaryModality,
        equipment: nextFitnessGoals.equipment,
        routinePreset: nextFitnessGoals.routinePreset,
      });
      const tailoredDays = applyBodyCompTailoringToProgram(built.days, nextBodyComp);
      daysRef.current = tailoredDays;
      setDays(tailoredDays);
    },
    [],
  );

  // Keep local calendar weekday synchronized across midnight rollovers.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setToday(getLocalCalendarDate());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Dynamically update split when user saves the always-available questionnaire.
  useEffect(() => {
    const handleProfileUpdated = (event: Event) => {
      const detail = (event as CustomEvent<OnboardingProfile>).detail;
      if (!detail) return;
      const normalized = normalizeOnboardingProfile(detail);
      const nextFreq = [2, 3, 4, 5].includes(normalized.workoutDays) ? normalized.workoutDays : frequency;
      const nextZones = normalized.targetZones.length > 0 ? normalized.targetZones : targetMuscles;
      const nextGoals = normalized.fitnessGoals;
      setFrequency(nextFreq);
      setTargetMuscles(nextZones);
      setCustomTargetZones(normalized.customTargetZones);
      setCustomEquipment(normalized.customEquipment);
      setFitnessGoals(nextGoals);
      setConnectedWearables(normalized.hardware);
      rebuildProgram(nextFreq, week, experience, nextZones, bodyComp, nextGoals);
    };
    window.addEventListener("collective-wellness:profile-updated", handleProfileUpdated);
    return () => window.removeEventListener("collective-wellness:profile-updated", handleProfileUpdated);
  }, [bodyComp, experience, frequency, rebuildProgram, targetMuscles, week]);

  useEffect(() => {
    if (!ready || userEditedRef.current) return;
    const controller = new AbortController();

    async function hydrate() {
      const currentToday = getLocalCalendarDate();
      const localProfile = loadOnboardingProfile(localStorage, userScope);
      const localAnalytics = loadUserWorkoutAnalytics(localStorage, userScope);
      const localBodyCompHistory = loadLocalBodyCompLogs(localStorage, userScope);
      const localBodyComp = localBodyCompHistory[0] ?? null;
      let resolvedFreq = [2, 3, 4, 5].includes(localProfile.workoutDays) ? localProfile.workoutDays : 3;
      let resolvedZones = localProfile.targetZones.length > 0 ? localProfile.targetZones : ["Chest", "Back", "Thighs", "Core"];
      let resolvedCustomZones = localProfile.customTargetZones;
      let resolvedCustomEquipment = localProfile.customEquipment;
      let resolvedGoals = localProfile.fitnessGoals;
      let resolvedWearables = localProfile.hardware;
      let resolvedCycleStart = loadCycleStartDate(localStorage, userScope) ?? currentToday.dateKey;

      if (userScope) {
        try {
          const settingsRes = await fetch("/api/settings", {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (settingsRes.ok) {
            const settings = await settingsRes.json() as {
              cycleStartDate?: string | null;
              onboardingProfile?: OnboardingProfileInput | null;
            };
            if (settings.cycleStartDate && parseLocalDateKey(settings.cycleStartDate)) {
              resolvedCycleStart = settings.cycleStartDate;
              saveCycleStartDate(resolvedCycleStart, localStorage, userScope);
            }
            if (settings.onboardingProfile) {
              const normalized = normalizeOnboardingProfile(settings.onboardingProfile);
              resolvedFreq = [2, 3, 4, 5].includes(normalized.workoutDays) ? normalized.workoutDays : resolvedFreq;
              if (normalized.targetZones.length > 0) resolvedZones = normalized.targetZones;
              resolvedCustomZones = normalized.customTargetZones;
              resolvedCustomEquipment = normalized.customEquipment;
              resolvedGoals = normalized.fitnessGoals;
              if (normalized.hardware.length > 0) resolvedWearables = normalized.hardware;
            }
          }
        } catch {
          /* fall back to local profile & cycle start date */
        }
      }

      const resolvedWeek = computeFiveWeekCycleProgress(resolvedCycleStart, currentToday.dateKey).currentWeek;

      if (userScope) {
        try {
          const response = await fetch(`/api/workouts?frequency=${resolvedFreq}&week=${resolvedWeek}&experience=Intermediate&localDate=${encodeURIComponent(currentToday.dateKey)}`, {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (response.ok) {
            const data = await response.json() as {
              frequency?: number;
              week?: number;
              experience?: ExperienceLevel;
              fitnessGoals?: FitnessGoalConfig;
              targetZones?: string[];
              days?: WorkoutDayPlan[];
              activities?: LoggedActivity[];
              bodyComposition?: BodyCompositionRecord | null;
              bodyCompositionHistory?: BodyCompositionRecord[];
            };
            if (!controller.signal.aborted && !userEditedRef.current && data.days?.length) {
              setToday(currentToday);
              setCycleStartDate(resolvedCycleStart);
              setCycleReady(true);
              setAnalytics(localAnalytics);
              setConnectedWearables(resolvedWearables);
              if (Array.isArray(data.activities)) setServerActivities(data.activities);
              if (data.bodyComposition) setBodyComp(data.bodyComposition);
              else if (localBodyComp) setBodyComp(localBodyComp);
              if (Array.isArray(data.bodyCompositionHistory)) setServerBodyCompHistory(data.bodyCompositionHistory);
              if (typeof data.frequency === "number") setFrequency(data.frequency);
              setWeek(typeof data.week === "number" ? data.week : resolvedWeek);
              if (data.experience) setExperience(data.experience);
              const hydratedGoals = data.fitnessGoals ? normalizeFitnessGoals(data.fitnessGoals) : resolvedGoals;
              const hydratedZones = Array.isArray(data.targetZones) && data.targetZones.length > 0 ? data.targetZones : resolvedZones;
              setFitnessGoals(hydratedGoals);
              setTargetMuscles(hydratedZones);
              setCustomTargetZones(resolvedCustomZones);
              setCustomEquipment(resolvedCustomEquipment);
              setDays(data.days);
              return;
            }
          }
        } catch {
          /* fall back to local profile */
        }
      }

      if (controller.signal.aborted || userEditedRef.current) return;
      setToday(currentToday);
      setCycleStartDate(resolvedCycleStart);
      setCycleReady(true);
      setAnalytics(localAnalytics);
      setConnectedWearables(resolvedWearables);
      setBodyComp(localBodyComp);
      setFrequency(resolvedFreq);
      setWeek(resolvedWeek);
      setFitnessGoals(resolvedGoals);
      setTargetMuscles(resolvedZones);
      setCustomTargetZones(resolvedCustomZones);
      setCustomEquipment(resolvedCustomEquipment);
      rebuildProgram(resolvedFreq, resolvedWeek, "Intermediate", resolvedZones, localBodyComp, resolvedGoals);
    }

    void hydrate();
    return () => {
      controller.abort();
    };
  }, [ready, rebuildProgram, userScope]);

  const programVolume = useMemo(() => calculateProgramVolume(days), [days]);
  const weeklyProgress = useMemo(() => calculateWeeklyWorkoutProgress(days), [days]);

  const weeklySchedule = useMemo(
    () => resolveWeeklySplitSchedule(frequency, today.mondayFirstDayIndex),
    [frequency, today.mondayFirstDayIndex],
  );

  const weekdayByDayNumber = useMemo(() => {
    const map = new Map<number, string>();
    for (const slot of weeklySchedule.slots) {
      if (slot.workoutDayNumber !== null) {
        map.set(slot.workoutDayNumber, slot.weekdayName);
      }
    }
    return map;
  }, [weeklySchedule.slots]);

  const todayFormattedDate = useMemo(
    () => formatLocalDateDisplay(today.date, undefined, today.timeZone),
    [today.date, today.timeZone],
  );

  const activeDayPlan = useMemo(
    () => days.find((item) => item.dayKey === weeklySchedule.activeWorkoutDayKey) ?? days[0],
    [days, weeklySchedule.activeWorkoutDayKey],
  );

  const syncFitnessPreferencesTwoWay = useCallback(
    async (next: {
      workoutDays: number;
      targetZones: string[];
      customTargetZones?: string[];
      customEquipment?: string[];
      fitnessGoals: FitnessGoalConfig;
      weekVal?: number;
      expVal?: ExperienceLevel;
    }) => {
      userEditedRef.current = true;
      const w = next.weekVal ?? week;
      const exp = next.expVal ?? experience;
      const nextCustomZones = next.customTargetZones ?? customTargetZones;
      const nextCustomEquip = next.customEquipment ?? customEquipment;
      setFrequency(next.workoutDays);
      setTargetMuscles(next.targetZones);
      setCustomTargetZones(nextCustomZones);
      setCustomEquipment(nextCustomEquip);
      setFitnessGoals(next.fitnessGoals);
      setDayStatus({});
      setDayStatusWarning({});
      setSyncWarning(false);
      rebuildProgram(next.workoutDays, w, exp, next.targetZones, bodyComp, next.fitnessGoals);

      const currentProfile = loadOnboardingProfile(window.localStorage, userScope);
      const updatedProfile = saveOnboardingProfile(
        {
          ...currentProfile,
          workoutDays: next.workoutDays,
          targetZones: next.targetZones,
          customTargetZones: nextCustomZones,
          customEquipment: nextCustomEquip,
          fitnessGoals: next.fitnessGoals,
        },
        window.localStorage,
        userScope,
      );
      window.dispatchEvent(
        new CustomEvent<OnboardingProfile>("collective-wellness:profile-updated", { detail: updatedProfile }),
      );

      if (!userScope) {
        setSyncNotice("Updated routine & synced with Today Hub and Questionnaire on this device.");
        return;
      }

      setSyncNotice("Syncing routine with Today Hub & Questionnaire...");
      try {
        const response = await fetch("/api/workouts", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "fitness_preferences",
            workoutDays: next.workoutDays,
            targetZones: next.targetZones,
            customTargetZones: nextCustomZones,
            customEquipment: nextCustomEquip,
            fitnessGoals: next.fitnessGoals,
            week: w,
            experience: exp,
          }),
        });
        if (!response.ok) {
          setSyncWarning(true);
          setSyncNotice("Routine updated locally. Cloud sync failed — try again.");
          return;
        }
        const data = await response.json() as { onboardingProfile?: OnboardingProfile };
        if (data.onboardingProfile) {
          const synced = saveOnboardingProfile(data.onboardingProfile, window.localStorage, userScope);
          window.dispatchEvent(
            new CustomEvent<OnboardingProfile>("collective-wellness:profile-updated", { detail: synced }),
          );
        }
        setSyncNotice("Synced with Today Hub, Questionnaire & Neon Postgres ✓");
      } catch {
        setSyncWarning(true);
        setSyncNotice("Routine updated locally. Cloud sync unavailable.");
      }
    },
    [bodyComp, customEquipment, customTargetZones, experience, rebuildProgram, userScope, week],
  );

  function handleConfigChange(nextFreq: number, nextWeek: number, nextExp: ExperienceLevel) {
    userEditedRef.current = true;
    setFrequency(nextFreq);
    setWeek(nextWeek);
    setExperience(nextExp);
    setDayStatus({});
    setDayStatusWarning({});
    rebuildProgram(nextFreq, nextWeek, nextExp, targetMuscles, bodyComp, fitnessGoals);
    if (nextFreq !== frequency) {
      const currentProfile = loadOnboardingProfile(window.localStorage, userScope);
      const updatedProfile = saveOnboardingProfile(
        {
          ...currentProfile,
          workoutDays: nextFreq,
          targetZones: targetMuscles,
          fitnessGoals,
        },
        window.localStorage,
        userScope,
      );
      window.dispatchEvent(
        new CustomEvent<OnboardingProfile>("collective-wellness:profile-updated", { detail: updatedProfile }),
      );
      if (userScope) {
        void fetch("/api/settings", {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ onboardingProfile: updatedProfile }),
        }).catch(() => undefined);
      }
    }
  }

  async function handleCycleStartDateChange(nextDateKey: string) {
    if (!parseLocalDateKey(nextDateKey)) return;
    userEditedRef.current = true;
    setCycleStartDate(nextDateKey);
    setCycleStatusWarning(false);
    saveCycleStartDate(nextDateKey, localStorage, userScope);

    const nextProgress = computeFiveWeekCycleProgress(nextDateKey, today.dateKey);
    setWeek(nextProgress.currentWeek);
    setDayStatus({});
    setDayStatusWarning({});
    rebuildProgram(frequency, nextProgress.currentWeek, experience, targetMuscles, bodyComp, fitnessGoals);

    if (!userScope) {
      setCycleStatus("Cycle start saved on this device.");
      return;
    }

    setCycleStatus("Saving cycle start...");
    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleStartDate: nextDateKey }),
      });
      if (!response.ok) {
        setCycleStatusWarning(true);
        setCycleStatus("Saved locally. Cloud profile sync failed — try again.");
        return;
      }
      setCycleStatus("Cycle start saved to your profile.");
    } catch {
      setCycleStatusWarning(true);
      setCycleStatus("Saved locally. Cloud profile sync unavailable.");
    }
  }

  const saveDay = useCallback(
    async (day: WorkoutDayPlan, options?: { autoCompleted?: boolean }) => {
      if (savingDaysRef.current.has(day.dayKey)) return;
      savingDaysRef.current.add(day.dayKey);
      setDayStatusWarning((current) => ({ ...current, [day.dayKey]: false }));
      setDayStatus((current) => ({
        ...current,
        [day.dayKey]: options?.autoCompleted ? "Saving completed session..." : "Saving...",
      }));

      const localDate = getLocalCalendarDate().dateKey;
      const storageKey = `collective-wellness:workout:${userScope ?? "guest"}:${day.dayKey}`;
      try {
        localStorage.setItem(storageKey, JSON.stringify({ localDate, week, experience, exercises: day.exercises, volume: day.volume }));
      } catch {
        /* ignore local storage quota failures */
      }

      const dayIsDone = isDayCompleted(day);
      if (dayIsDone || day.volume.completedSets > 0 || day.volume.completedCardioMinutes > 0) {
        const nextAnalytics = recordCompletedWorkoutSession(day, localDate, week, localStorage, userScope);
        setAnalytics(nextAnalytics);
        dispatchWorkoutAnalyticsUpdated(nextAnalytics);
      }

      try {
        if (!userScope) {
          setDayStatus((current) => ({
            ...current,
            [day.dayKey]: options?.autoCompleted
              ? "Session completed & saved to analytics."
              : "Workout log saved on this device.",
          }));
          return;
        }

        const workoutPayload = {
          dayKey: day.dayKey,
          localDate,
          week,
          experience,
          exercises: day.exercises,
          completed: dayIsDone,
        };

        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          await getOfflineSyncEngine().enqueueWorkoutLog(workoutPayload);
          setDayStatusWarning((current) => ({ ...current, [day.dayKey]: false }));
          setDayStatus((current) => ({
            ...current,
            [day.dayKey]: "Offline — queued in SQLite sync store. Will sync automatically when reconnected.",
          }));
          return;
        }

        const response = await fetch("/api/workouts", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(workoutPayload),
        });
        if (!response.ok) {
          if (response.status >= 500) {
            await getOfflineSyncEngine().enqueueWorkoutLog(workoutPayload);
            setDayStatusWarning((current) => ({ ...current, [day.dayKey]: true }));
            setDayStatus((current) => ({
              ...current,
              [day.dayKey]: "Saved to SQLite offline queue — will retry automatically.",
            }));
            return;
          }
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
        setDayStatus((current) => ({
          ...current,
          [day.dayKey]: options?.autoCompleted ? "Session completed & saved to analytics." : "Workout log synced.",
        }));
      } catch {
        await getOfflineSyncEngine().enqueueWorkoutLog({
          dayKey: day.dayKey,
          localDate,
          week,
          experience,
          exercises: day.exercises,
          completed: dayIsDone,
        });
        setDayStatusWarning((current) => ({ ...current, [day.dayKey]: true }));
        setDayStatus((current) => ({
          ...current,
          [day.dayKey]: "Saved locally & queued in SQLite sync store.",
        }));
      } finally {
        savingDaysRef.current.delete(day.dayKey);
      }
    },
    [experience, userScope, week],
  );

  function updateExercise(dayKey: string, exerciseIndex: number, updater: (current: WorkoutExercise) => WorkoutExercise) {
    userEditedRef.current = true;
    let newlyCompletedDay: WorkoutDayPlan | null = null;

    const nextDays = daysRef.current.map((day) => {
      if (day.dayKey !== dayKey) return day;
      const wasCompleted = isDayCompleted(day);
      const nextExercises = day.exercises.map((exercise, index) => (index === exerciseIndex ? updater(exercise) : exercise));
      const updatedDay: WorkoutDayPlan = {
        ...day,
        exercises: nextExercises,
        volume: calculateDayVolume(nextExercises),
      };
      if (!wasCompleted && isDayCompleted(updatedDay)) {
        newlyCompletedDay = updatedDay;
      }
      return updatedDay;
    });

    daysRef.current = nextDays;
    setDays(nextDays);

    if (newlyCompletedDay) {
      void saveDay(newlyCompletedDay, { autoCompleted: true });
    } else {
      setDayStatus((current) => ({ ...current, [dayKey]: "" }));
      setDayStatusWarning((current) => ({ ...current, [dayKey]: false }));
    }
  }

  function toggleExerciseSet(dayKey: string, exerciseIndex: number, setIndex: number, checked: boolean) {
    updateExercise(dayKey, exerciseIndex, (current) => {
      const sets = resolveExerciseSets(current).map((set, idx) =>
        idx === setIndex
          ? { reps: current.reps, weightLb: current.weightLb, completed: checked }
          : set,
      );
      return {
        ...current,
        loggedSets: sets,
        completed: sets.every((set) => set.completed),
      };
    });
  }

  function toggleExerciseComplete(dayKey: string, exerciseIndex: number, checked: boolean) {
    updateExercise(dayKey, exerciseIndex, (current) => {
      const sets = resolveExerciseSets(current).map((set) => ({
        ...set,
        reps: current.reps,
        weightLb: current.weightLb,
        completed: checked,
      }));
      return {
        ...current,
        completed: checked,
        loggedSets: sets,
      };
    });
  }

  function toggleDiagramVisibility(key: string) {
    setOpenDiagrams((current) => {
      const currentlyVisible = current[key] ?? showAllDiagrams;
      return { ...current, [key]: !currentlyVisible };
    });
  }

  function toggleAllDiagrams() {
    const next = !showAllDiagrams;
    setShowAllDiagrams(next);
    setOpenDiagrams({});
  }

  return (
    <main className="page-shell subpage-shell">
      <section className="subpage-panel workout-planner-panel">
        <p className="eyebrow">ACTIVITY &amp; WORKOUTS HUB</p>
        <h1>Move with intention.</h1>
        <p className="hero-copy">
          Log everyday movement across 12 activity categories, track sets and reps in real time, watch YouTube form demos, and sync wearable steps, active minutes, and calories to your Today Hub.
        </p>

        <section className="today-focus-banner" aria-label="Today's scheduled workout" data-testid="workout-today-banner">
          <div>
            <span className="module-tag">
              {today.weekdayName.toUpperCase()} · {todayFormattedDate} ({today.timeZone})
            </span>
            <h2>
              {weeklySchedule.todaySlot.workoutDayNumber !== null && activeDayPlan
                ? `Today’s split: Day ${activeDayPlan.day} — ${activeDayPlan.title}`
                : activeDayPlan
                  ? `Recovery day · Next up: Day ${activeDayPlan.day} (${weekdayByDayNumber.get(activeDayPlan.day) ?? "Scheduled"})`
                  : "Active recovery day"}
            </h2>
          </div>
          {activeDayPlan && (
            <a className="secondary-button" href={`#workout-card-${activeDayPlan.dayKey}`}>
              Jump to Day {activeDayPlan.day} ↓
            </a>
          )}
        </section>

        {/* Weekly Workout Progress & Remaining Workout Types */}
        <section
          className="weekly-progress-panel"
          aria-label="Weekly workout progress"
          data-testid="weekly-workout-progress"
        >
          <div className="weekly-progress-head">
            <div>
              <span className="eyebrow">WEEKLY WORKOUT PROGRESS</span>
              <h2 data-testid="weekly-completed-count">
                {weeklyProgress.completedWorkouts} of {weeklyProgress.totalWorkouts} workouts completed
              </h2>
            </div>
            <span className="today-progress-pill" data-testid="weekly-remaining-count" aria-live="polite">
              {weeklyProgress.remainingWorkouts === 0
                ? "Week complete ✓"
                : `${weeklyProgress.remainingWorkouts} ${weeklyProgress.remainingWorkouts === 1 ? "workout" : "workouts"} remaining`}
            </span>
          </div>

          <div
            className="weekly-progress-track"
            role="progressbar"
            aria-label="Weekly workout completion"
            aria-valuemin={0}
            aria-valuemax={weeklyProgress.totalWorkouts}
            aria-valuenow={weeklyProgress.completedWorkouts}
          >
            <div className="weekly-progress-fill" style={{ width: `${weeklyProgress.percentComplete}%` }} />
          </div>

          <div className="remaining-types-block" data-testid="weekly-remaining-types">
            {weeklyProgress.remainingTypes.length > 0 ? (
              <>
                <span className="remaining-types-label">Left to complete this week:</span>
                <div className="remaining-type-pills">
                  {weeklyProgress.remainingTypes.map((item) => (
                    <a key={item.dayKey} className="remaining-type-pill" href={`#workout-card-${item.dayKey}`}>
                      Day {item.day} · {item.title}
                    </a>
                  ))}
                </div>
              </>
            ) : (
              <p className="save-confirmation">All scheduled workouts for Week {week} are complete!</p>
            )}
          </div>

          <div className="analytics-strip" data-testid="workout-analytics-summary" aria-live="polite">
            <span data-testid="analytics-sessions-count">
              <strong>{analytics.totalSessionsCompleted}</strong>{" "}
              {analytics.totalSessionsCompleted === 1 ? "session" : "sessions"} logged
            </span>
            <span data-testid="analytics-total-volume">
              <strong>{analytics.totalVolumeLb.toLocaleString()} lb</strong> total lifted
            </span>
            <span data-testid="analytics-sets-reps">
              <strong>{analytics.totalSetsCompleted}</strong> sets · <strong>{analytics.totalRepsCompleted}</strong> reps
            </span>
          </div>
        </section>

        <FiveWeekTracker
          cycleStartDate={cycleStartDate}
          todayDateKey={today.dateKey}
          ready={cycleReady}
          selectedWeek={week}
          statusMessage={cycleStatus}
          statusWarning={cycleStatusWarning}
          onChangeStartDate={(nextDate) => void handleCycleStartDateChange(nextDate)}
          onSelectWeek={(nextWeek) => handleConfigChange(frequency, nextWeek, experience)}
        />

        <ActivityLogger
          userScope={userScope}
          todayDateKey={today.dateKey}
          connectedWearables={connectedWearables}
          initialServerActivities={serverActivities}
          workoutAnalytics={analytics}
        />

        <LiveTelemetryPanel activityType={fitnessGoals.primaryModality} />

        <BodyCompositionCard
          userScope={userScope}
          todayDateKey={today.dateKey}
          frequency={frequency}
          week={week}
          experience={experience}
          initialServerRecord={bodyComp}
          initialServerHistory={serverBodyCompHistory}
          onBodyCompositionApplied={(record) => {
            userEditedRef.current = true;
            setBodyComp(record);
            rebuildProgram(frequency, week, experience, targetMuscles, record, fitnessGoals);
          }}
        />

        {/* Two-Way Fitness Goals & Routine Customizer */}
        <section
          className="fitness-routine-sync-card sh-card"
          aria-label="Customize fitness goals and routine with two-way sync"
          data-testid="fitness-routine-sync-panel"
        >
          <div className="fitness-sync-head">
            <div>
              <p className="eyebrow">CUSTOMIZE ROUTINE · TWO-WAY SYNC</p>
              <h2>Switch modality, routine, muscle focus &amp; equipment</h2>
              <p className="group-hint">
                Any adjustment here syncs live to your Today Hub, Neon Postgres profile, and editable onboarding questionnaire.
              </p>
            </div>
            <button
              type="button"
              className="secondary-button"
              data-testid="fitness-open-questionnaire-btn"
              onClick={openQuestionnaire}
            >
              Edit full quiz ↗
            </button>
          </div>

          <div className="fitness-sync-selects">
            <label className="fasting-picker">
              Primary modality
              <select
                aria-label="Primary fitness modality"
                data-testid="fitness-modality-select"
                value={fitnessGoals.primaryModality}
                onChange={(event) => {
                  const nextGoals: FitnessGoalConfig = {
                    ...fitnessGoals,
                    primaryModality: event.target.value as FitnessModality,
                  };
                  void syncFitnessPreferencesTwoWay({
                    workoutDays: frequency,
                    targetZones: targetMuscles,
                    fitnessGoals: nextGoals,
                  });
                }}
              >
                {FITNESS_MODALITIES.map((mod) => (
                  <option key={mod} value={mod}>{mod}</option>
                ))}
              </select>
            </label>

            <label className="fasting-picker">
              Routine style
              <select
                aria-label="Workout routine style"
                data-testid="fitness-routine-select"
                value={fitnessGoals.routinePreset}
                onChange={(event) => {
                  const nextGoals: FitnessGoalConfig = {
                    ...fitnessGoals,
                    routinePreset: event.target.value as WorkoutRoutinePreset,
                  };
                  void syncFitnessPreferencesTwoWay({
                    workoutDays: frequency,
                    targetZones: targetMuscles,
                    fitnessGoals: nextGoals,
                  });
                }}
              >
                {WORKOUT_ROUTINE_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>{preset}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="fitness-sync-chip-group">
            <span className="fitness-sync-chip-label">Target muscle groups ({targetMuscles.length} active):</span>
            <div className="fitness-sync-chips" role="group" aria-label="In-app target muscle groups">
              {TARGET_ZONES.map((zone) => {
                const active = targetMuscles.includes(zone);
                const slug = zone.toLowerCase().replace(/[^a-z0-9]+/g, "-");
                return (
                  <button
                    key={zone}
                    type="button"
                    aria-pressed={active}
                    className={active ? "fitness-sync-chip selected" : "fitness-sync-chip"}
                    data-testid={`fitness-zone-chip-${slug}`}
                    onClick={() => {
                      const nextZones = active
                        ? targetMuscles.filter((z) => z !== zone)
                        : [...targetMuscles, zone];
                      const safeZones = nextZones.length > 0 ? nextZones : ["Full-body mobility"];
                      void syncFitnessPreferencesTwoWay({
                        workoutDays: frequency,
                        targetZones: safeZones,
                        fitnessGoals,
                      });
                    }}
                  >
                    {zone}
                  </button>
                );
              })}
              {customTargetZones.map((zone) => (
                <span key={zone} className="fitness-sync-chip selected custom-sync-chip" data-testid="fitness-custom-zone-chip">
                  <span>{zone}</span>
                  <button
                    type="button"
                    className="chip-remove-btn"
                    aria-label={`Remove custom target zone ${zone}`}
                    onClick={() =>
                      void syncFitnessPreferencesTwoWay({
                        workoutDays: frequency,
                        targetZones: targetMuscles,
                        customTargetZones: customTargetZones.filter((z) => z !== zone),
                        fitnessGoals,
                      })
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="custom-option-row compact">
              <input
                type="text"
                placeholder="Add custom focus area..."
                aria-label="Add custom focus area in Workouts"
                data-testid="fitness-add-custom-zone-input"
                value={newCustomZone}
                onChange={(e) => setNewCustomZone(e.target.value)}
              />
              <button
                type="button"
                className="secondary-button"
                data-testid="fitness-add-custom-zone-btn"
                onClick={() => {
                  const clean = newCustomZone.trim().replace(/\s+/g, " ").slice(0, 48);
                  if (!clean) return;
                  if (!customTargetZones.some((item) => item.toLowerCase() === clean.toLowerCase())) {
                    void syncFitnessPreferencesTwoWay({
                      workoutDays: frequency,
                      targetZones: targetMuscles,
                      customTargetZones: [...customTargetZones, clean].slice(0, 12),
                      fitnessGoals,
                    });
                  }
                  setNewCustomZone("");
                }}
              >
                Add +
              </button>
            </div>
          </div>

          <div className="fitness-sync-chip-group">
            <span className="fitness-sync-chip-label">Available equipment:</span>
            <div className="fitness-sync-chips" role="group" aria-label="In-app fitness equipment">
              {FITNESS_EQUIPMENT_OPTIONS.map((item: FitnessEquipment) => {
                const active = fitnessGoals.equipment.includes(item);
                const slug = item.toLowerCase().replace(/[^a-z0-9]+/g, "-");
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={active}
                    className={active ? "fitness-sync-chip selected" : "fitness-sync-chip"}
                    data-testid={`fitness-equipment-chip-${slug}`}
                    onClick={() => {
                      const nextEquip = active
                        ? fitnessGoals.equipment.filter((entry) => entry !== item)
                        : [...fitnessGoals.equipment, item];
                      const safeEquip: FitnessEquipment[] =
                        nextEquip.length > 0 ? nextEquip : ["Bodyweight Only"];
                      void syncFitnessPreferencesTwoWay({
                        workoutDays: frequency,
                        targetZones: targetMuscles,
                        fitnessGoals: { ...fitnessGoals, equipment: safeEquip },
                      });
                    }}
                  >
                    {item}
                  </button>
                );
              })}
              {customEquipment.map((item) => (
                <span key={item} className="fitness-sync-chip selected custom-sync-chip" data-testid="fitness-custom-equipment-chip">
                  <span>{item}</span>
                  <button
                    type="button"
                    className="chip-remove-btn"
                    aria-label={`Remove custom equipment ${item}`}
                    onClick={() =>
                      void syncFitnessPreferencesTwoWay({
                        workoutDays: frequency,
                        targetZones: targetMuscles,
                        customEquipment: customEquipment.filter((entry) => entry !== item),
                        fitnessGoals,
                      })
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="custom-option-row compact">
              <input
                type="text"
                placeholder="Add custom equipment..."
                aria-label="Add custom equipment in Workouts"
                data-testid="fitness-add-custom-equipment-input"
                value={newCustomEquip}
                onChange={(e) => setNewCustomEquip(e.target.value)}
              />
              <button
                type="button"
                className="secondary-button"
                data-testid="fitness-add-custom-equipment-btn"
                onClick={() => {
                  const clean = newCustomEquip.trim().replace(/\s+/g, " ").slice(0, 48);
                  if (!clean) return;
                  if (!customEquipment.some((item) => item.toLowerCase() === clean.toLowerCase())) {
                    void syncFitnessPreferencesTwoWay({
                      workoutDays: frequency,
                      targetZones: targetMuscles,
                      customEquipment: [...customEquipment, clean].slice(0, 12),
                      fitnessGoals,
                    });
                  }
                  setNewCustomEquip("");
                }}
              >
                Add +
              </button>
            </div>
          </div>

          {syncNotice && (
            <p
              className={syncWarning ? "save-warning" : "save-confirmation"}
              role="status"
              aria-live="polite"
              data-testid="fitness-sync-status"
            >
              {syncNotice}
            </p>
          )}
        </section>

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

          <button
            type="button"
            className="secondary-button"
            data-testid="toggle-all-diagrams-button"
            aria-pressed={showAllDiagrams}
            onClick={toggleAllDiagrams}
          >
            {showAllDiagrams ? "Hide all form diagrams" : "Show all form diagrams"}
          </button>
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
            <span className="module-tag">DUMBBELL &amp; BENCH</span>
            <strong>{programVolume.byCategory.dumbbell.toLocaleString()} lb DB</strong>
            <small>{programVolume.byCategory.bench.toLocaleString()} lb Bench</small>
          </div>
          <div className="volume-card">
            <span className="module-tag">CARDIO LOAD</span>
            <strong data-testid="weekly-cardio-minutes">{programVolume.plannedCardioMinutes} min</strong>
            <small>Load score: {programVolume.cardioLoadScore} · Completed: {programVolume.completedCardioMinutes} min</small>
          </div>
        </section>

        <RealtimeAnalyticsPanel
          liveWorkoutDays={days}
          liveAnalytics={analytics}
          todayDateKey={today.dateKey}
          weeklyWorkoutGoal={frequency}
          compact
        />

        <div className="workout-day-list">
          {days.map((day) => {
            const scheduledWeekday = weekdayByDayNumber.get(day.day);
            const isTodaySplit = weeklySchedule.todaySlot.dayKey === day.dayKey;
            const dayDone = isDayCompleted(day);

            return (
              <article
                key={day.dayKey}
                id={`workout-card-${day.dayKey}`}
                className={[
                  "workout-day-card",
                  isTodaySplit ? "is-today" : "",
                  dayDone ? "is-completed" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                data-testid={`workout-${day.dayKey}`}
                data-today-split={isTodaySplit ? "true" : "false"}
                data-completed={dayDone ? "true" : "false"}
                aria-current={isTodaySplit ? "date" : undefined}
                aria-labelledby={`workout-title-${day.dayKey}`}
              >
                <header className="workout-day-header">
                  <div>
                    <div className="workout-day-tags">
                      <span className="module-tag">
                        {scheduledWeekday ? `${scheduledWeekday.toUpperCase()} · ` : ""}DAY {day.day} · WEEK {day.week}
                      </span>
                      {isTodaySplit && (
                        <span className="today-split-badge" data-testid="workout-today-badge">
                          TODAY’S SPLIT
                        </span>
                      )}
                      {dayDone && (
                        <span className="completed-split-badge" data-testid={`workout-completed-badge-${day.dayKey}`}>
                          COMPLETED ✓
                        </span>
                      )}
                    </div>
                    <h2 id={`workout-title-${day.dayKey}`}>{day.title}</h2>
                    <p className="group-hint">Focus: {day.focusAreas.join(", ")}</p>
                  </div>
                  <div className="day-volume-badge">
                    <span>{day.volume.plannedStrengthVolumeLb.toLocaleString()} lb</span>
                    <small>
                      {day.volume.completedSets}/{day.volume.plannedSets} sets · {day.volume.plannedCardioMinutes} min cardio
                    </small>
                  </div>
                </header>

                <div className="exercise-list">
                  {day.exercises.map((exercise, index) => {
                    const substitutes = getSubstitutesForExercise(exercise.id);
                    const exVol = calculateExerciseVolume(exercise);
                    const progression = recommendNextProgression(exercise, Math.min(5, week + 1));
                    const sets = resolveExerciseSets(exercise);
                    const guide = getExerciseFormGuide(exercise);
                    const diagramKey = `${day.dayKey}:${exercise.id}:${index}`;
                    const diagramVisible = openDiagrams[diagramKey] ?? showAllDiagrams;

                    return (
                      <div key={`${day.dayKey}-${exercise.id}-${index}`} className="exercise-row">
                        <div className="exercise-head">
                          <label className="exercise-check">
                            <input
                              type="checkbox"
                              checked={exercise.completed}
                              aria-label={`Complete ${exercise.name}`}
                              onChange={(event) => toggleExerciseComplete(day.dayKey, index, event.target.checked)}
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

                        {/* YouTube How-To Video Link + Toggleable Form Diagram */}
                        <div className="exercise-guide-bar">
                          <a
                            className="exercise-youtube-link"
                            data-testid={`exercise-youtube-link-${exercise.id}`}
                            href={guide.youtubeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Watch how to do ${exercise.name} on YouTube (opens in a new tab)`}
                          >
                            ▶ How-to video on YouTube ↗
                          </a>
                          <button
                            type="button"
                            className={diagramVisible ? "rsvp-button active" : "rsvp-button"}
                            data-testid={`toggle-diagram-${day.dayKey}-${exercise.id}`}
                            aria-expanded={diagramVisible}
                            onClick={() => toggleDiagramVisibility(diagramKey)}
                          >
                            {diagramVisible ? "Hide form diagram" : "Show form diagram"}
                          </button>
                        </div>

                        {diagramVisible && <ExerciseFormDiagram exerciseName={exercise.name} guide={guide} />}

                        {/* Set & Rep Tracking Checkboxes */}
                        <div
                          className="set-tracker-row"
                          role="group"
                          aria-label={`Set and rep tracking for ${exercise.name}`}
                          data-testid={`set-tracker-${day.dayKey}-${exercise.id}`}
                        >
                          <span className="set-tracker-label">
                            {exercise.category === "cardio" ? "Session check:" : "Track sets & reps:"}
                          </span>
                          <div className="set-tracker-boxes">
                            {sets.map((set, setIdx) => (
                              <label
                                key={setIdx}
                                className={set.completed ? "set-check-pill checked" : "set-check-pill"}
                              >
                                <input
                                  type="checkbox"
                                  checked={set.completed}
                                  aria-label={
                                    exercise.category === "cardio"
                                      ? `${exercise.name} ${exercise.durationMinutes} min session`
                                      : `${exercise.name} Set ${setIdx + 1} (${exercise.reps} reps)`
                                  }
                                  onChange={(event) => toggleExerciseSet(day.dayKey, index, setIdx, event.target.checked)}
                                />
                                <span>
                                  {exercise.category === "cardio"
                                    ? `${exercise.durationMinutes}m · ${exercise.cardioZone ?? "Zone 2"}`
                                    : `Set ${setIdx + 1} · ${exercise.reps}r`}
                                </span>
                              </label>
                            ))}
                          </div>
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
                                  onChange={(event) => {
                                    const nextSets = Math.max(1, Math.min(12, Math.round(Number(event.target.value) || 1)));
                                    updateExercise(day.dayKey, index, (current) => {
                                      const resized = resolveExerciseSets({ ...current, sets: nextSets });
                                      return {
                                        ...current,
                                        sets: nextSets,
                                        loggedSets: resized,
                                        completed: resized.every((s) => s.completed),
                                      };
                                    });
                                  }}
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
                                  onChange={(event) => {
                                    const nextReps = Math.max(1, Math.round(Number(event.target.value) || 1));
                                    updateExercise(day.dayKey, index, (current) => ({
                                      ...current,
                                      reps: nextReps,
                                      loggedSets: resolveExerciseSets(current).map((s) => ({ ...s, reps: nextReps })),
                                    }));
                                  }}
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
                                  onChange={(event) => {
                                    const nextWeight = Math.max(0, Number(event.target.value) || 0);
                                    updateExercise(day.dayKey, index, (current) => ({
                                      ...current,
                                      weightLb: nextWeight,
                                      loggedSets: resolveExerciseSets(current).map((s) => ({ ...s, weightLb: nextWeight })),
                                    }));
                                  }}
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
                  <button type="button" className="primary-link" onClick={() => void saveDay(day)}>
                    Save Day {day.day} log <span aria-hidden="true">↗</span>
                  </button>
                  {dayStatus[day.dayKey] && (
                    <span role="status" className={dayStatusWarning[day.dayKey] ? "save-warning" : "save-confirmation"}>
                      {dayStatus[day.dayKey]}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        <Link className="text-link" href="/">← Back to dashboard</Link>
      </section>
    </main>
  );
}
