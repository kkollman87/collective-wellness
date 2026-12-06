"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import {
  FASTING_WINDOWS,
  GROCERY_BUDGETS,
  GROCERY_STORE_OPTIONS,
  HABIT_BASELINE_KEYS,
  HABIT_BASELINE_LABELS,
  HARDWARE_OPTIONS,
  loadOnboardingProfile,
  normalizeOnboardingProfile,
  saveOnboardingProfile,
  TARGET_ZONES,
  TIMEZONE_OPTIONS,
  WORKOUT_DAY_OPTIONS,
  workoutIndicesFor,
  type GroceryBudget,
  type HabitBaselineKey,
  type OnboardingProfile,
  type OnboardingProfileInput,
} from "../../lib/onboarding-profile";

const zones = TARGET_ZONES;
const devices = HARDWARE_OPTIONS;
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
type Profile = OnboardingProfile;

type SettingsApiPayload = {
  onboardingProfile?: OnboardingProfileInput | null;
  profileVersion?: number;
  error?: string;
  conflict?: boolean;
  current?: {
    onboardingProfile?: OnboardingProfileInput | null;
    profileVersion?: number;
  };
};

type SaveState = "idle" | "saving" | "saved" | "local-only";

export default function OnboardingPage() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;
  const [profile, setProfile] = useState<Profile>(() => normalizeOnboardingProfile(undefined));
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveMessage, setSaveMessage] = useState<string>("");

  const mountedRef = useRef(true);
  const dirtyRef = useRef(false);
  const editSeqRef = useRef(0);
  const latestProfileRef = useRef<Profile>(profile);
  const serverVersionRef = useRef<number | null>(null);
  const savingRef = useRef(false);
  const pendingSaveRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const applyHydratedProfile = useCallback((next: Profile) => {
    latestProfileRef.current = next;
    setProfile(next);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    dirtyRef.current = false;
    serverVersionRef.current = null;

    const loadLocal = () => {
      if (controller.signal.aborted || dirtyRef.current) return;
      applyHydratedProfile(loadOnboardingProfile(localStorage, userScope));
    };

    if (userScope) {
      fetch("/api/settings", { credentials: "same-origin", cache: "no-store", signal: controller.signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((data: SettingsApiPayload | null) => {
          if (controller.signal.aborted) return;
          if (typeof data?.profileVersion === "number") {
            serverVersionRef.current = data.profileVersion;
          }
          if (dirtyRef.current) return;
          if (data?.onboardingProfile) {
            const normalized = saveOnboardingProfile(data.onboardingProfile, localStorage, userScope);
            applyHydratedProfile(normalized);
          } else {
            loadLocal();
          }
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          loadLocal();
        });
    } else {
      loadLocal();
    }

    return () => {
      controller.abort();
    };
  }, [applyHydratedProfile, ready, userScope]);

  const updateProfile = useCallback((updater: (current: Profile) => Profile) => {
    dirtyRef.current = true;
    editSeqRef.current += 1;
    setSaveState("idle");
    setSaveMessage("");
    setProfile((current) => {
      const next = updater(current);
      latestProfileRef.current = next;
      return next;
    });
  }, []);

  function toggleArrayField(key: "targetZones" | "hardware" | "groceryStores", value: string) {
    updateProfile((current) => ({
      ...current,
      [key]: current[key].includes(value) ? current[key].filter((item) => item !== value) : [...current[key], value],
    }));
  }

  function toggleDailyHabit(key: HabitBaselineKey) {
    updateProfile((current) => {
      const exists = current.habitBaselines.dailyHabits.includes(key);
      return {
        ...current,
        habitBaselines: {
          ...current.habitBaselines,
          dailyHabits: exists
            ? current.habitBaselines.dailyHabits.filter((item) => item !== key)
            : [...current.habitBaselines.dailyHabits, key],
        },
      };
    });
  }

  async function persistToServer(snapshot: Profile, attempt = 0): Promise<{ ok: boolean; profile?: Profile }> {
    const payload: Record<string, unknown> = { onboardingProfile: snapshot };
    if (serverVersionRef.current !== null) {
      payload.expectedVersion = serverVersionRef.current;
    }

    const response = await fetch("/api/settings", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => null) as SettingsApiPayload | null;
    if (response.status === 409 && attempt === 0) {
      if (typeof data?.current?.profileVersion === "number") {
        serverVersionRef.current = data.current.profileVersion;
      } else {
        serverVersionRef.current = null;
      }
      return persistToServer(snapshot, attempt + 1);
    }

    if (!response.ok) {
      return { ok: false };
    }

    if (typeof data?.profileVersion === "number") {
      serverVersionRef.current = data.profileVersion;
    }
    const persisted = data?.onboardingProfile ? normalizeOnboardingProfile(data.onboardingProfile) : snapshot;
    return { ok: true, profile: persisted };
  }

  async function saveProfile() {
    const initialNormalized = saveOnboardingProfile(latestProfileRef.current, localStorage, userScope);
    latestProfileRef.current = initialNormalized;
    setProfile(initialNormalized);

    if (!userScope) {
      dirtyRef.current = false;
      setSaveState("saved");
      setSaveMessage("Your plan is saved.");
      return;
    }

    if (savingRef.current) {
      pendingSaveRef.current = true;
      return;
    }

    savingRef.current = true;
    setSaveState("saving");
    setSaveMessage("Saving your plan...");

    try {
      do {
        pendingSaveRef.current = false;
        const seqAtStart = editSeqRef.current;
        const snapshot = saveOnboardingProfile(latestProfileRef.current, localStorage, userScope);

        let result: { ok: boolean; profile?: Profile };
        try {
          result = await persistToServer(snapshot);
        } catch {
          result = { ok: false };
        }

        if (!mountedRef.current) return;

        if (result.ok) {
          const synced = result.profile ?? snapshot;
          saveOnboardingProfile(synced, localStorage, userScope);
          if (editSeqRef.current === seqAtStart && !pendingSaveRef.current) {
            latestProfileRef.current = synced;
            setProfile(synced);
            dirtyRef.current = false;
            setSaveState("saved");
            setSaveMessage("Your plan is saved.");
          } else {
            pendingSaveRef.current = true;
          }
        } else if (editSeqRef.current === seqAtStart && !pendingSaveRef.current) {
          setSaveState("local-only");
          setSaveMessage("Saved on this device. Cloud sync could not complete — try saving again.");
        }
      } while (pendingSaveRef.current && mountedRef.current);
    } finally {
      savingRef.current = false;
    }
  }

  const workoutIndices = workoutIndicesFor(profile.workoutDays);
  const timezoneChoices = useMemo(() => {
    const currentTz = profile.habitBaselines.timezone;
    return TIMEZONE_OPTIONS.includes(currentTz as (typeof TIMEZONE_OPTIONS)[number])
      ? [...TIMEZONE_OPTIONS]
      : [currentTz, ...TIMEZONE_OPTIONS];
  }, [profile.habitBaselines.timezone]);

  return (
    <main className="page-shell subpage-shell">
      <section className="subpage-panel onboarding-panel">
        <p className="eyebrow">YOUR STARTING POINT</p>
        <h1>Build your plan.</h1>
        <p className="hero-copy">Choose a weekly rhythm, nutrition window, focus areas, habit baselines, and the devices you use.</p>

        <section className="onboarding-group">
          <p className="eyebrow">MOVEMENT</p>
          <h2>How many days a week would you like to work out?</h2>
          <div className="frequency-options" role="group" aria-label="Weekly workout days">
            {WORKOUT_DAY_OPTIONS.map((days) => (
              <button
                key={days}
                type="button"
                aria-pressed={profile.workoutDays === days}
                className={profile.workoutDays === days ? "frequency-option selected" : "frequency-option"}
                onClick={() => updateProfile((current) => ({ ...current, workoutDays: days }))}
              >
                {days} days
              </button>
            ))}
          </div>
          <div className="dynamic-split" aria-live="polite">
            {weekdays.map((day, index) => (
              <div key={day} className={workoutIndices.includes(index) ? "split-day workout" : "split-day"}>
                <span>{day}</span>
                <small>{workoutIndices.includes(index) ? "Workout" : "Recovery"}</small>
              </div>
            ))}
          </div>
        </section>

        <section className="onboarding-group">
          <p className="eyebrow">FASTING RHYTHM</p>
          <h2>What eating window and grocery cadence suit your routine?</h2>
          <div className="onboarding-field-row">
            <label className="fasting-picker">
              Fasting window
              <select
                aria-label="Fasting window"
                value={profile.fastingWindow}
                onChange={(event) => updateProfile((current) => ({ ...current, fastingWindow: event.target.value }))}
              >
                {FASTING_WINDOWS.map((window) => (
                  <option key={window} value={window}>{window}</option>
                ))}
              </select>
            </label>
            <label className="fasting-picker">
              Grocery budget
              <select
                aria-label="Grocery budget"
                value={profile.groceryBudget}
                onChange={(event) => updateProfile((current) => ({ ...current, groceryBudget: event.target.value as GroceryBudget }))}
              >
                {GROCERY_BUDGETS.map((budget) => (
                  <option key={budget} value={budget}>{budget}</option>
                ))}
              </select>
            </label>
          </div>
          <p className="group-hint onboarding-subhint">Preferred grocery stores for meal planning:</p>
          <div className="choice-grid" role="group" aria-label="Preferred grocery stores">
            {GROCERY_STORE_OPTIONS.map((store) => (
              <label key={store} className="choice-chip">
                <input
                  type="checkbox"
                  checked={profile.groceryStores.includes(store)}
                  onChange={() => toggleArrayField("groceryStores", store)}
                />
                {store}
              </label>
            ))}
          </div>
        </section>

        <section className="onboarding-group">
          <p className="eyebrow">TARGET AREAS</p>
          <h2>Which muscle and body zones would you like to focus on?</h2>
          <p className="group-hint">Select any number. This choice is independent of your weekly schedule.</p>
          <div className="choice-grid" role="group" aria-label="Target muscle zones">
            {zones.map((zone) => (
              <label key={zone} className="choice-chip">
                <input
                  type="checkbox"
                  checked={profile.targetZones.includes(zone)}
                  onChange={() => toggleArrayField("targetZones", zone)}
                />
                {zone}
              </label>
            ))}
          </div>
        </section>

        <section className="onboarding-group">
          <p className="eyebrow">HABIT BASELINES</p>
          <h2>Set your daily anchors and mindfulness reminder.</h2>
          <div className="onboarding-field-row">
            <label className="fasting-picker">
              Meditation reminder
              <input
                type="time"
                aria-label="Meditation reminder"
                value={profile.habitBaselines.meditationAlarm}
                onChange={(event) => updateProfile((current) => ({
                  ...current,
                  habitBaselines: { ...current.habitBaselines, meditationAlarm: event.target.value },
                }))}
              />
            </label>
            <label className="fasting-picker">
              Timezone
              <select
                aria-label="Timezone"
                value={profile.habitBaselines.timezone}
                onChange={(event) => updateProfile((current) => ({
                  ...current,
                  habitBaselines: { ...current.habitBaselines, timezone: event.target.value },
                }))}
              >
                {timezoneChoices.map((tz) => (
                  <option key={tz} value={tz}>{tz}</option>
                ))}
              </select>
            </label>
          </div>
          <p className="group-hint onboarding-subhint">Core daily habit baselines:</p>
          <div className="choice-grid" role="group" aria-label="Core daily habit baselines">
            {HABIT_BASELINE_KEYS.map((habitKey) => (
              <label key={habitKey} className="choice-chip">
                <input
                  type="checkbox"
                  checked={profile.habitBaselines.dailyHabits.includes(habitKey)}
                  onChange={() => toggleDailyHabit(habitKey)}
                />
                {HABIT_BASELINE_LABELS[habitKey]}
              </label>
            ))}
            <label className="choice-chip">
              <input
                type="checkbox"
                checked={profile.habitBaselines.careerModule}
                onChange={(event) => updateProfile((current) => ({
                  ...current,
                  habitBaselines: { ...current.habitBaselines, careerModule: event.target.checked },
                }))}
              />
              Career focus module
            </label>
          </div>
        </section>

        <section className="onboarding-group">
          <p className="eyebrow">HARDWARE SYNC</p>
          <h2>Which devices or health platforms do you use?</h2>
          <div className="choice-grid" role="group" aria-label="Hardware sync devices">
            {devices.map((device) => (
              <label key={device} className="choice-chip">
                <input
                  type="checkbox"
                  checked={profile.hardware.includes(device)}
                  onChange={() => toggleArrayField("hardware", device)}
                />
                {device}
              </label>
            ))}
          </div>
        </section>

        <div className="onboarding-actions">
          <button
            type="button"
            className="primary-link"
            data-testid="onboarding-save-button"
            aria-busy={saveState === "saving"}
            onClick={saveProfile}
          >
            {saveState === "saving" ? "Saving..." : "Save my plan"} <span aria-hidden="true">↗</span>
          </button>
          {saveMessage && (
            <span
              role="status"
              className={saveState === "local-only" ? "save-warning" : "save-confirmation"}
            >
              {saveMessage}
            </span>
          )}
        </div>
        <Link className="text-link" href="/">← Back to dashboard</Link>
      </section>
    </main>
  );
}
