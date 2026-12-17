"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import { formatAgendaTime } from "../../lib/calendar-agenda";
import {
  HABIT_BASELINE_LABELS,
  loadOnboardingProfile,
  normalizeOnboardingProfile,
  saveOnboardingProfile,
  slugifyCustomHabitKey,
  type OnboardingProfile,
  type OnboardingProfileInput,
} from "../../lib/onboarding-profile";
import { formatFastingWindowLabel } from "../../lib/time-format";
import { useTimeFormat } from "../../lib/use-time-format";
import {
  detectWearablePartnerApp,
  dispatchWearableConnectionsUpdated,
  loadLocalWearableConnections,
  mergeWearablesWithConnections,
  saveLocalWearableConnections,
  WEARABLE_CONNECTIONS_UPDATED_EVENT,
  WEARABLE_SYNC_METHODS,
  wearableDeviceSlug,
  type WearableConnectionRecord,
  type WearableConnectionStatus,
  type WearableSyncMethod,
} from "../../lib/wearable-partners";

export default function ProfilePlanSections() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;
  const timeFormat = useTimeFormat();

  const [onboarding, setOnboarding] = useState<OnboardingProfile>(() => normalizeOnboardingProfile(undefined));
  const [storedConnections, setStoredConnections] = useState<WearableConnectionRecord[]>([]);
  const [updatingDevice, setUpdatingDevice] = useState<string | null>(null);
  const [connectionMessage, setConnectionMessage] = useState<string>("");
  const [connectionWarning, setConnectionWarning] = useState<boolean>(false);
  const [customZoneInput, setCustomZoneInput] = useState<string>("");
  const [customStoreInput, setCustomStoreInput] = useState<string>("");
  const [customHabitInput, setCustomHabitInput] = useState<string>("");
  const [customWearableInput, setCustomWearableInput] = useState<string>("");
  const [profileSyncNotice, setProfileSyncNotice] = useState<string>("");

  const connectionsRef = useRef<WearableConnectionRecord[]>(storedConnections);

  useEffect(() => {
    connectionsRef.current = storedConnections;
  }, [storedConnections]);

  useEffect(() => {
    const onProfileUpdated = (event: Event) => {
      const detail = (event as CustomEvent<OnboardingProfile>).detail;
      if (detail && typeof detail === "object") {
        setOnboarding(normalizeOnboardingProfile(detail));
      }
    };
    window.addEventListener("collective-wellness:profile-updated", onProfileUpdated);
    const onConnectionsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<WearableConnectionRecord[]>).detail;
      if (Array.isArray(detail)) {
        connectionsRef.current = detail;
        setStoredConnections(detail);
      }
    };
    window.addEventListener(WEARABLE_CONNECTIONS_UPDATED_EVENT, onConnectionsUpdated);
    return () => {
      window.removeEventListener("collective-wellness:profile-updated", onProfileUpdated);
      window.removeEventListener(WEARABLE_CONNECTIONS_UPDATED_EVENT, onConnectionsUpdated);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    const controller = new AbortController();

    async function hydrate() {
      const localOnboarding = loadOnboardingProfile(window.localStorage, userScope);
      const localConns = loadLocalWearableConnections(window.localStorage, userScope);
      let resolvedOnboarding = localOnboarding;
      let resolvedConns = localConns;

      if (userScope) {
        const [settingsResult, wearablesResult] = await Promise.allSettled([
          fetch("/api/settings", {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          }).then(async (res) =>
            res.ok ? (res.json() as Promise<{ onboardingProfile?: OnboardingProfileInput | null }>) : null,
          ),
          fetch("/api/wearables", {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          }).then(async (res) =>
            res.ok ? (res.json() as Promise<{ connections?: WearableConnectionRecord[] }>) : null,
          ),
        ]);

        if (settingsResult.status === "fulfilled" && settingsResult.value?.onboardingProfile) {
          resolvedOnboarding = saveOnboardingProfile(
            settingsResult.value.onboardingProfile,
            window.localStorage,
            userScope,
          );
        }
        if (wearablesResult.status === "fulfilled" && Array.isArray(wearablesResult.value?.connections)) {
          resolvedConns = saveLocalWearableConnections(
            [...localConns, ...wearablesResult.value.connections],
            window.localStorage,
            userScope,
          );
        }
      }

      if (!active || controller.signal.aborted) return;
      setOnboarding(resolvedOnboarding);
      connectionsRef.current = resolvedConns;
      setStoredConnections(resolvedConns);
    }

    void hydrate();
    return () => {
      active = false;
      controller.abort();
    };
  }, [ready, userScope]);

  const wearableList = useMemo(
    () =>
      mergeWearablesWithConnections({
        presetHardware: onboarding.hardware,
        customWearables: onboarding.customWearables,
        storedConnections,
      }),
    [onboarding.customWearables, onboarding.hardware, storedConnections],
  );

  async function handleToggleConnection(
    record: WearableConnectionRecord,
    overrideStatus?: WearableConnectionStatus,
    overrideSyncMethod?: WearableSyncMethod,
  ) {
    const nextStatus: WearableConnectionStatus =
      overrideStatus ?? (record.status === "connected" ? "not_connected" : "connected");
    const nextSyncMethod: WearableSyncMethod = overrideSyncMethod ?? record.syncMethod;
    setUpdatingDevice(record.deviceName);
    setConnectionWarning(false);

    const optimisticRecord: WearableConnectionRecord = {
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
        optimisticRecord,
      ],
      window.localStorage,
      userScope,
    );
    connectionsRef.current = nextLocal;
    setStoredConnections(nextLocal);
    dispatchWearableConnectionsUpdated(nextLocal);

    if (!userScope) {
      setConnectionMessage(
        nextStatus === "connected"
          ? `${record.deviceName} marked Connected via ${record.partnerApp} (${nextSyncMethod}) on this device.`
          : `${record.deviceName} marked Not Connected (${nextSyncMethod}) on this device.`,
      );
      setUpdatingDevice(null);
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
        setConnectionWarning(true);
        setConnectionMessage(
          `Updated ${record.deviceName} locally. Cloud sync failed — try again.`,
        );
        return;
      }
      const data = await response.json() as {
        connection?: WearableConnectionRecord;
        connections?: WearableConnectionRecord[];
        storedConnections?: WearableConnectionRecord[];
      };
      const serverRows = Array.isArray(data.storedConnections)
        ? data.storedConnections
        : Array.isArray(data.connections)
          ? data.connections
          : [];
      if (serverRows.length > 0 || data.connection) {
        const merged = data.connection ? [...serverRows, data.connection] : serverRows;
        const synced = saveLocalWearableConnections(merged, window.localStorage, userScope);
        connectionsRef.current = synced;
        setStoredConnections(synced);
        dispatchWearableConnectionsUpdated(synced);
      }
      setConnectionMessage(
        nextStatus === "connected"
          ? `${record.deviceName} connected via ${record.partnerApp} (${nextSyncMethod}) and saved to your account.`
          : `${record.deviceName} updated (${nextSyncMethod}) and saved to your account.`,
      );
    } catch {
      setConnectionWarning(true);
      setConnectionMessage(`Updated ${record.deviceName} locally. Cloud sync unavailable.`);
    } finally {
      setUpdatingDevice(null);
    }
  }

  const allZones = [...onboarding.targetZones, ...onboarding.customTargetZones];
  const allEquipment = [...onboarding.fitnessGoals.equipment, ...onboarding.customEquipment];

  function persistOnboardingPatch(
    updater: (current: OnboardingProfile) => OnboardingProfile,
    notice: string,
  ) {
    const next = saveOnboardingProfile(updater(onboarding), window.localStorage, userScope);
    setOnboarding(next);
    setProfileSyncNotice(notice);
    window.dispatchEvent(
      new CustomEvent<OnboardingProfile>("collective-wellness:profile-updated", { detail: next }),
    );
    if (userScope) {
      void fetch("/api/settings", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingProfile: next }),
      }).catch(() => undefined);
    }
  }

  function handleProfileAddZone() {
    const clean = customZoneInput.trim().replace(/\s+/g, " ").slice(0, 48);
    if (!clean) return;
    if (
      !onboarding.targetZones.some((item) => item.toLowerCase() === clean.toLowerCase()) &&
      !onboarding.customTargetZones.some((item) => item.toLowerCase() === clean.toLowerCase())
    ) {
      persistOnboardingPatch(
        (current) => ({
          ...current,
          customTargetZones: [...current.customTargetZones, clean].slice(0, 12),
        }),
        `Added custom target area "${clean}" and synced with Fitness & Questionnaire.`,
      );
    }
    setCustomZoneInput("");
  }

  function handleProfileAddStore() {
    const clean = customStoreInput.trim().replace(/\s+/g, " ").slice(0, 60);
    if (!clean) return;
    if (!onboarding.groceryStores.some((item) => item.toLowerCase() === clean.toLowerCase())) {
      persistOnboardingPatch(
        (current) => ({
          ...current,
          groceryStores: [...current.groceryStores, clean].slice(0, 16),
        }),
        `Added "${clean}" to preferred grocery stores and synced with Grocery & Questionnaire.`,
      );
    }
    setCustomStoreInput("");
  }

  function handleProfileAddHabit() {
    const clean = customHabitInput.trim().replace(/\s+/g, " ").slice(0, 52);
    if (!clean) return;
    const key = slugifyCustomHabitKey(clean);
    if (!onboarding.customHabits.some((item) => item.key === key || item.label.toLowerCase() === clean.toLowerCase())) {
      persistOnboardingPatch(
        (current) => ({
          ...current,
          customHabits: [...current.customHabits, { key, label: clean }].slice(0, 12),
        }),
        `Added custom habit "${clean}" and synced with Habits, Today Hub & Questionnaire.`,
      );
    }
    setCustomHabitInput("");
  }

  function handleProfileAddWearable() {
    const clean = customWearableInput.trim().replace(/\s+/g, " ").slice(0, 52);
    if (!clean) return;
    const detection = detectWearablePartnerApp(clean);
    if (
      !onboarding.hardware.some((item) => item.toLowerCase() === clean.toLowerCase()) &&
      !onboarding.customWearables.some((item) => item.name.toLowerCase() === clean.toLowerCase())
    ) {
      persistOnboardingPatch(
        (current) => ({
          ...current,
          customWearables: [
            ...current.customWearables,
            {
              name: clean,
              partnerApp: detection.partner.name,
              syncMethod: detection.partner.defaultSyncMethod,
            },
          ].slice(0, 12),
        }),
        `Added "${clean}" (via ${detection.partner.name}) and synced with Questionnaire.`,
      );
    }
    setCustomWearableInput("");
  }

  return (
    <section
      className="profile-plan-sections"
      aria-label="Wellness questionnaire selections by section"
      data-testid="profile-questionnaire-sections"
    >
      <div className="profile-sections-head">
        <div>
          <p className="eyebrow">QUESTIONNAIRE SELECTIONS BY SECTION</p>
          <h2>Review and edit each part of your plan</h2>
        </div>
        <Link className="text-link" href="/onboarding">
          Edit full questionnaire →
        </Link>
      </div>

      {profileSyncNotice && (
        <p className="save-confirmation" aria-live="polite" data-testid="profile-custom-sync-notice">
          {profileSyncNotice}
        </p>
      )}

      <div className="profile-sections-grid">
        {/* Section 1: Fitness Goals & Routine */}
        <section className="profile-plan-card sh-card" data-testid="profile-section-fitness">
          <div className="profile-plan-card-head">
            <div>
              <span className="eyebrow">FITNESS &amp; MOVEMENT</span>
              <h3>Goals, routine &amp; equipment</h3>
            </div>
            <Link
              href="/onboarding#section-fitness"
              className="secondary-button profile-section-edit-link"
              data-testid="profile-edit-fitness"
            >
              Edit Fitness →
            </Link>
          </div>
          <dl className="profile-summary-list">
            <div>
              <dt>Split frequency</dt>
              <dd>{onboarding.workoutDays} days / week</dd>
            </div>
            <div>
              <dt>Primary modality</dt>
              <dd>{onboarding.fitnessGoals.primaryModality}</dd>
            </div>
            <div>
              <dt>Routine style</dt>
              <dd>{onboarding.fitnessGoals.routinePreset}</dd>
            </div>
          </dl>
          <div className="profile-chip-block">
            <small>Target muscle groups</small>
            <div className="profile-chip-row">
              {allZones.length > 0 ? (
                allZones.map((zone) => (
                  <span key={zone} className="wearable-metric-chip">
                    {zone}
                  </span>
                ))
              ) : (
                <span className="wearable-metric-chip">Balanced full body</span>
              )}
            </div>
            <div className="custom-option-row compact">
              <input
                type="text"
                placeholder="Write in custom target area..."
                aria-label="Write in custom target area on Profile"
                data-testid="profile-add-custom-zone-input"
                value={customZoneInput}
                onChange={(e) => setCustomZoneInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleProfileAddZone();
                  }
                }}
              />
              <button
                type="button"
                className="secondary-button"
                data-testid="profile-add-custom-zone-btn"
                onClick={handleProfileAddZone}
              >
                Add +
              </button>
            </div>
          </div>
          <div className="profile-chip-block">
            <small>Equipment</small>
            <div className="profile-chip-row">
              {allEquipment.map((item) => (
                <span key={item} className="wearable-metric-chip">
                  {item}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Section 2: Nutrition & Grocery Plan */}
        <section className="profile-plan-card sh-card" data-testid="profile-section-nutrition">
          <div className="profile-plan-card-head">
            <div>
              <span className="eyebrow">NUTRITION &amp; GROCERIES</span>
              <h3>Diet schedule &amp; stores</h3>
            </div>
            <Link
              href="/onboarding#section-nutrition"
              className="secondary-button profile-section-edit-link"
              data-testid="profile-edit-nutrition"
            >
              Edit Nutrition →
            </Link>
          </div>
          <dl className="profile-summary-list">
            <div>
              <dt>Diet style</dt>
              <dd>{onboarding.dietPlan.style}</dd>
            </div>
            <div>
              <dt>Fasting window</dt>
              <dd data-testid="profile-fasting-window-value">
                {formatFastingWindowLabel(onboarding.fastingWindow, timeFormat)}
              </dd>
            </div>
            <div>
              <dt>Active days</dt>
              <dd>
                {onboarding.dietPlan.activeDaysPerWeek}d/wk ({onboarding.dietPlan.activeDays.join(", ")})
              </dd>
            </div>
            <div>
              <dt>Location &amp; budget</dt>
              <dd>
                {onboarding.location || "Not set"} · {onboarding.groceryBudget}
              </dd>
            </div>
          </dl>
          <div className="profile-chip-block">
            <small>Preferred grocery stores</small>
            <div className="profile-chip-row">
              {onboarding.groceryStores.length > 0 ? (
                onboarding.groceryStores.map((store) => (
                  <span key={store} className="wearable-metric-chip">
                    {store}
                  </span>
                ))
              ) : (
                <span className="wearable-metric-chip">Add nearby stores</span>
              )}
            </div>
            <div className="custom-option-row compact">
              <input
                type="text"
                placeholder="Write in custom grocery store..."
                aria-label="Write in custom grocery store on Profile"
                data-testid="profile-add-custom-store-input"
                value={customStoreInput}
                onChange={(e) => setCustomStoreInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleProfileAddStore();
                  }
                }}
              />
              <button
                type="button"
                className="secondary-button"
                data-testid="profile-add-custom-store-btn"
                onClick={handleProfileAddStore}
              >
                Add +
              </button>
            </div>
          </div>
        </section>

        {/* Section 3: Habits & Mindfulness */}
        <section className="profile-plan-card sh-card" data-testid="profile-section-habits">
          <div className="profile-plan-card-head">
            <div>
              <span className="eyebrow">HABITS &amp; MINDFULNESS</span>
              <h3>Daily anchors &amp; reminders</h3>
            </div>
            <Link
              href="/onboarding#section-habits"
              className="secondary-button profile-section-edit-link"
              data-testid="profile-edit-habits"
            >
              Edit Habits →
            </Link>
          </div>
          <dl className="profile-summary-list">
            <div>
              <dt>Meditation alarm</dt>
              <dd data-testid="profile-meditation-alarm-value">
                {formatAgendaTime(onboarding.habitBaselines.meditationAlarm, timeFormat)}
              </dd>
            </div>
            <div>
              <dt>Timezone</dt>
              <dd>{onboarding.habitBaselines.timezone}</dd>
            </div>
          </dl>
          <div className="profile-chip-block">
            <small>Tracked daily habits</small>
            <div className="profile-chip-row">
              {onboarding.habitBaselines.dailyHabits.map((key) => (
                <span key={key} className="wearable-metric-chip">
                  {HABIT_BASELINE_LABELS[key]}
                </span>
              ))}
              {onboarding.customHabits.map((custom) => (
                <span
                  key={custom.key}
                  className="wearable-metric-chip custom-habit-badge"
                  data-testid={`profile-custom-habit-${custom.key}`}
                >
                  {custom.label}
                </span>
              ))}
            </div>
            <div className="custom-option-row compact">
              <input
                type="text"
                placeholder="Write in custom daily habit..."
                aria-label="Write in custom habit on Profile"
                data-testid="profile-add-custom-habit-input"
                value={customHabitInput}
                onChange={(e) => setCustomHabitInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleProfileAddHabit();
                  }
                }}
              />
              <button
                type="button"
                className="secondary-button"
                data-testid="profile-add-custom-habit-btn"
                onClick={handleProfileAddHabit}
              >
                Add +
              </button>
            </div>
          </div>
        </section>

        {/* Section 4: Wearables & Partner App Connections */}
        <section className="profile-plan-card profile-wearables-card sh-card" data-testid="profile-section-wearables">
          <div className="profile-plan-card-head">
            <div>
              <span className="eyebrow">WEARABLES &amp; PARTNER APPS</span>
              <h3>Connected devices &amp; sync status</h3>
            </div>
            <Link
              href="/onboarding#section-wearables"
              className="secondary-button profile-section-edit-link"
              data-testid="profile-edit-wearables"
            >
              Edit Wearables →
            </Link>
          </div>

          {connectionMessage && (
            <p
              className={connectionWarning ? "save-warning" : "save-confirmation"}
              role="status"
              aria-live="polite"
              data-testid="profile-wearable-sync-message"
            >
              {connectionMessage}
            </p>
          )}

          {wearableList.length === 0 ? (
            <p className="group-hint">
              No wearables selected yet. Click <strong>Edit Wearables</strong> to choose from preset wearables or add your own custom device.
            </p>
          ) : (
            <ul className="profile-wearables-list">
              {wearableList.map((item) => {
                const slug = wearableDeviceSlug(item.deviceName);
                const isConnected = item.status === "connected";
                const isBusy = updatingDevice === item.deviceName;
                return (
                  <li
                    key={item.deviceName}
                    className={isConnected ? "profile-wearable-row connected" : "profile-wearable-row"}
                    data-testid={`profile-wearable-row-${slug}`}
                  >
                    <div className="profile-wearable-info">
                      <strong>{item.deviceName}</strong>
                      <small data-testid={`profile-wearable-partner-${slug}`}>
                        Partner app: <strong>{item.partnerApp}</strong> · Sync:{" "}
                        <strong data-testid={`profile-wearable-method-${slug}`}>{item.syncMethod}</strong>
                      </small>
                      {!item.supported && item.unsupportedAlert && (
                        <small
                          className="unsupported-wearable-inline"
                          role="alert"
                          data-testid={`profile-unsupported-wearable-alert-${slug}`}
                        >
                          {item.unsupportedAlert}
                        </small>
                      )}
                    </div>

                    <div className="profile-wearable-actions">
                      <select
                        className="wearable-inline-method-select"
                        aria-label={`Sync method for ${item.deviceName}`}
                        data-testid={`profile-wearable-method-select-${slug}`}
                        value={item.syncMethod}
                        disabled={isBusy}
                        onChange={(e) =>
                          void handleToggleConnection(item, item.status, e.target.value as WearableSyncMethod)
                        }
                      >
                        {WEARABLE_SYNC_METHODS.map((method) => (
                          <option key={method} value={method}>
                            {method}
                          </option>
                        ))}
                      </select>

                      <span
                        className={isConnected ? "sh-status-badge tone-green" : "sh-status-badge tone-honey"}
                        data-testid={`profile-wearable-status-${slug}`}
                      >
                        {isConnected ? "Connected" : "Not Connected"}
                      </span>

                      <button
                        type="button"
                        className={isConnected ? "secondary-button profile-connect-btn" : "primary-link profile-connect-btn"}
                        disabled={isBusy}
                        data-testid={`profile-wearable-connect-${slug}`}
                        onClick={() => void handleToggleConnection(item)}
                      >
                        {isBusy
                          ? "Updating..."
                          : isConnected
                            ? "Disconnect"
                            : `Connect via ${item.partnerApp}`}
                      </button>

                      <a
                        href={item.partnerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-link profile-partner-portal-link"
                        data-testid={`profile-wearable-portal-${slug}`}
                      >
                        {item.partnerApp} app ↗
                      </a>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="custom-option-row compact">
            <input
              type="text"
              placeholder="Write in custom or unlisted wearable (e.g. Amazfit, Coros, Suunto)..."
              aria-label="Write in custom wearable on Profile"
              data-testid="profile-add-custom-wearable-input"
              value={customWearableInput}
              onChange={(e) => setCustomWearableInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleProfileAddWearable();
                }
              }}
            />
            <button
              type="button"
              className="secondary-button"
              data-testid="profile-add-custom-wearable-btn"
              onClick={handleProfileAddWearable}
            >
              Add wearable +
            </button>
          </div>
        </section>
      </div>
    </section>
  );
}
