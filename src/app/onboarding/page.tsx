"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import { FASTING_WINDOWS, HARDWARE_OPTIONS, loadOnboardingProfile, normalizeOnboardingProfile, saveOnboardingProfile, TARGET_ZONES, workoutIndicesFor, type OnboardingProfile } from "../../lib/onboarding-profile";

const zones = TARGET_ZONES;
const devices = HARDWARE_OPTIONS;
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
type Profile = OnboardingProfile;

export default function OnboardingPage() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<Profile>(() => normalizeOnboardingProfile(undefined));
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    const local = () => {
      if (active) setProfile(loadOnboardingProfile(localStorage));
    };
    if (user) fetch("/api/settings", { credentials: "same-origin", cache: "no-store" }).then((response) => response.ok ? response.json() : null)
      .then((data: { onboardingProfile?: Partial<Profile> | null } | null) => {
        if (active && data?.onboardingProfile) setProfile(normalizeOnboardingProfile(data.onboardingProfile)); else local();
      }).catch(local);
    else local();
    return () => { active = false; };
  }, [user]);

  function toggle(key: "targetZones" | "hardware", value: string) {
    setProfile((current) => ({ ...current, [key]: current[key].includes(value) ? current[key].filter((item) => item !== value) : [...current[key], value] }));
    setSaved(false);
  }

  async function saveProfile() {
    const normalized = saveOnboardingProfile(profile, localStorage);
    setProfile(normalized);
    if (user) {
      try { await fetch("/api/settings", { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ onboardingProfile: normalized }) }); }
      catch { /* local copy remains available */ }
    }
    setSaved(true);
  }

  const workoutIndices = workoutIndicesFor(profile.workoutDays);

  return <main className="page-shell subpage-shell"><section className="subpage-panel onboarding-panel">
    <p className="eyebrow">YOUR STARTING POINT</p><h1>Build your plan.</h1><p className="hero-copy">Choose a weekly rhythm, focus areas, and the devices you use.</p>
    <section className="onboarding-group"><p className="eyebrow">MOVEMENT</p><h2>How many days a week would you like to work out?</h2><div className="frequency-options">{[2, 3, 4, 5].map((days) => <button key={days} type="button" aria-pressed={profile.workoutDays === days} className={profile.workoutDays === days ? "frequency-option selected" : "frequency-option"} onClick={() => { setProfile({ ...profile, workoutDays: days }); setSaved(false); }}>{days} days</button>)}</div><div className="dynamic-split" aria-live="polite">{weekdays.map((day, index) => <div key={day} className={workoutIndices.includes(index) ? "split-day workout" : "split-day"}><span>{day}</span><small>{workoutIndices.includes(index) ? "Workout" : "Recovery"}</small></div>)}</div></section>
    <section className="onboarding-group"><p className="eyebrow">FASTING RHYTHM</p><h2>What eating window suits your routine?</h2><label className="fasting-picker">Fasting window<select aria-label="Fasting window" value={profile.fastingWindow} onChange={(event) => { setProfile({ ...profile, fastingWindow: event.target.value }); setSaved(false); }}>{FASTING_WINDOWS.map((window) => <option key={window} value={window}>{window}</option>)}</select></label></section>
    <section className="onboarding-group"><p className="eyebrow">TARGET AREAS</p><h2>Which muscle and body zones would you like to focus on?</h2><p className="group-hint">Select any number. This choice is independent of your weekly schedule.</p><div className="choice-grid">{zones.map((zone) => <label key={zone} className="choice-chip"><input type="checkbox" checked={profile.targetZones.includes(zone)} onChange={() => toggle("targetZones", zone)} />{zone}</label>)}</div></section>
    <section className="onboarding-group"><p className="eyebrow">HARDWARE SYNC</p><h2>Which devices or health platforms do you use?</h2><div className="choice-grid">{devices.map((device) => <label key={device} className="choice-chip"><input type="checkbox" checked={profile.hardware.includes(device)} onChange={() => toggle("hardware", device)} />{device}</label>)}</div></section>
    <div className="onboarding-actions"><button type="button" className="primary-link" onClick={saveProfile}>Save my plan <span aria-hidden="true">↗</span></button>{saved && <span role="status" className="save-confirmation">Your plan is saved.</span>}</div><Link className="text-link" href="/">← Back to dashboard</Link>
  </section></main>;
}
