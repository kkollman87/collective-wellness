"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import {
  buildHabitCompletionLookup,
  calculateAllHabitStreaks,
  calculateCustomHabitStreaks,
  calculateCustomMonthlyItems,
  calculateMonthlyHabitSummary,
  deduplicateHabitLogs,
  formatDateKeyLong,
  formatWeekRangeLabel,
  getCurrentWeekDays,
  getZonedDateKey,
  isValidCustomHabitKey,
  loadLocalHabitLogs,
  saveLocalHabitLogs,
  type HabitCheckInRecord,
  type HabitKey,
} from "../../lib/habits";
import { dailyMeditations, meditationEmbedUrl, meditationWatchUrl } from "../../lib/mindfulness";
import {
  TIMEZONE_OPTIONS,
  isValidTimezone,
  loadOnboardingProfile,
  normalizeOnboardingProfile,
  saveOnboardingProfile,
  slugifyCustomHabitKey,
  type CustomHabitItem,
  type OnboardingProfile,
} from "../../lib/onboarding-profile";
import RealtimeAnalyticsPanel from "../analytics/realtime-analytics-panel";
import { BreathingExerciseModal } from "./breathing-exercise";

const MAX_CUSTOM_HABITS = 12;
const QUICK_CUSTOM_HABIT_SUGGESTIONS = [
  "10-min Mobility",
  "Evening Reading",
  "Cold Shower",
  "Gratitude Walk",
  "Foam Roll",
] as const;

