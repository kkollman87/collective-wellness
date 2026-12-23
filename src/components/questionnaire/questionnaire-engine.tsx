"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import { discoverNearbyGroceryStores, type DiscoveredGroceryStore } from "../../lib/grocery-discovery";
import {
  defaultActiveDietDays,
  DIET_STYLES,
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
  slugifyCustomHabitKey,
  TARGET_ZONES,
  TIMEZONE_OPTIONS,
  WEEKDAY_KEYS,
  WORKOUT_DAY_OPTIONS,
  WORKOUT_ROUTINE_PRESETS,
  workoutIndicesFor,
  type CustomHabitItem,
  type CustomWearableItem,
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
  detectWearablePartnerApp,
  dispatchWearableConnectionsUpdated,
  loadLocalWearableConnections,
  mergeWearablesWithConnections,
  PARTNER_APP_NAMES,
  resolveWearablePartnerApp,
  resolveWearableSyncMethod,
  saveLocalWearableConnections,
  UNLISTED_WEARABLE_SUGGESTIONS,
  WEARABLE_CONNECTIONS_UPDATED_EVENT,
  WEARABLE_SYNC_METHODS,
  wearableDeviceSlug,
  type PartnerAppName,
  type WearableConnectionRecord,
  type WearableConnectionStatus,
  type WearableSyncMethod,
} from "../../lib/wearable-partners";

