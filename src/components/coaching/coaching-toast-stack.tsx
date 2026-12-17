"use client";

import type { CoachingNotification, CoachingNotificationKind } from "../../lib/telemetry";

const KIND_META: Record<
  CoachingNotificationKind,
  { badge: string; icon: string; toneClass: string }
> = {
  trainer_nudge: {
    badge: "Trainer Nudge",
    icon: "⚡",
    toneClass: "tone-trainer",
  },
  form_reminder: {
    badge: "Form Reminder",
    icon: "🧭",
    toneClass: "tone-form",
  },
  peer_encouragement: {
    badge: "Peer Cheer",
    icon: "🙌",
    toneClass: "tone-peer",
  },
};

export type CoachingToastStackProps = {
  notifications: CoachingNotification[];
  muted?: boolean;
  maxVisible?: number;
  onAcknowledge: (notificationId: string) => void;
};

export default function CoachingToastStack({
  notifications,
  muted = false,
  maxVisible = 3,
  onAcknowledge,
}: CoachingToastStackProps) {
  if (muted) return null;

  const activeBanners = notifications.filter((item) => !item.acknowledged).slice(0, maxVisible);
  if (activeBanners.length === 0) return null;

  return (
    <div
      className="coaching-toast-stack"
      role="region"
      aria-label="Live coaching alerts"
      aria-live="polite"
      data-testid="coaching-toast-stack"
    >
      {activeBanners.map((item) => {
        const meta = KIND_META[item.kind];
        return (
          <div
            key={item.id}
            className={`coaching-toast-card ${meta.toneClass}`}
            data-testid={`coaching-toast-${item.kind}`}
            data-notification-id={item.id}
          >
            <div className="coaching-toast-top">
              <div className="coaching-toast-meta">
                <span className={`coaching-kind-pill ${meta.toneClass}`}>
                  <span aria-hidden="true">{meta.icon}</span> {meta.badge}
                </span>
                <strong className="coaching-toast-sender">{item.senderName}</strong>
                {item.zoneHint ? (
                  <span className="coaching-context-tag">Zone {item.zoneHint}</span>
                ) : null}
              </div>
              <button
                type="button"
                className="coaching-ack-btn"
                data-testid={`coaching-ack-${item.id}`}
                aria-label={`Acknowledge ${item.title}`}
                onClick={() => onAcknowledge(item.id)}
              >
                Got it ✓
              </button>
            </div>
            <p className="coaching-toast-title">{item.title}</p>
            <p className="coaching-toast-body">{item.message}</p>
          </div>
        );
      })}
    </div>
  );
}
