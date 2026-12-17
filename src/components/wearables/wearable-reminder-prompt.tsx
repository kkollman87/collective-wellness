"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import { loadOnboardingProfile } from "../../lib/onboarding-profile";
import {
  dispatchWearableConnectionsUpdated,
  loadLocalWearableConnections,
  mergeWearablesWithConnections,
  saveLocalWearableConnections,
  WEARABLE_CONNECTIONS_UPDATED_EVENT,
  wearableDeviceSlug,
  type WearableConnectionRecord,
} from "../../lib/wearable-partners";
import {
  dispatchWearableReminderUpdated,
  evaluateWearableReminderOnAppOpen,
  filterUnconnectedWearables,
  loadLocalWearableReminderState,
  saveLocalWearableReminderState,
  WEARABLE_REMINDER_CADENCE,
  type WearableReminderState,
} from "../../lib/wearable-reminders";

type ReminderApiResponse = {
  ok?: boolean;
  authenticated?: boolean;
  shouldPrompt?: boolean;
  state?: WearableReminderState;
  connections?: WearableConnectionRecord[];
  unconnectedWearables?: WearableConnectionRecord[];
};

export default function WearableReminderPrompt() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;

  const [open, setOpen] = useState(false);
  const [unconnected, setUnconnected] = useState<WearableConnectionRecord[]>([]);
  const [reminderState, setReminderState] = useState<WearableReminderState | null>(null);
  const [busyDevice, setBusyDevice] = useState<string | null>(null);
  const [disabling, setDisabling] = useState(false);
  const [feedback, setFeedback] = useState<string>("");

  const recordedKeyRef = useRef<string | null>(null);
  const connectionsRef = useRef<WearableConnectionRecord[]>([]);

  // Close prompt automatically if wearables are connected elsewhere in the app.
  useEffect(() => {
    const onConnectionsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<WearableConnectionRecord[]>).detail;
      if (!Array.isArray(detail)) return;
      connectionsRef.current = detail;
      const remaining = filterUnconnectedWearables(detail);
      setUnconnected((current) => {
        if (current.length === 0) return current;
        const connectedNames = new Set(
          detail.filter((c) => c.status === "connected").map((c) => c.deviceName.toLowerCase()),
        );
        const filtered = current.filter((item) => !connectedNames.has(item.deviceName.toLowerCase()));
        if (filtered.length === 0) {
          setOpen(false);
        }
        return filtered;
      });
      if (remaining.length === 0) {
        setOpen(false);
      }
    };
    window.addEventListener(WEARABLE_CONNECTIONS_UPDATED_EVENT, onConnectionsUpdated);
    return () => window.removeEventListener(WEARABLE_CONNECTIONS_UPDATED_EVENT, onConnectionsUpdated);
  }, []);

  // Record a dashboard entry once per user scope mount and evaluate reminder cadence.
  useEffect(() => {
    if (!ready) return;
    const scopeKey = userScope ?? "__guest__";
    if (recordedKeyRef.current === scopeKey) return;
    recordedKeyRef.current = scopeKey;

    let active = true;
    const controller = new AbortController();

    async function checkReminderOnDashboardEntry() {
      if (userScope) {
        try {
          const res = await fetch("/api/wearables/reminders", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "app_open" }),
            signal: controller.signal,
          });
          if (!res.ok || !active || controller.signal.aborted) return;
          const data = (await res.json()) as ReminderApiResponse;
          if (data.state) {
            const saved = saveLocalWearableReminderState(data.state, window.localStorage, userScope);
            setReminderState(saved);
            dispatchWearableReminderUpdated(saved);
          }
          if (Array.isArray(data.connections)) {
            connectionsRef.current = data.connections;
          }
          const list = Array.isArray(data.unconnectedWearables) ? data.unconnectedWearables : [];
          if (data.shouldPrompt && list.length > 0) {
            setUnconnected(list);
            setOpen(true);
          } else {
            setOpen(false);
          }
        } catch {
          /* non-blocking reminder check */
        }
        return;
      }

      // Guest / offline mode: only evaluate when user explicitly selected wearables locally.
      const onboarding = loadOnboardingProfile(window.localStorage, null);
      if (onboarding.hardware.length === 0 && onboarding.customWearables.length === 0) {
        return;
      }
      const localConns = loadLocalWearableConnections(window.localStorage, null);
      const merged = mergeWearablesWithConnections({
        presetHardware: onboarding.hardware,
        customWearables: onboarding.customWearables,
        storedConnections: localConns,
      });
      const currentState = loadLocalWearableReminderState(window.localStorage, null);
      const evaluated = evaluateWearableReminderOnAppOpen(currentState, merged);
      const saved = saveLocalWearableReminderState(evaluated.nextState, window.localStorage, null);
      if (!active) return;
      connectionsRef.current = merged;
      setReminderState(saved);
      dispatchWearableReminderUpdated(saved);
      if (evaluated.shouldPrompt && evaluated.unconnectedWearables.length > 0) {
        setUnconnected(evaluated.unconnectedWearables);
        setOpen(true);
      }
    }

    void checkReminderOnDashboardEntry();
    return () => {
      active = false;
      controller.abort();
    };
  }, [ready, userScope]);

  async function handleConnectDevice(item: WearableConnectionRecord) {
    setBusyDevice(item.deviceName);
    setFeedback("");

    const connectedRecord: WearableConnectionRecord = {
      ...item,
      status: "connected",
      updatedAt: new Date().toISOString(),
    };
    const nextLocal = saveLocalWearableConnections(
      [
        ...connectionsRef.current.filter(
          (entry) => entry.deviceName.toLowerCase() !== item.deviceName.toLowerCase(),
        ),
        connectedRecord,
      ],
      window.localStorage,
      userScope,
    );
    connectionsRef.current = nextLocal;
    dispatchWearableConnectionsUpdated(nextLocal);

    const remaining = unconnected.filter(
      (entry) => entry.deviceName.toLowerCase() !== item.deviceName.toLowerCase(),
    );
    setUnconnected(remaining);

    if (userScope) {
      try {
        const res = await fetch("/api/wearables", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deviceName: item.deviceName,
            partnerApp: item.partnerApp,
            syncMethod: item.syncMethod,
            status: "connected",
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { connections?: WearableConnectionRecord[] };
          if (Array.isArray(data.connections)) {
            const synced = saveLocalWearableConnections(data.connections, window.localStorage, userScope);
            connectionsRef.current = synced;
            dispatchWearableConnectionsUpdated(synced);
          }
        }
      } catch {
        /* local state already updated */
      }
    }

    setBusyDevice(null);
    if (remaining.length === 0) {
      setOpen(false);
    } else {
      setFeedback(`${item.deviceName} connected via ${item.partnerApp} ✓`);
    }
  }

  async function handleDisableReminders() {
    setDisabling(true);
    const nextState: WearableReminderState = {
      appOpenCount: reminderState?.appOpenCount ?? 1,
      wearablePromptShownFirst: true,
      wearableRemindersDisabled: true,
      lastPromptOpenCount: reminderState?.lastPromptOpenCount ?? 1,
      updatedAt: new Date().toISOString(),
    };
    saveLocalWearableReminderState(nextState, window.localStorage, userScope);
    setReminderState(nextState);
    dispatchWearableReminderUpdated(nextState);

    if (userScope) {
      try {
        const res = await fetch("/api/wearables/reminders", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "disable", wearableRemindersDisabled: true }),
        });
        if (res.ok) {
          const data = (await res.json()) as ReminderApiResponse;
          if (data.state) {
            const synced = saveLocalWearableReminderState(data.state, window.localStorage, userScope);
            setReminderState(synced);
            dispatchWearableReminderUpdated(synced);
          }
        }
      } catch {
        /* local opt-out already saved */
      }
    }

    setDisabling(false);
    setOpen(false);
  }

  if (!open || unconnected.length === 0) {
    return null;
  }

  return (
    <aside
      className="wearable-reminder-prompt sh-card"
      role="dialog"
      aria-label="Wearable connection reminder"
      data-testid="wearable-reminder-prompt"
    >
      <div className="wearable-reminder-head">
        <div>
          <span className="eyebrow">WEARABLE CONNECTION REMINDER</span>
          <h2>
            Connect your {unconnected.length === 1 ? "wearable" : `${unconnected.length} wearables`}
          </h2>
          <p className="group-hint">
            Finish pairing to sync live steps, sleep, and active minutes. We&apos;ll check in every {WEARABLE_REMINDER_CADENCE} app openings until connected.
          </p>
        </div>
        <button
          type="button"
          className="chip-remove-btn wearable-reminder-close"
          aria-label="Remind me later"
          data-testid="wearable-reminder-dismiss"
          onClick={() => setOpen(false)}
        >
          ✕
        </button>
      </div>

      {feedback && (
        <p className="save-confirmation" aria-live="polite" data-testid="wearable-reminder-feedback">
          {feedback}
        </p>
      )}

      <ul className="wearable-reminder-list" data-testid="wearable-reminder-device-list">
        {unconnected.map((item) => {
          const slug = wearableDeviceSlug(item.deviceName);
          const isBusy = busyDevice === item.deviceName;
          return (
            <li
              key={item.deviceName}
              className="wearable-reminder-item"
              data-testid={`reminder-device-${slug}`}
            >
              <div className="wearable-reminder-device-info">
                <strong>{item.deviceName}</strong>
                <small>
                  Partner app: <strong>{item.partnerApp}</strong> · Not Connected
                </small>
              </div>
              <div className="wearable-reminder-item-actions">
                <button
                  type="button"
                  className="primary-link profile-connect-btn"
                  disabled={isBusy}
                  data-testid={`reminder-connect-${slug}`}
                  onClick={() => void handleConnectDevice(item)}
                >
                  {isBusy ? "Connecting..." : `Connect via ${item.partnerApp}`}
                </button>
                <a
                  href={item.partnerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-link profile-partner-portal-link"
                  data-testid={`reminder-portal-${slug}`}
                >
                  Open {item.partnerApp} ↗
                </a>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="wearable-reminder-footer">
        <button
          type="button"
          className="text-link wearable-reminder-optout-btn"
          disabled={disabling}
          data-testid="wearable-reminder-opt-out"
          onClick={() => void handleDisableReminders()}
        >
          {disabling ? "Saving..." : "Don't remind me again"}
        </button>
        <Link className="text-link" href="/profile" data-testid="wearable-reminder-profile-link">
          Manage in Profile →
        </Link>
      </div>
    </aside>
  );
}
