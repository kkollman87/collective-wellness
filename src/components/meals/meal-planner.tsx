"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import {
  buildDailyMealPlan,
  calculateWindowDurations,
  computeFastingTimerStatus,
  computeLocalWindowPhase,
  DIETARY_EXCLUSION_LABELS,
  DIETARY_EXCLUSIONS,
  FASTING_TIME_BLOCK_PRESETS,
  FASTING_WINDOW_DEFAULTS,
  formatMinutesAsHoursMinutes,
  loadMealPlanConfig,
  normalizeMealPlanConfig,
  pauseFastingTimer,
  resumeFastingTimer,
  saveMealPlanConfig,
  startFastingTimer,
  stopFastingTimer,
  type DietaryExclusion,
  type FastingTimeBlockPreset,
  type FastingWindowOption,
  type MealPlanConfig,
  type ScheduledMeal,
} from "../../lib/meals";
import {
  computeLoggedNutritionTotals,
  getLocalClockTimeNow,
  getLocalDateKeyNow,
  GLASS_OUNCES,
  loadLocalNutritionLog,
  normalizeDailyNutritionLog,
  saveLocalNutritionLog,
  type DailyNutritionLog,
  type LoggedMealEntry,
} from "../../lib/nutrition-log";
import {
  loadOnboardingProfile,
  saveOnboardingProfile,
  type OnboardingProfile,
} from "../../lib/onboarding-profile";
import {
  formatClockTime,
  formatFastingWindowLabel,
  formatIsoTimestamp,
  formatTimeRange,
  QUESTIONNAIRE_FASTING_WINDOW_ORDER,
} from "../../lib/time-format";
import { useTimeFormat } from "../../lib/use-time-format";
import GroceryList from "../grocery/grocery-list";
import RecipeAdvisor from "./RecipeAdvisor";

type MealsApiResponse = {
  config?: MealPlanConfig;
  planVersion?: number;
  conflict?: boolean;
  current?: {
    config?: MealPlanConfig;
    planVersion?: number;
  };
};

type NutritionLogApiResponse = {
  log?: DailyNutritionLog;
};

