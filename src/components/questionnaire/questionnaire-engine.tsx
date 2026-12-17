"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import { discoverNearbyGroceryStores, type DiscoveredGroceryStore } from "../../lib/grocery-discovery";
import {
  defaultActiveDietDays,
  DIET_STYLES,
  FASTING_WINDOWS,
  FITNESS_EQUIPMENT_OPTIONS,
  FITNESS_MODALITIES,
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
  WEEKDAY_KEYS,
  WORKOUT_DAY_OPTIONS,
  WORKOUT_ROUTINE_PRESETS,
  workoutIndicesFor,
  type DietStyle,
  type FitnessEquipment,
  type FitnessModality,
  type GroceryBudget,
  type HabitBaselineKey,
  type OnboardingProfile,
  type OnboardingProfileInput,
  type WeekdayKey,
  type WorkoutRoutinePreset,
} from "../../lib/onboarding-profile";

import {
  DANCING_WOLF_PRESETS,
  DEFAULT_WOLF_PRESET_ID,
  dispatchUserProfileUpdated,
  loadLocalUserProfile,
  saveLocalUserProfile,
  type DancingWolfPresetId,
} from "../../lib/profile-avatar";
import { DancingWolfSvg } from "../profile/dancing-wolf-avatar";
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

export type QuestionnaireEngineProps = {
  variant?: "page" | "drawer";
  onSaved?: (profile: OnboardingProfile) => void;
  onClose?: () => void;
};