type HabitsApiResponse = {
  timezone?: string;
  todayKey?: string;
  logs?: HabitCheckInRecord[];
  customHabits?: CustomHabitItem[];
  deduplicated?: boolean;
  error?: string;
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
  const [breathingOpen, setBreathingOpen] = useState<boolean>(false);
  const [customHabits, setCustomHabits] = useState<CustomHabitItem[]>([]);
  const [newCustomHabit, setNewCustomHabit] = useState<string>("");
  const [customHabitError, setCustomHabitError] = useState<string>("");
  const [lastDeletedHabit, setLastDeletedHabit] = useState<CustomHabitItem | null>(null);
  const [syncingCustomKey, setSyncingCustomKey] = useState<string | null>(null);
  const [editingHabitKey, setEditingHabitKey] = useState<string | null>(null);
  const [editingHabitLabel, setEditingHabitLabel] = useState<string>("");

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

  // Hydrate & listen for custom habits synced two-way with the questionnaire.
  useEffect(() => {
    const onProfileUpdated = (event: Event) => {
      const detail = (event as CustomEvent<OnboardingProfile>).detail;
      if (detail && Array.isArray(detail.customHabits)) {
        setCustomHabits(detail.customHabits);
      }
    };
    window.addEventListener("collective-wellness:profile-updated", onProfileUpdated);
    return () => window.removeEventListener("collective-wellness:profile-updated", onProfileUpdated);
  }, []);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      const prof = loadOnboardingProfile(window.localStorage, userScope);
      setCustomHabits(prof.customHabits);
    });
    return () => {
      active = false;
    };
  }, [ready, userScope]);

  const broadcastHabitsUpdate = useCallback((nextLogs: HabitCheckInRecord[]) => {
    try {
      window.dispatchEvent(new CustomEvent("collective-wellness:habits-updated", { detail: nextLogs }));
    } catch {
      /* ignore non-browser event errors */
    }
  }, []);

  async function addCustomHabitByLabel(rawInput: string, explicitKey?: string) {
    const clean = rawInput.trim().replace(/\s+/g, " ").slice(0, 52);
    if (!clean) {
      setCustomHabitError("Enter a habit name to add it.");
      return;
    }
    const key = explicitKey && isValidCustomHabitKey(explicitKey) ? explicitKey : slugifyCustomHabitKey(clean);
    if (customHabits.some((item) => item.key === key || item.label.toLowerCase() === clean.toLowerCase())) {
      setCustomHabitError(`"${clean}" is already in your custom habits.`);
      setNewCustomHabit("");
      return;
    }
    if (customHabits.length >= MAX_CUSTOM_HABITS) {
      setCustomHabitError(`You can track up to ${MAX_CUSTOM_HABITS} custom habits at a time.`);
      return;
    }

    userToggledRef.current = true;
    setCustomHabitError("");
    setLastDeletedHabit(null);
    const nextList: CustomHabitItem[] = [...customHabits, { key, label: clean }].slice(0, MAX_CUSTOM_HABITS);
    setCustomHabits(nextList);
    setNewCustomHabit("");
    setSyncingCustomKey(key);

    const currentProfile = loadOnboardingProfile(window.localStorage, userScope);
    const updated = saveOnboardingProfile(
      { ...currentProfile, customHabits: nextList },
      window.localStorage,
      userScope,
    );
    window.dispatchEvent(
      new CustomEvent<OnboardingProfile>("collective-wellness:profile-updated", {
        detail: normalizeOnboardingProfile(updated),
      }),
    );
    setStatusWarning(false);
    setStatusMessage(`Added custom habit "${clean}" and synced with your questionnaire.`);

    if (userScope) {
      try {
        const res = await fetch("/api/habits", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "create_habit", habitKey: key, label: clean }),
        });
        if (!res.ok && mountedRef.current) {
          setStatusWarning(true);
          setStatusMessage(`Saved "${clean}" locally. Cloud habit sync failed — try again.`);
        } else if (res.ok && mountedRef.current) {
          const data = (await res.json()) as HabitsApiResponse;
          if (Array.isArray(data.customHabits)) {
            setCustomHabits(data.customHabits);
            const synced = saveOnboardingProfile(
              { ...loadOnboardingProfile(window.localStorage, userScope), customHabits: data.customHabits },
              window.localStorage,
              userScope,
            );
            window.dispatchEvent(
              new CustomEvent<OnboardingProfile>("collective-wellness:profile-updated", {
                detail: normalizeOnboardingProfile(synced),
              }),
            );
          }
        }
      } catch {
        if (mountedRef.current) {
          setStatusWarning(true);
          setStatusMessage(`Saved "${clean}" locally. Cloud sync unavailable.`);
        }
      }

      void fetch("/api/settings", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingProfile: updated }),
      }).catch(() => undefined);
    }

    if (mountedRef.current) {
      setSyncingCustomKey(null);
    }
  }

  function handleAddCustomHabitInApp() {
    void addCustomHabitByLabel(newCustomHabit);
  }

  async function handleRemoveCustomHabitInApp(habitKey: string, label: string) {
    userToggledRef.current = true;
    setCustomHabitError("");
    if (editingHabitKey === habitKey) {
      setEditingHabitKey(null);
      setEditingHabitLabel("");
    }
    setSyncingCustomKey(habitKey);
    const nextList = customHabits.filter((item) => item.key !== habitKey);
    setCustomHabits(nextList);
    setLastDeletedHabit({ key: habitKey, label });

    // Remove local habit logs belonging to the deleted custom habit
    const filteredLogs = saveLocalHabitLogs(
      logsRef.current.filter((entry) => entry.habitKey !== habitKey),
      window.localStorage,
      userScope,
    );
    logsRef.current = filteredLogs;
    setLogs(filteredLogs);
    broadcastHabitsUpdate(filteredLogs);

    const currentProfile = loadOnboardingProfile(window.localStorage, userScope);
    const updated = saveOnboardingProfile(
      { ...currentProfile, customHabits: nextList },
      window.localStorage,
      userScope,
    );
    window.dispatchEvent(
      new CustomEvent<OnboardingProfile>("collective-wellness:profile-updated", {
        detail: normalizeOnboardingProfile(updated),
      }),
    );
    setStatusWarning(false);
    setStatusMessage(`Removed custom habit "${label}" and synced with your questionnaire.`);

    if (userScope) {
      try {
        const res = await fetch(`/api/habits?habitKey=${encodeURIComponent(habitKey)}`, {
          method: "DELETE",
          credentials: "same-origin",
        });
        if (!res.ok && mountedRef.current) {
          setStatusWarning(true);
          setStatusMessage(`Removed "${label}" locally. Cloud habit sync failed — try again.`);
        }
      } catch {
        if (mountedRef.current) {
          setStatusWarning(true);
          setStatusMessage(`Removed "${label}" locally. Cloud sync unavailable.`);
        }
      }

      void fetch("/api/settings", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingProfile: updated }),
      }).catch(() => undefined);
    }

    if (mountedRef.current) {
      setSyncingCustomKey(null);
    }
  }

  function handleUndoDeleteCustomHabit() {
    if (!lastDeletedHabit) return;
    const target = lastDeletedHabit;
    setLastDeletedHabit(null);
    void addCustomHabitByLabel(target.label, target.key);
  }

  function startRenameCustomHabit(item: CustomHabitItem) {
    setCustomHabitError("");
    setEditingHabitKey(item.key);
    setEditingHabitLabel(item.label);
  }

  function cancelRenameCustomHabit() {
    setEditingHabitKey(null);
    setEditingHabitLabel("");
  }

  async function handleSaveRenameCustomHabit(habitKey: string) {
    const clean = editingHabitLabel.trim().replace(/\s+/g, " ").slice(0, 52);
    if (!clean) {
      setCustomHabitError("Habit name cannot be empty.");
      return;
    }
    const duplicate = customHabits.find(
      (item) => item.key !== habitKey && item.label.toLowerCase() === clean.toLowerCase(),
    );
    if (duplicate) {
      setCustomHabitError(`"${clean}" is already in your custom habits.`);
      return;
    }

    userToggledRef.current = true;
    setCustomHabitError("");
    setSyncingCustomKey(habitKey);
    const nextList = customHabits.map((item) => (item.key === habitKey ? { ...item, label: clean } : item));
    setCustomHabits(nextList);
    setEditingHabitKey(null);
    setEditingHabitLabel("");

    const currentProfile = loadOnboardingProfile(window.localStorage, userScope);
    const updated = saveOnboardingProfile(
      { ...currentProfile, customHabits: nextList },
      window.localStorage,
      userScope,
    );
    window.dispatchEvent(
      new CustomEvent<OnboardingProfile>("collective-wellness:profile-updated", {
        detail: normalizeOnboardingProfile(updated),
      }),
    );
    setStatusWarning(false);
    setStatusMessage(`Renamed custom habit to "${clean}" and synced with your questionnaire.`);

    if (userScope) {
      try {
        const res = await fetch("/api/habits", {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "rename_habit", habitKey, label: clean }),
        });
        if (!res.ok && mountedRef.current) {
          setStatusWarning(true);
          setStatusMessage(`Renamed "${clean}" locally. Cloud habit sync failed — try again.`);
        }
      } catch {
        if (mountedRef.current) {
          setStatusWarning(true);
          setStatusMessage(`Renamed "${clean}" locally. Cloud sync unavailable.`);
        }
      }

      void fetch("/api/settings", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingProfile: updated }),
      }).catch(() => undefined);
    }

    if (mountedRef.current) {
      setSyncingCustomKey(null);
    }
  }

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
              if (Array.isArray(data.customHabits)) {
                setCustomHabits(data.customHabits);
                const currentProfile = loadOnboardingProfile(window.localStorage, userScope);
                saveOnboardingProfile(
                  { ...currentProfile, customHabits: data.customHabits },
                  window.localStorage,
                  userScope,
                );
              }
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
  const customStreaks = useMemo(
    () => calculateCustomHabitStreaks(logs, customHabits, todayKey),
    [logs, customHabits, todayKey],
  );
  const customStreakByKey = useMemo(() => {
    const map = new Map<string, (typeof customStreaks)[number]>();
    for (const item of customStreaks) {
      map.set(item.habitKey, item);
    }
    return map;
  }, [customStreaks]);
  const weekDays = useMemo(() => getCurrentWeekDays(todayKey), [todayKey]);
  const weekRangeLabel = useMemo(() => formatWeekRangeLabel(weekDays), [weekDays]);
  const formattedTodayLong = useMemo(() => formatDateKeyLong(todayKey), [todayKey]);
  const completionLookup = useMemo(() => buildHabitCompletionLookup(logs), [logs]);
  const monthlySummary = useMemo(() => calculateMonthlyHabitSummary(logs, todayKey), [logs, todayKey]);
  const customMonthlyItems = useMemo(
    () => calculateCustomMonthlyItems(logs, customHabits, todayKey),
    [logs, customHabits, todayKey],
  );
  const monthlyByHabit = useMemo(() => {
    const map = new Map<HabitKey, { completedDaysInMonth: number; daysInMonth: number; completionRate: number }>();
    for (const item of monthlySummary.perHabit) {
      map.set(item.habitKey, item);
    }
    for (const item of customMonthlyItems) {
      map.set(item.habitKey, item);
    }
    return map;
  }, [monthlySummary, customMonthlyItems]);
  const availableQuickSuggestions = useMemo(() => {
    const existingLabels = new Set(customHabits.map((h) => h.label.toLowerCase()));
    return QUICK_CUSTOM_HABIT_SUGGESTIONS.filter((label) => !existingLabels.has(label.toLowerCase()));
  }, [customHabits]);

  const todayWeekEntry = useMemo(
    () => weekDays.find((day) => day.isToday) ?? weekDays[0],
    [weekDays],
  );
  const completedTodayCount = useMemo(
    () => streaks.filter((item) => item.completedToday).length,
    [streaks],
  );
  const todayCompletionPercent = streaks.length > 0 ? Math.round((completedTodayCount / streaks.length) * 100) : 0;

  const weeklyStats = useMemo(() => {
    let completed = 0;
    const total = streaks.length * weekDays.length;
    for (const habit of streaks) {
      for (const day of weekDays) {
        if (completionLookup.has(`${habit.habitKey}:${day.dateKey}`)) {
          completed += 1;
        }
      }
    }
    return { completed, total };
  }, [completionLookup, streaks, weekDays]);

  const todayMeditations = useMemo(() => dailyMeditations(todayKey), [todayKey]);
  const featuredMeditation = todayMeditations[0];

  const timezoneChoices = useMemo(() => {
    return TIMEZONE_OPTIONS.includes(timezone as (typeof TIMEZONE_OPTIONS)[number])
      ? [...TIMEZONE_OPTIONS]
      : [timezone, ...TIMEZONE_OPTIONS];
  }, [timezone]);

  const recordCheckIn = useCallback(
    async (habitKey: HabitKey, targetDate: string, completed: boolean) => {
      const lockKey = `${habitKey}:${targetDate}`;
      if (pendingHabitsRef.current.has(lockKey)) return;

      const existing = logsRef.current.find(
        (entry) => entry.habitKey === habitKey && entry.localDate === targetDate,
      );
      if (completed && existing?.completed) {
        setStatusWarning(false);
        setStatusMessage(`Already checked in for ${targetDate} (no duplicate recorded).`);
        return;
      }

      userToggledRef.current = true;
      pendingHabitsRef.current.add(lockKey);
      setStatusWarning(false);

      const optimisticRecord: HabitCheckInRecord = {
        habitKey,
        localDate: targetDate,
        completed,
        updatedAt: new Date().toISOString(),
      };

      const nextLocal = saveLocalHabitLogs([...logsRef.current, optimisticRecord], localStorage, userScope);
      logsRef.current = nextLocal;
      setLogs(nextLocal);
      broadcastHabitsUpdate(nextLocal);

      try {
        if (!userScope) {
          setStatusMessage(completed ? `Checked in for ${targetDate}.` : `Check-in cleared for ${targetDate}.`);
          return;
        }

        const response = await fetch("/api/habits", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            habitKey,
            localDate: targetDate,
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
          broadcastHabitsUpdate(persisted);
        }
        setStatusMessage(
          data.deduplicated
            ? `Already checked in for ${targetDate} (no duplicate recorded).`
            : completed
              ? `Check-in synced for ${targetDate}.`
              : `Check-in updated for ${targetDate}.`,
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
    [broadcastHabitsUpdate, timezone, userScope],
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
          Check off today&apos;s habits, track your full Monday–Sunday week at a glance, and monitor monthly momentum with automatic streaks.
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

        {/* Dedicated Window 1: Today's Habits prominently above the 7-day weekly grid */}
        <section
          className="habit-window habit-today-window"
          aria-label="Today's habits"
          data-testid="today-habits-window"
        >
          <div className="habit-window-head">
            <div>
              <p className="eyebrow">TODAY&apos;S HABITS · {todayWeekEntry.weekdayName.toUpperCase()}</p>
              <h2 data-testid="today-habits-heading">{formattedTodayLong}</h2>
            </div>
            <div className="habit-today-summary">
              <span className="habit-count-pill" data-testid="today-window-count" aria-live="polite">
                {completedTodayCount} / {streaks.length} done today
              </span>
              <span className="habit-sub-pill">{todayCompletionPercent}%</span>
            </div>
          </div>

          <div
            className="habit-progress-track"
            role="progressbar"
            aria-label="Today's habit completion progress"
            aria-valuemin={0}
            aria-valuemax={streaks.length}
            aria-valuenow={completedTodayCount}
          >
            <span className="habit-progress-fill" style={{ width: `${todayCompletionPercent}%` }} />
          </div>

          <div className="habit-today-list" data-testid="habit-streak-list">
            {streaks.map((item) => {
              const monthlyItem = monthlyByHabit.get(item.habitKey);
              return (
                <article
                  key={item.habitKey}
                  className={item.completedToday ? "habit-today-item done" : "habit-today-item"}
                  data-testid={`habit-card-${item.habitKey}`}
                  aria-labelledby={`habit-title-${item.habitKey}`}
                >
                  <label className="habit-check-label">
                    <input
                      type="checkbox"
                      checked={item.completedToday}
                      aria-label={`Check in ${item.label}`}
                      onChange={(event) => void recordCheckIn(item.habitKey, todayKey, event.target.checked)}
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
                    <small data-testid={`streak-best-${item.habitKey}`}>
                      Best: {item.longestStreak} · {monthlyItem?.completedDaysInMonth ?? 0}/{monthlySummary.daysInMonth} mo
                    </small>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="custom-habits-strip" data-testid="habits-custom-section">
            <div className="custom-habits-strip-head">
              <div className="custom-habits-title-group">
                <span className="eyebrow">CUSTOM HABITS · TWO-WAY SYNC</span>
                <span className="custom-habits-counter" data-testid="habits-custom-count">
                  {customHabits.length} / {MAX_CUSTOM_HABITS}
                </span>
                <Link href="/onboarding#habits" className="custom-habits-sync-link">
                  Edit in questionnaire →
                </Link>
              </div>
              <form
                className="custom-option-row compact"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddCustomHabitInApp();
                }}
              >
                <input
                  type="text"
                  maxLength={52}
                  placeholder="Add custom habit (syncs with questionnaire)..."
                  aria-label="Add custom habit in Habits tracker"
                  data-testid="habits-add-custom-input"
                  value={newCustomHabit}
                  onChange={(e) => {
                    setNewCustomHabit(e.target.value);
                    if (customHabitError) setCustomHabitError("");
                  }}
                />
                <button
                  type="submit"
                  className="secondary-button"
                  data-testid="habits-add-custom-btn"
                  disabled={customHabits.length >= MAX_CUSTOM_HABITS || syncingCustomKey !== null}
                >
                  Add habit +
                </button>
              </form>
            </div>

            {customHabitError && (
              <p role="alert" className="custom-habit-validation-error" data-testid="habits-custom-error">
                {customHabitError}
              </p>
            )}

            {availableQuickSuggestions.length > 0 && customHabits.length < MAX_CUSTOM_HABITS && (
              <div
                className="custom-habit-suggestions"
                aria-label="Quick-add custom habit suggestions"
                data-testid="habits-quick-add-suggestions"
              >
                <span className="custom-habit-suggestions-label">Quick add:</span>
                {availableQuickSuggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="custom-habit-suggestion-chip"
                    data-testid={`habits-quick-add-${slugifyCustomHabitKey(suggestion)}`}
                    disabled={syncingCustomKey !== null}
                    onClick={() => void addCustomHabitByLabel(suggestion)}
                  >
                    + {suggestion}
                  </button>
                ))}
              </div>
            )}

            {lastDeletedHabit && (
              <div className="custom-habit-undo-bar" data-testid="habits-undo-banner">
                <span>
                  Deleted <strong>{lastDeletedHabit.label}</strong> from Habits &amp; Questionnaire.
                </span>
                <button
                  type="button"
                  className="custom-habit-undo-btn"
                  data-testid="habits-undo-delete-btn"
                  onClick={handleUndoDeleteCustomHabit}
                >
                  Undo delete
                </button>
              </div>
            )}

            {customHabits.length > 0 && (
              <ul className="custom-habits-list" data-testid="habits-custom-list">
                {customHabits.map((custom) => {
                  const streak = customStreakByKey.get(custom.key);
                  const checked = Boolean(streak?.completedToday ?? completionLookup.has(`${custom.key}:${todayKey}`));
                  const monthly = monthlyByHabit.get(custom.key as HabitKey);
                  const currentStreakDays = streak?.currentStreak ?? 0;
                  const isEditing = editingHabitKey === custom.key;
                  return (
                    <li
                      key={custom.key}
                      className={checked ? "custom-habit-row done" : "custom-habit-row"}
                      data-testid={`custom-habit-item-${custom.key}`}
                    >
                      {isEditing ? (
                        <form
                          className="custom-habit-rename-form"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleSaveRenameCustomHabit(custom.key);
                          }}
                        >
                          <input
                            type="text"
                            maxLength={52}
                            aria-label={`Rename ${custom.label}`}
                            data-testid={`habits-rename-input-${custom.key}`}
                            value={editingHabitLabel}
                            onChange={(e) => setEditingHabitLabel(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") {
                                e.preventDefault();
                                cancelRenameCustomHabit();
                              }
                            }}
                          />
                          <button
                            type="submit"
                            className="custom-habit-save-btn"
                            data-testid={`habits-rename-save-${custom.key}`}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            className="custom-habit-cancel-btn"
                            data-testid={`habits-rename-cancel-${custom.key}`}
                            onClick={cancelRenameCustomHabit}
                          >
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <label className="today-habit-check">
                          <input
                            type="checkbox"
                            checked={checked}
                            aria-label={`Check in ${custom.label}`}
                            onChange={(e) => {
                              if (isValidCustomHabitKey(custom.key)) {
                                void recordCheckIn(custom.key, todayKey, e.target.checked);
                              }
                            }}
                          />
                          <span>{custom.label}</span>
                        </label>
                      )}
                      <div className="custom-habit-row-actions">
                        <span className="streak-pill compact" data-testid={`streak-current-${custom.key}`}>
                          {currentStreakDays} day streak
                        </span>
                        <small className="custom-habit-month-meta">
                          {monthly?.completedDaysInMonth ?? 0}/{monthlySummary.daysInMonth} mo
                        </small>
                        <span className="sh-status-badge tone-sage">
                          {checked ? "Done today ✓" : "Custom"}
                        </span>
                        {!isEditing && (
                          <button
                            type="button"
                            className="custom-habit-edit-btn"
                            aria-label={`Rename custom habit ${custom.label}`}
                            data-testid={`habits-edit-custom-${custom.key}`}
                            disabled={syncingCustomKey === custom.key}
                            onClick={() => startRenameCustomHabit(custom)}
                          >
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          className="custom-habit-remove-btn"
                          aria-label={`Remove custom habit ${custom.label}`}
                          data-testid={`habits-remove-custom-${custom.key}`}
                          disabled={syncingCustomKey === custom.key}
                          onClick={() => void handleRemoveCustomHabitInApp(custom.key, custom.label)}
                        >
                          Remove ×
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* Dedicated Window 2: Interactive 7-Day Monday–Sunday Habits Grid */}
        <section
          className="habit-window habit-weekly-window"
          aria-label="Weekly 7-day habits grid"
          data-testid="habit-weekly-grid-window"
        >
          <div className="habit-window-head">
            <div>
              <p className="eyebrow">WEEKLY 7-DAY GRID · MONDAY – SUNDAY</p>
              <h2>Weekly habit check-off matrix</h2>
              <p className="group-hint">
                Toggle any day across the week. Today&apos;s local column ({todayWeekEntry.weekdayName}) is highlighted.
              </p>
            </div>
            <div className="habit-today-summary">
              <span className="habit-range-pill" data-testid="habit-week-range">{weekRangeLabel}</span>
              <span className="habit-count-pill" data-testid="habit-week-total" aria-live="polite">
                {weeklyStats.completed} / {weeklyStats.total} week
              </span>
            </div>
          </div>

          <div className="habit-week-grid" data-testid="habit-weekly-grid">
            <div className="habit-week-grid-head" role="row">
              <div className="habit-grid-corner" role="columnheader">
                <span>Habit</span>
              </div>
              <div className="habit-grid-days-head">
                {weekDays.map((day) => (
                  <div
                    key={day.dateKey}
                    role="columnheader"
                    className={day.isToday ? "habit-grid-day-head is-today" : "habit-grid-day-head"}
                    data-testid={`habit-grid-col-${day.weekdayName.toLowerCase()}`}
                    data-date={day.dateKey}
                    data-today={day.isToday ? "true" : "false"}
                    aria-current={day.isToday ? "date" : undefined}
                  >
                    <span className="habit-day-short">{day.shortName}</span>
                    <strong className="habit-day-num">{day.dayOfMonth}</strong>
                    {day.isToday && (
                      <span className="habit-today-col-pill" data-testid="habit-grid-today-pill">
                        Today
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {streaks.map((item) => {
              const monthlyItem = monthlyByHabit.get(item.habitKey);
              return (
                <div
                  key={item.habitKey}
                  className="habit-week-grid-row"
                  data-testid={`habit-grid-row-${item.habitKey}`}
                >
                  <div className="habit-grid-habit-cell">
                    <strong>{item.label}</strong>
                    <small>
                      {item.currentStreak}d streak · {monthlyItem?.completedDaysInMonth ?? 0}/{monthlySummary.daysInMonth} mo
                    </small>
                  </div>

                  <div
                    className="habit-grid-days-cells"
                    role="list"
                    aria-label={`Last 7 days for ${item.label}`}
                  >
                    {weekDays.map((day) => {
                      const isChecked = completionLookup.has(`${item.habitKey}:${day.dateKey}`);
                      const cellClass = [
                        "habit-grid-cell",
                        day.isToday ? "is-today" : "",
                        day.isFuture ? "is-future" : "",
                        isChecked ? "is-done" : "",
                      ]
                        .filter(Boolean)
                        .join(" ");

                      return (
                        <div
                          key={day.dateKey}
                          role="listitem"
                          className={cellClass}
                          data-today={day.isToday ? "true" : "false"}
                          data-date={day.dateKey}
                        >
                          <button
                            type="button"
                            className={isChecked ? "habit-grid-toggle checked" : "habit-grid-toggle"}
                            aria-pressed={isChecked}
                            disabled={day.isFuture}
                            aria-label={
                              day.isFuture
                                ? `${item.label} for ${day.weekdayName} (${day.dateKey}) — upcoming day`
                                : `${isChecked ? "Uncheck" : "Check off"} ${item.label} for ${day.weekdayName} (${day.dateKey})`
                            }
                            title={
                              day.isFuture
                                ? `${item.label} · ${day.weekdayName} ${day.dateKey}: Upcoming`
                                : `${item.label} · ${day.weekdayName} ${day.dateKey}: ${isChecked ? "Completed" : "Not completed"}`
                            }
                            data-testid={`habit-grid-toggle-${item.habitKey}-${day.weekdayName.toLowerCase()}`}
                            data-date={day.dateKey}
                            data-today={day.isToday ? "true" : "false"}
                            onClick={() => void recordCheckIn(item.habitKey, day.dateKey, !isChecked)}
                          >
                            <span aria-hidden="true">{isChecked ? "✓" : ""}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {customStreaks.map((item) => {
              const monthlyItem = monthlyByHabit.get(item.habitKey);
              return (
                <div
                  key={item.habitKey}
                  className="habit-week-grid-row is-custom-row"
                  data-testid={`habit-grid-row-${item.habitKey}`}
                >
                  <div className="habit-grid-habit-cell">
                    <div className="habit-grid-custom-title-row">
                      <strong>{item.label}</strong>
                      <button
                        type="button"
                        className="habit-grid-delete-btn"
                        aria-label={`Delete ${item.label} from weekly grid`}
                        data-testid={`habit-grid-delete-${item.habitKey}`}
                        title={`Remove ${item.label}`}
                        onClick={() => void handleRemoveCustomHabitInApp(item.habitKey, item.label)}
                      >
                        ×
                      </button>
                    </div>
                    <small>
                      Custom · {item.currentStreak}d streak · {monthlyItem?.completedDaysInMonth ?? 0}/{monthlySummary.daysInMonth} mo
                    </small>
                  </div>

                  <div
                    className="habit-grid-days-cells"
                    role="list"
                    aria-label={`Last 7 days for ${item.label}`}
                  >
                    {weekDays.map((day) => {
                      const isChecked = completionLookup.has(`${item.habitKey}:${day.dateKey}`);
                      const cellClass = [
                        "habit-grid-cell",
                        day.isToday ? "is-today" : "",
                        day.isFuture ? "is-future" : "",
                        isChecked ? "is-done" : "",
                      ]
                        .filter(Boolean)
                        .join(" ");

                      return (
                        <div
                          key={day.dateKey}
                          role="listitem"
                          className={cellClass}
                          data-today={day.isToday ? "true" : "false"}
                          data-date={day.dateKey}
                        >
                          <button
                            type="button"
                            className={isChecked ? "habit-grid-toggle checked" : "habit-grid-toggle"}
                            aria-pressed={isChecked}
                            disabled={day.isFuture}
                            aria-label={
                              day.isFuture
                                ? `${item.label} for ${day.weekdayName} (${day.dateKey}) — upcoming day`
                                : `${isChecked ? "Uncheck" : "Check off"} ${item.label} for ${day.weekdayName} (${day.dateKey})`
                            }
                            title={
                              day.isFuture
                                ? `${item.label} · ${day.weekdayName} ${day.dateKey}: Upcoming`
                                : `${item.label} · ${day.weekdayName} ${day.dateKey}: ${isChecked ? "Completed" : "Not completed"}`
                            }
                            data-testid={`habit-grid-toggle-${item.habitKey}-${day.weekdayName.toLowerCase()}`}
                            data-date={day.dateKey}
                            data-today={day.isToday ? "true" : "false"}
                            onClick={() => void recordCheckIn(item.habitKey, day.dateKey, !isChecked)}
                          >
                            <span aria-hidden="true">{isChecked ? "✓" : ""}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Dedicated Window 3: Monthly Count Tracker */}
        <section
          className="habit-window habit-monthly-window"
          aria-label="Monthly habit count tracker"
          data-testid="habit-monthly-tracker"
        >
          <div className="habit-window-head">
            <div>
              <p className="eyebrow">MONTHLY COUNT TRACKER</p>
              <h2 data-testid="monthly-tracker-month">{monthlySummary.monthLabel}</h2>
              <p className="group-hint">
                Total completed habit check-ins recorded in {monthlySummary.monthLabel}, synced to this device and your profile.
              </p>
            </div>
            <div className="habit-monthly-kpis" aria-live="polite">
              <div className="habit-kpi-box">
                <strong data-testid="monthly-total-count">{monthlySummary.totalCompletions}</strong>
                <span>Monthly check-ins</span>
              </div>
              <div className="habit-kpi-box">
                <strong data-testid="monthly-active-days">
                  {monthlySummary.activeDaysCount}/{monthlySummary.daysInMonth}
                </strong>
                <span>Active days</span>
              </div>
              <div className="habit-kpi-box">
                <strong data-testid="monthly-completion-rate">{monthlySummary.completionRate}%</strong>
                <span>Month progress</span>
              </div>
            </div>
          </div>

          <div className="habit-monthly-list">
            {[...monthlySummary.perHabit, ...customMonthlyItems].map((entry) => {
              const streakInfo =
                streaks.find((s) => s.habitKey === entry.habitKey) ??
                customStreakByKey.get(entry.habitKey);
              return (
                <div
                  key={entry.habitKey}
                  className="habit-monthly-row"
                  data-testid={`monthly-habit-row-${entry.habitKey}`}
                >
                  <div className="habit-monthly-row-head">
                    <strong>{entry.label}</strong>
                    <div className="habit-monthly-row-meta">
                      <span className="habit-monthly-count" data-testid={`monthly-count-${entry.habitKey}`}>
                        {entry.completedDaysInMonth} / {entry.daysInMonth} days
                      </span>
                      <small>
                        Streak: {streakInfo?.currentStreak ?? 0}d · Best: {streakInfo?.longestStreak ?? 0}d
                      </small>
                    </div>
                  </div>
                  <div
                    className="habit-progress-track compact"
                    role="progressbar"
                    aria-label={`${entry.label} monthly count`}
                    aria-valuemin={0}
                    aria-valuemax={entry.daysInMonth}
                    aria-valuenow={entry.completedDaysInMonth}
                  >
                    <span className="habit-progress-fill" style={{ width: `${entry.completionRate}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <RealtimeAnalyticsPanel liveHabitLogs={logs} todayDateKey={todayKey} compact />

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
                onClick={() => void recordCheckIn("meditation", todayKey, true)}
              >
                Mark 10-min meditation complete <span aria-hidden="true">✓</span>
              </button>
              <button
                type="button"
                className="secondary-button"
                data-testid="habits-breathing-trigger"
                onClick={() => setBreathingOpen(true)}
              >
                Instant breathing exercise (4-7-8 / Box)
              </button>
              <Link className="text-link" href="/mindfulness">
                See all 3 daily picks →
              </Link>
            </div>
            {todayMeditations.length > 1 && (
              <div className="curated-meditation-links" data-testid="habits-curated-meditation-links">
                <span className="eyebrow">MORE CURATED RECOMMENDATIONS</span>
                <ul className="curated-meditation-list">
                  {todayMeditations.slice(1).map((video) => (
                    <li key={video.id}>
                      <a
                        href={meditationWatchUrl(video.id)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="curated-meditation-link"
                        data-testid="habits-curated-meditation-link"
                      >
                        <span>{video.title}</span>
                        <small>{video.channel} · {video.durationMinutes} min ↗</small>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        <BreathingExerciseModal
          open={breathingOpen}
          onClose={() => setBreathingOpen(false)}
          onCompleteSession={() => {
            void recordCheckIn("meditation", todayKey, true);
            setBreathingOpen(false);
          }}
        />

        <Link className="text-link" href="/">← Back to dashboard</Link>
      </section>
    </main>
  );
}
