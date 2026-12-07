"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getLocalCalendarDate } from "../../lib-date";
import { useAuth } from "../../lib/auth-provider";
import {
  formatAgendaTime,
  loadSyncedCalendarAppointments,
  saveSyncedCalendarAppointments,
  type CalendarAppointment,
} from "../../lib/calendar-agenda";
import { parseIcsFeed } from "../../lib/ics-parser";

type CalendarEventsApiResponse = {
  googleConnected?: boolean;
  icsUrl?: string | null;
  icsCalendarName?: string | null;
  appointments?: CalendarAppointment[];
};

type IcsSyncApiResponse = {
  ok?: boolean;
  error?: string;
  count?: number;
  calendarName?: string;
  appointments?: CalendarAppointment[];
};

function mergeCalendarAppointments(
  primary: readonly CalendarAppointment[],
  secondary: readonly CalendarAppointment[],
): CalendarAppointment[] {
  const deduped = new Map<string, CalendarAppointment>();
  for (const item of [...secondary, ...primary]) {
    deduped.set(item.id, item);
  }
  return [...deduped.values()].sort((a, b) =>
    a.localDate === b.localDate ? a.startTime.localeCompare(b.startTime) : a.localDate.localeCompare(b.localDate),
  );
}

export default function CalendarSyncPanel({ returnTo = "/settings#calendar" }: { returnTo?: string }) {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;

  const [googleConnected, setGoogleConnected] = useState(false);
  const [icsUrl, setIcsUrl] = useState("");
  const [icsCalendarName, setIcsCalendarName] = useState("");
  const [showPasteIcs, setShowPasteIcs] = useState(false);
  const [rawIcsText, setRawIcsText] = useState("");
  const [appointments, setAppointments] = useState<CalendarAppointment[]>([]);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [statusWarning, setStatusWarning] = useState(false);

  const broadcastCalendarUpdate = (nextAppointments: CalendarAppointment[]) => {
    window.dispatchEvent(
      new CustomEvent<CalendarAppointment[]>("collective-wellness:calendar-updated", { detail: nextAppointments }),
    );
  };

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();

    async function hydrate() {
      const localAppts = loadSyncedCalendarAppointments(window.localStorage, userScope);
      let resolvedAppts = localAppts;
      let resolvedGoogle = false;
      let resolvedIcsUrl = "";
      let resolvedName = "";

      const params = new URLSearchParams(window.location.search);
      const syncedParam = params.get("calendarSynced");
      const errorParam = params.get("calendarError");
      if (syncedParam === "google") {
        setStatusWarning(false);
        setStatusMessage("Google Calendar connected and synced to your Today Hub briefing.");
      } else if (errorParam === "google-calendar-not-configured") {
        setStatusWarning(true);
        setStatusMessage("Google Calendar OAuth needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET configured. You can still sync any ICS feed below.");
      } else if (errorParam) {
        setStatusWarning(true);
        setStatusMessage("Google Calendar authorization could not be completed. Please try again or use an ICS feed.");
      }

      if (userScope) {
        try {
          const response = await fetch("/api/calendar/events", {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (response.ok) {
            const data = (await response.json()) as CalendarEventsApiResponse;
            resolvedGoogle = Boolean(data.googleConnected);
            resolvedIcsUrl = data.icsUrl ?? "";
            resolvedName = data.icsCalendarName ?? "";
            if (Array.isArray(data.appointments) && data.appointments.length > 0) {
              resolvedAppts = mergeCalendarAppointments(data.appointments, localAppts);
              saveSyncedCalendarAppointments(resolvedAppts, window.localStorage, userScope);
              broadcastCalendarUpdate(resolvedAppts);
            }
          }
        } catch {
          /* fall back to locally synced calendar appointments */
        }
      }

      if (controller.signal.aborted) return;
      setGoogleConnected(resolvedGoogle);
      setIcsUrl(resolvedIcsUrl);
      setIcsCalendarName(resolvedName);
      setAppointments(resolvedAppts);
    }

    void hydrate();
    return () => controller.abort();
  }, [ready, userScope]);

  async function syncIcsPayload(payload: { icsUrl?: string; icsContent?: string }) {
    setBusy(true);
    setStatusWarning(false);
    setStatusMessage("Syncing ICS calendar feed...");

    const localToday = getLocalCalendarDate();
    try {
      const response = await fetch("/api/calendar/ics", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          calendarName: icsCalendarName.trim() || undefined,
          timezone: localToday.timeZone,
          anchorDateKey: localToday.dateKey,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as IcsSyncApiResponse;
      if (!response.ok || !Array.isArray(data.appointments)) {
        // If pasting ICS content while offline, fall back to client-side RFC 5545 parsing cleanly.
        if (payload.icsContent) {
          const parsedLocal = parseIcsFeed(payload.icsContent, {
            calendarName: icsCalendarName.trim() || undefined,
            timeZone: localToday.timeZone,
            anchorDateKey: localToday.dateKey,
          });
          const merged = mergeCalendarAppointments(parsedLocal, appointments);
          saveSyncedCalendarAppointments(merged, window.localStorage, userScope);
          setAppointments(merged);
          broadcastCalendarUpdate(merged);
          setStatusMessage(`Parsed ${parsedLocal.length} upcoming ${parsedLocal.length === 1 ? "event" : "events"} into your Today Hub briefing.`);
          return;
        }
        setStatusWarning(true);
        setStatusMessage(data.error ?? "Unable to sync that ICS feed. Check the URL and try again.");
        return;
      }

      const merged = mergeCalendarAppointments(data.appointments, appointments);
      saveSyncedCalendarAppointments(merged, window.localStorage, userScope);
      setAppointments(merged);
      broadcastCalendarUpdate(merged);
      setRawIcsText("");
      setStatusMessage(
        `Synced ${data.appointments.length} upcoming ${data.appointments.length === 1 ? "event" : "events"} from ${data.calendarName ?? "ICS Calendar"} into your Today Hub briefing.`,
      );
    } catch {
      if (payload.icsContent) {
        const parsedLocal = parseIcsFeed(payload.icsContent, {
          calendarName: icsCalendarName.trim() || undefined,
          timeZone: localToday.timeZone,
          anchorDateKey: localToday.dateKey,
        });
        const merged = mergeCalendarAppointments(parsedLocal, appointments);
        saveSyncedCalendarAppointments(merged, window.localStorage, userScope);
        setAppointments(merged);
        broadcastCalendarUpdate(merged);
        setStatusMessage(`Parsed ${parsedLocal.length} upcoming ${parsedLocal.length === 1 ? "event" : "events"} locally into your Today Hub briefing.`);
      } else {
        setStatusWarning(true);
        setStatusMessage("Network error syncing ICS feed. Try again or paste/import the .ics file directly.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleIcsFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    await syncIcsPayload({ icsContent: text });
    event.target.value = "";
  }

  async function clearSyncedCalendar() {
    setBusy(true);
    setStatusWarning(false);
    saveSyncedCalendarAppointments([], window.localStorage, userScope);
    setAppointments([]);
    setGoogleConnected(false);
    setIcsUrl("");
    broadcastCalendarUpdate([]);

    if (userScope) {
      try {
        await fetch("/api/calendar/events", { method: "DELETE", credentials: "same-origin" });
      } catch {
        /* local state already cleared */
      }
    }
    setStatusMessage("Synced calendar events cleared.");
    setBusy(false);
  }

  return (
    <div className="calendar-sync-panel" id="calendar" data-testid="calendar-sync-panel">
      <div className="calendar-sync-provider-row">
        <div>
          <span className="module-tag">GOOGLE CALENDAR OAUTH</span>
          <h3>Connect Google Calendar</h3>
          <p className="group-hint">
            Read-only sync pulls your next 14 days of Google Calendar appointments straight into the Today Hub briefing list.
          </p>
        </div>
        <div className="calendar-sync-actions">
          <span className={googleConnected ? "today-progress-pill" : "agenda-source-pill calendar"} data-testid="google-calendar-status">
            {googleConnected ? "Connected ✓" : "Not connected"}
          </span>
          <a
            className="google-auth-link"
            data-testid="google-calendar-connect-link"
            href={`/api/calendar/google/start?returnTo=${encodeURIComponent(returnTo)}`}
          >
            {googleConnected ? "Refresh Google Calendar ↗" : "Connect Google Calendar ↗"}
          </a>
        </div>
      </div>

      <div className="calendar-ics-block">
        <span className="module-tag">ICS FEED SYNC (APPLE, OUTLOOK, GOOGLE SECRET ICS)</span>
        <form
          className="calendar-ics-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (icsUrl.trim()) void syncIcsPayload({ icsUrl: icsUrl.trim() });
          }}
        >
          <label className="fasting-picker calendar-url-field">
            ICS calendar feed URL
            <input
              type="url"
              aria-label="ICS calendar feed URL"
              placeholder="https://calendar.example.com/basic.ics"
              value={icsUrl}
              onChange={(event) => setIcsUrl(event.target.value)}
            />
          </label>
          <label className="fasting-picker calendar-label-field">
            Calendar label (optional)
            <input
              type="text"
              aria-label="Calendar label"
              placeholder="Work, Personal, Family"
              value={icsCalendarName}
              onChange={(event) => setIcsCalendarName(event.target.value)}
            />
          </label>
          <button
            type="submit"
            className="primary-link"
            data-testid="sync-ics-url-button"
            disabled={busy || !icsUrl.trim()}
          >
            {busy ? "Syncing..." : "Sync ICS feed"} <span aria-hidden="true">↗</span>
          </button>
        </form>

        <div className="calendar-ics-secondary">
          <label className="secondary-button ics-file-label">
            Import .ics file
            <input
              type="file"
              accept=".ics,text/calendar"
              aria-label="Import ICS calendar file"
              className="sr-only"
              onChange={(event) => void handleIcsFileUpload(event)}
            />
          </label>
          <button
            type="button"
            className="secondary-button"
            data-testid="ics-paste-toggle"
            aria-expanded={showPasteIcs}
            onClick={() => setShowPasteIcs((prev) => !prev)}
          >
            {showPasteIcs ? "Hide raw ICS paste" : "Paste .ics text"}
          </button>
          {appointments.length > 0 && (
            <button
              type="button"
              className="secondary-button"
              data-testid="clear-calendar-sync-button"
              disabled={busy}
              onClick={() => void clearSyncedCalendar()}
            >
              Clear synced events
            </button>
          )}
        </div>

        {showPasteIcs && (
          <div className="calendar-ics-paste-box">
            <label className="fasting-picker">
              Raw iCalendar (.ics) content
              <textarea
                aria-label="ICS calendar text"
                data-testid="ics-paste-textarea"
                rows={5}
                placeholder={"BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Morning Physical Therapy\nDTSTART:20261209T093000\nEND:VEVENT\nEND:VCALENDAR"}
                value={rawIcsText}
                onChange={(event) => setRawIcsText(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="primary-link"
              data-testid="parse-ics-text-button"
              disabled={busy || !rawIcsText.trim()}
              onClick={() => void syncIcsPayload({ icsContent: rawIcsText })}
            >
              Parse &amp; sync to Today Hub <span aria-hidden="true">↗</span>
            </button>
          </div>
        )}
      </div>

      {statusMessage && (
        <p role="status" className={statusWarning ? "save-warning calendar-sync-status" : "save-confirmation calendar-sync-status"}>
          {statusMessage}
        </p>
      )}

      {appointments.length > 0 && (
        <div className="calendar-synced-preview" data-testid="calendar-synced-preview">
          <div className="discovered-stores-head">
            <strong>{appointments.length} synced {appointments.length === 1 ? "appointment" : "appointments"} active in Today Hub</strong>
            <Link className="text-link" href="/">
              View in Today Hub →
            </Link>
          </div>
          <ul className="today-agenda-list">
            {appointments.slice(0, 5).map((appt) => (
              <li key={appt.id} className="today-agenda-item">
                <div className="agenda-item-top">
                  <span className="agenda-item-title">{appt.title}</span>
                  <span className="agenda-source-pill calendar">{appt.calendarName}</span>
                </div>
                <small className="agenda-item-meta">
                  {appt.localDate} · {formatAgendaTime(appt.startTime)}
                  {appt.location ? ` · ${appt.location}` : ""}
                </small>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