export default function MealPlanner() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;
  const timeFormat = useTimeFormat();
  const [config, setConfig] = useState<MealPlanConfig>(() => normalizeMealPlanConfig(undefined));
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [saveMessage, setSaveMessage] = useState<string>("");
  const [saveError, setSaveError] = useState<boolean>(false);

  const [todayDateKey, setTodayDateKey] = useState<string>(() => getLocalDateKeyNow());
  const [nutritionLog, setNutritionLog] = useState<DailyNutritionLog>(() =>
    normalizeDailyNutritionLog({ localDate: getLocalDateKeyNow() }, getLocalDateKeyNow()),
  );
  const [logFeedback, setLogFeedback] = useState<string>("");
  const [showCustomMealForm, setShowCustomMealForm] = useState<boolean>(false);
  const [customMealName, setCustomMealName] = useState<string>("");
  const [customMealCalories, setCustomMealCalories] = useState<string>("450");
  const [customMealProtein, setCustomMealProtein] = useState<string>("32");
  const [customMealCarbs, setCustomMealCarbs] = useState<string>("45");
  const [customMealFat, setCustomMealFat] = useState<string>("14");

  const mountedRef = useRef(true);
  const userEditedRef = useRef(false);
  const userLoggedRef = useRef(false);
  const latestConfigRef = useRef<MealPlanConfig>(config);
  const latestLogRef = useRef<DailyNutritionLog>(nutritionLog);
  const planVersionRef = useRef<number | null>(null);
  const savingRef = useRef(false);
  const pendingSaveRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    const onProfileUpdated = (event: Event) => {
      const detail = (event as CustomEvent<OnboardingProfile>).detail;
      if (!detail || typeof detail !== "object") return;
      const mergedStores = Array.isArray(detail.groceryStores) ? detail.groceryStores : [];
      if (mergedStores.length > 0) {
        const next = normalizeMealPlanConfig({
          ...latestConfigRef.current,
          groceryStores: mergedStores,
        });
        latestConfigRef.current = next;
        setConfig(next);
      }
    };
    window.addEventListener("collective-wellness:profile-updated", onProfileUpdated);
    return () => {
      mountedRef.current = false;
      window.removeEventListener("collective-wellness:profile-updated", onProfileUpdated);
    };
  }, []);

  // Refresh local clock periodically so the active time-block marker stays live.
  useEffect(() => {
    const intervalMs = config.fastingTimer.status === "fasting" ? 1000 : 30_000;
    const interval = window.setInterval(() => {
      const currentNow = Date.now();
      setNowMs(currentNow);
      const nextDateKey = getLocalDateKeyNow(new Date(currentNow));
      setTodayDateKey((prev) => (prev === nextDateKey ? prev : nextDateKey));
    }, intervalMs);
    return () => window.clearInterval(interval);
  }, [config.fastingTimer.status]);

  // Hydrate meal plan config from DB + localStorage.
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

  // Hydrate today's meal & hydration logs from localStorage + DB.
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    userLoggedRef.current = false;

    async function hydrateLog() {
      const localLog = loadLocalNutritionLog(localStorage, todayDateKey, userScope);
      if (!controller.signal.aborted && !userLoggedRef.current) {
        latestLogRef.current = localLog;
        setNutritionLog(localLog);
      }

      if (!userScope) return;
      try {
        const response = await fetch(`/api/nutrition/log?date=${encodeURIComponent(todayDateKey)}`, {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.ok) {
          const data = await response.json() as NutritionLogApiResponse;
          if (!controller.signal.aborted && !userLoggedRef.current && data.log) {
            const serverLog = normalizeDailyNutritionLog(data.log, todayDateKey);
            const serverHasData = serverLog.waterOz > 0 || serverLog.meals.length > 0;
            const localHasData = localLog.waterOz > 0 || localLog.meals.length > 0;
            const chosen =
              serverHasData &&
              (!localHasData || Date.parse(serverLog.updatedAt) >= Date.parse(localLog.updatedAt))
                ? serverLog
                : localLog;
            const persisted = saveLocalNutritionLog(chosen, localStorage, todayDateKey, userScope);
            latestLogRef.current = persisted;
            setNutritionLog(persisted);
          }
        }
      } catch {
        /* stay on local log */
      }
    }

    void hydrateLog();
    return () => {
      controller.abort();
    };
  }, [ready, todayDateKey, userScope]);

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

  const updateNutritionLog = useCallback(
    (updater: (current: DailyNutritionLog) => DailyNutritionLog, feedbackText: string) => {
      userLoggedRef.current = true;
      const next = saveLocalNutritionLog(
        {
          ...updater(latestLogRef.current),
          localDate: todayDateKey,
          updatedAt: new Date().toISOString(),
        },
        localStorage,
        todayDateKey,
        userScope,
      );
      latestLogRef.current = next;
      setNutritionLog(next);
      setLogFeedback(feedbackText);

      if (userScope) {
        void fetch("/api/nutrition/log", {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ log: next }),
        }).catch(() => {
          /* local log already persisted */
        });
      }
    },
    [todayDateKey, userScope],
  );

  const mealPlan = useMemo(() => buildDailyMealPlan(config), [config]);
  const timerStatus = useMemo(() => computeFastingTimerStatus(config.fastingTimer, nowMs), [config.fastingTimer, nowMs]);
  const localWindow = useMemo(
    () => computeLocalWindowPhase(config.eatingStartTime, config.eatingEndTime, new Date(nowMs), timeFormat),
    [config.eatingStartTime, config.eatingEndTime, nowMs, timeFormat],
  );
  const loggedTotals = useMemo(() => computeLoggedNutritionTotals(nutritionLog), [nutritionLog]);
  const loggedRecipeIds = useMemo(
    () => new Set(nutritionLog.meals.map((item) => item.recipeId).filter((id): id is string => Boolean(id))),
    [nutritionLog.meals],
  );
  const calorieProgressPercent =
    config.macroTargets.calories > 0
      ? Math.min(100, Math.round((loggedTotals.calories / config.macroTargets.calories) * 100))
      : 0;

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

  function handlePresetTimeBlock(preset: FastingTimeBlockPreset) {
    applyConfigUpdate((current) => ({
      ...current,
      fastingWindow: preset.fastingWindow,
      eatingStartTime: preset.eatingStartTime,
      eatingEndTime: preset.eatingEndTime,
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

  function handleLogHydration(deltaOz: number) {
    const nowClock = getLocalClockTimeNow(new Date());
    const prevOz = latestLogRef.current.waterOz;
    const nextOz = Math.min(320, Math.max(0, prevOz + deltaOz));
    const goalOz = latestLogRef.current.waterGoalOz;

    updateNutritionLog(
      (current) => ({
        ...current,
        waterOz: nextOz,
        lastHydrationAt: deltaOz > 0 ? nowClock : current.lastHydrationAt,
      }),
      deltaOz > 0
        ? `Logged +${deltaOz} oz water (${nextOz} / ${goalOz} oz today).`
        : `Updated hydration to ${nextOz} oz today.`,
    );

    if (userScope && prevOz < goalOz && nextOz >= goalOz) {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      void fetch("/api/habits", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          habitKey: "hydration",
          localDate: todayDateKey,
          completed: true,
          timezone: tz,
        }),
      }).catch(() => {
        /* non-blocking habit sync */
      });
    }
  }

  function handleResetHydration() {
    updateNutritionLog(
      (current) => ({
        ...current,
        waterOz: 0,
        lastHydrationAt: null,
      }),
      "Hydration log reset for today.",
    );
  }

  function handleToggleScheduledMeal(meal: ScheduledMeal) {
    const alreadyLogged = latestLogRef.current.meals.some((entry) => entry.recipeId === meal.recipeId);
    if (alreadyLogged) {
      updateNutritionLog(
        (current) => ({
          ...current,
          meals: current.meals.filter((entry) => entry.recipeId !== meal.recipeId),
        }),
        `Removed "${meal.name}" from today's intake log.`,
      );
      return;
    }

    const existingIds = new Set(latestLogRef.current.meals.map((item) => item.id));
    let seq = latestLogRef.current.meals.length + 1;
    let nextId = `scheduled-${meal.recipeId}-${todayDateKey}-${seq}`;
    while (existingIds.has(nextId)) {
      seq += 1;
      nextId = `scheduled-${meal.recipeId}-${todayDateKey}-${seq}`;
    }
    const entry: LoggedMealEntry = {
      id: nextId,
      recipeId: meal.recipeId,
      name: meal.name,
      slot: meal.slot,
      calories: meal.calories,
      proteinG: meal.proteinG,
      carbsG: meal.carbsG,
      fatG: meal.fatG,
      loggedAt: getLocalClockTimeNow(new Date()),
    };
    updateNutritionLog(
      (current) => ({ ...current, meals: [...current.meals, entry] }),
      `Logged "${meal.name}" (${meal.calories} kcal · ${meal.proteinG}g P).`,
    );
  }

  function handleQuickLogMeal(preset: { name: string; slot: string; calories: number; proteinG: number; carbsG: number; fatG: number }) {
    const existingIds = new Set(latestLogRef.current.meals.map((item) => item.id));
    let seq = latestLogRef.current.meals.length + 1;
    let nextId = `quick-${todayDateKey}-${seq}`;
    while (existingIds.has(nextId)) {
      seq += 1;
      nextId = `quick-${todayDateKey}-${seq}`;
    }
    const entry: LoggedMealEntry = {
      id: nextId,
      recipeId: null,
      name: preset.name,
      slot: preset.slot,
      calories: preset.calories,
      proteinG: preset.proteinG,
      carbsG: preset.carbsG,
      fatG: preset.fatG,
      loggedAt: getLocalClockTimeNow(new Date()),
    };
    updateNutritionLog(
      (current) => ({ ...current, meals: [...current.meals, entry] }),
      `Logged "${preset.name}" (${preset.calories} kcal).`,
    );
  }

  function handleCustomMealSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanedName = customMealName.trim();
    if (!cleanedName) return;
    handleQuickLogMeal({
      name: cleanedName,
      slot: "Custom meal",
      calories: Math.max(0, Math.round(Number(customMealCalories) || 0)),
      proteinG: Math.max(0, Math.round(Number(customMealProtein) || 0)),
      carbsG: Math.max(0, Math.round(Number(customMealCarbs) || 0)),
      fatG: Math.max(0, Math.round(Number(customMealFat) || 0)),
    });
    setCustomMealName("");
    setShowCustomMealForm(false);
  }

  function handleRemoveLoggedMeal(id: string) {
    updateNutritionLog(
      (current) => ({
        ...current,
        meals: current.meals.filter((entry) => entry.id !== id),
      }),
      "Removed meal from today's log.",
    );
  }

  function handleAddGroceryStoreTwoWay(storeName: string) {
    const clean = storeName.trim().replace(/\s+/g, " ").slice(0, 60);
    if (!clean) return;
    applyConfigUpdate((current) => {
      if (current.groceryStores.some((item) => item.toLowerCase() === clean.toLowerCase())) {
        return current;
      }
      return {
        ...current,
        groceryStores: [...current.groceryStores, clean].slice(0, 16),
      };
    }, true);

    const existingOnboarding = loadOnboardingProfile(window.localStorage, userScope);
    if (!existingOnboarding.groceryStores.some((item) => item.toLowerCase() === clean.toLowerCase())) {
      const updatedOnboarding = saveOnboardingProfile(
        {
          ...existingOnboarding,
          groceryStores: [...existingOnboarding.groceryStores, clean].slice(0, 16),
        },
        window.localStorage,
        userScope,
      );
      window.dispatchEvent(
        new CustomEvent<OnboardingProfile>("collective-wellness:profile-updated", {
          detail: updatedOnboarding,
        }),
      );
      if (userScope) {
        void fetch("/api/settings", {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ onboardingProfile: updatedOnboarding }),
        }).catch(() => undefined);
      }
    }
  }

  const activeFastStartLabel = formatIsoTimestamp(config.fastingTimer.startedAtIso, timeFormat);
  const activeFastEndLabel = formatIsoTimestamp(config.fastingTimer.targetEndAtIso, timeFormat);
  const timerRemainingHoursMins = formatMinutesAsHoursMinutes(Math.ceil(timerStatus.remainingMs / 60_000));

  return (
    <main className="page-shell subpage-shell">
      <section className="subpage-panel meal-planner-panel">
        <p className="eyebrow">NUTRITION</p>
        <h1>Feel good about your fuel.</h1>
        <p className="hero-copy">
          Pick a clear local eating &amp; fasting time block or choose your own start and stop times, log meals and water in one tap, and keep your smart grocery list synced across sessions.
        </p>

        {/* Clear Local Fasting Window Time Blocks */}
        <section className="fasting-timer-card" aria-label="Fasting window time blocks">
          <div className="fasting-timer-head">
            <div>
              <span className="module-tag">
                LOCAL TIME BLOCK · {mealPlan.fastingHours}H FAST / {mealPlan.eatingHours}H EAT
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
              <p className="group-hint" data-testid="fasting-local-phase-summary">
                Now · {localWindow.currentTimeLabel} — {localWindow.nextTransitionLabel}
              </p>
            </div>

            <div className="timer-readout" role="timer" aria-live="off" aria-label="Fasting countdown timer">
              <strong data-testid="fasting-timer-remaining">
                {timerStatus.status === "eating"
                  ? localWindow.eatingRangeLabel
                  : timerStatus.isComplete
                    ? "Fast complete"
                    : `${timerRemainingHoursMins} left`}
              </strong>
              <small>
                {timerStatus.status === "eating"
                  ? `Fasting: ${localWindow.fastingRangeLabel}`
                  : activeFastStartLabel && activeFastEndLabel
                    ? `${activeFastStartLabel} → ${activeFastEndLabel} (${timerStatus.progressPercent}%)`
                    : `${timerStatus.progressPercent}% complete`}
              </small>
            </div>
          </div>

          {/* Two Clear Time-Block Cards: Eating Window & Fasting Window */}
          <div className="time-blocks-grid" data-testid="fasting-time-block">
            <div
              className={localWindow.inEatingWindow ? "time-block-card eating active" : "time-block-card eating"}
              data-testid="eating-window-block"
            >
              <div className="time-block-card-top">
                <span className="eyebrow">EATING WINDOW</span>
                {localWindow.inEatingWindow && <span className="time-block-live-pill">Active now</span>}
              </div>
              <strong data-testid="eating-window-range">{localWindow.eatingRangeLabel}</strong>
              <small>{mealPlan.eatingHours}h local eating block</small>
            </div>

            <div
              className={!localWindow.inEatingWindow ? "time-block-card fasting active" : "time-block-card fasting"}
              data-testid="fasting-window-block"
            >
              <div className="time-block-card-top">
                <span className="eyebrow">FASTING WINDOW</span>
                {!localWindow.inEatingWindow && <span className="time-block-live-pill">Active now</span>}
              </div>
              <strong data-testid="fasting-window-range">{localWindow.fastingRangeLabel}</strong>
              <small>{mealPlan.fastingHours}h local fasting block</small>
            </div>
          </div>

          {/* 24-Hour Local Timeline Bar */}
          <div className="fasting-timeline-wrap" data-testid="fasting-timeline-bar" aria-label="24-hour eating and fasting schedule bar">
            <div className="fasting-timeline-track">
              {localWindow.eatingSegments.map((seg, idx) => (
                <span
                  key={idx}
                  className="fasting-timeline-eat-seg"
                  style={{ left: `${seg.startPercent}%`, width: `${seg.widthPercent}%` }}
                />
              ))}
              <span
                className="fasting-timeline-now"
                style={{ left: `${localWindow.nowPercent}%` }}
                title={`Current local time: ${localWindow.currentTimeLabel}`}
              />
            </div>
            <div className="fasting-timeline-ticks" aria-hidden="true">
              {timeFormat === "24h" ? (
                <>
                  <span>00:00</span>
                  <span>06:00</span>
                  <span>12:00</span>
                  <span>18:00</span>
                  <span>24:00</span>
                </>
              ) : (
                <>
                  <span>12 AM</span>
                  <span>6 AM</span>
                  <span>12 PM</span>
                  <span>6 PM</span>
                  <span>12 AM</span>
                </>
              )}
            </div>
          </div>

          {/* Preset Fasting Window Time Blocks */}
          <div className="time-block-presets">
            <span className="time-block-presets-label">Quick time blocks (or set your own start &amp; stop below):</span>
            <div className="time-block-preset-list" role="group" aria-label="Fasting window presets" data-testid="fasting-window-presets">
              {FASTING_TIME_BLOCK_PRESETS.map((preset) => {
                const isSelected =
                  config.eatingStartTime === preset.eatingStartTime &&
                  config.eatingEndTime === preset.eatingEndTime;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isSelected}
                    className={isSelected ? "frequency-option selected time-block-preset-btn" : "frequency-option time-block-preset-btn"}
                    data-testid={`preset-${preset.id}`}
                    onClick={() => handlePresetTimeBlock(preset)}
                  >
                    <strong>
                      {formatTimeRange(
                        preset.eatingStartTime,
                        preset.eatingEndTime,
                        timeFormat,
                        timeFormat === "24h" ? " - " : " to ",
                      )}
                    </strong>
                    <small>{preset.windowLabel}</small>
                  </button>
                );
              })}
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
                {QUESTIONNAIRE_FASTING_WINDOW_ORDER.map((window) => (
                  <option key={window} value={window}>
                    {formatFastingWindowLabel(window, timeFormat)}
                  </option>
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
              Eating window stop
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

        {/* Live Interactive Meal & Hydration Logging Panel */}
        <section
          className="onboarding-group nutrition-logging-panel"
          aria-labelledby="nutrition-logging-heading"
          data-testid="nutrition-logging-panel"
        >
          <div className="nutrition-log-head">
            <div>
              <p className="eyebrow">DAILY MEAL &amp; HYDRATION LOG · {todayDateKey}</p>
              <h2 id="nutrition-logging-heading">Log your meals and water in real time.</h2>
            </div>
            {logFeedback && (
              <span className="nutrition-log-feedback" aria-live="polite" data-testid="nutrition-log-feedback">
                {logFeedback}
              </span>
            )}
          </div>

          <div className="nutrition-log-grid">
            {/* Hydration Logging Card */}
            <div className="nutrition-log-card" data-testid="hydration-logger">
              <div className="nutrition-log-card-head">
                <span className="module-tag">HYDRATION LOG</span>
                <strong data-testid="hydration-log-count" aria-live="polite">
                  {loggedTotals.waterGlasses} / {loggedTotals.waterGoalGlasses} glasses ({loggedTotals.waterOz} oz)
                </strong>
              </div>

              <div
                className="habit-progress-track"
                role="progressbar"
                aria-label="Daily hydration progress"
                aria-valuemin={0}
                aria-valuemax={loggedTotals.waterGoalOz}
                aria-valuenow={loggedTotals.waterOz}
              >
                <span className="habit-progress-fill" style={{ width: `${loggedTotals.hydrationPercent}%` }} />
              </div>

              <div className="nutrition-action-row" role="group" aria-label="Hydration logging controls">
                <button
                  type="button"
                  className="primary-link compact-log-btn"
                  data-testid="log-water-glass-btn"
                  onClick={() => handleLogHydration(GLASS_OUNCES)}
                >
                  +1 Glass (8 oz)
                </button>
                <button
                  type="button"
                  className="frequency-option compact-log-btn"
                  data-testid="log-water-bottle-btn"
                  onClick={() => handleLogHydration(GLASS_OUNCES * 2)}
                >
                  +1 Bottle (16 oz)
                </button>
                <button
                  type="button"
                  className="frequency-option compact-log-btn"
                  data-testid="undo-water-btn"
                  disabled={loggedTotals.waterOz === 0}
                  onClick={() => handleLogHydration(-GLASS_OUNCES)}
                >
                  −1 Glass
                </button>
                <button
                  type="button"
                  className="frequency-option compact-log-btn"
                  data-testid="reset-water-btn"
                  disabled={loggedTotals.waterOz === 0}
                  onClick={handleResetHydration}
                >
                  Reset
                </button>
              </div>

              <small className="nutrition-log-meta">
                {loggedTotals.waterOz >= loggedTotals.waterGoalOz
                  ? "Daily hydration goal met ✓"
                  : `${Math.max(0, loggedTotals.waterGoalOz - loggedTotals.waterOz)} oz left to reach ${loggedTotals.waterGoalOz} oz goal`}
                {nutritionLog.lastHydrationAt ? ` · Last logged ${formatClockTime(nutritionLog.lastHydrationAt, timeFormat)}` : ""}
              </small>
            </div>

            {/* Meal Logging Card */}
            <div className="nutrition-log-card" data-testid="meal-logger">
              <div className="nutrition-log-card-head">
                <span className="module-tag">MEAL INTAKE LOG</span>
                <strong data-testid="logged-intake-summary" aria-live="polite">
                  {loggedTotals.calories} / {config.macroTargets.calories} kcal
                </strong>
              </div>

              <div
                className="habit-progress-track"
                role="progressbar"
                aria-label="Daily logged calorie progress"
                aria-valuemin={0}
                aria-valuemax={config.macroTargets.calories}
                aria-valuenow={loggedTotals.calories}
              >
                <span className="habit-progress-fill" style={{ width: `${calorieProgressPercent}%` }} />
              </div>

              <small className="nutrition-log-meta" data-testid="logged-macros-summary">
                Logged: {loggedTotals.proteinG}g P · {loggedTotals.carbsG}g C · {loggedTotals.fatG}g F ({loggedTotals.mealCount}{" "}
                {loggedTotals.mealCount === 1 ? "meal" : "meals"})
              </small>

              <div className="nutrition-action-row" role="group" aria-label="Meal logging controls">
                <button
                  type="button"
                  className="primary-link compact-log-btn"
                  data-testid="quick-log-balanced-meal"
                  onClick={() =>
                    handleQuickLogMeal({
                      name: "Balanced Whole-Food Meal",
                      slot: "Quick meal",
                      calories: 550,
                      proteinG: 40,
                      carbsG: 55,
                      fatG: 18,
                    })
                  }
                >
                  + Log Meal (550 kcal)
                </button>
                <button
                  type="button"
                  className="frequency-option compact-log-btn"
                  data-testid="quick-log-protein-snack"
                  onClick={() =>
                    handleQuickLogMeal({
                      name: "High-Protein Snack",
                      slot: "Snack",
                      calories: 250,
                      proteinG: 25,
                      carbsG: 20,
                      fatG: 8,
                    })
                  }
                >
                  + Protein Snack (250 kcal)
                </button>
                <button
                  type="button"
                  className="frequency-option compact-log-btn"
                  data-testid="toggle-custom-meal-btn"
                  aria-expanded={showCustomMealForm}
                  onClick={() => setShowCustomMealForm((open) => !open)}
                >
                  {showCustomMealForm ? "Hide custom" : "+ Custom meal"}
                </button>
              </div>

              {showCustomMealForm && (
                <form className="custom-meal-form" onSubmit={handleCustomMealSubmit} data-testid="custom-meal-form">
                  <input
                    type="text"
                    aria-label="Custom meal name"
                    placeholder="Meal name (e.g. Turkey avocado wrap)"
                    value={customMealName}
                    onChange={(event) => setCustomMealName(event.target.value)}
                    required
                  />
                  <div className="custom-meal-macro-row">
                    <label>
                      kcal
                      <input
                        type="number"
                        aria-label="Custom meal calories"
                        min={0}
                        max={3000}
                        value={customMealCalories}
                        onChange={(event) => setCustomMealCalories(event.target.value)}
                      />
                    </label>
                    <label>
                      P (g)
                      <input
                        type="number"
                        aria-label="Custom meal protein"
                        min={0}
                        max={250}
                        value={customMealProtein}
                        onChange={(event) => setCustomMealProtein(event.target.value)}
                      />
                    </label>
                    <label>
                      C (g)
                      <input
                        type="number"
                        aria-label="Custom meal carbs"
                        min={0}
                        max={400}
                        value={customMealCarbs}
                        onChange={(event) => setCustomMealCarbs(event.target.value)}
                      />
                    </label>
                    <label>
                      F (g)
                      <input
                        type="number"
                        aria-label="Custom meal fat"
                        min={0}
                        max={200}
                        value={customMealFat}
                        onChange={(event) => setCustomMealFat(event.target.value)}
                      />
                    </label>
                  </div>
                  <button type="submit" className="primary-link compact-log-btn" data-testid="save-custom-meal-btn">
                    Save custom meal
                  </button>
                </form>
              )}

              {nutritionLog.meals.length > 0 && (
                <ul className="logged-meals-list" data-testid="logged-meals-list">
                  {nutritionLog.meals.map((entry) => (
                    <li key={entry.id} className="logged-meal-item">
                      <div>
                        <strong>{entry.name}</strong>
                        <small>
                          {formatClockTime(entry.loggedAt, timeFormat)} · {entry.calories} kcal · {entry.proteinG}g P
                        </small>
                      </div>
                      <button
                        type="button"
                        className="text-link logged-meal-remove"
                        aria-label={`Remove logged meal ${entry.name}`}
                        onClick={() => handleRemoveLoggedMeal(entry.id)}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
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
          <p className="eyebrow">TODAY&apos;S EATING-WINDOW SCHEDULE · {localWindow.eatingRangeLabel.toUpperCase()}</p>
          <h2 id="meal-schedule-heading">Meals scaled to your targets.</h2>
          <div className="meal-schedule-list" data-testid="meal-schedule-list">
            {mealPlan.schedule.map((meal) => {
              const mealHeadingId = `meal-heading-${meal.slot}-${meal.recipeId}`;
              const isLogged = loggedRecipeIds.has(meal.recipeId);
              return (
                <article
                  key={`${meal.slot}-${meal.recipeId}`}
                  className={isLogged ? "meal-card logged" : "meal-card"}
                  aria-labelledby={mealHeadingId}
                >
                  <div className="meal-card-head">
                    <div>
                      <span className="module-tag">
                        {formatClockTime(meal.time, timeFormat)} · {meal.slot.toUpperCase()}
                      </span>
                      <h3 id={mealHeadingId}>{meal.name}</h3>
                    </div>
                    <div className="meal-card-right">
                      <div className="day-volume-badge">
                        <span>{meal.calories} kcal</span>
                        <small>{meal.servings}× portion</small>
                      </div>
                      <button
                        type="button"
                        className={isLogged ? "frequency-option selected compact-log-btn" : "frequency-option compact-log-btn"}
                        aria-pressed={isLogged}
                        data-testid={`log-scheduled-meal-${meal.recipeId}`}
                        onClick={() => handleToggleScheduledMeal(meal)}
                      >
                        {isLogged ? "Logged ✓" : "Log meal"}
                      </button>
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

        <RecipeAdvisor
          config={config}
          timeFormat={timeFormat}
          userScope={userScope}
        />

        <GroceryList
          config={config}
          userScope={userScope}
          onAddGroceryStore={handleAddGroceryStoreTwoWay}
        />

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
