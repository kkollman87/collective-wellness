"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  formatLocalDateDisplay,
  getLocalCalendarDate,
  loadCycleStartDate,
  parseLocalDateKey,
  resolveWeeklySplitSchedule,
  saveCycleStartDate,
} from "../../lib-date";
import {
  ACTIVITY_LOGS_UPDATED_EVENT,
  computeDailyWearableActivityMetrics,
  deduplicateActivities,
  loadLocalActivityLogs,
  saveLocalActivityLogs,
  type LoggedActivity,
} from "../../lib/activities";
import { useAuth } from "../../lib/auth-provider";
import { useTimeFormat } from "../../lib/use-time-format";
import {
  buildConsolidatedAgenda,
  formatAgendaTime,
  formatRelativeAgendaDay,
  loadSyncedCalendarAppointments,
  saveSyncedCalendarAppointments,
  type CalendarAppointment,
} from "../../lib/calendar-agenda";
import { generateWorkoutSplit } from "../../lib/engine";
import {
  buildCuratedCommunityEvents,
  loadLocalEventRsvps,
  type CommunityEvent,
  type RsvpStatus,
} from "../../lib/events";
import {
  calculateAllHabitStreaks,
  deduplicateHabitLogs,
  loadLocalHabitLogs,
  saveLocalHabitLogs,
  type HabitBaselineKey,
  type HabitCheckInRecord,
  type HabitKey,
} from "../../lib/habits";
import {
  DEFAULT_DAILY_HABITS,
  DEFAULT_MEDITATION_ALARM,
  loadOnboardingProfile,
  normalizeOnboardingProfile,
  type HabitBaselineKey as OnboardingHabitKey,
  type OnboardingProfile,
  type OnboardingProfileInput,
} from "../../lib/onboarding-profile";
import { useQuestionnaire } from "../../lib/questionnaire-provider";
import {
  computeRealtimeAnalytics,
  createEmptyWorkoutAnalytics,
  dispatchHabitsUpdated,
  safeLoadWorkoutAnalytics,
  WORKOUT_ANALYTICS_UPDATED_EVENT,
} from "../../lib/realtime-analytics";
import type { UserWorkoutAnalytics } from "../../lib/exercise-guides";
import {
  computeSleepSummary,
  deduplicateSleepLogs,
  loadLocalSleepLogs,
  saveLocalSleepLogs,
  SLEEP_LOGS_UPDATED_EVENT,
  type SleepLogRecord,
} from "../../lib/sleep";
import {
  aggregateDailyBiometricSnapshots,
  deduplicateWearableSnapshots,
  loadLocalWearableSnapshots,
  saveLocalWearableSnapshots,
  WEARABLES_SYNC_UPDATED_EVENT,
  type WearableBiometricSnapshot,
} from "../../lib/wearables";
import { BreathingExerciseModal } from "../habits/breathing-exercise";
import TodaySleepCard from "../sleep/today-sleep-card";
import WearableReminderPrompt from "../wearables/wearable-reminder-prompt";
import FiveWeekTracker from "../workouts/five-week-tracker";
import { HorizontalProgressBar, PillarMiniIcon, ProgressRing } from "./visual-primitives";

const MEDITATION_ALARM_KEY = "collective-wellness:meditation-alarm";

const TRAINING_THEMES = [
  { title: "Upper push & bench strength", focus: "Pressing power, chest, shoulders, and steady movement" },
  { title: "Lower body & dumbbell power", focus: "Squats, hinge mechanics, glutes, and leg stability" },
  { title: "Upper pull & core stability", focus: "Back strength, posture, and trunk control" },
  { title: "Strength & cardio conditioning", focus: "Full-body endurance, Zone 2, and work capacity" },
  { title: "Posterior chain & mobility flow", focus: "Finish the week balanced, strong, and mobile" },
] as const;

const RECOVERY_THEMES = {
  midweek: { title: "Mobility + active recovery", focus: "Restore energy, walk, and open up range of motion" },
  weekend: { title: "Rest + reset", focus: "Recover deeply and prepare for your next training session" },
} as const;

