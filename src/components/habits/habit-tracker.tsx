"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import {
  calculateAllHabitStreaks,
  deduplicateHabitLogs,
  getZonedDateKey,
  loadLocalHabitLogs,
  saveLocalHabitLogs,
  type HabitBaselineKey,
  type HabitCheckInRecord,
} from "../../lib/habits";
import { dailyMeditations, meditationEmbedUrl, meditationWatchUrl } from "../../lib/mindfulness";
import { TIMEZONE_OPTIONS, isValidTimezone } from "../../lib/onboarding-profile";

type HabitsApiResponse = {
  timezone?: string;
  todayKey?: string;
  logs?: HabitCheckInRecord[];
  deduplicated?: boolean;
};

function detectBrowserTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimezone(tz) ? tz : "UTC";
  } catch {
    return "UTC";
  }
}

export default function HabitTracker() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;
  const [timezone, setTimezone] = useState<string>(() => detectBrowserTimezone());
  const [todayKey, setTodayKey] = useState<string>(() => getZonedDateKey(new Date(), detectBrowserTimezone()));
  const [logs, setLogs] = useState<HabitCheckInRecord[]>([]);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [statusWarning, setStatusWarning] = useState<boolean>(false);

  const mountedRef = useRef(true);
  const userToggledRef = useRef(false);
  const logsRef = useRef<HabitCheckInRecord[]>(logs);
  const pendingHabitsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Keep todayKey aligned with the user's selected IANA timezone across midnight rollovers.
  useEffect(() => {
    const refreshDate = () => {
      setTodayKey(getZonedDateKey(new Date(), timezone));
    };
    const timer = window.setInterval(refreshDate, 30_000);
    return () => window.clearInterval(timer);
  }, [timezone]);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    userToggledRef.current = false;

    async function hydrate() {
      const localLogs = loadLocalHabitLogs(localStorage, userScope);

      if (userScope) {
        try {
          const response = await fetch(`/api/habits?timezone=${encodeURIComponent(timezone)}`, {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (response.ok) {
            const data = await response.json() as HabitsApiResponse;
            if (!controller.signal.aborted && !userToggledRef.current) {
              const merged = saveLocalHabitLogs(
                deduplicateHabitLogs([...(data.logs ?? []), ...localLogs]),
                localStorage,
                userScope,
              );
              logsRef.current = merged;
              setLogs(merged);
              if (data.todayKey) setTodayKey(data.todayKey);
              return;
            }
          }
        } catch {
          /* fall back to local logs */
        }
      }

      if (!controller.signal.aborted && !userToggledRef.current) {
        logsRef.current = localLogs;
        setLogs(localLogs);
      }
    }

    void hydrate();
    return () => {
      controller.abort();
    };
  }, [ready, timezone, userScope]);

  const streaks = useMemo(() => calculateAllHabitStreaks(logs, todayKey), [logs, todayKey]);
  const todayMeditations = useMemo(() => dailyMeditations(todayKey), [todayKey]);
  const featuredMeditation = todayMeditations[0];

  const timezoneChoices = useMemo(() => {
    return TIMEZONE_OPTIONS.includes(timezone as (typeof TIMEZONE_OPTIONS)[number])
      ? [...TIMEZONE_OPTIONS]
      : [timezone, ...TIMEZONE_OPTIONS];
  }, [timezone]);

  const recordCheckIn = useCallback(
    async (habitKey: HabitBaselineKey, completed: boolean) => {
      const lockKey = `${habitKey}:${todayKey}`;
      if (pendingHabitsRef.current.has(lockKey)) return;

      const existingToday = logsRef.current.find(
        (entry) => entry.habitKey === habitKey && entry.localDate === todayKey,
      );
      if (completed && existingToday?.completed) {
        setStatusWarning(false);
        setStatusMessage(`Already checked in for ${todayKey} (no duplicate recorded).`);
        return;
      }

      userToggledRef.current = true;
      pendingHabitsRef.current.add(lockKey);
      setStatusWarning(false);

      const optimisticRecord: HabitCheckInRecord = {
        habitKey,
        localDate: todayKey,
        completed,
        updatedAt: new Date().toISOString(),
      };

      const nextLocal = saveLocalHabitLogs([...logsRef.current, optimisticRecord], localStorage, userScope);
      logsRef.current = nextLocal;
      setLogs(nextLocal);

      try {
        if (!userScope) {
          setStatusMessage(completed ? `Checked in for ${todayKey}.` : `Check-in cleared for ${todayKey}.`);
          return;
        }

        const response = await fetch("/api/habits", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            habitKey,
            localDate: todayKey,
            completed,
            timezone,
          }),
        });

        if (!response.ok) {
          if (mountedRef.current) {
            setStatusWarning(true);
            setStatusMessage("Saved on this device. Cloud streak sync failed — try again.");
          }
          return;
        }

        const data = await response.json() as HabitsApiResponse;
        if (!mountedRef.current) return;
        if (Array.isArray(data.logs)) {
          const persisted = saveLocalHabitLogs(data.logs, localStorage, userScope);
          logsRef.current = persisted;
          setLogs(persisted);
        }
        setStatusMessage(
          data.deduplicated
            ? `Already checked in for ${todayKey} (no duplicate recorded).`
            : completed
              ? `Check-in synced for ${todayKey}.`
              : `Check-in updated for ${todayKey}.`,
        );
      } catch {
        if (mountedRef.current) {
          setStatusWarning(true);
          setStatusMessage("Saved on this device. Cloud sync unavailable.");
        }
      } finally {
        pendingHabitsRef.current.delete(lockKey);
      }
    },
    [timezone, todayKey, userScope],
  );

  function handleTimezoneChange(nextTz: string) {
    if (!isValidTimezone(nextTz)) return;
    setTimezone(nextTz);
    setTodayKey(getZonedDateKey(new Date(), nextTz));
    setStatusMessage("");
  }

  return (
    <main className="page-shell subpage-shell">
      <section className="subpage-panel habit-tracker-panel">
        <p className="eyebrow">HABITS</p>
        <h1>Build a rhythm that lasts.</h1>
        <p className="hero-copy">
          Timezone-accurate daily check-ins, deduplicated streaks, and your daily 10-minute guided meditation in one place.
        </p>

        <div className="habit-top-bar">
          <div>
            <span className="module-tag">LOCAL CHECK-IN DATE</span>
            <strong className="habit-date-display" data-testid="habit-today-key">{todayKey}</strong>
          </div>
          <label className="fasting-picker">
            Streak timezone
            <select
              aria-label="Streak timezone"
              value={timezone}
              onChange={(event) => handleTimezoneChange(event.target.value)}
            >
              {timezoneChoices.map((tz) => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </select>
          </label>
        </div>

        {statusMessage && (
          <p role="status" className={statusWarning ? "save-warning habit-status" : "save-confirmation habit-status"}>
            {statusMessage}
          </p>
        )}

        <div className="habit-streak-list" data-testid="habit-streak-list">
          {streaks.map((item) => (
            <article
              key={item.habitKey}
              className="habit-streak-card"
              data-testid={`habit-card-${item.habitKey}`}
              aria-labelledby={`habit-title-${item.habitKey}`}
            >
              <div className="habit-card-head">
                <label className="habit-check-label">
                  <input
                    type="checkbox"
                    checked={item.completedToday}
                    aria-label={`Check in ${item.label}`}
                    onChange={(event) => void recordCheckIn(item.habitKey, event.target.checked)}
                  />
                  <span>
                    <strong id={`habit-title-${item.habitKey}`}>{item.label}</strong>
                    <small>{item.completedToday ? "Completed today" : "Pending for today"}</small>
                  </span>
                </label>

                <div className="habit-streak-badges" aria-live="polite">
                  <span className="streak-pill" data-testid={`streak-current-${item.habitKey}`}>
                    {item.currentStreak} day streak
                  </span>
                  <small data-testid={`streak-best-${item.habitKey}`}>Best: {item.longestStreak}</small>
                </div>
              </div>

              <div className="habit-week-dots" role="list" aria-label={`Last 7 days for ${item.label}`}>
                {item.last7Days.map((day) => (
                  <span
                    key={day.dateKey}
                    role="listitem"
                    title={`${day.dateKey}: ${day.completed ? "Completed" : "Missed"}`}
                    aria-label={`${day.dateKey}: ${day.completed ? "Completed" : "Not completed"}`}
                    className={day.completed ? "habit-dot done" : "habit-dot"}
                  >
                    {day.dateKey.slice(8)}
                  </span>
                ))}
              </div>
            </article>
          ))}
        </div>

        {featuredMeditation && (
          <section className="onboarding-group habit-meditation-card" aria-label="Daily 10-minute meditation">
            <div className="meditation-heading">
              <div>
                <p className="eyebrow">TODAY&apos;S 10-MINUTE MEDITATION</p>
                <h2>{featuredMeditation.title}</h2>
                <p className="group-hint">
                  {featuredMeditation.channel} · {featuredMeditation.durationMinutes} min · {todayKey}
                </p>
              </div>
              <a
                className="text-link"
                href={meditationWatchUrl(featuredMeditation.id)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Watch on YouTube<span aria-hidden="true"> ↗</span>
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </div>
            <div className="video-frame habit-video-frame">
              <iframe
                data-testid="habit-meditation-iframe"
                src={meditationEmbedUrl(featuredMeditation.id)}
                title={featuredMeditation.title}
                loading="lazy"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>
            <div className="onboarding-actions">
              <button
                type="button"
                className="primary-link"
                onClick={() => void recordCheckIn("meditation", true)}
              >
                Mark 10-min meditation complete <span aria-hidden="true">✓</span>
              </button>
              <Link className="text-link" href="/mindfulness">
                See all 3 daily picks →
              </Link>
            </div>
          </section>
        )}

        <Link className="text-link" href="/">← Back to dashboard</Link>
      </section>
    </main>
  );
}
