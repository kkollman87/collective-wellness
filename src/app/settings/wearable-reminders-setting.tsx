"use client";

import { useEffect, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import {
  DEFAULT_WEARABLE_REMINDER_STATE,
  dispatchWearableReminderUpdated,
  loadLocalWearableReminderState,
  saveLocalWearableReminderState,
  WEARABLE_REMINDER_CADENCE,
  WEARABLE_REMINDER_UPDATED_EVENT,
  type WearableReminderState,
} from "../../lib/wearable-reminders";

export default function WearableRemindersSetting() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;

  const [state, setState] = useState<WearableReminderState>(DEFAULT_WEARABLE_REMINDER_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const onUpdated = (event: Event) => {
      const detail = (event as CustomEvent<WearableReminderState>).detail;
      if (detail && typeof detail === "object") {
        setState(detail);
      }
    };
    window.addEventListener(WEARABLE_REMINDER_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(WEARABLE_REMINDER_UPDATED_EVENT, onUpdated);
  }, []);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    const controller = new AbortController();

    async function hydrate() {
      const local = loadLocalWearableReminderState(window.localStorage, userScope);
      let resolved = local;

      if (userScope) {
        try {
          const res = await fetch("/api/wearables/reminders", {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (res.ok) {
            const data = (await res.json()) as { state?: WearableReminderState };
            if (data.state) {
              resolved = saveLocalWearableReminderState(data.state, window.localStorage, userScope);
            }
          }
        } catch {
          /* keep local state */
        }
      }

      if (!active || controller.signal.aborted) return;
      setState(resolved);
      setHydrated(true);
    }

    void hydrate();
    return () => {
      active = false;
      controller.abort();
    };
  }, [ready, userScope]);

  async function toggleReminders(nextEnabled: boolean) {
    const nextDisabled = !nextEnabled;
    setSaving(true);
    setNotice("");

    const optimistic: WearableReminderState = {
      ...state,
      wearableRemindersDisabled: nextDisabled,
      updatedAt: new Date().toISOString(),
    };
    const savedLocal = saveLocalWearableReminderState(optimistic, window.localStorage, userScope);
    setState(savedLocal);
    dispatchWearableReminderUpdated(savedLocal);

    if (userScope) {
      try {
        const res = await fetch("/api/wearables/reminders", {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: nextDisabled ? "disable" : "enable",
            wearableRemindersDisabled: nextDisabled,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { state?: WearableReminderState };
          if (data.state) {
            const synced = saveLocalWearableReminderState(data.state, window.localStorage, userScope);
            setState(synced);
            dispatchWearableReminderUpdated(synced);
          }
        }
      } catch {
        /* local preference already persisted */
      }
    }

    setSaving(false);
    setNotice(
      nextEnabled
        ? `Wearable connection reminders re-enabled (every ${WEARABLE_REMINDER_CADENCE} app openings until connected).`
        : "Wearable connection reminders disabled. You can re-enable them here anytime.",
    );
  }

  const enabled = !state.wearableRemindersDisabled;

  return (
    <div className="wearable-reminders-setting" data-testid="wearable-reminders-setting">
      <label className="wearable-reminder-toggle-row">
        <input
          type="checkbox"
          checked={enabled}
          disabled={!hydrated || saving}
          aria-label="Enable wearable connection reminders"
          data-testid="wearable-reminders-toggle"
          onChange={(e) => void toggleReminders(e.target.checked)}
        />
        <span className="time-format-option-copy">
          <span data-testid="wearable-reminders-status-label">
            {enabled ? "Reminders enabled" : "Reminders disabled"}
          </span>
          <small>
            Prompts on first dashboard visit when any chosen wearable is Not Connected, then every{" "}
            {WEARABLE_REMINDER_CADENCE} app openings until all wearables are Connected.
            {state.appOpenCount > 0 ? ` (${state.appOpenCount} app openings recorded)` : ""}
          </small>
        </span>
      </label>
      {notice && (
        <p className="save-confirmation" aria-live="polite" data-testid="wearable-reminders-notice">
          {notice}
        </p>
      )}
    </div>
  );
}
