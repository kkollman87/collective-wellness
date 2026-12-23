"use client";

import { useEffect, useState } from "react";
import CalendarSyncPanel from "../../components/calendar/calendar-sync-panel";
import { BreathingExercise, BreathingExerciseModal } from "../../components/habits/breathing-exercise";
import MindfulnessJournal from "../../components/habits/mindfulness-journal";
import { getLocalCalendarDate } from "../../lib-date";
import { formatAgendaTime } from "../../lib/calendar-agenda";
import { dailyMeditations, meditationEmbedUrl, meditationWatchUrl } from "../../lib/mindfulness";

declare global {
  interface Window {
    AndroidAlarmManager?: {
      scheduleDailyAlarm(hour: number, minute: number): void;
      cancelDailyAlarm?(): void;
    };
  }
}

const ALARM_KEY = "collective-wellness:meditation-alarm";

function localTimeNow() {
  const date = new Date();
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export default function MindfulnessRecovery() {
  const [dateKey, setDateKey] = useState("");
  const [alarmTime, setAlarmTime] = useState("");
  const [notice, setNotice] = useState("");
  const [clock, setClock] = useState("");
  const [notificationState, setNotificationState] = useState<string>("checking");
  const [androidBridgeReady, setAndroidBridgeReady] = useState<boolean>(false);
  const [breathingModalOpen, setBreathingModalOpen] = useState<boolean>(false);
  const todayVideos = dateKey ? dailyMeditations(dateKey) : [];

  useEffect(() => {
    let active = true;
    const syncClock = () => {
      if (!active) return;
      setDateKey(getLocalCalendarDate().dateKey);
      setClock(localTimeNow());
    };
    void Promise.resolve().then(() => {
      if (!active) return;
      syncClock();
      setAlarmTime(window.localStorage.getItem(ALARM_KEY) || "");
      setAndroidBridgeReady(typeof window.AndroidAlarmManager?.scheduleDailyAlarm === "function");
      setNotificationState("Notification" in window ? Notification.permission : "unsupported");
    });
    const dayTimer = window.setInterval(syncClock, 30_000);
    return () => {
      active = false;
      window.clearInterval(dayTimer);
    };
  }, []);

  useEffect(() => {
    if (!alarmTime || !dateKey) return;
    const [hours, minutes] = alarmTime.split(":").map(Number);
    if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return;
    const scheduleNative = () => window.AndroidAlarmManager?.scheduleDailyAlarm(hours, minutes);
    scheduleNative();
    let timeout = 0;
    const scheduleBrowser = () => {
      window.clearTimeout(timeout);
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0, 0);
      if (next <= now) next.setDate(next.getDate() + 1);
      timeout = window.setTimeout(() => {
        if ("Notification" in window && Notification.permission === "granted") {
          new Notification("Meditation time", { body: "Take ten minutes for a mindful pause." });
        }
        scheduleBrowser();
      }, Math.min(next.getTime() - now.getTime(), 2_147_000_000));
    };
    scheduleBrowser();
    return () => window.clearTimeout(timeout);
  }, [alarmTime, dateKey]);

  async function saveAlarm(value: string) {
    setAlarmTime(value);
    const hasAndroid = typeof window.AndroidAlarmManager?.scheduleDailyAlarm === "function";
    setAndroidBridgeReady(hasAndroid);

    if (value) {
      window.localStorage.setItem(ALARM_KEY, value);
      window.dispatchEvent(new CustomEvent<string>("collective-wellness:alarm-updated", { detail: value }));
      const [hours, minutes] = value.split(":").map(Number);
      window.AndroidAlarmManager?.scheduleDailyAlarm(hours, minutes);

      const formatted = formatAgendaTime(value);
      if (!("Notification" in window)) {
        setNotificationState("unsupported");
        setNotice(
          hasAndroid
            ? `Daily alarm scheduled for ${formatted} via Android AlarmManager.`
            : "This browser does not support notifications. Android alarm bridge will be used when installed.",
        );
      } else if (Notification.permission !== "granted") {
        const permission = await Notification.requestPermission();
        setNotificationState(permission);
        if (permission === "granted") {
          setNotice(
            hasAndroid
              ? `Daily meditation alarm enabled for ${formatted} (Browser + Android AlarmManager).`
              : `Daily meditation reminder enabled for ${formatted}.`,
          );
        } else {
          setNotice(
            hasAndroid
              ? `Daily alarm scheduled for ${formatted} via Android AlarmManager. Browser notifications are blocked.`
              : "Reminder time saved. Allow notifications in browser settings to receive alerts.",
          );
        }
      } else {
        setNotificationState("granted");
        setNotice(
          hasAndroid
            ? `Daily meditation alarm enabled for ${formatted} (Browser + Android AlarmManager).`
            : `Daily meditation reminder enabled for ${formatted}.`,
        );
      }
    } else {
      window.localStorage.removeItem(ALARM_KEY);
      window.dispatchEvent(new CustomEvent<string>("collective-wellness:alarm-updated", { detail: "" }));
      window.AndroidAlarmManager?.cancelDailyAlarm?.();
      setNotice("Daily meditation reminder turned off.");
    }
  }

  async function sendTestAlert() {
    if (!("Notification" in window)) {
      setNotice("Browser notifications are not supported in this environment.");
      return;
    }
    let perm = Notification.permission;
    if (perm === "default") {
      perm = await Notification.requestPermission();
      setNotificationState(perm);
    }
    if (perm === "granted") {
      new Notification("Collective Wellness · Meditation Reminder", {
        body: alarmTime
          ? `Your daily 10-minute pause is scheduled for ${formatAgendaTime(alarmTime)}.`
          : "Take ten minutes for a mindful pause.",
      });
      setNotice("Test meditation alert sent.");
    } else {
      setNotice("Allow notifications in your browser settings to send a test alert.");
    }
  }

  return (
    <main className="page-shell subpage-shell">
      <section className="subpage-panel mindfulness-panel">
        <p className="eyebrow">MINDFULNESS</p>
        <h1>Make room to reset.</h1>
        <p className="hero-copy">A small daily pause can help you return to the day with more ease.</p>

        <section
          className="mindfulness-breathing-card sh-card"
          aria-label="Instant guided breathing exercise"
          data-testid="mindfulness-breathing-section"
        >
          <div className="mindfulness-breathing-head">
            <div>
              <p className="eyebrow">ON-DEMAND BREATHING RESET</p>
              <h2>Guided 4-7-8 &amp; Box Breathing</h2>
              <p className="group-hint">
                Follow the expanding and settling orb for immediate inhale–hold–exhale pacing anytime stress spikes.
              </p>
            </div>
            <button
              type="button"
              className="primary-link mindfulness-breathing-launch"
              data-testid="mindfulness-breathing-trigger"
              onClick={() => setBreathingModalOpen(true)}
            >
              Instant calm timer <span aria-hidden="true">↗</span>
            </button>
          </div>
          <BreathingExercise testIdPrefix="mindfulness-breathing" />
        </section>

        <BreathingExerciseModal
          open={breathingModalOpen}
          onClose={() => setBreathingModalOpen(false)}
        />

        <section className="meditation-alarm" aria-label="Local meditation alarm settings" data-testid="meditation-alarm-settings">
          <div>
            <p className="eyebrow">DAILY MEDITATION REMINDER</p>
            <h2>Choose your local alarm time</h2>
            <p>
              Schedules a repeating daily alert via browser notifications and native Android AlarmManager when running in the Android app.
            </p>
            <div className="alarm-channel-badges">
              <span className={notificationState === "granted" ? "today-progress-pill" : "agenda-source-pill calendar"} data-testid="browser-notification-status">
                Browser alerts: {notificationState === "granted" ? "Enabled" : notificationState === "denied" ? "Blocked" : notificationState === "unsupported" ? "Unavailable" : "Ready"}
              </span>
              <span className={androidBridgeReady ? "today-progress-pill" : "agenda-source-pill event"} data-testid="android-alarm-status">
                Android AlarmManager: {androidBridgeReady ? "Connected ✓" : "Web standby"}
              </span>
            </div>
          </div>

          <div className="alarm-picker-column">
            <label>
              Reminder time
              <input
                type="time"
                data-testid="meditation-alarm-input"
                value={alarmTime}
                onChange={(event) => void saveAlarm(event.target.value)}
              />
              <span className="alarm-local-time">Local time now: {clock || "--:--"}</span>
            </label>
            <div className="alarm-action-buttons">
              <button type="button" className="secondary-button" data-testid="test-meditation-alarm" onClick={() => void sendTestAlert()}>
                Test alert
              </button>
              {alarmTime && (
                <button
                  type="button"
                  className="secondary-button"
                  data-testid="clear-meditation-alarm"
                  onClick={() => void saveAlarm("")}
                >
                  Turn off
                </button>
              )}
            </div>
          </div>
        </section>
        {notice && (
          <p className="alarm-notice" role="status" data-testid="meditation-alarm-notice">
            {notice}
          </p>
        )}

        <section className="onboarding-group mindfulness-calendar-group" aria-label="Calendar synchronization">
          <p className="eyebrow">CALENDAR SYNCHRONIZATION</p>
          <h2>Sync Google Calendar or ICS feeds to your Today Hub briefing</h2>
          <CalendarSyncPanel returnTo="/mindfulness#calendar" />
        </section>

        <MindfulnessJournal />

        <section className="daily-meditations">
          <div className="meditation-heading">
            <div>
              <p className="eyebrow">TODAY’S ROTATION · 10 MINUTES EACH</p>
              <h2>{dateKey || "Loading today’s local selections…"}</h2>
            </div>
            <span className="rotation-badge">3 daily picks</span>
          </div>
          <div className="meditation-video-grid">
            {todayVideos.map((video, index) => (
              <article className="meditation-video" data-testid="meditation-video-card" key={video.id}>
                <div className="video-frame">
                  <iframe
                    data-testid="meditation-video-iframe"
                    src={meditationEmbedUrl(video.id)}
                    title={video.title}
                    loading="lazy"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allowFullScreen
                  />
                </div>
                <p className="module-tag">PRACTICE {index + 1} · {video.durationMinutes} MIN</p>
                <h3>{video.title}</h3>
                <p>
                  {video.channel} ·{" "}
                  <a
                    className="meditation-fallback-link"
                    data-testid="meditation-fallback-link"
                    href={meditationWatchUrl(video.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Watch on YouTube<span aria-hidden="true"> ↗</span>
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </p>
              </article>
            ))}
          </div>
        </section>
      </section>
    </main>
  );
}
