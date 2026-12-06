"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import {
  buildDailyMealPlan,
  calculateWindowDurations,
  computeFastingTimerStatus,
  DIETARY_EXCLUSION_LABELS,
  DIETARY_EXCLUSIONS,
  FASTING_WINDOW_DEFAULTS,
  loadMealPlanConfig,
  normalizeMealPlanConfig,
  pauseFastingTimer,
  resumeFastingTimer,
  saveMealPlanConfig,
  startFastingTimer,
  stopFastingTimer,
  type DietaryExclusion,
  type FastingWindowOption,
  type MealPlanConfig,
} from "../../lib/meals";
import { FASTING_WINDOWS, loadOnboardingProfile } from "../../lib/onboarding-profile";
import GroceryList from "../grocery/grocery-list";

type MealsApiResponse = {
  config?: MealPlanConfig;
  planVersion?: number;
  conflict?: boolean;
  current?: {
    config?: MealPlanConfig;
    planVersion?: number;
  };
};

export default function MealPlanner() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;
  const [config, setConfig] = useState<MealPlanConfig>(() => normalizeMealPlanConfig(undefined));
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [saveMessage, setSaveMessage] = useState<string>("");
  const [saveError, setSaveError] = useState<boolean>(false);

  const mountedRef = useRef(true);
  const userEditedRef = useRef(false);
  const latestConfigRef = useRef<MealPlanConfig>(config);
  const planVersionRef = useRef<number | null>(null);
  const savingRef = useRef(false);
  const pendingSaveRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Tick timer every second while a fast is active.
  useEffect(() => {
    if (config.fastingTimer.status !== "fasting") return;
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [config.fastingTimer.status]);

  useEffect(() => {
    if (!ready || userEditedRef.current) return;
    const controller = new AbortController();
    planVersionRef.current = null;

    async function hydrate() {
      const localSaved = loadMealPlanConfig(localStorage, userScope);
      const onboarding = loadOnboardingProfile(localStorage, userScope);

      if (userScope) {
        try {
          const response = await fetch("/api/meals", {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (response.ok) {
            const data = await response.json() as MealsApiResponse;
            if (!controller.signal.aborted) {
              if (typeof data.planVersion === "number") {
                planVersionRef.current = data.planVersion;
              }
              if (!userEditedRef.current && data.config) {
                const serverNormalized = normalizeMealPlanConfig(data.config);
                // If local storage has a newer timer/config timestamp while server has version 0, keep local.
                const chosen =
                  localSaved &&
                  data.planVersion === 0 &&
                  Date.parse(localSaved.fastingTimer.updatedAtIso) > Date.parse(serverNormalized.fastingTimer.updatedAtIso)
                    ? localSaved
                    : serverNormalized;
                const cached = saveMealPlanConfig(chosen, localStorage, userScope);
                latestConfigRef.current = cached;
                setConfig(cached);
                setNowMs(Date.now());
                return;
              }
            }
          }
        } catch {
          /* fall back to local storage */
        }
      }

      if (controller.signal.aborted || userEditedRef.current) return;
      if (localSaved) {
        latestConfigRef.current = localSaved;
        setConfig(localSaved);
      } else {
        const fw = onboarding.fastingWindow as FastingWindowOption;
        const defaults = FASTING_WINDOW_DEFAULTS[fw] ?? FASTING_WINDOW_DEFAULTS["16:8"];
        const bootstrapped = normalizeMealPlanConfig({
          fastingWindow: fw,
          eatingStartTime: defaults.startTime,
          eatingEndTime: defaults.endTime,
          groceryStores: onboarding.groceryStores,
        });
        latestConfigRef.current = bootstrapped;
        setConfig(bootstrapped);
      }
      setNowMs(Date.now());
    }

    void hydrate();
    return () => {
      controller.abort();
    };
  }, [ready, userScope]);

  const syncToServer = useCallback(
    async (snapshot: MealPlanConfig): Promise<{ ok: boolean; config?: MealPlanConfig }> => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const payload: Record<string, unknown> = { config: snapshot };
        if (planVersionRef.current !== null) {
          payload.expectedVersion = planVersionRef.current;
        }

        const response = await fetch("/api/meals", {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await response.json().catch(() => null) as MealsApiResponse | null;

        if (response.status === 409 && attempt === 0) {
          planVersionRef.current = typeof data?.current?.planVersion === "number" ? data.current.planVersion : null;
          continue;
        }

        if (!response.ok) return { ok: false };
        if (typeof data?.planVersion === "number") {
          planVersionRef.current = data.planVersion;
        }
        return { ok: true, config: data?.config ? normalizeMealPlanConfig(data.config) : snapshot };
      }
      return { ok: false };
    },
    [],
  );

  const flushPersist = useCallback(async () => {
    const normalized = saveMealPlanConfig(latestConfigRef.current, localStorage, userScope);
    latestConfigRef.current = normalized;

    if (!userScope) {
      setSaveError(false);
      setSaveMessage("Meal plan & timer saved on this device.");
      return;
    }

    if (savingRef.current) {
      pendingSaveRef.current = true;
      return;
    }

    savingRef.current = true;
    setSaveError(false);
    setSaveMessage("Syncing meal plan...");

    try {
      do {
        pendingSaveRef.current = false;
        const snapshot = saveMealPlanConfig(latestConfigRef.current, localStorage, userScope);
        let result: { ok: boolean; config?: MealPlanConfig };
        try {
          result = await syncToServer(snapshot);
        } catch {
          result = { ok: false };
        }
        if (!mountedRef.current) return;

        if (result.ok) {
          const synced = result.config ?? snapshot;
          saveMealPlanConfig(synced, localStorage, userScope);
          if (!pendingSaveRef.current) {
            setSaveError(false);
            setSaveMessage("Meal plan & timer synced.");
          }
        } else if (!pendingSaveRef.current) {
          setSaveError(true);
          setSaveMessage("Saved on this device. Cloud sync could not complete — try saving again.");
        }
      } while (pendingSaveRef.current && mountedRef.current);
    } finally {
      savingRef.current = false;
    }
  }, [syncToServer, userScope]);

  const applyConfigUpdate = useCallback(
    (updater: (current: MealPlanConfig) => MealPlanConfig, persistImmediately = false) => {
      userEditedRef.current = true;
      setSaveMessage("");
      setSaveError(false);
      const next = normalizeMealPlanConfig(updater(latestConfigRef.current));
      latestConfigRef.current = next;
      saveMealPlanConfig(next, localStorage, userScope);
      setConfig(next);
      if (persistImmediately) {
        void flushPersist();
      }
    },
    [flushPersist, userScope],
  );

  const mealPlan = useMemo(() => buildDailyMealPlan(config), [config]);
  const timerStatus = useMemo(() => computeFastingTimerStatus(config.fastingTimer, nowMs), [config.fastingTimer, nowMs]);

  function handleWindowChange(nextWindow: FastingWindowOption) {
    const preset = FASTING_WINDOW_DEFAULTS[nextWindow];
    applyConfigUpdate((current) => ({
      ...current,
      fastingWindow: nextWindow,
      eatingStartTime: nextWindow === "Custom" ? current.eatingStartTime : preset.startTime,
      eatingEndTime: nextWindow === "Custom" ? current.eatingEndTime : preset.endTime,
      fastingTimer:
        current.fastingTimer.status === "eating"
          ? { ...current.fastingTimer, targetDurationHours: preset.fastingHours }
          : current.fastingTimer,
    }));
  }

  function toggleExclusion(exclusion: DietaryExclusion) {
    applyConfigUpdate((current) => {
      const exists = current.dietaryExclusions.includes(exclusion);
      return {
        ...current,
        dietaryExclusions: exists
          ? current.dietaryExclusions.filter((item) => item !== exclusion)
          : [...current.dietaryExclusions, exclusion],
      };
    });
  }

  function handleStartFast() {
    const now = Date.now();
    setNowMs(now);
    const { fastingHours } = calculateWindowDurations(config.fastingWindow, config.eatingStartTime, config.eatingEndTime);
    applyConfigUpdate(
      (current) => ({ ...current, fastingTimer: startFastingTimer(fastingHours, now) }),
      true,
    );
  }

  function handlePauseFast() {
    const now = Date.now();
    setNowMs(now);
    applyConfigUpdate(
      (current) => ({ ...current, fastingTimer: pauseFastingTimer(current.fastingTimer, now) }),
      true,
    );
  }

  function handleResumeFast() {
    const now = Date.now();
    setNowMs(now);
    applyConfigUpdate(
      (current) => ({ ...current, fastingTimer: resumeFastingTimer(current.fastingTimer, now) }),
      true,
    );
  }

  function handleEndFast() {
    const now = Date.now();
    setNowMs(now);
    const { fastingHours } = calculateWindowDurations(config.fastingWindow, config.eatingStartTime, config.eatingEndTime);
    applyConfigUpdate(
      (current) => ({ ...current, fastingTimer: stopFastingTimer(fastingHours, now) }),
      true,
    );
  }

  return (
    <main className="page-shell subpage-shell">
      <section className="subpage-panel meal-planner-panel">
        <p className="eyebrow">NUTRITION</p>
        <h1>Feel good about your fuel.</h1>
        <p className="hero-copy">
          Align your eating window, calorie and macro targets, dietary exclusions, and live fasting timer—synced across every reload.
        </p>

        <section className="fasting-timer-card" aria-label="Fasting timer and eating window">
          <div className="fasting-timer-head">
            <div>
              <span className="module-tag">
                EATING WINDOW · {mealPlan.fastingHours}H FAST / {mealPlan.eatingHours}H EAT
              </span>
              <h2 data-testid="fasting-timer-status" aria-live="polite">
                {timerStatus.status === "fasting"
                  ? timerStatus.isComplete
                    ? "Fast goal complete"
                    : "Fasting in progress"
                  : timerStatus.status === "paused"
                    ? "Fast paused"
                    : "Eating window open"}
              </h2>
              <p className="group-hint">
                Window: {config.eatingStartTime} – {config.eatingEndTime}
              </p>
            </div>
            <div className="timer-readout" role="timer" aria-live="off" aria-label="Fasting countdown timer">
              <strong data-testid="fasting-timer-remaining">{timerStatus.formattedRemaining}</strong>
              <small>
                Elapsed: {timerStatus.formattedElapsed} ({timerStatus.progressPercent}%)
              </small>
            </div>
          </div>

          <div className="timer-controls" role="group" aria-label="Fasting timer controls">
            {timerStatus.status === "eating" && (
              <button type="button" className="primary-link" onClick={handleStartFast}>
                Start {mealPlan.fastingHours}h fast
              </button>
            )}
            {timerStatus.status === "fasting" && (
              <>
                <button type="button" className="frequency-option" onClick={handlePauseFast}>
                  Pause fast
                </button>
                <button type="button" className="primary-link" onClick={handleEndFast}>
                  End fast
                </button>
              </>
            )}
            {timerStatus.status === "paused" && (
              <>
                <button type="button" className="primary-link" onClick={handleResumeFast}>
                  Resume fast
                </button>
                <button type="button" className="frequency-option" onClick={handleEndFast}>
                  End fast
                </button>
              </>
            )}
          </div>

          <div className="onboarding-field-row meal-window-fields">
            <label className="fasting-picker">
              Fasting protocol
              <select
                aria-label="Fasting protocol"
                value={config.fastingWindow}
                onChange={(event) => handleWindowChange(event.target.value as FastingWindowOption)}
              >
                {FASTING_WINDOWS.map((window) => (
                  <option key={window} value={window}>{window}</option>
                ))}
              </select>
            </label>
            <label className="fasting-picker">
              Eating window start
              <input
                type="time"
                aria-label="Eating window start"
                value={config.eatingStartTime}
                onChange={(event) =>
                  applyConfigUpdate((current) => ({
                    ...current,
                    fastingWindow: "Custom",
                    eatingStartTime: event.target.value,
                  }))
                }
              />
            </label>
            <label className="fasting-picker">
              Eating window end
              <input
                type="time"
                aria-label="Eating window end"
                value={config.eatingEndTime}
                onChange={(event) =>
                  applyConfigUpdate((current) => ({
                    ...current,
                    fastingWindow: "Custom",
                    eatingEndTime: event.target.value,
                  }))
                }
              />
            </label>
          </div>
        </section>

        <section className="onboarding-group" aria-labelledby="meal-targets-heading">
          <p className="eyebrow">CALORIE &amp; MACRO TARGETS</p>
          <h2 id="meal-targets-heading">Dial in your daily nutrition targets.</h2>
          <div className="macro-inputs-grid">
            <label className="fasting-picker">
              Calories (kcal)
              <input
                type="number"
                min={1200}
                max={4500}
                step={50}
                aria-label="Calorie target"
                value={config.macroTargets.calories}
                onChange={(event) =>
                  applyConfigUpdate((current) => ({
                    ...current,
                    macroTargets: { ...current.macroTargets, calories: Number(event.target.value) || 2000 },
                  }))
                }
              />
            </label>
            <label className="fasting-picker">
              Protein (g)
              <input
                type="number"
                min={20}
                max={400}
                step={5}
                aria-label="Protein target"
                value={config.macroTargets.proteinG}
                onChange={(event) =>
                  applyConfigUpdate((current) => ({
                    ...current,
                    macroTargets: { ...current.macroTargets, proteinG: Number(event.target.value) || 140 },
                  }))
                }
              />
            </label>
            <label className="fasting-picker">
              Carbs (g)
              <input
                type="number"
                min={0}
                max={700}
                step={5}
                aria-label="Carbs target"
                value={config.macroTargets.carbsG}
                onChange={(event) =>
                  applyConfigUpdate((current) => ({
                    ...current,
                    macroTargets: { ...current.macroTargets, carbsG: Number(event.target.value) || 210 },
                  }))
                }
              />
            </label>
            <label className="fasting-picker">
              Fat (g)
              <input
                type="number"
                min={15}
                max={250}
                step={5}
                aria-label="Fat target"
                value={config.macroTargets.fatG}
                onChange={(event) =>
                  applyConfigUpdate((current) => ({
                    ...current,
                    macroTargets: { ...current.macroTargets, fatG: Number(event.target.value) || 65 },
                  }))
                }
              />
            </label>
          </div>

          <div className="volume-summary-grid meal-totals-grid" aria-label="Planned macro summary" aria-live="polite">
            <div className="volume-card">
              <span className="module-tag">PLANNED CALORIES</span>
              <strong data-testid="planned-calories">{mealPlan.totals.calories} kcal</strong>
              <small>Target: {mealPlan.targets.calories} kcal</small>
            </div>
            <div className="volume-card">
              <span className="module-tag">PROTEIN / CARBS</span>
              <strong>{mealPlan.totals.proteinG}g P · {mealPlan.totals.carbsG}g C</strong>
              <small>Target: {mealPlan.targets.proteinG}g P · {mealPlan.targets.carbsG}g C</small>
            </div>
            <div className="volume-card">
              <span className="module-tag">HEALTHY FATS</span>
              <strong>{mealPlan.totals.fatG}g F</strong>
              <small>Target: {mealPlan.targets.fatG}g F</small>
            </div>
          </div>
        </section>

        <section className="onboarding-group" aria-labelledby="meal-exclusions-heading">
          <p className="eyebrow">DIETARY EXCLUSIONS</p>
          <h2 id="meal-exclusions-heading">Filter meals automatically for allergies and preferences.</h2>
          <div className="choice-grid" role="group" aria-label="Dietary exclusions">
            {DIETARY_EXCLUSIONS.map((exclusion) => (
              <label key={exclusion} className="choice-chip">
                <input
                  type="checkbox"
                  checked={config.dietaryExclusions.includes(exclusion)}
                  onChange={() => toggleExclusion(exclusion)}
                />
                {DIETARY_EXCLUSION_LABELS[exclusion]}
              </label>
            ))}
          </div>
        </section>

        <section className="onboarding-group" aria-labelledby="meal-schedule-heading">
          <p className="eyebrow">TODAY&apos;S EATING-WINDOW SCHEDULE</p>
          <h2 id="meal-schedule-heading">Meals scaled to your targets.</h2>
          <div className="meal-schedule-list" data-testid="meal-schedule-list">
            {mealPlan.schedule.map((meal) => {
              const mealHeadingId = `meal-heading-${meal.slot}-${meal.recipeId}`;
              return (
                <article key={`${meal.slot}-${meal.recipeId}`} className="meal-card" aria-labelledby={mealHeadingId}>
                  <div className="meal-card-head">
                    <div>
                      <span className="module-tag">{meal.time} · {meal.slot.toUpperCase()}</span>
                      <h3 id={mealHeadingId}>{meal.name}</h3>
                    </div>
                    <div className="day-volume-badge">
                      <span>{meal.calories} kcal</span>
                      <small>{meal.servings}× portion</small>
                    </div>
                  </div>
                  <p className="meal-macros">
                    Protein {meal.proteinG}g · Carbs {meal.carbsG}g · Fat {meal.fatG}g
                  </p>
                  <p className="meal-ingredients">Ingredients: {meal.ingredients.join(", ")}</p>
                </article>
              );
            })}
          </div>
        </section>

        <GroceryList config={config} userScope={userScope} />

        <div className="onboarding-actions">
          <button type="button" className="primary-link" onClick={() => void flushPersist()}>
            Save meal plan <span aria-hidden="true">↗</span>
          </button>
          {saveMessage && (
            <span role="status" className={saveError ? "save-warning" : "save-confirmation"}>
              {saveMessage}
            </span>
          )}
        </div>
        <Link className="text-link" href="/">← Back to dashboard</Link>
      </section>
    </main>
  );
}
