"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ACTIVITY_CATEGORIES,
  computeDailyWearableActivityMetrics,
  deduplicateActivities,
  dispatchActivityLogsUpdated,
  estimateActivityMetrics,
  getActivityCategory,
  loadLocalActivityLogs,
  saveLocalActivityLogs,
  type ActivityCategoryId,
  type DistanceUnit,
  type LoggedActivity,
} from "../../lib/activities";
import type { UserWorkoutAnalytics } from "../../lib/exercise-guides";

type ActivityIconProps = {
  category: ActivityCategoryId;
  size?: number;
};

export function ActivityCategoryIcon({ category, size = 22 }: ActivityIconProps) {
  switch (category) {
    case "walking":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="13" cy="5" r="2.2" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.6" />
          <path d="M10.5 9.5L13 8.5L15.2 12L17.5 13.2M12.2 13L10 19.2M13.6 13.4L15.8 19.2M8.5 12.2L10.5 9.5" stroke="var(--green)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "running":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="15" cy="5" r="2.1" fill="#fae7e4" stroke="var(--terracotta)" strokeWidth="1.6" />
          <path d="M7.5 10.5L11.5 8.5L15 10.5L18.5 9.5M12 12.5L9 16L6 16.8M13.5 12.5L15.5 15.8L14 19.5" stroke="var(--terracotta)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "cycling":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="6.5" cy="16.5" r="3.5" fill="#e2efef" stroke="var(--teal)" strokeWidth="1.7" />
          <circle cx="17.5" cy="16.5" r="3.5" fill="#e2efef" stroke="var(--teal)" strokeWidth="1.7" />
          <path d="M6.5 16.5L11 9.5H15.2L17.5 16.5M11 9.5L13 16.5H6.5M14.5 7H17" stroke="var(--green)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "strength-training":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="8.5" width="3.5" height="7" rx="1.3" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.6" />
          <rect x="17.5" y="8.5" width="3.5" height="7" rx="1.3" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.6" />
          <rect x="6.5" y="6.5" width="2.4" height="11" rx="1.1" fill="var(--green)" />
          <rect x="15.1" y="6.5" width="2.4" height="11" rx="1.1" fill="var(--green)" />
          <path d="M9 12H15" stroke="var(--terracotta)" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case "swimming":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="16.2" cy="7.5" r="2.1" fill="#e2efef" stroke="var(--teal)" strokeWidth="1.6" />
          <path d="M5.5 12.2L10.5 9.5L14.5 12.2M3.5 16.5C5.2 15.2 6.8 15.2 8.5 16.5C10.2 17.8 11.8 17.8 13.5 16.5C15.2 15.2 16.8 15.2 18.5 16.5C19.5 17.2 20.2 17.3 21 16.8" stroke="var(--teal)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "rollerblading":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M6.5 6.5V14.5H17.5C18.6 14.5 19.2 13.5 18.6 12.5L15.5 10.5L13 6.5H6.5Z" fill="#f8eed9" stroke="var(--clay)" strokeWidth="1.6" strokeLinejoin="round" />
          <circle cx="7.5" cy="18" r="1.6" fill="var(--green)" />
          <circle cx="12" cy="18" r="1.6" fill="var(--green)" />
          <circle cx="16.5" cy="18" r="1.6" fill="var(--green)" />
        </svg>
      );
    case "skiing":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="14.5" cy="5.5" r="2" fill="#e2efef" stroke="var(--teal)" strokeWidth="1.6" />
          <path d="M9.5 9.5L13.5 9L15 12.5L11 14.5M5 17.5L18.5 19.5C19.5 19.7 20.3 19.1 20.6 18.2M8.5 10.5L5.5 14.5" stroke="var(--teal)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "snowboarding":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="13" cy="5.2" r="2" fill="#efe8f0" stroke="var(--plum)" strokeWidth="1.6" />
          <path d="M8.5 9.8L12.8 9L16.5 10.8M11 12.8L9.5 16.5M14 12.8L15.2 16.5" stroke="var(--plum)" strokeWidth="1.7" strokeLinecap="round" />
          <rect x="4.5" y="16.8" width="15" height="2.8" rx="1.4" transform="rotate(8 12 18)" fill="#f8eed9" stroke="var(--plum)" strokeWidth="1.5" />
        </svg>
      );
    case "surfing":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M6.5 15.5C10.5 11.5 14.8 8.5 18.8 6.5C17.8 11 14.6 15 10.2 17.8C8.4 18.4 6.5 17.4 6.5 15.5Z" fill="#e2efef" stroke="var(--teal)" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M4 19.5C6.5 18 9 18 11.5 19.5C14 21 16.5 21 20 19" stroke="var(--green)" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case "skateboarding":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4.5 13.5C6 14.5 7.5 14.8 12 14.8C16.5 14.8 18 14.5 19.5 13.5" stroke="var(--clay)" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="8" cy="17.8" r="1.7" fill="#f8eed9" stroke="var(--green)" strokeWidth="1.5" />
          <circle cx="16" cy="17.8" r="1.7" fill="#f8eed9" stroke="var(--green)" strokeWidth="1.5" />
          <circle cx="12" cy="7" r="2" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.5" />
          <path d="M9.5 10.2H14.5L12 13.2" stroke="var(--green)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "flow-arts":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" fill="#efe8f0" stroke="var(--plum)" strokeWidth="1.5" strokeDasharray="3 2" />
          <path d="M6.5 14.5C8.5 8.5 15.5 15.5 17.5 9.5" stroke="var(--terracotta)" strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="6.5" cy="14.5" r="2" fill="var(--honey)" />
          <circle cx="17.5" cy="9.5" r="2" fill="var(--teal)" />
        </svg>
      );
    case "ecstatic-dancing":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="5.5" r="2.1" fill="#fae7e4" stroke="var(--terracotta)" strokeWidth="1.6" />
          <path d="M6 7.5L10.5 10.5L13.5 10.5L18 7M12 10.5V14.5L8.5 19.2M12 14.5L16 18.8" stroke="var(--terracotta)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="5.5" cy="13.5" r="1.2" fill="var(--honey)" />
          <circle cx="18.8" cy="13" r="1.2" fill="var(--green)" />
        </svg>
      );
  }
}

