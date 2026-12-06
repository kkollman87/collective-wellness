"use client";

import { useEffect, useMemo, useState } from "react";
import FiveWeekTracker from "../../components/workouts/five-week-tracker";
import {
  formatLocalDateDisplay,
  getLocalCalendarDate,
  loadCycleStartDate,
  parseLocalDateKey,
  resolveWeeklySplitSchedule,
  saveCycleStartDate,
} from "../../lib-date";
import { useAuth } from "../../lib/auth-provider";
import { loadOnboardingProfile, normalizeOnboardingProfile, type OnboardingProfileInput } from "../../lib/onboarding-profile";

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

export default function TodayWorkoutHub() {
  const { user } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;
  const [today, setToday] = useState(() => getLocalCalendarDate());
  const [cycleDate, setCycleDate] = useState(() => getLocalCalendarDate().dateKey);
  const [workoutDays, setWorkoutDays] = useState<number>(3);
  const [ready, setReady] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
  const [saveWarning, setSaveWarning] = useState(false);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const refreshToday = () => {
      if (active) setToday(getLocalCalendarDate());
    };
    const timer = window.setInterval(refreshToday, 60_000);

    async function hydrate() {
      const currentLocal = getLocalCalendarDate();
      const localStart = loadCycleStartDate(window.localStorage, userScope) ?? currentLocal.dateKey;
      const localProfile = loadOnboardingProfile(window.localStorage, userScope);
      let resolvedStart = localStart;
      let resolvedWorkoutDays = localProfile.workoutDays;

      if (user) {
        try {
          const response = await fetch("/api/settings", {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (response.ok) {
            const settings = await response.json() as {
              cycleStartDate?: string | null;
              onboardingProfile?: OnboardingProfileInput | null;
            };
            if (settings?.cycleStartDate && parseLocalDateKey(settings.cycleStartDate)) {
              resolvedStart = settings.cycleStartDate;
              saveCycleStartDate(resolvedStart, window.localStorage, userScope);
            }
            if (settings?.onboardingProfile) {
              resolvedWorkoutDays = normalizeOnboardingProfile(settings.onboardingProfile).workoutDays;
            }
          }
        } catch {
          /* fall back to local cycle start date */
        }
      }
      if (!active || controller.signal.aborted) return;
      setToday(currentLocal);
      setCycleDate(resolvedStart);
      setWorkoutDays(resolvedWorkoutDays);
      setReady(true);
    }

    void hydrate();
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [user, userScope]);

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

  const schedule = useMemo(
    () => resolveWeeklySplitSchedule(workoutDays, today.mondayFirstDayIndex),
    [workoutDays, today.mondayFirstDayIndex],
  );

  const todaySlot = schedule.todaySlot;
  const todayTheme = todaySlot.workoutDayNumber !== null
    ? TRAINING_THEMES[(todaySlot.workoutDayNumber - 1) % TRAINING_THEMES.length]
    : todaySlot.mondayFirstIndex >= 5
      ? RECOVERY_THEMES.weekend
      : RECOVERY_THEMES.midweek;

  const formattedDate = useMemo(
    () => formatLocalDateDisplay(today.date, undefined, today.timeZone),
    [today.date, today.timeZone],
  );

  return (
    <section className="today-workout-hub" aria-label="Today and workout plan" data-testid="today-workout-hub">
      <div className="today-hub-head">
        <div>
          <p className="eyebrow">TODAY HUB · {today.timeZone}</p>
          <h2 data-testid="today-hub-date">{formattedDate}</h2>
          <p className="hub-intro">Your local day, your pace. Today’s split updates automatically for your timezone.</p>
        </div>
        <span className="today-mark" aria-hidden="true">✳</span>
      </div>

      <div className="today-split-card" data-testid="today-split-card">
        <span className="module-tag">
          {todaySlot.weekdayName.toUpperCase()} ·{" "}
          {todaySlot.workoutDayNumber !== null ? `DAY ${todaySlot.workoutDayNumber} · TODAY’S SPLIT` : "TODAY’S RECOVERY"}
        </span>
        <h3>{todayTheme.title}</h3>
        <p>{todayTheme.focus}</p>
      </div>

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

      <FiveWeekTracker
        cycleStartDate={cycleDate}
        todayDateKey={today.dateKey}
        ready={ready}
        statusMessage={saveStatus}
        statusWarning={saveWarning}
        onChangeStartDate={(nextDate) => void updateCycleDate(nextDate)}
      />
    </section>
  );
}