export default function QuestionnaireEngine({
  variant = "page",
  onSaved,
  onClose,
}: QuestionnaireEngineProps) {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;
  const [profile, setProfile] = useState<Profile>(() => normalizeOnboardingProfile(undefined));
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveMessage, setSaveMessage] = useState<string>("");
  const [discoveredRegion, setDiscoveredRegion] = useState<string>("");
  const [discoveredStores, setDiscoveredStores] = useState<DiscoveredGroceryStore[]>([]);
  const [selectedWolf, setSelectedWolf] = useState<DancingWolfPresetId>(DEFAULT_WOLF_PRESET_ID);
  const wolfPickedRef = useRef(false);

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

  // Keep editable questionnaire synchronized when fitness preferences change in-app (e.g., from /fitness).
  useEffect(() => {
    const handleExternalProfileUpdate = (event: Event) => {
      if (dirtyRef.current) return;
      const detail = (event as CustomEvent<OnboardingProfile>).detail;
      if (detail && typeof detail === "object") {
        const normalized = normalizeOnboardingProfile(detail);
        latestProfileRef.current = normalized;
        setProfile(normalized);
      }
    };
    window.addEventListener("collective-wellness:profile-updated", handleExternalProfileUpdate);
    return () => window.removeEventListener("collective-wellness:profile-updated", handleExternalProfileUpdate);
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

  function handleDietStyleChange(nextStyle: DietStyle) {
    updateProfile((current) => ({
      ...current,
      fastingWindow: nextStyle === "Intermittent Fasting"
        ? (current.fastingWindow === "Standard" ? "16:8" : current.fastingWindow)
        : "Standard",
      dietPlan: {
        ...current.dietPlan,
        style: nextStyle,
      },
    }));
  }

  function handleFastingWindowChange(nextWindow: string) {
    updateProfile((current) => ({
      ...current,
      fastingWindow: nextWindow,
      dietPlan: {
        ...current.dietPlan,
        style: nextWindow !== "Standard" ? "Intermittent Fasting" : current.dietPlan.style,
      },
    }));
  }

  function handleActiveDietDaysCountChange(nextCount: number) {
    const safeCount = Math.min(7, Math.max(1, Math.round(nextCount)));
    updateProfile((current) => {
      let nextDays = [...current.dietPlan.activeDays];
      if (nextDays.length > safeCount) {
        nextDays = nextDays.slice(0, safeCount);
      } else if (nextDays.length < safeCount) {
        for (const day of WEEKDAY_KEYS) {
          if (nextDays.length >= safeCount) break;
          if (!nextDays.includes(day)) nextDays.push(day);
        }
        nextDays = WEEKDAY_KEYS.filter((day) => nextDays.includes(day));
      }
      return {
        ...current,
        dietPlan: {
          ...current.dietPlan,
          activeDaysPerWeek: nextDays.length,
          activeDays: nextDays.length > 0 ? nextDays : defaultActiveDietDays(safeCount),
        },
      };
    });
  }

  function toggleDietWeekday(day: WeekdayKey) {
    updateProfile((current) => {
      const exists = current.dietPlan.activeDays.includes(day);
      // Keep at least 1 active diet day selected.
      if (exists && current.dietPlan.activeDays.length <= 1) return current;
      const nextRaw = exists
        ? current.dietPlan.activeDays.filter((item) => item !== day)
        : [...current.dietPlan.activeDays, day];
      const ordered = WEEKDAY_KEYS.filter((item) => nextRaw.includes(item));
      return {
        ...current,
        dietPlan: {
          ...current.dietPlan,
          activeDaysPerWeek: ordered.length,
          activeDays: ordered,
        },
      };
    });
  }

  function handleDiscoverStores() {
    const result = discoverNearbyGroceryStores(profile.location);
    setDiscoveredRegion(result.regionLabel);
    setDiscoveredStores(result.stores);
  }

  function handleApplyDiscoveredStores() {
    if (discoveredStores.length === 0) return;
    const names = discoveredStores.map((store) => store.name);
    updateProfile((current) => ({
      ...current,
      groceryStores: names,
    }));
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

  function broadcastSavedProfile(saved: Profile) {
    try {
      if (saved.habitBaselines.meditationAlarm) {
        window.localStorage.setItem("collective-wellness:meditation-alarm", saved.habitBaselines.meditationAlarm);
      }
      if (saved.location) {
        window.localStorage.setItem("collective-wellness:community-location", saved.location);
      }
    } catch {
      /* ignore storage restrictions */
    }
    window.dispatchEvent(new CustomEvent<OnboardingProfile>("collective-wellness:profile-updated", { detail: saved }));
    onSaved?.(saved);
  }

  async function saveProfile() {
    const initialNormalized = saveOnboardingProfile(latestProfileRef.current, localStorage, userScope);
    latestProfileRef.current = initialNormalized;
    setProfile(initialNormalized);

    if (!userScope) {
      dirtyRef.current = false;
      setSaveState("saved");
      setSaveMessage("Your plan is saved.");
      broadcastSavedProfile(initialNormalized);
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
            broadcastSavedProfile(synced);
          } else {
            pendingSaveRef.current = true;
          }
        } else if (editSeqRef.current === seqAtStart && !pendingSaveRef.current) {
          setSaveState("local-only");
          setSaveMessage("Saved on this device. Cloud sync could not complete — try saving again.");
          broadcastSavedProfile(snapshot);
        }
      } while (pendingSaveRef.current && mountedRef.current);
    } finally {
      savingRef.current = false;
    }
  }

  useEffect(() => {
    if (!ready) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      const localUserProf = loadLocalUserProfile(window.localStorage, userScope, user?.displayName ?? "");
      if (localUserProf.avatar.kind === "preset") {
        setSelectedWolf(localUserProf.avatar.presetId);
      }
    });
    return () => {
      active = false;
    };
  }, [ready, user?.displayName, userScope]);

  function handleSelectOnboardingWolf(presetId: DancingWolfPresetId) {
    wolfPickedRef.current = true;
    setSelectedWolf(presetId);
    const existing = loadLocalUserProfile(window.localStorage, userScope, user?.displayName ?? "");
    const updated = saveLocalUserProfile(
      {
        ...existing,
        displayName: existing.displayName || user?.displayName || "",
        avatar: { kind: "preset", presetId },
        updatedAt: new Date().toISOString(),
      },
      window.localStorage,
      userScope,
    );
    dispatchUserProfileUpdated(updated);
    if (userScope) {
      void fetch("/api/profile", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatar: { kind: "preset", presetId } }),
      }).catch(() => undefined);
    }
  }

  const workoutIndices = workoutIndicesFor(profile.workoutDays);
  const timezoneChoices = useMemo(() => {
    const currentTz = profile.habitBaselines.timezone;
    return TIMEZONE_OPTIONS.includes(currentTz as (typeof TIMEZONE_OPTIONS)[number])
      ? [...TIMEZONE_OPTIONS]
      : [currentTz, ...TIMEZONE_OPTIONS];
  }, [profile.habitBaselines.timezone]);

  const storeChoices = useMemo(() => {
    const combined = [...GROCERY_STORE_OPTIONS] as string[];
    for (const store of profile.groceryStores) {
      if (!combined.includes(store)) combined.push(store);
    }
    return combined;
  }, [profile.groceryStores]);

  const content = (
    <section className={variant === "drawer" ? "questionnaire-drawer-body" : "subpage-panel onboarding-panel"}>
      <div className="questionnaire-head-row">
        <div>
          <p className="eyebrow">WELLNESS QUESTIONNAIRE</p>
          {variant === "drawer" ? <h2>Build your plan.</h2> : <h1>Build your plan.</h1>}
        </div>
        {variant === "drawer" && onClose && (
          <button
            type="button"
            className="secondary-button questionnaire-close-btn"
            aria-label="Close wellness questionnaire"
            data-testid="questionnaire-close-button"
            onClick={onClose}
          >
            Close ✕
          </button>
        )}
      </div>
      <p className="hero-copy">
        Configure your 2–5 day split, 12 target body zones, wearable integrations, diet schedule, and nearby grocery stores. Saving updates your dashboard live.
      </p>

      <section className="onboarding-group" data-testid="onboarding-wolf-picker">
        <div className="onboarding-wolf-head">
          <div>
            <p className="eyebrow">PROFILE AVATAR</p>
            <h2>Choose your dancing wolf icon</h2>
          </div>
          <Link className="text-link" href="/profile">
            Or upload &amp; crop a photo →
          </Link>
        </div>
        <div className="dancing-wolf-grid compact" role="group" aria-label="Onboarding dancing wolf presets">
          {DANCING_WOLF_PRESETS.map((preset) => {
            const selected = selectedWolf === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                className={selected ? "dancing-wolf-btn selected" : "dancing-wolf-btn"}
                data-testid={`onboarding-wolf-${preset.id}`}
                onClick={() => handleSelectOnboardingWolf(preset.id)}
              >
                <DancingWolfSvg presetId={preset.id} size={44} />
                <span>{preset.name}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="onboarding-group">
        <p className="eyebrow">MOVEMENT &amp; FITNESS GOALS</p>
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

        <div className="onboarding-fitness-subblock" data-testid="onboarding-fitness-goals">
          <p className="eyebrow">PRIMARY MODALITY</p>
          <div className="frequency-options" role="group" aria-label="Primary fitness modality">
            {FITNESS_MODALITIES.map((modality: FitnessModality) => {
              const selected = profile.fitnessGoals.primaryModality === modality;
              const slug = modality.toLowerCase().replace(/[^a-z0-9]+/g, "-");
              return (
                <button
                  key={modality}
                  type="button"
                  aria-pressed={selected}
                  className={selected ? "frequency-option selected" : "frequency-option"}
                  data-testid={`onboarding-modality-${slug}`}
                  onClick={() =>
                    updateProfile((current) => ({
                      ...current,
                      fitnessGoals: { ...current.fitnessGoals, primaryModality: modality },
                    }))
                  }
                >
                  {modality}
                </button>
              );
            })}
          </div>

          <p className="eyebrow">ROUTINE STYLE</p>
          <div className="frequency-options" role="group" aria-label="Workout routine style">
            {WORKOUT_ROUTINE_PRESETS.map((preset: WorkoutRoutinePreset) => {
              const selected = profile.fitnessGoals.routinePreset === preset;
              const slug = preset.toLowerCase().replace(/[^a-z0-9]+/g, "-");
              return (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={selected}
                  className={selected ? "frequency-option selected" : "frequency-option"}
                  data-testid={`onboarding-routine-${slug}`}
                  onClick={() =>
                    updateProfile((current) => ({
                      ...current,
                      fitnessGoals: { ...current.fitnessGoals, routinePreset: preset },
                    }))
                  }
                >
                  {preset}
                </button>
              );
            })}
          </div>

          <p className="eyebrow">AVAILABLE EQUIPMENT</p>
          <div className="choice-grid" role="group" aria-label="Fitness equipment">
            {FITNESS_EQUIPMENT_OPTIONS.map((item: FitnessEquipment) => {
              const checked = profile.fitnessGoals.equipment.includes(item);
              const slug = item.toLowerCase().replace(/[^a-z0-9]+/g, "-");
              return (
                <label key={item} className="choice-chip">
                  <input
                    type="checkbox"
                    checked={checked}
                    data-testid={`onboarding-equipment-${slug}`}
                    onChange={() =>
                      updateProfile((current) => {
                        const existing = current.fitnessGoals.equipment;
                        const nextEquip = existing.includes(item)
                          ? existing.filter((entry) => entry !== item)
                          : [...existing, item];
                        return {
                          ...current,
                          fitnessGoals: {
                            ...current.fitnessGoals,
                            equipment: nextEquip.length > 0 ? nextEquip : ["Bodyweight Only"],
                          },
                        };
                      })
                    }
                  />
                  {item}
                </label>
              );
            })}
          </div>
        </div>
      </section>

      <section className="onboarding-group">
        <p className="eyebrow">TARGET AREAS · {profile.targetZones.length}/12 SELECTED</p>
        <h2>Which muscle and body zones would you like to focus on?</h2>
        <p className="group-hint">Select any of the 12 targeted body zones. Your weekly split adapts to prioritize them.</p>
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
        <p className="eyebrow">DIET MODIFICATIONS &amp; GROCERY DISCOVERY</p>
        <h2>Customize your diet style, active weekly days, and nearby grocery stores.</h2>
        <div className="onboarding-field-row">
          <label className="fasting-picker">
            Diet style
            <select
              aria-label="Diet style"
              value={profile.dietPlan.style}
              onChange={(event) => handleDietStyleChange(event.target.value as DietStyle)}
            >
              {DIET_STYLES.map((style) => (
                <option key={style} value={style}>
                  {style}
                </option>
              ))}
            </select>
          </label>
          <label className="fasting-picker">
            Fasting window
            <select
              aria-label="Fasting window"
              value={profile.fastingWindow}
              onChange={(event) => handleFastingWindowChange(event.target.value)}
            >
              {FASTING_WINDOWS.map((window) => (
                <option key={window} value={window}>
                  {window}
                </option>
              ))}
            </select>
          </label>
          <label className="fasting-picker">
            Weekly active diet days
            <select
              aria-label="Weekly active diet days"
              value={profile.dietPlan.activeDaysPerWeek}
              onChange={(event) => handleActiveDietDaysCountChange(Number(event.target.value))}
            >
              {[1, 2, 3, 4, 5, 6, 7].map((count) => (
                <option key={count} value={count}>
                  {count} {count === 1 ? "day" : "days"} / week
                </option>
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
                <option key={budget} value={budget}>
                  {budget}
                </option>
              ))}
            </select>
          </label>
        </div>

        <p className="group-hint onboarding-subhint">
          Select specific active days of the week ({profile.dietPlan.activeDays.join(", ")}):
        </p>
        <div className="diet-weekday-row" role="group" aria-label="Active diet days of the week">
          {WEEKDAY_KEYS.map((day) => {
            const active = profile.dietPlan.activeDays.includes(day);
            return (
              <label key={day} className={active ? "diet-day-chip active" : "diet-day-chip"}>
                <input
                  type="checkbox"
                  checked={active}
                  aria-label={`Diet day ${day}`}
                  onChange={() => toggleDietWeekday(day)}
                />
                <span>{day}</span>
              </label>
            );
          })}
        </div>

        <div className="store-discovery-box">
          <div className="store-discovery-row">
            <label className="fasting-picker store-location-field">
              Grocery location (City or ZIP)
              <input
                type="text"
                aria-label="Grocery location"
                placeholder="e.g. 94107, Atlanta, Chicago, London"
                value={profile.location}
                onChange={(event) => updateProfile((current) => ({ ...current, location: event.target.value }))}
              />
            </label>
            <button
              type="button"
              className="secondary-button"
              data-testid="discover-grocery-stores-button"
              onClick={handleDiscoverStores}
            >
              Discover nearby stores
            </button>
          </div>

          {discoveredStores.length > 0 && (
            <div className="discovered-stores-panel" data-testid="discovered-grocery-stores" aria-live="polite">
              <div className="discovered-stores-head">
                <small>
                  Nearby stores for <strong>{discoveredRegion}</strong>
                </small>
                <button
                  type="button"
                  className="text-link"
                  data-testid="apply-discovered-stores-button"
                  onClick={handleApplyDiscoveredStores}
                >
                  Use all discovered stores →
                </button>
              </div>
              <ul className="discovered-stores-list">
                {discoveredStores.map((store) => {
                  const selected = profile.groceryStores.includes(store.name);
                  return (
                    <li key={store.name} className="discovered-store-item">
                      <span>
                        <strong>{store.name}</strong> · {store.distanceMiles} mi · {store.specialty}
                      </span>
                      <button
                        type="button"
                        className={selected ? "rsvp-button active" : "rsvp-button"}
                        onClick={() => toggleArrayField("groceryStores", store.name)}
                      >
                        {selected ? "Selected ✓" : "Add store"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        <p className="group-hint onboarding-subhint">Preferred grocery stores for meal planning:</p>
        <div className="choice-grid" role="group" aria-label="Preferred grocery stores">
          {storeChoices.map((store) => (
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
        <p className="eyebrow">HABIT BASELINES</p>
        <h2>Set your daily anchors and mindfulness reminder.</h2>
        <div className="onboarding-field-row">
          <label className="fasting-picker">
            Meditation reminder
            <input
              type="time"
              aria-label="Meditation reminder"
              value={profile.habitBaselines.meditationAlarm}
              onChange={(event) =>
                updateProfile((current) => ({
                  ...current,
                  habitBaselines: { ...current.habitBaselines, meditationAlarm: event.target.value },
                }))
              }
            />
          </label>
          <label className="fasting-picker">
            Timezone
            <select
              aria-label="Timezone"
              value={profile.habitBaselines.timezone}
              onChange={(event) =>
                updateProfile((current) => ({
                  ...current,
                  habitBaselines: { ...current.habitBaselines, timezone: event.target.value },
                }))
              }
            >
              {timezoneChoices.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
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
              onChange={(event) =>
                updateProfile((current) => ({
                  ...current,
                  habitBaselines: { ...current.habitBaselines, careerModule: event.target.checked },
                }))
              }
            />
            Career focus module
          </label>
        </div>
      </section>

      <section className="onboarding-group">
        <p className="eyebrow">HARDWARE SYNC · {profile.hardware.length} CONNECTED</p>
        <h2>Connect your wearable hardware and health platforms.</h2>
        <p className="group-hint">Connect any of the 11 wearable platforms plus Strava to keep activity and recovery in sync.</p>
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
        {variant === "drawer" && onClose && (
          <button type="button" className="secondary-button" onClick={onClose}>
            Done
          </button>
        )}
        {saveMessage && (
          <span role="status" className={saveState === "local-only" ? "save-warning" : "save-confirmation"}>
            {saveMessage}
          </span>
        )}
      </div>

      {variant === "page" && (
        <Link className="text-link" href="/">
          ← Back to dashboard
        </Link>
      )}
    </section>
  );

  if (variant === "drawer") {
    return content;
  }

  return <main className="page-shell subpage-shell">{content}</main>;
}
