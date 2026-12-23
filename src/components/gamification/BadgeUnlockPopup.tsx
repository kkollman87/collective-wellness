"use client";

import {
  BADGE_BY_ID,
  TROPHY_BY_ID,
  XP_LEVELS,
  type BandMemberBadgeId,
  type BandTrophyId,
  type EmblemArtStyle,
} from "../../lib/gamification";
import BandMemberEmblem from "./BandMemberEmblem";
import MetallicStatueTrophy from "./MetallicStatueTrophy";

export type UnlockPopupPayload = {
  badgeIds: BandMemberBadgeId[];
  trophyIds: BandTrophyId[];
  xpEarned: number;
  leveledUp: boolean;
  newLevel: number;
  artStyle: EmblemArtStyle;
};

export type BadgeUnlockPopupProps = {
  unlock: UnlockPopupPayload | null;
  onClose: () => void;
};

export default function BadgeUnlockPopup({ unlock, onClose }: BadgeUnlockPopupProps) {
  if (!unlock || (unlock.badgeIds.length === 0 && unlock.trophyIds.length === 0)) {
    return null;
  }

  const primaryBadge = unlock.badgeIds[0] ? BADGE_BY_ID.get(unlock.badgeIds[0]) : undefined;
  const primaryTrophyRoster = unlock.trophyIds[0] ? TROPHY_BY_ID.get(unlock.trophyIds[0]) : undefined;
  const levelSpec = XP_LEVELS.find((l) => l.level === unlock.newLevel) ?? XP_LEVELS[0];

  return (
    <div
      className="gamification-popup-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Gamification reward unlocked"
      data-testid="gamification-unlock-popup"
    >
      <div className="gamification-popup-card">
        <div className="gamification-popup-sparkles" aria-hidden="true">
          <span>✦</span>
          <span>★</span>
          <span>✧</span>
          <span>★</span>
          <span>✦</span>
        </div>

        <p className="eyebrow">
          {primaryTrophyRoster
            ? `ACT ${primaryTrophyRoster.actNumber === 1 ? "I" : "II"} COMPLETE · ${primaryTrophyRoster.venue.name.toUpperCase()}`
            : "BAND MEMBER BADGE UNLOCKED"}
        </p>

        <h3 data-testid="gamification-popup-title">
          {primaryTrophyRoster
            ? `${primaryTrophyRoster.trophyName}!`
            : primaryBadge
              ? `${primaryBadge.name} Joined Your Showcase!`
              : "New Wellness Reward!"}
        </h3>

        <div className="gamification-popup-visual">
          {primaryBadge && (
            <div className="gamification-popup-dual-emblems">
              <div className="gamification-popup-emblem-col">
                <BandMemberEmblem
                  memberId={primaryBadge.id}
                  name={primaryBadge.name}
                  artStyle="pixel"
                  unlocked
                  accentHex={primaryBadge.accentHex}
                  bgHex={primaryBadge.bgHex}
                  size={84}
                />
                <small>16-Bit Pixel</small>
              </div>
              <div className="gamification-popup-emblem-col">
                <BandMemberEmblem
                  memberId={primaryBadge.id}
                  name={primaryBadge.name}
                  artStyle="vector"
                  unlocked
                  accentHex={primaryBadge.accentHex}
                  bgHex={primaryBadge.bgHex}
                  size={84}
                />
                <small>Vector Headshot</small>
              </div>
            </div>
          )}

          {primaryTrophyRoster && (
            <div className="gamification-popup-trophy-wrap" data-testid="gamification-popup-trophy">
              <MetallicStatueTrophy
                roster={primaryTrophyRoster}
                unlockedCount={primaryTrophyRoster.members.length}
                unlocked
                compact
              />
            </div>
          )}
        </div>

        {primaryBadge && (
          <p className="gamification-popup-desc">
            <strong>{primaryBadge.instrumentRole}</strong> · {primaryBadge.likenessSummary}
          </p>
        )}

        <div className="gamification-popup-rewards">
          <span className="sh-status-badge tone-green" data-testid="gamification-popup-xp">
            +{unlock.xpEarned} XP Earned
          </span>
          {unlock.leveledUp && (
            <span className="sh-status-badge tone-terracotta" data-testid="gamification-popup-levelup">
              Level Up! Level {levelSpec.level} · {levelSpec.title}
            </span>
          )}
        </div>

        <button
          type="button"
          className="primary-link"
          data-testid="gamification-popup-dismiss"
          onClick={onClose}
        >
          Collect &amp; Showcase ✓
        </button>
      </div>
    </div>
  );
}
