"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  COACHING_QUICK_PRESETS,
  type CoachingNotification,
  type CoachingNotificationKind,
  type HeartRateZoneNumber,
} from "../../lib/telemetry";
import CoachingToastStack from "./coaching-toast-stack";

type FilterOption = "all" | CoachingNotificationKind;

const FILTER_OPTIONS: ReadonlyArray<{ id: FilterOption; label: string }> = [
  { id: "all", label: "All" },
  { id: "trainer_nudge", label: "Trainer" },
  { id: "form_reminder", label: "Form" },
  { id: "peer_encouragement", label: "Peers" },
];

const KIND_LABELS: Record<CoachingNotificationKind, string> = {
  trainer_nudge: "Trainer Nudge",
  form_reminder: "Form Reminder",
  peer_encouragement: "Peer Encouragement",
};

export type CoachingNotificationCenterProps = {
  notifications: CoachingNotification[];
  unreadCount: number;
  connected: boolean;
  activityType?: string;
  targetZone?: HeartRateZoneNumber;
  onSendNotification: (input: {
    kind: CoachingNotificationKind;
    message: string;
    senderName?: string;
    title?: string;
    exerciseName?: string | null;
    zoneHint?: HeartRateZoneNumber | null;
  }) => void;
  onAcknowledge: (notificationId: string) => void;
  onClear?: () => void;
};

