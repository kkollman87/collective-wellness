"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { getLocalCalendarDate } from "../../lib-date";
import { useAuth } from "../../lib/auth-provider";
import { formatAgendaTime } from "../../lib/calendar-agenda";
import type { UserWorkoutAnalytics } from "../../lib/exercise-guides";
import {
  deduplicateHabitLogs,
  loadLocalHabitLogs,
  type HabitCheckInRecord,
} from "../../lib/habits";
import { loadMealPlanConfig, formatClockTime12h } from "../../lib/meals";
import {
  DEFAULT_MEDITATION_ALARM,
  loadOnboardingProfile,
  normalizeOnboardingProfile,
  type OnboardingProfile,
} from "../../lib/onboarding-profile";
import { useQuestionnaire } from "../../lib/questionnaire-provider";
import {
  computeRealtimeAnalytics,
  createEmptyWorkoutAnalytics,
  HABITS_UPDATED_EVENT,
  safeLoadWorkoutAnalytics,
  WORKOUT_ANALYTICS_UPDATED_EVENT,
} from "../../lib/realtime-analytics";
import {
  computeSleepSummary,
  deduplicateSleepLogs,
  formatSleepDuration,
  loadLocalSleepLogs,
  SLEEP_LOGS_UPDATED_EVENT,
  type SleepLogRecord,
} from "../../lib/sleep";
import { HorizontalProgressBar, PillarMiniIcon, ProgressRing, type PillarIconName } from "./visual-primitives";

const MEDITATION_ALARM_KEY = "collective-wellness:meditation-alarm";

type QuickAccessAction = {
  id: string;
  label: string;
  href?: string;
  icon: PillarIconName;
  tone: "green" | "teal" | "sage" | "honey" | "terracotta" | "plum";
};

const QUICK_ACCESS_ITEMS: readonly QuickAccessAction[] = [
  { id: "fitness", label: "Fitness", href: "/fitness", icon: "fitness", tone: "green" },
  { id: "sleep", label: "Sleep", href: "/sleep", icon: "sleep", tone: "plum" },
  { id: "mind", label: "Mind", href: "/mindfulness", icon: "mind", tone: "teal" },
  { id: "habits", label: "Habits", href: "/habits", icon: "habits", tone: "sage" },
  { id: "nutrition", label: "Nutrition", href: "/nutrition", icon: "nutrition", tone: "honey" },
  { id: "community", label: "Community", href: "/community", icon: "community", tone: "plum" },
  { id: "care", label: "Care", href: "/care", icon: "care", tone: "terracotta" },
  { id: "quiz", label: "Plan Quiz", icon: "quiz", tone: "green" },
];