export default function TodayHub() {
  const { user } = useAuth();
  const { openQuestionnaire, latestProfile } = useQuestionnaire();
  const userScope = user?.id ?? user?.email ?? null;
  const timeFormat = useTimeFormat();

  const [today, setToday] = useState(() => getLocalCalendarDate());
  const [cycleDate, setCycleDate] = useState(() => getLocalCalendarDate().dateKey);
  const [hydratedProfile, setHydratedProfile] = useState<OnboardingProfile>(() => normalizeOnboardingProfile(undefined));
  const [savedAlarmOverride, setSavedAlarmOverride] = useState<string>("");
  const [habitLogs, setHabitLogs] = useState<HabitCheckInRecord[]>([]);
  const [activityLogs, setActivityLogs] = useState<LoggedActivity[]>([]);
  const [sleepLogs, setSleepLogs] = useState<SleepLogRecord[]>([]);
  const [wearableSnapshots, setWearableSnapshots] = useState<WearableBiometricSnapshot[]>([]);
  const [workoutAnalytics, setWorkoutAnalytics] = useState<UserWorkoutAnalytics>(() => createEmptyWorkoutAnalytics());
  const [localEvents, setLocalEvents] = useState<CommunityEvent[]>(() =>
    buildCuratedCommunityEvents(getLocalCalendarDate().dateKey),
  );
  const [eventRsvps, setEventRsvps] = useState<Record<string, RsvpStatus>>({});
  const [calendarAppointments, setCalendarAppointments] = useState<CalendarAppointment[]>([]);
  const [ready, setReady] = useState(false);
  const [breathingOpen, setBreathingOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
  const [saveWarning, setSaveWarning] = useState(false);

  const habitLogsRef = useRef<HabitCheckInRecord[]>(habitLogs);
  const pendingHabitsRef = useRef<Set<string>>(new Set());
  const userToggledHabitRef = useRef(false);

  // Dynamically re-render whenever questionnaire, calendar, alarm, habits, or workout analytics update.
  useEffect(() => {
    const handleProfileUpdated = (event: Event) => {
      const detail = (event as CustomEvent<OnboardingProfile>).detail;
      if (detail) {
        const normalized = normalizeOnboardingProfile(detail);
        setHydratedProfile(normalized);
        setSavedAlarmOverride(normalized.habitBaselines.meditationAlarm || "");
      }
    };
    const handleCalendarUpdated = (event: Event) => {
      const detail = (event as CustomEvent<CalendarAppointment[]>).detail;
      if (Array.isArray(detail)) {
        setCalendarAppointments(detail);
      }
    };
    const handleAlarmUpdated = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (typeof detail === "string") {
        setSavedAlarmOverride(detail);
      }
    };
    const handleHabitsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<HabitCheckInRecord[]>).detail;
      if (Array.isArray(detail)) {
        const deduped = deduplicateHabitLogs(detail);
        habitLogsRef.current = deduped;
        setHabitLogs(deduped);
      }
    };
    const handleWorkoutUpdated = (event: Event) => {
      const detail = (event as CustomEvent<UserWorkoutAnalytics>).detail;
      if (detail && typeof detail === "object") {
        setWorkoutAnalytics(detail);
      }
    };
    const handleActivityLogsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<LoggedActivity[]>).detail;
      if (Array.isArray(detail)) {
        setActivityLogs(deduplicateActivities(detail));
      }
    };
    const handleSleepLogsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<SleepLogRecord[]>).detail;
      if (Array.isArray(detail)) {
        setSleepLogs(deduplicateSleepLogs(detail));
      }
    };
    const handleWearablesUpdated = (event: Event) => {
      const detail = (event as CustomEvent<WearableBiometricSnapshot[]>).detail;
      if (Array.isArray(detail)) {
        setWearableSnapshots(deduplicateWearableSnapshots(detail));
      }
    };
    window.addEventListener("collective-wellness:profile-updated", handleProfileUpdated);
    window.addEventListener("collective-wellness:calendar-updated", handleCalendarUpdated);
    window.addEventListener("collective-wellness:alarm-updated", handleAlarmUpdated);
    window.addEventListener("collective-wellness:habits-updated", handleHabitsUpdated);
    window.addEventListener(WORKOUT_ANALYTICS_UPDATED_EVENT, handleWorkoutUpdated);
    window.addEventListener(ACTIVITY_LOGS_UPDATED_EVENT, handleActivityLogsUpdated);
    window.addEventListener(SLEEP_LOGS_UPDATED_EVENT, handleSleepLogsUpdated);
    window.addEventListener(WEARABLES_SYNC_UPDATED_EVENT, handleWearablesUpdated);
    return () => {
      window.removeEventListener("collective-wellness:profile-updated", handleProfileUpdated);
      window.removeEventListener("collective-wellness:calendar-updated", handleCalendarUpdated);
      window.removeEventListener("collective-wellness:alarm-updated", handleAlarmUpdated);
      window.removeEventListener("collective-wellness:habits-updated", handleHabitsUpdated);
      window.removeEventListener(WORKOUT_ANALYTICS_UPDATED_EVENT, handleWorkoutUpdated);
      window.removeEventListener(ACTIVITY_LOGS_UPDATED_EVENT, handleActivityLogsUpdated);
      window.removeEventListener(SLEEP_LOGS_UPDATED_EVENT, handleSleepLogsUpdated);
      window.removeEventListener(WEARABLES_SYNC_UPDATED_EVENT, handleWearablesUpdated);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    userToggledHabitRef.current = false;

    const refreshToday = () => {
      if (active) setToday(getLocalCalendarDate());
    };
    const timer = window.setInterval(refreshToday, 60_000);

    async function hydrate() {
      const currentLocal = getLocalCalendarDate();
      const localStart = loadCycleStartDate(window.localStorage, userScope) ?? currentLocal.dateKey;
      const localProfile = loadOnboardingProfile(window.localStorage, userScope);
      const localHabits = loadLocalHabitLogs(window.localStorage, userScope);
      const localActivities = loadLocalActivityLogs(window.localStorage, userScope);
      const localSleep = loadLocalSleepLogs(window.localStorage, userScope);
      const localWearables = loadLocalWearableSnapshots(window.localStorage, userScope);
      const localWorkoutStats = safeLoadWorkoutAnalytics(window.localStorage, userScope);
      const localRsvps = loadLocalEventRsvps(window.localStorage, userScope);
      const syncedCalendar = loadSyncedCalendarAppointments(window.localStorage, userScope);
      const savedAlarm = window.localStorage.getItem(MEDITATION_ALARM_KEY)?.trim() || "";

      let resolvedStart = localStart;
      let resolvedProfile = localProfile;
      let resolvedHabitLogs = localHabits;
      let resolvedActivityLogs = localActivities;
      let resolvedSleepLogs = localSleep;
      let resolvedWearables = localWearables;
      let resolvedEvents = buildCuratedCommunityEvents(currentLocal.dateKey);
      let resolvedRsvps = localRsvps;
      let resolvedCalendar = syncedCalendar;

      if (user) {
        const [settingsResult, habitsResult, eventsResult, calendarResult, workoutsResult, sleepResult, wearablesResult] = await Promise.allSettled([
          fetch("/api/settings", {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          }).then(async (res) => (res.ok ? (res.json() as Promise<{
            cycleStartDate?: string | null;
            onboardingProfile?: OnboardingProfileInput | null;
          }>) : null)),
          fetch(`/api/habits?timezone=${encodeURIComponent(currentLocal.timeZone)}`, {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          }).then(async (res) => (res.ok ? (res.json() as Promise<{ logs?: HabitCheckInRecord[] }>) : null)),
          fetch(`/api/events?timezone=${encodeURIComponent(currentLocal.timeZone)}`, {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          }).then(async (res) => (res.ok ? (res.json() as Promise<{
            events?: CommunityEvent[];
            rsvps?: Record<string, RsvpStatus>;
          }>) : null)),
          fetch("/api/calendar/events", {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          }).then(async (res) => (res.ok ? (res.json() as Promise<{
            appointments?: CalendarAppointment[];
          }>) : null)),
          fetch(`/api/workouts?localDate=${encodeURIComponent(currentLocal.dateKey)}`, {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          }).then(async (res) => (res.ok ? (res.json() as Promise<{
            activities?: LoggedActivity[];
          }>) : null)),
          fetch(`/api/sleep?timezone=${encodeURIComponent(currentLocal.timeZone)}&localDate=${encodeURIComponent(currentLocal.dateKey)}`, {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          }).then(async (res) => (res.ok ? (res.json() as Promise<{
            logs?: SleepLogRecord[];
          }>) : null)),
          fetch(`/api/wearables/sync?localDate=${encodeURIComponent(currentLocal.dateKey)}`, {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          }).then(async (res) => (res.ok ? (res.json() as Promise<{
            snapshots?: WearableBiometricSnapshot[];
          }>) : null)),
        ]);

        if (settingsResult.status === "fulfilled" && settingsResult.value) {
          const settings = settingsResult.value;
          if (settings.cycleStartDate && parseLocalDateKey(settings.cycleStartDate)) {
            resolvedStart = settings.cycleStartDate;
            saveCycleStartDate(resolvedStart, window.localStorage, userScope);
          }
          if (settings.onboardingProfile) {
            resolvedProfile = normalizeOnboardingProfile(settings.onboardingProfile);
          }
        }

        if (habitsResult.status === "fulfilled" && habitsResult.value?.logs) {
          resolvedHabitLogs = saveLocalHabitLogs(
            deduplicateHabitLogs([...habitsResult.value.logs, ...localHabits]),
            window.localStorage,
            userScope,
          );
        }

        if (eventsResult.status === "fulfilled" && eventsResult.value) {
          if (Array.isArray(eventsResult.value.events) && eventsResult.value.events.length > 0) {
            resolvedEvents = eventsResult.value.events;
          }
          if (eventsResult.value.rsvps) {
            resolvedRsvps = { ...localRsvps, ...eventsResult.value.rsvps };
          }
        }

        if (calendarResult.status === "fulfilled" && Array.isArray(calendarResult.value?.appointments) && calendarResult.value.appointments.length > 0) {
          const mergedMap = new Map<string, CalendarAppointment>();
          for (const item of [...syncedCalendar, ...calendarResult.value.appointments]) {
            mergedMap.set(item.id, item);
          }
          resolvedCalendar = [...mergedMap.values()];
          saveSyncedCalendarAppointments(resolvedCalendar, window.localStorage, userScope);
        }

        if (workoutsResult.status === "fulfilled" && Array.isArray(workoutsResult.value?.activities)) {
          resolvedActivityLogs = saveLocalActivityLogs(
            deduplicateActivities([...workoutsResult.value.activities, ...localActivities]),
            window.localStorage,
            userScope,
          );
        }

        if (sleepResult.status === "fulfilled" && Array.isArray(sleepResult.value?.logs)) {
          resolvedSleepLogs = saveLocalSleepLogs(
            deduplicateSleepLogs([...sleepResult.value.logs, ...localSleep]),
            window.localStorage,
            userScope,
          );
        }

        if (wearablesResult.status === "fulfilled" && Array.isArray(wearablesResult.value?.snapshots)) {
          resolvedWearables = saveLocalWearableSnapshots(
            deduplicateWearableSnapshots([...wearablesResult.value.snapshots, ...localWearables]),
            window.localStorage,
            userScope,
          );
        }
      }

      if (!active || controller.signal.aborted) return;
      setToday(currentLocal);
      setCycleDate(resolvedStart);
      setHydratedProfile(resolvedProfile);
      setSavedAlarmOverride(savedAlarm);
      setActivityLogs(resolvedActivityLogs);
      setSleepLogs(resolvedSleepLogs);
      setWearableSnapshots(resolvedWearables);
      setWorkoutAnalytics(localWorkoutStats);
      if (!userToggledHabitRef.current) {
        habitLogsRef.current = resolvedHabitLogs;
        setHabitLogs(resolvedHabitLogs);
        dispatchHabitsUpdated(resolvedHabitLogs);
      }
      setLocalEvents(resolvedEvents);
      setEventRsvps(resolvedRsvps);
      setCalendarAppointments(resolvedCalendar);
      setReady(true);
    }

    void hydrate();
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [user, userScope]);

  const effectiveProfile = latestProfile ?? hydratedProfile;
  const workoutDays = effectiveProfile.workoutDays;
  const targetZones = effectiveProfile.targetZones;
  const fitnessGoals = effectiveProfile.fitnessGoals;
  const dietPlan = effectiveProfile.dietPlan;
  const fastingWindow = effectiveProfile.fastingWindow;
  const dailyHabits: HabitBaselineKey[] =
    effectiveProfile.habitBaselines.dailyHabits.length > 0
      ? (effectiveProfile.habitBaselines.dailyHabits as OnboardingHabitKey[])
      : DEFAULT_DAILY_HABITS;
  const customHabits = effectiveProfile.customHabits;
  const meditationAlarm = latestProfile
    ? latestProfile.habitBaselines.meditationAlarm || DEFAULT_MEDITATION_ALARM
    : savedAlarmOverride || effectiveProfile.habitBaselines.meditationAlarm || DEFAULT_MEDITATION_ALARM;

  async function updateCycleDate(value: string) {
    if (!parseLocalDateKey(value)) return;
    setCycleDate(value);
    setSaveWarning(false);
    saveCycleStartDate(value, window.localStorage, userScope);

    if (!user) {
      setSaveStatus("Cycle start saved on this device.");
      return;
    }

    setSaveStatus("Saving cycle start...");
    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleStartDate: value }),
      });
      if (!response.ok) {
        setSaveWarning(true);
        setSaveStatus("Saved locally. Cloud profile sync failed — try again.");
        return;
      }
      setSaveStatus("Cycle start saved to your profile.");
    } catch {
      setSaveWarning(true);
      setSaveStatus("Saved locally. Cloud profile sync unavailable.");
    }
  }

  const toggleTodayHabit = useCallback(
    async (habitKey: HabitKey, completed: boolean) => {
      const lockKey = `${habitKey}:${today.dateKey}`;
      if (pendingHabitsRef.current.has(lockKey)) return;

      userToggledHabitRef.current = true;
      pendingHabitsRef.current.add(lockKey);

      const optimistic: HabitCheckInRecord = {
        habitKey,
        localDate: today.dateKey,
        completed,
        updatedAt: new Date().toISOString(),
      };
      const nextLocal = saveLocalHabitLogs([...habitLogsRef.current, optimistic], window.localStorage, userScope);
      habitLogsRef.current = nextLocal;
      setHabitLogs(nextLocal);
      dispatchHabitsUpdated(nextLocal);

      try {
        if (!userScope) return;
        const response = await fetch("/api/habits", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            habitKey,
            localDate: today.dateKey,
            completed,
            timezone: today.timeZone,
          }),
        });
        if (response.ok) {
          const data = await response.json() as { logs?: HabitCheckInRecord[] };
          if (Array.isArray(data.logs)) {
            const synced = saveLocalHabitLogs(data.logs, window.localStorage, userScope);
            habitLogsRef.current = synced;
            setHabitLogs(synced);
            dispatchHabitsUpdated(synced);
          }
        }
      } catch {
        /* local optimistic state already persisted */
      } finally {
        pendingHabitsRef.current.delete(lockKey);
      }
    },
    [today.dateKey, today.timeZone, userScope],
  );

  const schedule = useMemo(
    () => resolveWeeklySplitSchedule(workoutDays, today.mondayFirstDayIndex),
    [workoutDays, today.mondayFirstDayIndex],
  );

  const generatedSplit = useMemo(
    () =>
      generateWorkoutSplit({
        frequency: workoutDays,
        targetMuscles: targetZones,
        experience: "Intermediate",
      }),
    [targetZones, workoutDays],
  );

  const todaySlot = schedule.todaySlot;
  const generatedTodayDay = todaySlot.workoutDayNumber !== null
    ? generatedSplit.days[todaySlot.workoutDayNumber - 1]
    : undefined;
  const todayTheme = todaySlot.workoutDayNumber !== null
    ? TRAINING_THEMES[(todaySlot.workoutDayNumber - 1) % TRAINING_THEMES.length]
    : todaySlot.mondayFirstIndex >= 5
      ? RECOVERY_THEMES.weekend
      : RECOVERY_THEMES.midweek;
  const todayFocusLine =
    todaySlot.workoutDayNumber !== null && targetZones.length > 0 && generatedTodayDay?.focusAreas.length
      ? `Target focus: ${generatedTodayDay.focusAreas.join(", ")}`
      : todayTheme.focus;

  const formattedDate = useMemo(
    () => formatLocalDateDisplay(today.date, undefined, today.timeZone),
    [today.date, today.timeZone],
  );

  const habitStreaks = useMemo(
    () => calculateAllHabitStreaks(habitLogs, today.dateKey, dailyHabits),
    [habitLogs, today.dateKey, dailyHabits],
  );

  const completedHabitsCount = useMemo(
    () => habitStreaks.filter((item) => item.completedToday).length,
    [habitStreaks],
  );
  const habitsPercent = habitStreaks.length > 0 ? Math.round((completedHabitsCount / habitStreaks.length) * 100) : 0;

  const liveStats = useMemo(
    () =>
      computeRealtimeAnalytics({
        workoutAnalytics,
        habitLogs,
        todayDateKey: today.dateKey,
        weeklyWorkoutGoal: workoutDays,
        trackedHabits: dailyHabits,
      }),
    [dailyHabits, habitLogs, today.dateKey, workoutAnalytics, workoutDays],
  );

  const syncedBiometrics = useMemo(
    () => aggregateDailyBiometricSnapshots(wearableSnapshots, today.dateKey),
    [today.dateKey, wearableSnapshots],
  );

  const wearableMetrics = useMemo(() => {
    const base = computeDailyWearableActivityMetrics({
      activities: activityLogs,
      workoutAnalytics,
      todayDateKey: today.dateKey,
      connectedWearables: effectiveProfile.hardware,
    });
    const steps = Math.max(base.steps, syncedBiometrics.steps);
    const activeMinutes = Math.max(base.activeMinutes, syncedBiometrics.activeMinutes);
    const activeCalories = Math.max(base.activeCalories, syncedBiometrics.activeCalories);
    const primaryWearable = syncedBiometrics.primaryProviderName ?? base.primaryWearable;
    return {
      ...base,
      steps,
      stepsPercent: Math.min(100, Math.round((steps / base.stepsGoal) * 100)),
      activeMinutes,
      activeMinutesPercent: Math.min(100, Math.round((activeMinutes / base.activeMinutesGoal) * 100)),
      activeCalories,
      activeCaloriesPercent: Math.min(100, Math.round((activeCalories / base.activeCaloriesGoal) * 100)),
      primaryWearable,
    };
  }, [activityLogs, effectiveProfile.hardware, syncedBiometrics, today.dateKey, workoutAnalytics]);

  const sleepSummary = useMemo(
    () => computeSleepSummary(sleepLogs, today.dateKey),
    [sleepLogs, today.dateKey],
  );

  const consolidatedAgenda = useMemo(
    () =>
      buildConsolidatedAgenda({
        todayDateKey: today.dateKey,
        localEvents,
        rsvps: eventRsvps,
        calendarAppointments,
        meditationAlarm,
        workoutTitle: todayTheme.title,
        isRestDay: todaySlot.isRest,
        maxItems: 4,
      }),
    [calendarAppointments, eventRsvps, localEvents, meditationAlarm, today.dateKey, todaySlot.isRest, todayTheme.title],
  );

  const dietSummaryLabel = dietPlan.style === "Intermittent Fasting" && fastingWindow !== "Standard"
    ? `${fastingWindow} Fasting · ${dietPlan.activeDaysPerWeek}d/wk`
    : `${dietPlan.style} · ${dietPlan.activeDaysPerWeek}d/wk`;

  return (
    <section
      className="today-workout-hub today-hub-compact sh-hub-shell"
      aria-label="Today Hub"
      data-testid="today-workout-hub"
    >
      <header className="today-hub-head">
        <div className="today-hub-title-block">
          <p className="eyebrow">TODAY HUB · {today.timeZone}</p>
          <h1 data-testid="today-hub-date">{formattedDate}</h1>
        </div>

        <div className="today-hub-badges">
          <Link
            href="/mindfulness"
            className="meditation-alarm-badge sh-pill-action"
            data-testid="today-meditation-alarm-badge"
            aria-label={`Meditation alarm set for ${formatAgendaTime(meditationAlarm, timeFormat)}. Open mindfulness settings.`}
          >
            <span className="sh-mini-icon-box tone-teal" aria-hidden="true">
              <PillarMiniIcon name="alarm" size={16} />
            </span>
            <span>
              <strong>Meditation · {formatAgendaTime(meditationAlarm, timeFormat)}</strong>
              <small>10 min daily alarm</small>
            </span>
          </Link>
          <button
            type="button"
            className="secondary-button today-hub-breathe-btn sh-pill-action"
            data-testid="today-breathing-trigger"
            aria-label="Start guided breathing exercise (4-7-8 or box breathing)"
            onClick={() => setBreathingOpen(true)}
          >
            <PillarMiniIcon name="mind" size={14} />
            <span>Breathe</span>
          </button>
          <button
            type="button"
            className="secondary-button today-hub-quiz-btn sh-pill-action"
            data-testid="today-hub-questionnaire-button"
            onClick={openQuestionnaire}
          >
            <PillarMiniIcon name="quiz" size={14} />
            <span>Customize plan</span>
          </button>
          <Link className="primary-link today-hub-cta" href="/fitness">
            Start workout <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </header>

      <div className="today-metrics-sleep-row">
        <section
          className="today-wearable-strip sh-card"
          aria-label="Daily wearable activity metrics"
          data-testid="today-activity-metrics"
        >
          <div className="today-wearable-source">
            <span className="sh-mini-icon-box tone-teal" aria-hidden="true">
              <PillarMiniIcon name="fitness" size={15} />
            </span>
            <div className="today-wearable-source-text">
              <span className="eyebrow">ACTIVITY METRICS</span>
              <span className="sh-status-badge tone-teal" data-testid="today-wearable-badge">
                {wearableMetrics.primaryWearable}
              </span>
            </div>
          </div>

          <div className="today-wearable-metrics-row">
            <div className="today-wearable-metric" data-testid="today-metric-steps">
              <div className="today-wearable-metric-head">
                <span className="today-wearable-label">Steps</span>
                <strong className="today-wearable-value">
                  {wearableMetrics.steps.toLocaleString()}
                  <small> / {(wearableMetrics.stepsGoal / 1000).toFixed(0)}k</small>
                </strong>
              </div>
              <HorizontalProgressBar
                percent={wearableMetrics.stepsPercent}
                tone="green"
                ariaLabel="Daily steps goal progress"
                compact
              />
            </div>

            <div className="today-wearable-metric" data-testid="today-metric-active-minutes">
              <div className="today-wearable-metric-head">
                <span className="today-wearable-label">Active min</span>
                <strong className="today-wearable-value">
                  {wearableMetrics.activeMinutes}
                  <small> / {wearableMetrics.activeMinutesGoal}m</small>
                </strong>
              </div>
              <HorizontalProgressBar
                percent={wearableMetrics.activeMinutesPercent}
                tone="teal"
                ariaLabel="Daily active minutes goal progress"
                compact
              />
            </div>

            <div className="today-wearable-metric" data-testid="today-metric-active-calories">
              <div className="today-wearable-metric-head">
                <span className="today-wearable-label">Active kcal</span>
                <strong className="today-wearable-value">
                  {wearableMetrics.activeCalories.toLocaleString()}
                  <small> / {wearableMetrics.activeCaloriesGoal}</small>
                </strong>
              </div>
              <HorizontalProgressBar
                percent={wearableMetrics.activeCaloriesPercent}
                tone="terracotta"
                ariaLabel="Daily active calories goal progress"
                compact
              />
            </div>
          </div>

          <Link className="today-tile-link today-wearable-cta" href="/fitness#activity-hub">
            Log +
          </Link>
        </section>

        <TodaySleepCard
          latestLog={sleepSummary.latestLog}
          averageScore={sleepSummary.averageScore}
        />
      </div>

      <div className="today-hub-grid sh-summary-grid" data-testid="today-hub-grid">
        {/* Summary Card 1: Today's Movement & Weekly Split */}
        <section
          className="today-hub-tile sh-card today-workout-tile"
          aria-label="Today's workout"
          data-testid="today-workout-card"
        >
          <div className="sh-card-top">
            <div className="sh-card-title-group">
              <span className="sh-mini-icon-box tone-green" aria-hidden="true">
                <PillarMiniIcon name="fitness" size={17} />
              </span>
              <div>
                <span className="eyebrow">TODAY’S WORKOUT · {workoutDays}D SPLIT</span>
                <div className="sh-status-row">
                  <span className={todaySlot.isRest ? "sh-status-badge tone-honey" : "sh-status-badge tone-green"}>
                    {todaySlot.isRest ? "Recovery day" : `Day ${todaySlot.workoutDayNumber} active`}
                  </span>
                  <Link className="today-tile-link" href="/fitness">Open →</Link>
                </div>
              </div>
            </div>
            <ProgressRing
              percent={liveStats.weeklyWorkoutConsistencyPercent}
              size={42}
              strokeWidth={4.5}
              color="var(--green)"
              centerLabel={`${liveStats.sessionsCompletedThisWeek}/${workoutDays}`}
              ariaLabel="Weekly workout split progress"
              testId="today-workout-ring"
            />
          </div>

          <div className="today-split-card sh-inner-panel" data-testid="today-split-card">
            <span className="module-tag">
              {todaySlot.weekdayName.toUpperCase()} ·{" "}
              {todaySlot.workoutDayNumber !== null ? `DAY ${todaySlot.workoutDayNumber} · TODAY’S SPLIT` : "TODAY’S RECOVERY"}
            </span>
            <h2>{todayTheme.title}</h2>
            <p>{todayFocusLine}</p>
            <small className="today-fitness-goal-line" data-testid="today-fitness-modality-badge">
              {fitnessGoals.routinePreset} · {fitnessGoals.primaryModality}
            </small>
          </div>

          <HorizontalProgressBar
            percent={liveStats.weeklyWorkoutConsistencyPercent}
            tone="green"
            ariaLabel="Weekly workout sessions bar"
            testId="today-workout-hbar"
            compact
          />

          <div className="workout-week" aria-label="Weekly workout split" data-testid="today-weekly-strip">
            {schedule.slots.map((slot) => {
              const isToday = slot.mondayFirstIndex === schedule.todayIndex;
              return (
                <div
                  key={slot.weekdayName}
                  className={isToday ? "workout-day current" : "workout-day"}
                  aria-current={isToday ? "date" : undefined}
                  data-testid={`today-week-day-${slot.weekdayName.toLowerCase()}`}
                  data-today={isToday ? "true" : "false"}
                >
                  <span>{slot.shortName}</span>
                  <small>{slot.workoutDayNumber !== null ? `DAY ${slot.workoutDayNumber}` : "REST"}</small>
                </div>
              );
            })}
          </div>
        </section>

        {/* Summary Card 2: Today's Habits Check-off List */}
        <section
          className="today-hub-tile sh-card today-habits-tile"
          aria-label="Today's habits check-off list"
          data-testid="today-habits-card"
        >
          <div className="sh-card-top">
            <div className="sh-card-title-group">
              <span className="sh-mini-icon-box tone-sage" aria-hidden="true">
                <PillarMiniIcon name="habits" size={17} />
              </span>
              <div>
                <span className="eyebrow">TODAY’S HABITS</span>
                <div className="sh-status-row">
                  <span className="today-progress-pill" data-testid="today-habits-progress" aria-live="polite">
                    {completedHabitsCount}/{habitStreaks.length} done
                  </span>
                </div>
              </div>
            </div>
            <ProgressRing
              percent={habitsPercent}
              size={42}
              strokeWidth={4.5}
              color="var(--teal)"
              ariaLabel="Today's habits completion ring"
              testId="today-habits-ring"
            />
          </div>

          <HorizontalProgressBar
            percent={habitsPercent}
            tone="teal"
            ariaLabel="Today's habits completion bar"
            testId="today-habits-hbar"
            compact
          />

          <ul className="today-habit-checklist" data-testid="today-habit-checklist">
            {habitStreaks.map((habit) => (
              <li key={habit.habitKey} className={habit.completedToday ? "today-habit-row done" : "today-habit-row"}>
                <label className="today-habit-check">
                  <input
                    type="checkbox"
                    checked={habit.completedToday}
                    aria-label={`Check off ${habit.label}`}
                    onChange={(event) => void toggleTodayHabit(habit.habitKey, event.target.checked)}
                  />
                  <span className="today-habit-name">{habit.label}</span>
                </label>
                <span className="today-habit-streak" data-testid={`today-habit-streak-${habit.habitKey}`}>
                  {habit.currentStreak}d
                </span>
              </li>
            ))}
            {customHabits.slice(0, 2).map((custom) => (
              <li key={custom.key} className="today-habit-row" data-testid={`today-custom-habit-${custom.key}`}>
                <Link href="/habits" className="today-habit-name">
                  {custom.label}
                </Link>
                <span className="today-habit-streak">Custom</span>
              </li>
            ))}
          </ul>

          <div className="today-tile-foot today-habits-foot">
            <span className="today-diet-pill" data-testid="today-diet-badge" title={`Active days: ${dietPlan.activeDays.join(", ")}`}>
              {dietSummaryLabel}
            </span>
            <Link className="today-tile-link" href="/habits">
              Manage streaks →
            </Link>
          </div>
        </section>

        {/* Summary Card 3: Consolidated Local Events & Synced Calendar */}
        <section
          className="today-hub-tile sh-card today-agenda-tile"
          aria-label="Local events and synced calendar appointments"
          data-testid="today-agenda-card"
        >
          <div className="sh-card-top">
            <div className="sh-card-title-group">
              <span className="sh-mini-icon-box tone-honey" aria-hidden="true">
                <PillarMiniIcon name="calendar" size={17} />
              </span>
              <div>
                <span className="eyebrow">EVENTS &amp; CALENDAR</span>
                <div className="sh-status-row">
                  <span className="sh-status-badge tone-honey">
                    {consolidatedAgenda.length} scheduled
                  </span>
                  <Link className="today-tile-link" href="/community">All →</Link>
                </div>
              </div>
            </div>
          </div>

          <ul className="today-agenda-list" data-testid="today-agenda-list">
            {consolidatedAgenda.map((item) => (
              <li
                key={item.id}
                className="today-agenda-item"
                data-source={item.source}
                data-testid={`agenda-item-${item.source}`}
              >
                <div className="agenda-item-top">
                  <Link href={item.href} className="agenda-item-title">
                    {item.title}
                  </Link>
                  <span className={item.source === "calendar" ? "agenda-source-pill calendar" : "agenda-source-pill event"}>
                    {item.source === "calendar" ? "Calendar" : item.rsvpStatus === "going" ? "Going" : "Local event"}
                  </span>
                </div>
                <small className="agenda-item-meta">
                  {formatRelativeAgendaDay(item.localDate, today.dateKey)} · {formatAgendaTime(item.startTime, timeFormat)} · {item.detail}
                </small>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <FiveWeekTracker
        cycleStartDate={cycleDate}
        todayDateKey={today.dateKey}
        ready={ready}
        statusMessage={saveStatus}
        statusWarning={saveWarning}
        onChangeStartDate={(nextDate) => void updateCycleDate(nextDate)}
      />

      <BreathingExerciseModal
        open={breathingOpen}
        onClose={() => setBreathingOpen(false)}
      />

      <WearableReminderPrompt />
    </section>
  );
}
