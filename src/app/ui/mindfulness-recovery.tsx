"use client";

import { useEffect, useState } from "react";
import { getLocalCalendarDate } from "../../lib-date";
import { dailyMeditations, meditationEmbedUrl, meditationWatchUrl } from "../../lib/mindfulness";

declare global { interface Window { AndroidAlarmManager?: { scheduleDailyAlarm(hour: number, minute: number): void; cancelDailyAlarm?(): void } } }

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
    const scheduleNative = () => window.AndroidAlarmManager?.scheduleDailyAlarm(hours, minutes);
    scheduleNative();
    let timeout = 0;
    const scheduleBrowser = () => {
      window.clearTimeout(timeout);
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0, 0);
      if (next <= now) next.setDate(next.getDate() + 1);
      timeout = window.setTimeout(() => {
        if ("Notification" in window && Notification.permission === "granted") new Notification("Meditation time", { body: "Take ten minutes for a mindful pause." });
        scheduleBrowser();
      }, Math.min(next.getTime() - now.getTime(), 2_147_000_000));
    };
    scheduleBrowser();
    return () => window.clearTimeout(timeout);
  }, [alarmTime, dateKey]);

  async function saveAlarm(value: string) {
    setAlarmTime(value);
    if (value) {
      window.localStorage.setItem(ALARM_KEY, value);
      const [hours, minutes] = value.split(":").map(Number);
      window.AndroidAlarmManager?.scheduleDailyAlarm(hours, minutes);
      if (!("Notification" in window)) setNotice("This browser does not support notifications. Android alarm bridge will be used when available.");
      else if (Notification.permission !== "granted") {
        const permission = await Notification.requestPermission();
        setNotice(permission === "granted" ? "Daily meditation reminder enabled." : "Reminder time saved. Allow notifications in browser settings to receive alerts.");
      } else setNotice("Daily meditation reminder enabled.");
    } else {
      window.localStorage.removeItem(ALARM_KEY);
      window.AndroidAlarmManager?.cancelDailyAlarm?.();
      setNotice("Daily meditation reminder turned off.");
    }
  }

  return <main className="page-shell subpage-shell"><section className="subpage-panel mindfulness-panel">
    <p className="eyebrow">MINDFULNESS &amp; RECOVERY</p><h1>Make room to reset.</h1><p className="hero-copy">A small daily pause can help you return to the day with more ease.</p>
    <section className="meditation-alarm"><div><p className="eyebrow">DAILY MEDITATION REMINDER</p><h2>Choose your local alarm time</h2><p>We’ll send a browser notification while this app is available and notify the Android alarm bridge when installed.</p></div><label>Reminder time<input type="time" value={alarmTime} onChange={(event) => void saveAlarm(event.target.value)} /><span className="alarm-local-time">Local time now: {clock || "--:--"}</span></label></section>
    {notice && <p className="alarm-notice" role="status">{notice}</p>}
    <section className="daily-meditations"><div className="meditation-heading"><div><p className="eyebrow">TODAY’S ROTATION · 10 MINUTES EACH</p><h2>{dateKey || "Loading today’s local selections…"}</h2></div><span className="rotation-badge">3 daily picks</span></div><div className="meditation-video-grid">{todayVideos.map((video, index) => <article className="meditation-video" data-testid="meditation-video-card" key={video.id}><div className="video-frame"><iframe data-testid="meditation-video-iframe" src={meditationEmbedUrl(video.id)} title={video.title} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen /></div><p className="module-tag">PRACTICE {index + 1} · {video.durationMinutes} MIN</p><h3>{video.title}</h3><p>{video.channel} · <a className="meditation-fallback-link" data-testid="meditation-fallback-link" href={meditationWatchUrl(video.id)} target="_blank" rel="noopener noreferrer">Watch on YouTube ↗</a></p></article>)}</div></section>
  </section></main>;
}
