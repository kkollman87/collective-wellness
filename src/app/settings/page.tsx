import Link from "next/link";
import NotificationSetting from "./notification-setting";

export default function SettingsPage() {
  return <main className="page-shell subpage-shell"><section className="subpage-panel settings-panel"><p className="eyebrow">YOUR SPACE</p><h1>Settings</h1><p className="hero-copy">Make Collective Wellness feel a little more like yours.</p>
    <div className="settings-card"><div className="setting-heading"><span className="setting-icon" aria-hidden="true">✳</span><div><h2>Notifications</h2><p>Choose how you’d like to receive updates.</p></div></div><NotificationSetting /></div>
    <Link className="text-link" href="/">← Back to dashboard</Link></section></main>;
}
