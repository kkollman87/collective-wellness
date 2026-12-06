"use client";

import { useEffect, useState } from "react";
import { getLocalCalendarDate, localDateDifferenceInDays, parseLocalDateKey } from "../../lib-date";
import { useAuth } from "../../lib/auth-provider";

const CYCLE_KEY = "collective-wellness:cycle-start-date";
const split = [
  { name: "Monday", title: "Push + lower body", focus: "Strength and steady movement" },
  { name: "Tuesday", title: "Pull + core", focus: "Back, posture, and stability" },
  { name: "Wednesday", title: "Mobility + recovery", focus: "Restore energy and range of motion" },
  { name: "Thursday", title: "Strength + conditioning", focus: "Full body, at your own pace" },
  { name: "Friday", title: "Cardio + core", focus: "Finish the week feeling strong" },
  { name: "Saturday", title: "Active recovery", focus: "Walk, stretch, or take a rest day" },
  { name: "Sunday", title: "Rest + reset", focus: "Recover and prepare for the week" },
];

export default function TodayWorkoutHub() {
  const { user } = useAuth();
  const [today, setToday] = useState(() => getLocalCalendarDate());
  const [cycleDate, setCycleDate] = useState("");
  const [ready, setReady] = useState(false);
  const day = split[today.mondayFirstDayIndex];

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const refreshToday = () => {
      if (active) setToday(getLocalCalendarDate());
    };
    const timer = window.setInterval(refreshToday, 60_000);

    async function hydrate() {
      const localStart = window.localStorage.getItem(CYCLE_KEY) || getLocalCalendarDate().dateKey;
      let resolvedStart = localStart;
      if (user) {
        try {
          const response = await fetch("/api/settings", {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (response.ok) {
            const settings = await response.json() as { cycleStartDate?: string | null };
            if (settings?.cycleStartDate && parseLocalDateKey(settings.cycleStartDate)) {
              resolvedStart = settings.cycleStartDate;
            }
          }
        } catch {
          /* fall back to local cycle start date */
        }
      }
      if (!active || controller.signal.aborted) return;
      setToday(getLocalCalendarDate());
      setCycleDate(resolvedStart);
      setReady(true);
    }

    void hydrate();
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [user]);

  function updateCycleDate(value: string) {
    if (!parseLocalDateKey(value)) return;
    setCycleDate(value);
    window.localStorage.setItem(CYCLE_KEY, value);
    if (user) void fetch("/api/settings", { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cycleStartDate: value }) });
  }

  const start = parseLocalDateKey(cycleDate);
  const elapsed = start ? localDateDifferenceInDays(start, today.date) : 0;
  const cycleWeek = elapsed < 0 ? 1 : Math.min(5, Math.floor(elapsed / 7) + 1);
  const cycleDay = elapsed < 0 ? 1 : (elapsed % 7) + 1;

  return <section className="today-workout-hub" aria-label="Today and workout plan">
    <div className="today-hub-head"><div><p className="eyebrow">TODAY HUB</p><h2>{today.date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</h2><p className="hub-intro">Your local day, your pace. Here’s a simple place to begin.</p></div><span className="today-mark" aria-hidden="true">✳</span></div>
    <div className="today-split-card"><span className="module-tag">{day.name.toUpperCase()} · TODAY’S SPLIT</span><h3>{day.title}</h3><p>{day.focus}</p></div>
    <div className="workout-week" aria-label="Weekly workout split">{split.map((item, index) => <div key={item.name} className={index === today.mondayFirstDayIndex ? "workout-day current" : "workout-day"} aria-current={index === today.mondayFirstDayIndex ? "date" : undefined}><span>{item.name.slice(0, 3)}</span><small>{index === 5 || index === 6 ? "REST" : `DAY ${index + 1}`}</small></div>)}</div>
    <div className="cycle-card"><div className="cycle-heading"><div><p className="eyebrow">FIVE-WEEK TRACKER</p><h3>Choose your cycle start</h3></div><label className="cycle-date-label">Week 1 · Day 1<input type="date" value={cycleDate} disabled={!ready} onChange={(event) => updateCycleDate(event.target.value)} /></label></div><p className="cycle-progress">{elapsed < 0 ? "Your cycle starts in the future." : `Week ${cycleWeek} · Day ${cycleDay} of 35`}</p><div className="cycle-milestones">{Array.from({ length: 5 }, (_, index) => <span key={index} className={cycleWeek === index + 1 && elapsed >= 0 ? "milestone active" : "milestone"}>Week {index + 1}</span>)}</div></div>
  </section>;
}