export default function DashboardCards() {
  const { user, ready } = useAuth();
  const { openQuestionnaire, latestProfile } = useQuestionnaire();
  const userScope = user?.id ?? user?.email ?? null;

  const [profile, setProfile] = useState<OnboardingProfile>(() => normalizeOnboardingProfile(undefined));
  const [habitLogs, setHabitLogs] = useState<HabitCheckInRecord[]>([]);
  const [sleepLogs, setSleepLogs] = useState<SleepLogRecord[]>([]);
  const [workoutAnalytics, setWorkoutAnalytics] = useState<UserWorkoutAnalytics>(() => createEmptyWorkoutAnalytics());
  const [alarmTime, setAlarmTime] = useState<string>(DEFAULT_MEDITATION_ALARM);
  const [eatingRange, setEatingRange] = useState<string>("12:00 PM – 8:00 PM");

  useEffect(() => {
    if (!ready) return;
    let active = true;

    const refresh = () => {
      if (!active) return;
      const loadedProfile = loadOnboardingProfile(window.localStorage, userScope);
      setProfile(loadedProfile);
      setHabitLogs(loadLocalHabitLogs(window.localStorage, userScope));
      setSleepLogs(loadLocalSleepLogs(window.localStorage, userScope));
      setWorkoutAnalytics(safeLoadWorkoutAnalytics(window.localStorage, userScope));
      const storedAlarm = window.localStorage.getItem(MEDITATION_ALARM_KEY)?.trim();
      setAlarmTime(storedAlarm || loadedProfile.habitBaselines.meditationAlarm || DEFAULT_MEDITATION_ALARM);
      const mealCfg = loadMealPlanConfig(window.localStorage, userScope);
      if (mealCfg) {
        setEatingRange(`${formatClockTime12h(mealCfg.eatingStartTime)} – ${formatClockTime12h(mealCfg.eatingEndTime)}`);
      }
    };

    void Promise.resolve().then(refresh);

    const onHabits = (event: Event) => {
      const detail = (event as CustomEvent<HabitCheckInRecord[]>).detail;
      if (Array.isArray(detail)) setHabitLogs(deduplicateHabitLogs(detail));
    };
    const onWorkouts = (event: Event) => {
      const detail = (event as CustomEvent<UserWorkoutAnalytics>).detail;
      if (detail && typeof detail === "object") setWorkoutAnalytics(detail);
    };
    const onAlarm = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (typeof detail === "string") setAlarmTime(detail || DEFAULT_MEDITATION_ALARM);
    };
    const onProfile = (event: Event) => {
      const detail = (event as CustomEvent<OnboardingProfile>).detail;
      if (detail) setProfile(normalizeOnboardingProfile(detail));
    };
    const onSleep = (event: Event) => {
      const detail = (event as CustomEvent<SleepLogRecord[]>).detail;
      if (Array.isArray(detail)) setSleepLogs(deduplicateSleepLogs(detail));
    };

    window.addEventListener(HABITS_UPDATED_EVENT, onHabits);
    window.addEventListener(WORKOUT_ANALYTICS_UPDATED_EVENT, onWorkouts);
    window.addEventListener("collective-wellness:alarm-updated", onAlarm);
    window.addEventListener("collective-wellness:profile-updated", onProfile);
    window.addEventListener(SLEEP_LOGS_UPDATED_EVENT, onSleep);
    return () => {
      active = false;
      window.removeEventListener(HABITS_UPDATED_EVENT, onHabits);
      window.removeEventListener(WORKOUT_ANALYTICS_UPDATED_EVENT, onWorkouts);
      window.removeEventListener("collective-wellness:alarm-updated", onAlarm);
      window.removeEventListener("collective-wellness:profile-updated", onProfile);
      window.removeEventListener(SLEEP_LOGS_UPDATED_EVENT, onSleep);
    };
  }, [ready, userScope]);

  const effectiveProfile = latestProfile ?? profile;
  const todayKey = useMemo(() => getLocalCalendarDate().dateKey, []);
  const liveStats = useMemo(
    () =>
      computeRealtimeAnalytics({
        workoutAnalytics,
        habitLogs,
        todayDateKey: todayKey,
        weeklyWorkoutGoal: effectiveProfile.workoutDays || 3,
        trackedHabits:
          effectiveProfile.habitBaselines.dailyHabits.length > 0
            ? effectiveProfile.habitBaselines.dailyHabits
            : undefined,
      }),
    [effectiveProfile, habitLogs, todayKey, workoutAnalytics],
  );

  const sleepSummary = useMemo(() => computeSleepSummary(sleepLogs, todayKey), [sleepLogs, todayKey]);

  const cards = useMemo(
    () => [
      {
        id: "fitness",
        title: "Fitness",
        tag: "MOVE",
        href: "/fitness",
        icon: "fitness" as PillarIconName,
        tone: "green" as const,
        badge: `${effectiveProfile.workoutDays}d split · ${liveStats.sessionsCompletedThisWeek}/${effectiveProfile.workoutDays} done`,
        description: "Dynamic splits, 12 activities, form guides & live tonnage.",
        visual: "ring" as const,
        percent: liveStats.weeklyWorkoutConsistencyPercent,
        ringColor: "var(--green)",
        ringLabel: `${liveStats.sessionsCompletedThisWeek}/${effectiveProfile.workoutDays}`,
      },
      {
        id: "sleep",
        title: "Sleep",
        tag: "REST",
        href: "/sleep",
        icon: "sleep" as PillarIconName,
        tone: "plum" as const,
        badge: sleepSummary.latestLog
          ? `Score ${sleepSummary.latestLog.sleepScore} · ${formatSleepDuration(sleepSummary.latestLog.durationMinutes)}`
          : "Bedtime, CPAP & wind-down",
        description: "Sleep score, bedtime/wake windows, CPAP tracking & evening routine.",
        visual: "ring" as const,
        percent: sleepSummary.latestLog?.sleepScore ?? 0,
        ringColor: "var(--plum)",
        ringLabel: sleepSummary.latestLog ? `${sleepSummary.latestLog.sleepScore}` : "--",
      },
      {
        id: "habits",
        title: "Habits",
        tag: "GROW",
        href: "/habits",
        icon: "habits" as PillarIconName,
        tone: "teal" as const,
        badge: `${liveStats.habitsCompletedToday}/${liveStats.totalTrackedHabits} today · ${liveStats.longestActiveStreak}d streak`,
        description: "Monday–Sunday check-off grid, monthly count & live streaks.",
        visual: "ring" as const,
        percent: liveStats.todayHabitPercent,
        ringColor: "var(--teal)",
        ringLabel: `${liveStats.todayHabitPercent}%`,
      },
      {
        id: "nutrition",
        title: "Nutrition",
        tag: "NOURISH",
        href: "/nutrition",
        icon: "nutrition" as PillarIconName,
        tone: "honey" as const,
        badge: `${effectiveProfile.dietPlan.style} · ${eatingRange}`,
        description: "Clear local time blocks, meal/water logs & smart grocery list.",
        visual: "bar" as const,
        percent: Math.min(100, Math.round((effectiveProfile.dietPlan.activeDaysPerWeek / 7) * 100)),
        barTone: "honey" as const,
        barMeta: `${effectiveProfile.dietPlan.activeDaysPerWeek} active diet days / week`,
      },
      {
        id: "mind",
        title: "Mind",
        tag: "RESET",
        href: "/mindfulness",
        icon: "mind" as PillarIconName,
        tone: "teal" as const,
        badge: `Daily alarm · ${formatAgendaTime(alarmTime)}`,
        description: "3 daily 10-min meditations, local alarms & calendar sync.",
        visual: "bar" as const,
        percent: alarmTime ? 100 : 35,
        barTone: "teal" as const,
        barMeta: alarmTime ? "Browser + Android alarm ready" : "Set a daily pause alarm",
      },
      {
        id: "community",
        title: "Community",
        tag: "CONNECT",
        href: "/community",
        icon: "community" as PillarIconName,
        tone: "plum" as const,
        badge: "Local gatherings & RSVPs",
        description: "Nearby wellness meetups, neighborhood filters & calendars.",
        visual: "bar" as const,
        percent: 70,
        barTone: "plum" as const,
        barMeta: effectiveProfile.location ? `Area: ${effectiveProfile.location}` : "Discover local wellness events",
      },
      {
        id: "care",
        title: "Care",
        tag: "SUPPORT",
        href: "/care",
        icon: "care" as PillarIconName,
        tone: "terracotta" as const,
        badge: "24/7 confidential support",
        description: "SAMHSA, AA, NA recovery cards & FindHelp.org / 211.org locator.",
        visual: "bar" as const,
        percent: 100,
        barTone: "terracotta" as const,
        barMeta: "National & 50-state social services",
      },
    ],
    [alarmTime, eatingRange, effectiveProfile, liveStats, sleepSummary],
  );

  return (
    <section className="dashboard-spaces-section sh-spaces-section" aria-label="Wellness spaces">
      {/* Illustrated Mini-Icon Quick-Access Bar */}
      <div className="sh-quick-access-bar" data-testid="dashboard-quick-access" role="navigation" aria-label="Quick-access menu">
        {QUICK_ACCESS_ITEMS.map((item) =>
          item.href ? (
            <Link
              key={item.id}
              href={item.href}
              className="sh-quick-btn"
              data-testid={`quick-access-${item.id}`}
            >
              <span className={`sh-mini-icon-box tone-${item.tone}`} aria-hidden="true">
                <PillarMiniIcon name={item.icon} size={18} />
              </span>
              <span>{item.label}</span>
            </Link>
          ) : (
            <button
              key={item.id}
              type="button"
              className="sh-quick-btn"
              data-testid={`quick-access-${item.id}`}
              onClick={openQuestionnaire}
            >
              <span className={`sh-mini-icon-box tone-${item.tone}`} aria-hidden="true">
                <PillarMiniIcon name={item.icon} size={18} />
              </span>
              <span>{item.label}</span>
            </button>
          ),
        )}
      </div>

      <div className="section-heading dashboard-spaces-heading">
        <div>
          <p className="eyebrow">YOUR WELLNESS SPACES</p>
          <h2>Jump into any pillar</h2>
        </div>
        <Link className="text-link" href="/onboarding">
          Update plan <span aria-hidden="true">→</span>
        </Link>
      </div>

      {/* Samsung Health-Inspired Modular Summary Cards (No Vitals Section) */}
      <div className="sh-pillar-grid" data-testid="dashboard-pillar-cards">
        {cards.map((card) => (
          <Link
            key={card.id}
            href={card.href}
            className="sh-pillar-card"
            data-testid={`dashboard-card-${card.id}`}
          >
            <div className="sh-pillar-card-head">
              <div className="sh-card-title-group">
                <span className={`sh-mini-icon-box lg tone-${card.tone}`} aria-hidden="true">
                  <PillarMiniIcon name={card.icon} size={20} />
                </span>
                <div>
                  <span className="module-tag">{card.tag}</span>
                  <h3>{card.title}</h3>
                </div>
              </div>
              {card.visual === "ring" ? (
                <ProgressRing
                  percent={card.percent}
                  size={44}
                  strokeWidth={4.5}
                  color={card.ringColor}
                  centerLabel={card.ringLabel}
                  ariaLabel={`${card.title} progress`}
                  testId={`dashboard-ring-${card.id}`}
                />
              ) : (
                <span className="sh-pillar-arrow" aria-hidden="true">↗</span>
              )}
            </div>

            <span className={`sh-status-badge tone-${card.tone}`}>{card.badge}</span>
            <p className="sh-pillar-desc">{card.description}</p>

            {card.visual === "bar" && (
              <div className="sh-pillar-bar-wrap">
                <HorizontalProgressBar
                  percent={card.percent}
                  tone={card.barTone}
                  ariaLabel={`${card.title} summary progress`}
                  testId={`dashboard-bar-${card.id}`}
                  compact
                />
                <small>{card.barMeta}</small>
              </div>
            )}
          </Link>
        ))}
      </div>
    </section>
  );
}