import {
  DANCING_WOLF_PRESETS,
  DEFAULT_WOLF_PRESET_ID,
  dispatchUserProfileUpdated,
  loadLocalUserProfile,
  saveLocalUserProfile,
  type DancingWolfPresetId,
} from "../../lib/profile-avatar";
import {
  formatFastingWindowLabel,
  QUESTIONNAIRE_FASTING_WINDOW_ORDER,
} from "../../lib/time-format";
import { useTimeFormat } from "../../lib/use-time-format";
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
  const timeFormat = useTimeFormat();
  const [profile, setProfile] = useState<Profile>(() => normalizeOnboardingProfile(undefined));
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveMessage, setSaveMessage] = useState<string>("");
  const [discoveredRegion, setDiscoveredRegion] = useState<string>("");
  const [discoveredStores, setDiscoveredStores] = useState<DiscoveredGroceryStore[]>([]);
  const [customZoneInput, setCustomZoneInput] = useState<string>("");
  const [customEquipInput, setCustomEquipInput] = useState<string>("");
  const [customStoreInput, setCustomStoreInput] = useState<string>("");
  const [customHabitInput, setCustomHabitInput] = useState<string>("");
  const [customWearableInput, setCustomWearableInput] = useState<string>("");
  const [customWearablePartner, setCustomWearablePartner] = useState<PartnerAppName>("Google Fit / Health Connect");
  const [customWearableSyncMethod, setCustomWearableSyncMethod] = useState<WearableSyncMethod>(
    "Health Connect/Apple Health bridge",
  );
  const [customWearableAlert, setCustomWearableAlert] = useState<string | null>(null);
  const [storedConnections, setStoredConnections] = useState<WearableConnectionRecord[]>([]);
  const [pairingDevice, setPairingDevice] = useState<string | null>(null);
  const [pairingNotice, setPairingNotice] = useState<string>("");
  const [pairingWarning, setPairingWarning] = useState<boolean>(false);
  const [selectedWolf, setSelectedWolf] = useState<DancingWolfPresetId>(DEFAULT_WOLF_PRESET_ID);
  const wolfPickedRef = useRef(false);
  const connectionsRef = useRef<WearableConnectionRecord[]>([]);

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
      Promise.all([
        fetch("/api/settings", { credentials: "same-origin", cache: "no-store", signal: controller.signal })
          .then((response) => (response.ok ? (response.json() as Promise<SettingsApiPayload>) : null))
          .catch(() => null),
        fetch("/api/habits", { credentials: "same-origin", cache: "no-store", signal: controller.signal })
          .then((response) => (response.ok ? (response.json() as Promise<{ customHabits?: CustomHabitItem[] }>) : null))
          .catch(() => null),
      ])
        .then(([data, habitsData]) => {
          if (controller.signal.aborted) return;
          if (typeof data?.profileVersion === "number") {
            serverVersionRef.current = data.profileVersion;
          }
          if (dirtyRef.current) return;
          const base = data?.onboardingProfile
            ? normalizeOnboardingProfile(data.onboardingProfile)
            : loadOnboardingProfile(localStorage, userScope);
          const mergedCustomHabits =
            Array.isArray(habitsData?.customHabits) ? habitsData.customHabits : base.customHabits;
          if (data?.onboardingProfile || Array.isArray(habitsData?.customHabits)) {
            const normalized = saveOnboardingProfile(
              { ...base, customHabits: mergedCustomHabits },
              localStorage,
              userScope,
            );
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

  function handleAddCustomZone() {
    const clean = customZoneInput.trim().replace(/\s+/g, " ").slice(0, 48);
    if (!clean) return;
    updateProfile((current) => {
      if (current.customTargetZones.some((item) => item.toLowerCase() === clean.toLowerCase())) {
        return current;
      }
      return {
        ...current,
        customTargetZones: [...current.customTargetZones, clean].slice(0, 12),
      };
    });
    setCustomZoneInput("");
  }

  function handleRemoveCustomZone(label: string) {
    updateProfile((current) => ({
      ...current,
      customTargetZones: current.customTargetZones.filter((item) => item !== label),
    }));
  }

  function handleAddCustomEquipment() {
    const clean = customEquipInput.trim().replace(/\s+/g, " ").slice(0, 48);
    if (!clean) return;
    updateProfile((current) => {
      if (current.customEquipment.some((item) => item.toLowerCase() === clean.toLowerCase())) {
        return current;
      }
      return {
        ...current,
        customEquipment: [...current.customEquipment, clean].slice(0, 12),
      };
    });
    setCustomEquipInput("");
  }

  function handleRemoveCustomEquipment(label: string) {
    updateProfile((current) => ({
      ...current,
      customEquipment: current.customEquipment.filter((item) => item !== label),
    }));
  }

  function handleAddCustomStore() {
    const clean = customStoreInput.trim().replace(/\s+/g, " ").slice(0, 60);
    if (!clean) return;
    updateProfile((current) => {
      if (current.groceryStores.some((item) => item.toLowerCase() === clean.toLowerCase())) {
        return current;
      }
      return {
        ...current,
        groceryStores: [...current.groceryStores, clean].slice(0, 16),
      };
    });
    setCustomStoreInput("");
  }

  function handleAddCustomHabit() {
    const clean = customHabitInput.trim().replace(/\s+/g, " ").slice(0, 52);
    if (!clean) return;
    const key = slugifyCustomHabitKey(clean);
    const current = latestProfileRef.current;
    if (current.customHabits.some((item) => item.key === key || item.label.toLowerCase() === clean.toLowerCase())) {
      setCustomHabitInput("");
      return;
    }
    const nextItem: CustomHabitItem = { key, label: clean };
    const nextList = [...current.customHabits, nextItem].slice(0, 12);
    const nextProfile: Profile = { ...current, customHabits: nextList };

    updateProfile((prev) => {
      if (prev.customHabits.some((item) => item.key === key || item.label.toLowerCase() === clean.toLowerCase())) {
        return prev;
      }
      return { ...prev, customHabits: [...prev.customHabits, nextItem].slice(0, 12) };
    });
    setCustomHabitInput("");

    const saved = saveOnboardingProfile(nextProfile, window.localStorage, userScope);
    window.dispatchEvent(
      new CustomEvent<OnboardingProfile>("collective-wellness:profile-updated", { detail: normalizeOnboardingProfile(saved) }),
    );
    if (userScope) {
      void fetch("/api/habits", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_habit", habitKey: key, label: clean }),
      }).catch(() => undefined);
    }
  }

  function handleRemoveCustomHabit(key: string) {
    const current = latestProfileRef.current;
    const nextList = current.customHabits.filter((item) => item.key !== key);
    const nextProfile: Profile = { ...current, customHabits: nextList };

    updateProfile((prev) => ({
      ...prev,
      customHabits: prev.customHabits.filter((item) => item.key !== key),
    }));

    const saved = saveOnboardingProfile(nextProfile, window.localStorage, userScope);
    window.dispatchEvent(
      new CustomEvent<OnboardingProfile>("collective-wellness:profile-updated", { detail: normalizeOnboardingProfile(saved) }),
    );
    if (userScope) {
      void fetch(`/api/habits?habitKey=${encodeURIComponent(key)}`, {
        method: "DELETE",
        credentials: "same-origin",
      }).catch(() => undefined);
    }
  }

  useEffect(() => {
    connectionsRef.current = storedConnections;
  }, [storedConnections]);

  useEffect(() => {
    const onConnectionsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<WearableConnectionRecord[]>).detail;
      if (Array.isArray(detail)) {
        connectionsRef.current = detail;
        setStoredConnections(detail);
      }
    };
    window.addEventListener(WEARABLE_CONNECTIONS_UPDATED_EVENT, onConnectionsUpdated);
    return () => window.removeEventListener(WEARABLE_CONNECTIONS_UPDATED_EVENT, onConnectionsUpdated);
  }, []);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    const controller = new AbortController();

    async function hydrateWearableConnections() {
      const localConns = loadLocalWearableConnections(window.localStorage, userScope);
      let resolved = localConns;

      if (userScope) {
        try {
          const res = await fetch("/api/wearables", {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (res.ok) {
            const data = (await res.json()) as {
              connections?: WearableConnectionRecord[];
              storedConnections?: WearableConnectionRecord[];
            };
            const serverRows = Array.isArray(data.storedConnections)
              ? data.storedConnections
              : Array.isArray(data.connections)
                ? data.connections
                : [];
            resolved = saveLocalWearableConnections(
              [...localConns, ...serverRows],
              window.localStorage,
              userScope,
            );
          }
        } catch {
          /* fall back to local wearable connection state */
        }
      }

      if (!active || controller.signal.aborted) return;
      connectionsRef.current = resolved;
      setStoredConnections(resolved);
    }

    void hydrateWearableConnections();
    return () => {
      active = false;
      controller.abort();
    };
  }, [ready, userScope]);

  function handleAddCustomWearable() {
    const clean = customWearableInput.trim().replace(/\s+/g, " ").slice(0, 52);
    if (!clean) return;
    const partner = resolveWearablePartnerApp(clean, customWearablePartner);
    const syncMethod = resolveWearableSyncMethod(clean, partner.name, customWearableSyncMethod);
    updateProfile((current) => {
      if (current.customWearables.some((item) => item.name.toLowerCase() === clean.toLowerCase())) {
        return current;
      }
      const next: CustomWearableItem = { name: clean, partnerApp: partner.name, syncMethod };
      return {
        ...current,
        customWearables: [...current.customWearables, next].slice(0, 12),
      };
    });
    setCustomWearableInput("");
    setCustomWearableAlert(null);
  }

  function handlePickUnlistedSuggestion(deviceName: string) {
    const detection = detectWearablePartnerApp(deviceName);
    setCustomWearableInput(deviceName);
    setCustomWearablePartner(detection.partner.name);
    setCustomWearableSyncMethod(detection.partner.defaultSyncMethod);
    setCustomWearableAlert(detection.alertMessage);
  }

  function handleRemoveCustomWearable(name: string) {
    updateProfile((current) => ({
      ...current,
      customWearables: current.customWearables.filter((item) => item.name !== name),
    }));
  }

  const selectedWearableConnections = useMemo(
    () =>
      mergeWearablesWithConnections({
        presetHardware: profile.hardware,
        customWearables: profile.customWearables,
        storedConnections,
      }),
    [profile.customWearables, profile.hardware, storedConnections],
  );

  async function handleToggleWearablePairing(
    record: WearableConnectionRecord,
    overrideStatus?: WearableConnectionStatus,
    overrideSyncMethod?: WearableSyncMethod,
  ) {
    const nextStatus: WearableConnectionStatus =
      overrideStatus ?? (record.status === "connected" ? "not_connected" : "connected");
    const nextSyncMethod: WearableSyncMethod = overrideSyncMethod ?? record.syncMethod;
    setPairingDevice(record.deviceName);
    setPairingWarning(false);

    const optimistic: WearableConnectionRecord = {
      ...record,
      syncMethod: nextSyncMethod,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };
    const nextLocal = saveLocalWearableConnections(
      [
        ...connectionsRef.current.filter(
          (item) => item.deviceName.toLowerCase() !== record.deviceName.toLowerCase(),
        ),
        optimistic,
      ],
      window.localStorage,
      userScope,
    );
    connectionsRef.current = nextLocal;
    setStoredConnections(nextLocal);
    dispatchWearableConnectionsUpdated(nextLocal);

    if (!userScope) {
      setPairingNotice(
        nextStatus === "connected"
          ? `${record.deviceName} paired via ${record.partnerApp} (${nextSyncMethod}) on this device.`
          : `${record.deviceName} marked Not Connected on this device.`,
      );
      setPairingDevice(null);
      return;
    }

    try {
      const response = await fetch("/api/wearables", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceName: record.deviceName,
          partnerApp: record.partnerApp,
          syncMethod: nextSyncMethod,
          status: nextStatus,
        }),
      });
      if (!response.ok) {
        setPairingWarning(true);
        setPairingNotice(`Updated ${record.deviceName} locally. Cloud sync failed — try again.`);
        return;
      }
      const data = (await response.json()) as {
        connection?: WearableConnectionRecord;
        connections?: WearableConnectionRecord[];
        storedConnections?: WearableConnectionRecord[];
      };
      const serverRows = Array.isArray(data.storedConnections)
        ? data.storedConnections
        : Array.isArray(data.connections)
          ? data.connections
          : [];
      const mergedRows = data.connection
        ? [
            ...connectionsRef.current.filter(
              (item) => item.deviceName.toLowerCase() !== data.connection!.deviceName.toLowerCase(),
            ),
            ...serverRows,
            data.connection,
          ]
        : [...connectionsRef.current, ...serverRows];
      const synced = saveLocalWearableConnections(mergedRows, window.localStorage, userScope);
      connectionsRef.current = synced;
      setStoredConnections(synced);
      dispatchWearableConnectionsUpdated(synced);
      setPairingNotice(
        nextStatus === "connected"
          ? `${record.deviceName} paired via ${record.partnerApp} (${nextSyncMethod}) and saved to your account.`
          : `${record.deviceName} disconnected and saved to your account.`,
      );
    } catch {
      setPairingWarning(true);
      setPairingNotice(`Updated ${record.deviceName} locally. Cloud sync unavailable.`);
    } finally {
      setPairingDevice(null);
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

      <section className="onboarding-group" id="section-fitness">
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
            {profile.customEquipment.map((item) => (
              <span key={item} className="choice-chip custom-added-chip" data-testid="onboarding-custom-equipment-chip">
                <span>{item}</span>
                <button
                  type="button"
                  className="chip-remove-btn"
                  aria-label={`Remove custom equipment ${item}`}
                  onClick={() => handleRemoveCustomEquipment(item)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>

          <div className="custom-option-row">
            <input
              type="text"
              placeholder="Add custom equipment (e.g. Pull-up Bar, Rowing Erg)"
              aria-label="Add custom fitness equipment"
              data-testid="add-custom-equipment-input"
              value={customEquipInput}
              onChange={(e) => setCustomEquipInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddCustomEquipment();
                }
              }}
            />
            <button
              type="button"
              className="secondary-button"
              data-testid="add-custom-equipment-btn"
              onClick={handleAddCustomEquipment}
            >
              Add equipment +
            </button>
          </div>
        </div>
      </section>

      <section className="onboarding-group">
        <p className="eyebrow">TARGET AREAS · {profile.targetZones.length + profile.customTargetZones.length} SELECTED</p>
        <h2>Which muscle and body zones would you like to focus on?</h2>
        <p className="group-hint">Select any of the 12 targeted body zones or add your own custom focus area.</p>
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
          {profile.customTargetZones.map((zone) => (
            <span key={zone} className="choice-chip custom-added-chip" data-testid="onboarding-custom-zone-chip">
              <span>{zone}</span>
              <button
                type="button"
                className="chip-remove-btn"
                aria-label={`Remove custom focus area ${zone}`}
                onClick={() => handleRemoveCustomZone(zone)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <div className="custom-option-row">
          <input
            type="text"
            placeholder="Add custom muscle or focus area (e.g. Hip Flexors, Grip)"
            aria-label="Add custom target muscle group"
            data-testid="add-custom-zone-input"
            value={customZoneInput}
            onChange={(e) => setCustomZoneInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddCustomZone();
              }
            }}
          />
          <button
            type="button"
            className="secondary-button"
            data-testid="add-custom-zone-btn"
            onClick={handleAddCustomZone}
          >
            Add focus +
          </button>
        </div>
      </section>

      <section className="onboarding-group" id="section-nutrition">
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
              data-testid="onboarding-fasting-window-select"
              value={profile.fastingWindow}
              onChange={(event) => handleFastingWindowChange(event.target.value)}
            >
              {QUESTIONNAIRE_FASTING_WINDOW_ORDER.map((window) => (
                <option key={window} value={window}>
                  {formatFastingWindowLabel(window, timeFormat)}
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
        <div className="custom-option-row">
          <input
            type="text"
            placeholder="Write in a custom grocery store (e.g. H-E-B, Wegmans, Farmers Market)"
            aria-label="Add custom grocery store"
            data-testid="add-custom-store-input"
            value={customStoreInput}
            onChange={(e) => setCustomStoreInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddCustomStore();
              }
            }}
          />
          <button
            type="button"
            className="secondary-button"
            data-testid="add-custom-store-btn"
            onClick={handleAddCustomStore}
          >
            Add store +
          </button>
        </div>
      </section>

      <section className="onboarding-group" id="section-habits">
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
          {profile.customHabits.map((custom) => (
            <span key={custom.key} className="choice-chip custom-added-chip" data-testid="onboarding-custom-habit-chip">
              <span>{custom.label}</span>
              <button
                type="button"
                className="chip-remove-btn"
                aria-label={`Remove custom habit ${custom.label}`}
                onClick={() => handleRemoveCustomHabit(custom.key)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <div className="custom-option-row">
          <input
            type="text"
            placeholder="Add custom daily habit (e.g. Cold plunge, Read 20 pages)"
            aria-label="Add custom daily habit"
            data-testid="add-custom-habit-input"
            value={customHabitInput}
            onChange={(e) => setCustomHabitInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddCustomHabit();
              }
            }}
          />
          <button
            type="button"
            className="secondary-button"
            data-testid="add-custom-habit-btn"
            onClick={handleAddCustomHabit}
          >
            Add habit +
          </button>
        </div>
      </section>

      <section className="onboarding-group" id="section-wearables">
        <p className="eyebrow">
          HARDWARE SYNC · {profile.hardware.length + profile.customWearables.length} SELECTED
        </p>
        <h2>Connect your wearable hardware, partner apps, and sync methods.</h2>
        <p className="group-hint">
          Select preset platforms or add any unlisted wearable (e.g., Amazfit, Coros, Suunto, Ultrahuman, or niche trackers), pick its partner app and sync method, and pair directly from here or your User Profile.
        </p>
        <div className="choice-grid" role="group" aria-label="Hardware sync devices">
          {devices.map((device) => {
            const partner = resolveWearablePartnerApp(device);
            return (
              <label key={device} className="choice-chip wearable-partner-choice">
                <input
                  type="checkbox"
                  aria-label={device}
                  checked={profile.hardware.includes(device)}
                  onChange={() => toggleArrayField("hardware", device)}
                />
                <span className="wearable-choice-text">
                  <span>{device}</span>
                  <small>
                    via {partner.name} · {partner.defaultSyncMethod}
                  </small>
                </span>
              </label>
            );
          })}
          {profile.customWearables.map((item) => (
            <span key={item.name} className="choice-chip custom-added-chip" data-testid="onboarding-custom-wearable-chip">
              <span className="wearable-choice-text">
                <span>{item.name}</span>
                <small>
                  via {item.partnerApp} · {item.syncMethod}
                </small>
              </span>
              <button
                type="button"
                className="chip-remove-btn"
                aria-label={`Remove custom wearable ${item.name}`}
                onClick={() => handleRemoveCustomWearable(item.name)}
              >
                ×
              </button>
            </span>
          ))}
        </div>

        <div className="unlisted-wearable-box" data-testid="unlisted-wearable-builder">
          <div className="unlisted-suggestions-row">
            <small className="unlisted-suggestions-label">Quick-fill unlisted tracker:</small>
            {UNLISTED_WEARABLE_SUGGESTIONS.map((deviceName) => (
              <button
                key={deviceName}
                type="button"
                className="fitness-sync-chip"
                data-testid={`suggest-wearable-${wearableDeviceSlug(deviceName)}`}
                onClick={() => handlePickUnlistedSuggestion(deviceName)}
              >
                + {deviceName}
              </button>
            ))}
          </div>

          <div className="custom-option-row custom-wearable-row">
            <input
              type="text"
              placeholder="Add custom or unlisted wearable (Amazfit, Coros, Suunto, Ultrahuman...)"
              aria-label="Add custom wearable device"
              data-testid="add-custom-wearable-input"
              value={customWearableInput}
              onChange={(e) => {
                const nextVal = e.target.value;
                setCustomWearableInput(nextVal);
                if (nextVal.trim().length >= 3) {
                  const detection = detectWearablePartnerApp(nextVal);
                  setCustomWearablePartner(detection.partner.name);
                  setCustomWearableSyncMethod(detection.partner.defaultSyncMethod);
                  setCustomWearableAlert(detection.alertMessage);
                } else {
                  setCustomWearableAlert(null);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddCustomWearable();
                }
              }}
            />
            <select
              aria-label="Required partner app for custom wearable"
              data-testid="add-custom-wearable-partner"
              value={customWearablePartner}
              onChange={(e) => {
                const nextPartnerName = e.target.value as PartnerAppName;
                setCustomWearablePartner(nextPartnerName);
                const detection = detectWearablePartnerApp(
                  customWearableInput || nextPartnerName,
                  nextPartnerName,
                );
                setCustomWearableSyncMethod(detection.partner.defaultSyncMethod);
                setCustomWearableAlert(
                  customWearableInput.trim().length >= 3 ? detection.alertMessage : null,
                );
              }}
            >
              {PARTNER_APP_NAMES.map((app) => (
                <option key={app} value={app}>
                  Partner: {app}
                </option>
              ))}
            </select>
            <select
              aria-label="Sync method for custom wearable"
              data-testid="add-custom-wearable-sync-method"
              value={customWearableSyncMethod}
              onChange={(e) => setCustomWearableSyncMethod(e.target.value as WearableSyncMethod)}
            >
              {WEARABLE_SYNC_METHODS.map((method) => (
                <option key={method} value={method}>
                  Sync: {method}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="secondary-button"
              data-testid="add-custom-wearable-btn"
              onClick={handleAddCustomWearable}
            >
              Add wearable +
            </button>
          </div>
          {customWearableAlert && (
            <p
              className="unsupported-wearable-alert"
              role="alert"
              data-testid="unsupported-wearable-alert"
            >
              {customWearableAlert}
            </p>
          )}
        </div>

        {selectedWearableConnections.length > 0 && (
          <div className="onboarding-pairing-panel" data-testid="onboarding-wearable-pairing-list">
            <div className="onboarding-pairing-head">
              <div>
                <span className="eyebrow">DIRECT PAIRING &amp; LIVE SYNC STATUS</span>
                <p className="group-hint">
                  Pair any selected preset or custom wearable now — connection status syncs immediately to Neon PostgreSQL and your User Profile.
                </p>
              </div>
              <Link className="text-link" href="/profile">
                Manage in Profile →
              </Link>
            </div>

            {pairingNotice && (
              <p
                className={pairingWarning ? "save-warning" : "save-confirmation"}
                aria-live="polite"
                data-testid="onboarding-wearable-sync-message"
              >
                {pairingNotice}
              </p>
            )}

            <ul className="profile-wearables-list">
              {selectedWearableConnections.map((item) => {
                const slug = wearableDeviceSlug(item.deviceName);
                const isConnected = item.status === "connected";
                const isBusy = pairingDevice === item.deviceName;
                return (
                  <li
                    key={item.deviceName}
                    className={isConnected ? "profile-wearable-row connected" : "profile-wearable-row"}
                    data-testid={`onboarding-wearable-row-${slug}`}
                  >
                    <div className="profile-wearable-info">
                      <strong>{item.deviceName}</strong>
                      <small data-testid={`onboarding-wearable-meta-${slug}`}>
                        Partner: <strong>{item.partnerApp}</strong> · Method:{" "}
                        <strong data-testid={`onboarding-wearable-method-${slug}`}>{item.syncMethod}</strong>
                      </small>
                      {!item.supported && item.unsupportedAlert && (
                        <small
                          className="unsupported-wearable-inline"
                          role="alert"
                          data-testid={`onboarding-unsupported-wearable-alert-${slug}`}
                        >
                          {item.unsupportedAlert}
                        </small>
                      )}
                    </div>

                    <div className="profile-wearable-actions">
                      <select
                        className="wearable-inline-method-select"
                        aria-label={`Sync method for ${item.deviceName}`}
                        data-testid={`onboarding-wearable-method-select-${slug}`}
                        value={item.syncMethod}
                        disabled={isBusy}
                        onChange={(e) => {
                          const nextMethod = e.target.value as WearableSyncMethod;
                          updateProfile((current) => ({
                            ...current,
                            customWearables: current.customWearables.map((cw) =>
                              cw.name.toLowerCase() === item.deviceName.toLowerCase()
                                ? { ...cw, syncMethod: nextMethod }
                                : cw,
                            ),
                          }));
                          void handleToggleWearablePairing(item, item.status, nextMethod);
                        }}
                      >
                        {WEARABLE_SYNC_METHODS.map((method) => (
                          <option key={method} value={method}>
                            {method}
                          </option>
                        ))}
                      </select>

                      <span
                        className={isConnected ? "sh-status-badge tone-green" : "sh-status-badge tone-honey"}
                        data-testid={`onboarding-wearable-status-${slug}`}
                      >
                        {isConnected ? "Connected" : "Not Connected"}
                      </span>

                      <button
                        type="button"
                        className={isConnected ? "secondary-button profile-connect-btn" : "primary-link profile-connect-btn"}
                        disabled={isBusy}
                        data-testid={`onboarding-wearable-connect-${slug}`}
                        onClick={() => void handleToggleWearablePairing(item)}
                      >
                        {isBusy
                          ? "Pairing..."
                          : isConnected
                            ? "Disconnect"
                            : `Pair via ${item.partnerApp}`}
                      </button>

                      <a
                        href={item.partnerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-link profile-partner-portal-link"
                      >
                        Portal ↗
                      </a>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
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
