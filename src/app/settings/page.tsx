import Link from "next/link";
import CalendarSyncPanel from "../../components/calendar/calendar-sync-panel";
import WearableSyncPanel from "../../components/wearables/wearable-sync-panel";
import NotificationSetting from "./notification-setting";
import AuthenticatorSettings from "./authenticator-settings";
import QuestionnaireSetting from "./questionnaire-setting";
import TimeFormatSetting from "./time-format-setting";
import WearableRemindersSetting from "./wearable-reminders-setting";
import PlayBillingSettings from "./play-billing-settings";

export default function SettingsPage() {
  return <main className="page-shell subpage-shell"><section className="subpage-panel settings-panel"><p className="eyebrow">YOUR SPACE</p><h1>Settings</h1><p className="hero-copy">Make Collective Wellness feel a little more like yours.</p>
    <div className="settings-card" id="questionnaire"><div className="setting-heading"><span className="setting-icon" aria-hidden="true">✳</span><div><h2>Wellness questionnaire</h2><p>Adjust workout splits, target zones, diet modifications, wearables, and nearby stores.</p></div></div><QuestionnaireSetting /></div>
    <div className="settings-card" id="time-format"><div className="setting-heading"><span className="setting-icon" aria-hidden="true">◷</span><div><h2>Time format</h2><p>Choose 12-hour (default) or 24-hour time for all fasting windows, reminders, and app timestamps.</p></div></div><TimeFormatSetting /></div>
    <div className="settings-card" id="wearables"><div className="setting-heading"><span className="setting-icon" aria-hidden="true">⌚</span><div><h2>Wearable webhooks &amp; biometric sync</h2><p>HMAC-SHA256 verified webhooks and real-time sync for Apple Health, Garmin, Samsung Health, Nothing X, Google Fit, Oura, WHOOP, Strava, Withings, Fitbit, and Polar Flow.</p></div></div><div className="security-options"><WearableSyncPanel /></div></div>
    <div className="settings-card" id="wearable-reminders"><div className="setting-heading"><span className="setting-icon" aria-hidden="true">🔔</span><div><h2>Wearable connection reminders</h2><p>Manage dashboard prompts for wearables that are still Not Connected.</p></div></div><WearableRemindersSetting /></div>
    <div className="settings-card" id="calendar-sync"><div className="setting-heading"><span className="setting-icon" aria-hidden="true">◷</span><div><h2>Calendar synchronization</h2><p>Connect Google Calendar or sync an ICS feed into your Today Hub briefing list.</p></div></div><div className="security-options"><CalendarSyncPanel returnTo="/settings#calendar" /></div></div>
    <div className="settings-card" id="play-store-billing"><div className="setting-heading"><span className="setting-icon" aria-hidden="true">★</span><div><h2>Play Store privacy &amp; ad-free membership</h2><p>Manage Google UMP consent, AdMob banner status, and Google Play Billing ad-free entitlements.</p></div></div><PlayBillingSettings /></div>
    <div className="settings-card" id="notifications"><div className="setting-heading"><span className="setting-icon" aria-hidden="true">♧</span><div><h2>Notifications</h2><p>Choose how you’d like to receive updates.</p></div></div><NotificationSetting /></div>
    <div className="settings-card" id="security"><div className="setting-heading"><span className="setting-icon" aria-hidden="true">⌑</span><div><h2>Password management</h2><p>Keep your account credentials up to date.</p></div></div><div className="security-options"><Link className="text-link" href="/sign-in">Change password <span aria-hidden="true">→</span></Link><p>Password changes require a signed-in account and are handled through account recovery.</p></div></div>
    <div className="settings-card" id="authenticator"><div className="setting-heading"><span className="setting-icon" aria-hidden="true">✓</span><div><h2>Authenticator verification</h2><p>Add a second sign-in check with an authenticator app.</p></div></div><AuthenticatorSettings /></div>
    <Link className="text-link" href="/">← Back to dashboard</Link></section></main>;
}
