"use client";

import { useState } from "react";
import type { BandRosterDef } from "../../lib/gamification";

export type MetallicStatueTrophyProps = {
  roster: BandRosterDef;
  unlockedCount: number;
  unlocked: boolean;
};

export default function MetallicStatueTrophy({
  roster,
  unlockedCount,
  unlocked,
}: MetallicStatueTrophyProps) {
  const [spinning, setSpinning] = useState(false);
  const totalMembers = roster.members.length;
  const pct = Math.round((unlockedCount / Math.max(1, totalMembers)) * 100);
  const isGold = roster.trophyFinish === "gold";
  const gradId = `metallic-${roster.trophyId}`;
  const highlightId = `specular-${roster.trophyId}`;

  return (
    <div
      className={`metallic-trophy-card finish-${roster.trophyFinish}${unlocked ? " is-unlocked" : " is-locked"}${spinning ? " is-spinning" : ""}`}
      data-testid={`trophy-card-${roster.trophyId}`}
      data-unlocked={unlocked ? "true" : "false"}
    >
      <div className="metallic-trophy-stage">
        <div className="metallic-trophy-3d">
          <svg
            viewBox="0 0 120 132"
            width={112}
            height={124}
            role="img"
            aria-label={
              unlocked
                ? `${roster.trophyName} 3D metallic statue unlocked`
                : `${roster.trophyName} locked (${unlockedCount} of ${totalMembers} band members collected)`
            }
          >
            <defs>
              {isGold ? (
                <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#fff4b8" />
                  <stop offset="28%" stopColor="#e5b94c" />
                  <stop offset="56%" stopColor="#b07c1c" />
                  <stop offset="82%" stopColor="#f5d46e" />
                  <stop offset="100%" stopColor="#7a5110" />
                </linearGradient>
              ) : (
                <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="25%" stopColor="#cfd8e3" />
                  <stop offset="52%" stopColor="#7f8fa4" />
                  <stop offset="78%" stopColor="#eef4fa" />
                  <stop offset="100%" stopColor="#525f72" />
                </linearGradient>
              )}
              <radialGradient id={highlightId} cx="35%" cy="28%" r="60%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Ambient pedestal shadow */}
            <ellipse cx="60" cy="122" rx="42" ry="7" fill="#302633" fillOpacity={unlocked ? "0.22" : "0.1"} />

            {/* Sculpted Statue Body */}
            <g opacity={unlocked ? 1 : 0.34}>
              {isGold ? (
                <>
                  {/* Grateful Tread — Golden Stealie Stride Statue */}
                  <circle cx="60" cy="42" r="28" fill={`url(#${gradId})`} stroke="#7a5110" strokeWidth="2" />
                  <circle cx="60" cy="42" r="23" fill="none" stroke="#fff3be" strokeWidth="1.5" strokeOpacity="0.8" />
                  {/* Lightning bolt crest */}
                  <polygon
                    points="62,21 48,43 59,43 54,62 72,38 61,38"
                    fill="#fff8d6"
                    stroke="#8c5c12"
                    strokeWidth="1.5"
                  />
                  {/* Laurel stride wings */}
                  <path d="M26 52 Q14 40 24 24" fill="none" stroke={`url(#${gradId})`} strokeWidth="4.5" strokeLinecap="round" />
                  <path d="M94 52 Q106 40 96 24" fill="none" stroke={`url(#${gradId})`} strokeWidth="4.5" strokeLinecap="round" />
                </>
              ) : (
                <>
                  {/* Parliament-Funkercise — Chrome Mothership Statue */}
                  {/* Star crown */}
                  <polygon
                    points="60,10 63.5,18 72,18.5 65.5,24 67.5,32 60,27.5 52.5,32 54.5,24 48,18.5 56.5,18"
                    fill="#f7ca45"
                    stroke="#6b5210"
                    strokeWidth="1.3"
                  />
                  {/* Metallic Mothership saucer dome & hull */}
                  <ellipse cx="60" cy="42" rx="20" ry="12" fill={`url(#${gradId})`} stroke="#556275" strokeWidth="1.6" />
                  <ellipse cx="60" cy="48" rx="38" ry="11" fill={`url(#${gradId})`} stroke="#4c596b" strokeWidth="2" />
                  <circle cx="38" cy="48" r="2.8" fill="#7ce8f5" />
                  <circle cx="52" cy="51" r="2.8" fill="#f7ca45" />
                  <circle cx="68" cy="51" r="2.8" fill="#f7ca45" />
                  <circle cx="82" cy="48" r="2.8" fill="#e67ac4" />
                  {/* Tractor beam pillar */}
                  <polygon points="48,58 72,58 67,82 53,82" fill={`url(#${gradId})`} opacity="0.88" />
                </>
              )}
              <circle cx="52" cy="36" r="18" fill={`url(#${highlightId})`} />

              {/* Fluted 3D Pedestal Column & Base */}
              <rect x="46" y="72" width="28" height="16" rx="3" fill={`url(#${gradId})`} stroke="#4c4347" strokeWidth="1.4" />
              <rect x="30" y="88" width="60" height="12" rx="3" fill="#3a303d" />
              <rect x="22" y="100" width="76" height="18" rx="4" fill="#2c2330" />
              {/* Engraved metallic nameplate */}
              <rect x="34" y="104" width="52" height="10" rx="2" fill={`url(#${gradId})`} />
            </g>
          </svg>
        </div>
      </div>

      <div className="metallic-trophy-info">
        <div className="metallic-trophy-head">
          <span className="eyebrow">3D METALLIC STATUE TROPHY</span>
          <span
            className={unlocked ? "sh-status-badge tone-green" : "sh-status-badge tone-honey"}
            data-testid={`trophy-status-${roster.trophyId}`}
          >
            {unlocked ? "Unlocked ★" : `${unlockedCount}/${totalMembers} collected`}
          </span>
        </div>
        <h4>{roster.trophyName}</h4>
        <p>{roster.trophySubtitle}</p>

        <div
          className="habit-progress-track"
          role="progressbar"
          aria-label={`${roster.name} roster trophy progress`}
          aria-valuemin={0}
          aria-valuemax={totalMembers}
          aria-valuenow={unlockedCount}
        >
          <span className="habit-progress-fill" style={{ width: `${pct}%` }} />
        </div>

        <div className="metallic-trophy-footer">
          <small>+{roster.trophyBonusXp} XP Band Completion Bonus</small>
          {unlocked && (
            <button
              type="button"
              className="secondary-button compact-log-btn"
              data-testid={`trophy-spin-${roster.trophyId}`}
              onClick={() => setSpinning((prev) => !prev)}
            >
              {spinning ? "Stop 3D spin" : "Inspect 3D spin ↻"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