export default function CoachingNotificationCenter({
  notifications,
  unreadCount,
  connected,
  activityType = "Strength & Conditioning",
  targetZone = 2,
  onSendNotification,
  onAcknowledge,
  onClear,
}: CoachingNotificationCenterProps) {
  const [filter, setFilter] = useState<FilterOption>("all");
  const [muted, setMuted] = useState(false);
  const [draftKind, setDraftKind] = useState<CoachingNotificationKind>("peer_encouragement");
  const [draftSender, setDraftSender] = useState("");
  const [draftMessage, setDraftMessage] = useState("");

  const filteredNotifications = useMemo(() => {
    if (filter === "all") return notifications;
    return notifications.filter((item) => item.kind === filter);
  }, [filter, notifications]);

  const handleCustomSubmit = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = draftMessage.trim();
    if (!cleaned) return;
    onSendNotification({
      kind: draftKind,
      senderName: draftSender.trim() || undefined,
      message: cleaned,
      exerciseName: activityType,
      zoneHint: targetZone,
    });
    setDraftMessage("");
  };

  return (
    <div
      className="coaching-center"
      aria-label="Live coaching notifications and peer encouragement"
      data-testid="coaching-notification-center"
    >
      <div className="coaching-center-head">
        <div>
          <p className="eyebrow">REAL-TIME COACHING &amp; PEER ENCOURAGEMENT</p>
          <h3>Trainer nudges, form cues &amp; live cheers</h3>
        </div>
        <div className="coaching-center-actions">
          <span
            className={unreadCount > 0 ? "sh-status-badge tone-terracotta" : "sh-status-badge tone-green"}
            data-testid="coaching-unread-badge"
          >
            {unreadCount} live {unreadCount === 1 ? "alert" : "alerts"}
          </span>
          <button
            type="button"
            className="secondary-button compact-log-btn"
            aria-pressed={muted}
            data-testid="coaching-mute-toggle"
            onClick={() => setMuted((prev) => !prev)}
          >
            {muted ? "Unmute alerts" : "Mute popups"}
          </button>
        </div>
      </div>

      <CoachingToastStack
        notifications={notifications}
        muted={muted}
        onAcknowledge={onAcknowledge}
      />

      <div className="coaching-preset-bar" data-testid="coaching-preset-bar">
        <span className="unlisted-suggestions-label">Instant live cue:</span>
        {COACHING_QUICK_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="fitness-sync-chip"
            data-testid={`coaching-trigger-${preset.kind}`}
            onClick={() =>
              onSendNotification({
                kind: preset.kind,
                senderName: preset.senderName,
                title: preset.title,
                message: preset.message,
                exerciseName: activityType,
                zoneHint: targetZone,
              })
            }
          >
            {preset.kind === "trainer_nudge"
              ? "⚡ Trainer nudge"
              : preset.kind === "form_reminder"
                ? "🧭 Form reminder"
                : "🙌 Peer cheer"}
          </button>
        ))}
      </div>

      <form className="coaching-compose-form" onSubmit={handleCustomSubmit} data-testid="coaching-compose-form">
        <label className="sr-only" htmlFor="coaching-kind-select">
          Notification type
        </label>
        <select
          id="coaching-kind-select"
          className="coaching-select"
          data-testid="coaching-kind-select"
          value={draftKind}
          onChange={(e) => setDraftKind(e.target.value as CoachingNotificationKind)}
        >
          <option value="trainer_nudge">Trainer Nudge</option>
          <option value="form_reminder">Form Reminder</option>
          <option value="peer_encouragement">Peer Encouragement</option>
        </select>
        <label className="sr-only" htmlFor="coaching-sender-input">
          Sender name
        </label>
        <input
          id="coaching-sender-input"
          type="text"
          className="coaching-input coaching-sender-input"
          data-testid="coaching-sender-input"
          placeholder="Sender (optional)"
          maxLength={60}
          value={draftSender}
          onChange={(e) => setDraftSender(e.target.value)}
        />
        <label className="sr-only" htmlFor="coaching-message-input">
          Live coaching message
        </label>
        <input
          id="coaching-message-input"
          type="text"
          className="coaching-input coaching-message-input"
          data-testid="coaching-message-input"
          placeholder={
            connected
              ? "Send a live trainer nudge, form cue, or peer cheer..."
              : "Send a coaching cue (starts or queues on live stream)..."
          }
          maxLength={280}
          value={draftMessage}
          onChange={(e) => setDraftMessage(e.target.value)}
        />
        <button
          type="submit"
          className="primary-link compact-log-btn"
          data-testid="coaching-send-btn"
          disabled={!draftMessage.trim()}
        >
          Send cue
        </button>
      </form>

      <div className="coaching-filter-row">
        <div className="coaching-filter-pills" role="tablist" aria-label="Filter coaching notifications">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={filter === opt.id}
              className={filter === opt.id ? "fitness-sync-chip selected" : "fitness-sync-chip"}
              data-testid={`coaching-filter-${opt.id}`}
              onClick={() => setFilter(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {notifications.length > 0 && onClear ? (
          <button
            type="button"
            className="coaching-clear-btn"
            data-testid="coaching-clear-btn"
            onClick={onClear}
          >
            Clear feed
          </button>
        ) : null}
      </div>

      {filteredNotifications.length === 0 ? (
        <p className="coaching-empty" data-testid="coaching-empty-state">
          No coaching notifications in this view yet. Stream heart-rate samples or tap an instant cue above.
        </p>
      ) : (
        <ul className="coaching-feed-list" data-testid="coaching-feed-list">
          {filteredNotifications.map((item) => (
            <li
              key={item.id}
              className={`coaching-feed-item kind-${item.kind}${item.acknowledged ? " is-acknowledged" : ""}`}
              data-testid="coaching-feed-item"
              data-kind={item.kind}
            >
              <div className="coaching-feed-item-head">
                <span className={`coaching-kind-pill tone-${item.kind === "trainer_nudge" ? "trainer" : item.kind === "form_reminder" ? "form" : "peer"}`}>
                  {KIND_LABELS[item.kind]}
                </span>
                <strong className="coaching-feed-sender">{item.senderName}</strong>
                <span className="coaching-feed-role">({item.senderRole})</span>
                {item.acknowledged ? (
                  <span className="coaching-ack-status" data-testid="coaching-acknowledged-pill">
                    Acknowledged ✓
                  </span>
                ) : (
                  <button
                    type="button"
                    className="coaching-ack-inline"
                    onClick={() => onAcknowledge(item.id)}
                  >
                    Acknowledge
                  </button>
                )}
              </div>
              <p className="coaching-feed-message">
                <strong>{item.title}:</strong> {item.message}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