type ActivityLoggerProps = {
  userScope: string | null;
  todayDateKey: string;
  connectedWearables: readonly string[];
  initialServerActivities?: readonly LoggedActivity[];
  workoutAnalytics?: UserWorkoutAnalytics;
};

export default function ActivityLogger({
  userScope,
  todayDateKey,
  connectedWearables,
  initialServerActivities = [],
  workoutAnalytics,
}: ActivityLoggerProps) {
  const [selectedCategory, setSelectedCategory] = useState<ActivityCategoryId>("walking");
  const [durationInput, setDurationInput] = useState<string>("30");
  const [distanceInput, setDistanceInput] = useState<string>("1.8");
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnit>("mi");
  const [notesInput, setNotesInput] = useState<string>("");
  const [activities, setActivities] = useState<LoggedActivity[]>([]);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [statusWarning, setStatusWarning] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);

  const activitiesRef = useRef<LoggedActivity[]>(activities);

  useEffect(() => {
    activitiesRef.current = activities;
  }, [activities]);

  // Hydrate from localStorage + merge any server-loaded activities from GET /api/workouts.
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      const local = loadLocalActivityLogs(window.localStorage, userScope);
      const merged = saveLocalActivityLogs(
        deduplicateActivities([...initialServerActivities, ...local]),
        window.localStorage,
        userScope,
      );
      activitiesRef.current = merged;
      setActivities(merged);
    });
    return () => {
      active = false;
    };
  }, [initialServerActivities, userScope]);

  const activeCategoryDef = useMemo(
    () => getActivityCategory(selectedCategory) ?? ACTIVITY_CATEGORIES[0],
    [selectedCategory],
  );

  const primaryWearable = connectedWearables[0] || "Manual / Wearable Sync";

  const previewEstimate = useMemo(() => {
    const dur = Math.max(1, Math.min(600, Math.round(Number(durationInput) || activeCategoryDef.defaultDurationMin)));
    const dist = distanceInput.trim() ? Number(distanceInput) : null;
    return estimateActivityMetrics({
      category: selectedCategory,
      durationMinutes: dur,
      distance: dist !== null && Number.isFinite(dist) && dist > 0 ? dist : null,
      distanceUnit,
    });
  }, [activeCategoryDef.defaultDurationMin, distanceInput, distanceUnit, durationInput, selectedCategory]);

  const todayMetrics = useMemo(
    () =>
      computeDailyWearableActivityMetrics({
        activities,
        workoutAnalytics,
        todayDateKey,
        connectedWearables,
      }),
    [activities, connectedWearables, todayDateKey, workoutAnalytics],
  );

  const todayActivities = useMemo(
    () => activities.filter((item) => item.localDate === todayDateKey),
    [activities, todayDateKey],
  );

  function handleSelectCategory(catId: ActivityCategoryId) {
    setSelectedCategory(catId);
    const def = getActivityCategory(catId);
    if (def) {
      setDurationInput(String(def.defaultDurationMin));
      setDistanceInput(def.defaultDistanceMi !== null ? String(def.defaultDistanceMi) : "");
    }
    setStatusMessage("");
    setStatusWarning(false);
  }

  async function handleLogSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const dur = Math.max(1, Math.min(600, Math.round(Number(durationInput) || activeCategoryDef.defaultDurationMin)));
    const parsedDist = distanceInput.trim() ? Number(distanceInput) : null;
    const safeDist = parsedDist !== null && Number.isFinite(parsedDist) && parsedDist > 0
      ? Math.round(parsedDist * 100) / 100
      : null;

    const existingIds = new Set(activitiesRef.current.map((item) => item.id));
    let seq = activitiesRef.current.length + 1;
    let nextId = `act-${selectedCategory}-${todayDateKey}-${seq}`;
    while (existingIds.has(nextId)) {
      seq += 1;
      nextId = `act-${selectedCategory}-${todayDateKey}-${seq}`;
    }

    const est = estimateActivityMetrics({
      category: selectedCategory,
      durationMinutes: dur,
      distance: safeDist,
      distanceUnit,
    });

    const newActivity: LoggedActivity = {
      id: nextId,
      category: selectedCategory,
      label: activeCategoryDef.label,
      localDate: todayDateKey,
      durationMinutes: dur,
      distance: safeDist,
      distanceUnit,
      steps: est.steps,
      activeCalories: est.activeCalories,
      wearableSource: primaryWearable,
      ...(notesInput.trim() ? { notes: notesInput.trim().slice(0, 200) } : {}),
      loggedAtIso: new Date().toISOString(),
    };

    const nextList = saveLocalActivityLogs([newActivity, ...activitiesRef.current], window.localStorage, userScope);
    activitiesRef.current = nextList;
    setActivities(nextList);
    dispatchActivityLogsUpdated(nextList);
    setNotesInput("");
    setStatusWarning(false);

    if (!userScope) {
      setStatusMessage(`Logged ${newActivity.label} (${dur} min) on this device.`);
      return;
    }

    setSaving(true);
    setStatusMessage(`Syncing ${newActivity.label}...`);
    try {
      const response = await fetch("/api/workouts", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "activity",
          ...newActivity,
        }),
      });
      if (!response.ok) {
        setStatusWarning(true);
        setStatusMessage("Activity saved locally. Cloud sync failed — try again.");
        return;
      }
      setStatusMessage(
        `Logged ${newActivity.label} (${dur} min${safeDist ? ` · ${safeDist} ${distanceUnit}` : ""}) & synced to Today Hub.`,
      );
    } catch {
      setStatusWarning(true);
      setStatusMessage("Activity saved locally. Cloud sync unavailable.");
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveActivity(id: string) {
    const nextList = saveLocalActivityLogs(
      activitiesRef.current.filter((item) => item.id !== id),
      window.localStorage,
      userScope,
    );
    activitiesRef.current = nextList;
    setActivities(nextList);
    dispatchActivityLogsUpdated(nextList);
    setStatusMessage("Removed activity from today's log.");

    if (userScope) {
      void fetch(`/api/workouts?activityId=${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "same-origin",
      }).catch(() => {
        /* local removal already applied */
      });
    }
  }

  return (
    <section
      id="activity-hub"
      className="activity-logger-card"
      aria-label="Log daily movement and exercise activities"
      data-testid="activity-logger-hub"
    >
      <div className="activity-logger-head">
        <div>
          <p className="eyebrow">ACTIVITY &amp; MOVEMENT LOGGER · 12 CATEGORIES</p>
          <h2>Log any workout or outdoor activity</h2>
          <p className="group-hint">
            Tap an activity below to record duration and distance—steps, active minutes, and active calories sync live to your Today Hub.
          </p>
        </div>
        <div className="activity-wearable-summary">
          <span className="sh-status-badge tone-teal" data-testid="activity-wearable-pill">
            {connectedWearables.length > 0 ? `Synced: ${connectedWearables[0]}` : "Wearable ready"}
          </span>
          <span className="habit-count-pill" data-testid="activity-today-totals" aria-live="polite">
            {todayMetrics.steps.toLocaleString()} steps · {todayMetrics.activeMinutes} min · {todayMetrics.activeCalories} kcal
          </span>
        </div>
      </div>

      {/* 12 Samsung Health-style Activity Icon Buttons */}
      <div
        className="activity-category-grid"
        role="group"
        aria-label="Activity categories"
        data-testid="activity-category-grid"
      >
        {ACTIVITY_CATEGORIES.map((cat) => {
          const isSelected = selectedCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              aria-pressed={isSelected}
              className={isSelected ? "activity-icon-btn selected" : "activity-icon-btn"}
              data-testid={`activity-btn-${cat.id}`}
              onClick={() => handleSelectCategory(cat.id)}
            >
              <span className={`sh-mini-icon-box lg tone-${cat.tone}`} aria-hidden="true">
                <ActivityCategoryIcon category={cat.id} size={22} />
              </span>
              <strong>{cat.label}</strong>
            </button>
          );
        })}
      </div>

      {/* Duration & Distance Logging Form */}
      <form className="activity-log-form" onSubmit={(e) => void handleLogSubmit(e)} data-testid="activity-log-form">
        <div className="activity-form-selected-banner">
          <span className={`sh-mini-icon-box tone-${activeCategoryDef.tone}`} aria-hidden="true">
            <ActivityCategoryIcon category={activeCategoryDef.id} size={18} />
          </span>
          <div>
            <strong data-testid="activity-selected-label">{activeCategoryDef.label}</strong>
            <small>{activeCategoryDef.tagline}</small>
          </div>
          <span className="activity-estimate-pill" data-testid="activity-estimate-preview">
            Est. +{previewEstimate.steps.toLocaleString()} steps · {previewEstimate.activeCalories} kcal
          </span>
        </div>

        <div className="activity-form-fields">
          <label className="fasting-picker">
            Duration (minutes)
            <input
              type="number"
              min={1}
              max={600}
              required
              aria-label="Activity duration in minutes"
              data-testid="activity-duration-input"
              value={durationInput}
              onChange={(event) => setDurationInput(event.target.value)}
            />
          </label>

          <label className="fasting-picker">
            Distance {activeCategoryDef.supportsDistance ? "(recommended)" : "(optional)"}
            <div className="activity-distance-row">
              <input
                type="number"
                min={0}
                max={300}
                step="0.1"
                placeholder="e.g. 2.5"
                aria-label="Activity distance"
                data-testid="activity-distance-input"
                value={distanceInput}
                onChange={(event) => setDistanceInput(event.target.value)}
              />
              <select
                aria-label="Distance unit"
                data-testid="activity-distance-unit"
                value={distanceUnit}
                onChange={(event) => setDistanceUnit(event.target.value as DistanceUnit)}
              >
                <option value="mi">mi</option>
                <option value="km">km</option>
              </select>
            </div>
          </label>

          <label className="fasting-picker activity-notes-field">
            Notes (optional)
            <input
              type="text"
              placeholder="Trail loop, ocean swell, flow session..."
              aria-label="Activity notes"
              data-testid="activity-notes-input"
              value={notesInput}
              onChange={(event) => setNotesInput(event.target.value)}
            />
          </label>

          <button
            type="submit"
            className="primary-link activity-submit-btn"
            disabled={saving}
            data-testid="log-activity-submit"
          >
            {saving ? "Saving..." : `Log ${activeCategoryDef.shortLabel}`} <span aria-hidden="true">+</span>
          </button>
        </div>

        {statusMessage && (
          <p
            className={statusWarning ? "save-warning activity-status" : "save-confirmation activity-status"}
            aria-live="polite"
            data-testid="activity-log-status"
          >
            {statusMessage}
          </p>
        )}
      </form>

      {/* Today's Logged Activities */}
      {todayActivities.length > 0 && (
        <div className="activity-logged-section">
          <div className="activity-logged-head">
            <span className="module-tag">TODAY&apos;S LOGGED ACTIVITIES ({todayActivities.length})</span>
            <small>{todayDateKey}</small>
          </div>
          <ul className="activity-logged-list" data-testid="logged-activities-list">
            {todayActivities.map((item) => {
              const def = getActivityCategory(item.category);
              return (
                <li key={item.id} className="activity-logged-item" data-testid={`logged-activity-${item.category}`}>
                  <div className="activity-logged-left">
                    <span className={`sh-mini-icon-box tone-${def?.tone ?? "green"}`} aria-hidden="true">
                      <ActivityCategoryIcon category={item.category} size={17} />
                    </span>
                    <div>
                      <strong>{item.label}</strong>
                      <small>
                        {item.durationMinutes} min
                        {item.distance !== null ? ` · ${item.distance} ${item.distanceUnit}` : ""}
                        {item.steps > 0 ? ` · ${item.steps.toLocaleString()} steps` : ""}
                        {` · ${item.activeCalories} kcal · ${item.wearableSource}`}
                      </small>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="logged-meal-remove"
                    aria-label={`Remove ${item.label} activity`}
                    onClick={() => void handleRemoveActivity(item.id)}
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
