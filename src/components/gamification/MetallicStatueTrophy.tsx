"use client";

import { useState } from "react";
import type { BandRosterDef } from "../../lib/gamification";
import VenueBackdrop25D from "./VenueBackdrop25D";

export type MetallicStatueTrophyProps = {
  roster: BandRosterDef;
  unlockedCount: number;
  unlocked: boolean;
  compact?: boolean;
};

/**
 * 3D Metallic Full-Band 6-Member Statue Trophy rendered against the full 2.5D HD 16-bit
 * pun-named venue backdrop (Rep Rocks Amphitheatre / The Houston Summit: Mothership Gym-nection).
 */
export default function MetallicStatueTrophy({
  roster,
  unlockedCount,
  unlocked,
  compact = false,
}: MetallicStatueTrophyProps) {
  const [spinning, setSpinning] = useState(false);
  const totalMembers = roster.members.length;
  const pct = Math.round((unlockedCount / Math.max(1, totalMembers)) * 100);
  const isGold = roster.trophyFinish === "gold";
  const gradId = `metallic-band-${roster.trophyId}-${compact ? "sm" : "lg"}`;
  const darkGradId = `metallic-dark-${roster.trophyId}-${compact ? "sm" : "lg"}`;
  const rimGradId = `metallic-rim-${roster.trophyId}-${compact ? "sm" : "lg"}`;

  const strokeColor = isGold ? "#6e470c" : "#3f4c5e";
  const brightColor = isGold ? "#fff7cf" : "#ffffff";

  return (
    <div
      className={`metallic-trophy-card finish-${roster.trophyFinish}${unlocked ? " is-unlocked" : " is-locked"}${spinning ? " is-spinning" : ""}${compact ? " is-compact" : ""}`}
      data-testid={`trophy-card-${roster.trophyId}`}
      data-unlocked={unlocked ? "true" : "false"}
      data-venue-id={roster.venue.id}
    >
      {/* Full-bleed 2.5D HD 16-bit Pun-Named Venue Backdrop behind the 3D Metallic Statue */}
      <VenueBackdrop25D venue={roster.venue} unlocked={unlocked} variant="backdrop" />

      <div className="metallic-trophy-overlay">
        <div className="metallic-trophy-stage">
          <div className="metallic-trophy-3d">
            <svg
              viewBox="0 0 280 184"
              width={compact ? 220 : 256}
              height={compact ? 144 : 168}
              role="img"
              data-testid={`trophy-statue-svg-${roster.trophyId}`}
              aria-label={
                unlocked
                  ? `${roster.trophyName} 3D metallic full-band 6-member statue unlocked at ${roster.venue.name}`
                  : `${roster.trophyName} locked (${unlockedCount} of ${totalMembers} band members collected)`
              }
            >
              <defs>
                {isGold ? (
                  <>
                    <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#fff7c8" />
                      <stop offset="26%" stopColor="#ebc052" />
                      <stop offset="54%" stopColor="#b07a18" />
                      <stop offset="80%" stopColor="#f8da78" />
                      <stop offset="100%" stopColor="#774d0d" />
                    </linearGradient>
                    <linearGradient id={darkGradId} x1="0%" y1="0%" x2="0%" y2="100%">
                      <stop offset="0%" stopColor="#c9932c" />
                      <stop offset="100%" stopColor="#5e3b09" />
                    </linearGradient>
                  </>
                ) : (
                  <>
                    <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#ffffff" />
                      <stop offset="25%" stopColor="#d4dfec" />
                      <stop offset="52%" stopColor="#7e90a8" />
                      <stop offset="78%" stopColor="#f0f6fc" />
                      <stop offset="100%" stopColor="#4c596d" />
                    </linearGradient>
                    <linearGradient id={darkGradId} x1="0%" y1="0%" x2="0%" y2="100%">
                      <stop offset="0%" stopColor="#9aaac0" />
                      <stop offset="100%" stopColor="#3c4758" />
                    </linearGradient>
                  </>
                )}
                <radialGradient id={rimGradId} cx="50%" cy="24%" r="60%">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.65" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                </radialGradient>
              </defs>

              {/* Soft pedestal ground shadow */}
              <ellipse cx="140" cy="174" rx="112" ry="8" fill="#181121" fillOpacity={unlocked ? 0.52 : 0.28} />

              <g opacity={unlocked ? 1 : 0.42}>
                {isGold ? (
                  /* ======== GRATEFUL TREAD: ALL 6 MEMBERS + FULL BAND EQUIPMENT ON GOLDEN TROPHY PLATFORM ======== */
                  <g data-testid="statue-members-grateful-tread" stroke={strokeColor} strokeWidth="1.2">
                    {/* BACK RISER: Dual Drum Kits + Percussion Rig (Bill Beats-man & Mickey Heart-rate) */}
                    <rect x="92" y="92" width="96" height="14" rx="2" fill={`url(#${darkGradId})`} />

                    {/* Member 4 (Back Left): Bill Beats-man behind Drum Kit #1 */}
                    <g data-member="bill-beats-man">
                      <circle cx="116" cy="54" r="6.5" fill={`url(#${gradId})`} />
                      <rect x="109" y="48" width="14" height="3" rx="1" fill={`url(#${darkGradId})`} />
                      <rect x="110" y="61" width="12" height="14" rx="3" fill={`url(#${gradId})`} />
                      {/* Drum Kit #1: kick drum, rack toms, snare & cymbals */}
                      <circle cx="116" cy="84" r="11" fill={`url(#${gradId})`} />
                      <circle cx="116" cy="84" r="7" fill={brightColor} fillOpacity="0.45" />
                      <ellipse cx="101" cy="68" rx="9" ry="2.6" fill={`url(#${gradId})`} />
                      <line x1="101" y1="70" x2="101" y2="92" strokeWidth="1.5" />
                      <rect x="108" y="68" width="7" height="6" rx="1.5" fill={`url(#${gradId})`} />
                      <rect x="117" y="68" width="7" height="6" rx="1.5" fill={`url(#${gradId})`} />
                    </g>

                    {/* Member 5 (Back Right): Mickey Heart-rate behind Drum Kit #2 + Percussion Beam & Gong */}
                    <g data-member="mickey-heart-rate">
                      <circle cx="164" cy="54" r="6.5" fill={`url(#${gradId})`} />
                      <rect x="158" y="61" width="12" height="14" rx="3" fill={`url(#${gradId})`} />
                      {/* Drum Kit #2 + Congas & Gong */}
                      <circle cx="162" cy="84" r="11" fill={`url(#${gradId})`} />
                      <circle cx="162" cy="84" r="7" fill={brightColor} fillOpacity="0.45" />
                      <ellipse cx="179" cy="67" rx="9" ry="2.6" fill={`url(#${gradId})`} />
                      <line x1="179" y1="69" x2="179" y2="92" strokeWidth="1.5" />
                      {/* Percussion congas & beam */}
                      <rect x="142" y="72" width="6" height="20" rx="2" fill={`url(#${gradId})`} />
                      <rect x="184" y="75" width="5" height="17" rx="1.5" fill={`url(#${gradId})`} />
                      <circle cx="140" cy="56" r="6.5" fill={`url(#${gradId})`} fillOpacity="0.7" />
                    </g>

                    {/* Member 3 (Front Far Left): Phil Mesh + 4-String Bass Guitar & Amp */}
                    <g data-member="phil-mesh">
                      <rect x="26" y="92" width="16" height="28" rx="2" fill={`url(#${darkGradId})`} />
                      <circle cx="56" cy="59" r="7" fill={`url(#${gradId})`} />
                      <path d="M48 68 L64 68 L66 96 L46 96 Z" fill={`url(#${gradId})`} />
                      <rect x="49" y="96" width="5.5" height="24" rx="2" fill={`url(#${darkGradId})`} />
                      <rect x="57.5" y="96" width="5.5" height="24" rx="2" fill={`url(#${darkGradId})`} />
                      {/* 4-string electric bass */}
                      <ellipse cx="59" cy="86" rx="9" ry="6" transform="rotate(-18 59 86)" fill={`url(#${gradId})`} />
                      <line x1="65" y1="82" x2="82" y2="66" stroke={brightColor} strokeWidth="2.4" strokeLinecap="round" />
                    </g>

                    {/* Member 1 (Front Center-Left): Jerry Garcia-bed + Lead Electric Guitar */}
                    <g data-member="jerry-garcia-bed">
                      <circle cx="106" cy="64" r="8" fill={`url(#${gradId})`} />
                      {/* Shaggy beard & glasses sculptural detail */}
                      <path d="M98 67 Q106 77 114 67 Z" fill={brightColor} fillOpacity="0.55" />
                      <path d="M95 75 L117 75 L119 102 L93 102 Z" fill={`url(#${gradId})`} />
                      <rect x="97" y="102" width="7" height="22" rx="2" fill={`url(#${darkGradId})`} />
                      <rect x="108" y="102" width="7" height="22" rx="2" fill={`url(#${darkGradId})`} />
                      {/* Lead electric guitar (Tiger double-cutaway) */}
                      <ellipse cx="107" cy="91" rx="10" ry="6.5" transform="rotate(-20 107 91)" fill={`url(#${gradId})`} />
                      <line x1="115" y1="86" x2="132" y2="71" stroke={brightColor} strokeWidth="2.5" strokeLinecap="round" />
                    </g>

                    {/* Member 2 (Front Center-Right): Bob Wear + Rhythm Electric Guitar */}
                    <g data-member="bob-wear">
                      <circle cx="164" cy="64" r="7.5" fill={`url(#${gradId})`} />
                      <rect x="157" y="59" width="14" height="2.4" rx="1" fill={brightColor} fillOpacity="0.65" />
                      <path d="M155 74 L173 74 L175 101 L153 101 Z" fill={`url(#${gradId})`} />
                      <rect x="156" y="101" width="6" height="23" rx="2" fill={`url(#${darkGradId})`} />
                      <rect x="166" y="101" width="6" height="23" rx="2" fill={`url(#${darkGradId})`} />
                      {/* Rhythm electric guitar */}
                      <ellipse cx="166" cy="91" rx="9.5" ry="6" transform="rotate(-16 166 91)" fill={`url(#${gradId})`} />
                      <line x1="173" y1="87" x2="189" y2="73" stroke={brightColor} strokeWidth="2.3" strokeLinecap="round" />
                    </g>

                    {/* Member 6 (Front Stage Right): Brent Mind-land + Dual-Tier Hammond Keyboard Rig */}
                    <g data-member="brent-mind-land">
                      <circle cx="222" cy="62" r="7.5" fill={`url(#${gradId})`} />
                      <path d="M214 72 L230 72 L232 98 L212 98 Z" fill={`url(#${gradId})`} />
                      <rect x="215" y="98" width="6" height="22" rx="2" fill={`url(#${darkGradId})`} />
                      <rect x="223" y="98" width="6" height="22" rx="2" fill={`url(#${darkGradId})`} />
                      {/* Dual-tier keyboard / Hammond B3 console */}
                      <rect x="198" y="83" width="46" height="9" rx="2" fill={`url(#${gradId})`} />
                      <rect x="202" y="85" width="38" height="3.5" fill={brightColor} fillOpacity="0.72" />
                      <rect x="200" y="93" width="42" height="7" rx="1.5" fill={`url(#${darkGradId})`} />
                      <line x1="206" y1="100" x2="202" y2="122" strokeWidth="2.2" />
                      <line x1="236" y1="100" x2="240" y2="122" strokeWidth="2.2" />
                    </g>
                  </g>
                ) : (
                  /* ======== PARLIAMENT-FUNKERCISE: ALL 6 MEMBERS + FULL BAND EQUIPMENT ON CHROME TROPHY PLATFORM ======== */
                  <g data-testid="statue-members-parliament-funkercise" stroke={strokeColor} strokeWidth="1.2">
                    {/* BACK RISER: Synths & Brass Horn Section */}
                    <rect x="48" y="92" width="184" height="14" rx="2" fill={`url(#${darkGradId})`} />

                    {/* Member 3 (Back Left): Bernie Workout + Double-Tier Analog Synth Stack */}
                    <g data-member="bernie-workout">
                      <circle cx="78" cy="54" r="8.5" fill={`url(#${gradId})`} />
                      <rect x="70" y="64" width="16" height="18" rx="3" fill={`url(#${gradId})`} />
                      {/* Double-tier Minimoog / synth stack */}
                      <rect x="54" y="78" width="48" height="8" rx="1.5" fill={`url(#${gradId})`} />
                      <rect x="58" y="80" width="40" height="3" fill={brightColor} fillOpacity="0.78" />
                      <rect x="56" y="87" width="44" height="7" rx="1.5" fill={`url(#${darkGradId})`} />
                    </g>

                    {/* Member 5 (Back Center-Right): Muscle Parker + Curved Alto Saxophone */}
                    <g data-member="muscle-parker">
                      <circle cx="176" cy="54" r="7" fill={`url(#${gradId})`} />
                      <rect x="167" y="47" width="18" height="3" rx="1" fill={`url(#${darkGradId})`} />
                      <rect x="169" y="63" width="14" height="29" rx="3" fill={`url(#${gradId})`} />
                      {/* Curved Alto Saxophone */}
                      <path
                        d="M179 68 L186 84 Q190 90 194 82"
                        fill="none"
                        stroke={brightColor}
                        strokeWidth="3.2"
                        strokeLinecap="round"
                      />
                      <ellipse cx="195" cy="80" rx="4.5" ry="3" fill={`url(#${gradId})`} />
                    </g>

                    {/* Member 6 (Back Far Right): Flex Wesley + Wide-Brim Fedora & Brass Trombone */}
                    <g data-member="flex-wesley">
                      <circle cx="216" cy="55" r="7" fill={`url(#${gradId})`} />
                      <rect x="204" y="48" width="24" height="3" rx="1" fill={`url(#${darkGradId})`} />
                      <rect x="209" y="64" width="14" height="28" rx="3" fill={`url(#${gradId})`} />
                      {/* Extended Trombone slide & flared bell */}
                      <line x1="218" y1="68" x2="250" y2="62" stroke={brightColor} strokeWidth="2.8" strokeLinecap="round" />
                      <polygon points="246,58 256,55 256,67 246,64" fill={`url(#${gradId})`} />
                    </g>

                    {/* Member 4 (Front Left): Eddie Hazel-nut + Lead Funk Electric Guitar */}
                    <g data-member="eddie-hazel-nut">
                      <circle cx="62" cy="64" r="9" fill={`url(#${gradId})`} />
                      <path d="M52 75 L72 75 L74 102 L50 102 Z" fill={`url(#${gradId})`} />
                      <rect x="54" y="102" width="6.5" height="22" rx="2" fill={`url(#${darkGradId})`} />
                      <rect x="63.5" y="102" width="6.5" height="22" rx="2" fill={`url(#${darkGradId})`} />
                      {/* Funk lead electric guitar */}
                      <ellipse cx="64" cy="91" rx="10" ry="6" transform="rotate(-18 64 91)" fill={`url(#${gradId})`} />
                      <line x1="72" y1="86" x2="90" y2="71" stroke={brightColor} strokeWidth="2.5" strokeLinecap="round" />
                    </g>

                    {/* Member 1 (Front Center): George Hydration — Ringmaster Dreadlocks, Cape & Raised Chrome Mic */}
                    <g data-member="george-hydration">
                      {/* Sculpted flowing dreadlocks & cosmic cape */}
                      <path d="M118 60 Q140 44 162 60 L166 80 L114 80 Z" fill={`url(#${darkGradId})`} />
                      <circle cx="140" cy="61" r="8.5" fill={`url(#${gradId})`} />
                      <path d="M126 72 L154 72 L158 106 L122 106 Z" fill={`url(#${gradId})`} />
                      <rect x="130" y="106" width="7.5" height="19" rx="2" fill={`url(#${darkGradId})`} />
                      <rect x="142.5" y="106" width="7.5" height="19" rx="2" fill={`url(#${darkGradId})`} />
                      {/* Raised microphone & stand */}
                      <line x1="140" y1="74" x2="140" y2="124" stroke={brightColor} strokeWidth="2" />
                      <circle cx="140" cy="70" r="3.4" fill={brightColor} />
                    </g>

                    {/* Member 2 (Front Right): Bootsy Cardio — Top Hat, Star Glasses & Iconic Star Space Bass */}
                    <g data-member="bootsy-cardio">
                      {/* Tall top hat */}
                      <rect x="206" y="42" width="16" height="11" rx="1.5" fill={`url(#${darkGradId})`} />
                      <rect x="201" y="52" width="26" height="3" rx="1" fill={`url(#${gradId})`} />
                      <circle cx="214" cy="63" r="7.5" fill={`url(#${gradId})`} />
                      <path d="M204 73 L224 73 L226 101 L202 101 Z" fill={`url(#${gradId})`} />
                      <rect x="206" y="101" width="6.5" height="23" rx="2" fill={`url(#${darkGradId})`} />
                      <rect x="216" y="101" width="6.5" height="23" rx="2" fill={`url(#${darkGradId})`} />
                      {/* Iconic Star-Shaped Space Bass */}
                      <polygon
                        points="214,81 218,88 226,88 220,93 222,100 214,96 206,100 208,93 202,88 210,88"
                        fill={brightColor}
                        stroke={strokeColor}
                        strokeWidth="1.2"
                      />
                      <line x1="218" y1="84" x2="236" y2="66" stroke={brightColor} strokeWidth="2.5" strokeLinecap="round" />
                    </g>
                  </g>
                )}

                {/* Specular light sweep across statue */}
                <ellipse cx="140" cy="74" rx="92" ry="38" fill={`url(#${rimGradId})`} />

                {/* 3D Sculpted Tiered Metallic Trophy Platform & Engraved Pedestal */}
                <rect x="22" y="122" width="236" height="12" rx="4" fill={`url(#${gradId})`} stroke={strokeColor} strokeWidth="1.6" />
                <rect x="34" y="134" width="212" height="11" rx="3" fill="#3a303d" stroke={strokeColor} strokeWidth="1.2" />
                <rect x="18" y="145" width="244" height="24" rx="5" fill="#271f2c" stroke={strokeColor} strokeWidth="1.6" />
                {/* Engraved Metallic Nameplate */}
                <rect x="52" y="150" width="176" height="14" rx="3" fill={`url(#${gradId})`} stroke={strokeColor} strokeWidth="1.2" />
                <text
                  x="140"
                  y="160"
                  textAnchor="middle"
                  fill="#2a2028"
                  fontSize="7.4"
                  fontWeight="800"
                  letterSpacing="0.8"
                  fontFamily="monospace"
                >
                  {isGold ? "GRATEFUL TREAD · REP ROCKS" : "PARLIAMENT-FUNKERCISE · GYM-NECTION"}
                </text>
              </g>
            </svg>
          </div>
        </div>

        <div className="metallic-trophy-info">
          <div className="metallic-trophy-head">
            <span className="eyebrow">3D METALLIC 6-MEMBER STATUE · {roster.venue.styleLabel.toUpperCase()}</span>
            <span
              className={unlocked ? "sh-status-badge tone-green" : "sh-status-badge tone-honey"}
              data-testid={`trophy-status-${roster.trophyId}`}
            >
              {unlocked ? "Unlocked ★" : `${unlockedCount}/${totalMembers} collected`}
            </span>
          </div>
          <h4>{roster.trophyName}</h4>
          <p className="metallic-trophy-venue-line" data-testid={`trophy-venue-${roster.trophyId}`}>
            <strong>Venue Backdrop:</strong> {roster.venue.name} ({roster.venue.locationTag})
          </p>
          <p>{roster.stageEquipmentSummary}</p>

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
    </div>
  );
}
