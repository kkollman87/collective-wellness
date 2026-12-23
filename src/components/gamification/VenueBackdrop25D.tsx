"use client";

import type { BandVenueDef } from "../../lib/gamification";

export type VenueBackdrop25DProps = {
  venue: BandVenueDef;
  unlocked: boolean;
  variant?: "backdrop" | "map-finale";
  className?: string;
};

/**
 * 2.5D HD 16-bit pixel-art venue backdrop renderer for CW-1120:
 * - Act I Finale: Rep Rocks Amphitheatre (alt: Barton Haul at Core-nell)
 * - Act II Finale: The Houston Summit: Mothership Gym-nection (alt: Apollo Flex-ater)
 */
export default function VenueBackdrop25D({
  venue,
  unlocked,
  variant = "backdrop",
  className = "",
}: VenueBackdrop25DProps) {
  const isRepRocks = venue.id === "rep-rocks-amphitheatre";
  const prefix = `${venue.id}-${variant}`;

  return (
    <div
      className={`venue-backdrop-25d variant-${variant}${unlocked ? " is-unlocked" : " is-locked"} ${className}`.trim()}
      data-testid={`venue-backdrop-${venue.id}`}
      data-venue-name={venue.name}
      data-unlocked={unlocked ? "true" : "false"}
      aria-label={`${venue.name} 2.5D HD 16-bit venue backdrop${unlocked ? " (unlocked)" : " (locked preview)"}`}
    >
      <svg
        viewBox="0 0 320 180"
        preserveAspectRatio="xMidYMid slice"
        shapeRendering="crispEdges"
        className="venue-backdrop-svg"
        role="img"
        aria-label={`${venue.name} — ${venue.styleLabel}`}
      >
        <defs>
          {isRepRocks ? (
            <>
              <linearGradient id={`${prefix}-sky`} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#171333" />
                <stop offset="32%" stopColor="#46254b" />
                <stop offset="68%" stopColor="#b94e3b" />
                <stop offset="100%" stopColor="#f0b05e" />
              </linearGradient>
              <linearGradient id={`${prefix}-beam`} x1="50%" y1="0%" x2="50%" y2="100%">
                <stop offset="0%" stopColor="#fff4b8" stopOpacity="0.62" />
                <stop offset="100%" stopColor="#f5c65b" stopOpacity="0" />
              </linearGradient>
            </>
          ) : (
            <>
              <linearGradient id={`${prefix}-sky`} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#08061c" />
                <stop offset="40%" stopColor="#20114a" />
                <stop offset="78%" stopColor="#4c1f74" />
                <stop offset="100%" stopColor="#1b4d68" />
              </linearGradient>
              <linearGradient id={`${prefix}-beam`} x1="50%" y1="0%" x2="50%" y2="100%">
                <stop offset="0%" stopColor="#7ce8f5" stopOpacity="0.58" />
                <stop offset="60%" stopColor="#d972e6" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#7ce8f5" stopOpacity="0" />
              </linearGradient>
            </>
          )}
        </defs>

        {/* Full twilight / cosmic arena sky */}
        <rect x="0" y="0" width="320" height="180" fill={`url(#${prefix}-sky)`} />

        {/* 16-bit HD pixel starfield */}
        <g fill="#fff8de" opacity={unlocked ? 0.92 : 0.45}>
          <rect x="24" y="12" width="2" height="2" />
          <rect x="58" y="20" width="3" height="3" />
          <rect x="94" y="10" width="2" height="2" />
          <rect x="136" y="16" width="2" height="2" />
          <rect x="184" y="11" width="3" height="3" />
          <rect x="228" y="22" width="2" height="2" />
          <rect x="266" y="14" width="2" height="2" />
          <rect x="294" y="26" width="2" height="2" />
          <rect x="116" y="28" width="2" height="2" fill="#f7d060" />
          <rect x="208" y="30" width="2" height="2" fill="#7ce8f5" />
        </g>

        {isRepRocks ? (
          /* ===================== ACT I: REP ROCKS AMPHITHEATRE (2.5D HD 16-BIT) ===================== */
          <g opacity={unlocked ? 1 : 0.62}>
            {/* Pixel crescent moon */}
            <rect x="248" y="16" width="12" height="12" fill="#fff2b8" />
            <rect x="252" y="16" width="10" height="10" fill="#2e1b3f" />

            {/* Distant Colorado Front Range stepped pixel mountains */}
            <polygon
              points="0,104 34,76 68,94 112,68 158,92 204,64 252,88 292,72 320,96 320,180 0,180"
              fill="#3b2242"
            />
            <polygon
              points="0,112 48,88 94,104 148,80 198,100 248,78 298,98 320,90 320,180 0,180"
              fill="#552b44"
            />

            {/* LEFT MONOLITH: Creation Rock (2.5D stepped red sandstone strata + highlight bevels) */}
            <g>
              <polygon points="0,170 0,44 20,34 46,42 74,78 96,126 96,170" fill="#8f362b" />
              <polygon points="0,44 20,34 42,46 66,84 82,126 62,126 38,80 14,52" fill="#c95b3e" />
              <polygon points="20,34 46,42 74,78 66,84 40,48" fill="#ea8e58" />
              {/* Stepped sandstone strata lines */}
              <rect x="4" y="64" width="44" height="3" fill="#6b2520" />
              <rect x="10" y="84" width="54" height="3" fill="#6b2520" />
              <rect x="18" y="104" width="60" height="3" fill="#6b2520" />
              <rect x="12" y="61" width="32" height="2" fill="#f2ad6b" />
              <rect x="22" y="81" width="38" height="2" fill="#f2ad6b" />
            </g>

            {/* RIGHT MONOLITH: Ship Rock (2.5D stepped red sandstone strata + rim highlights) */}
            <g>
              <polygon points="320,170 320,36 294,28 268,46 242,84 222,126 222,170" fill="#802f27" />
              <polygon points="294,28 268,46 242,84 232,126 254,126 276,84 300,48" fill="#be5239" />
              <polygon points="294,28 268,46 274,52 298,36" fill="#f2a264" />
              <rect x="268" y="62" width="48" height="3" fill="#5e1f1d" />
              <rect x="252" y="84" width="62" height="3" fill="#5e1f1d" />
              <rect x="236" y="106" width="76" height="3" fill="#5e1f1d" />
              <rect x="272" y="59" width="34" height="2" fill="#f3b070" />
              <rect x="256" y="81" width="42" height="2" fill="#f3b070" />
            </g>

            {/* 2.5D Isometric Terraced Amphitheatre Seating Risers */}
            <g>
              <rect x="86" y="100" width="148" height="8" fill="#6d3a36" />
              <rect x="86" y="100" width="148" height="2" fill="#b86d52" />
              <rect x="76" y="108" width="168" height="8" fill="#5d3030" />
              <rect x="76" y="108" width="168" height="2" fill="#a85e49" />
              <rect x="66" y="116" width="188" height="9" fill="#4f292d" />
              <rect x="66" y="116" width="188" height="2" fill="#9a5442" />
              <rect x="54" y="125" width="212" height="10" fill="#422229" />
              <rect x="54" y="125" width="212" height="2" fill="#8a4b3c" />
              {/* Isometric vertical aisle stairs */}
              <rect x="114" y="100" width="8" height="35" fill="#d8a26a" fillOpacity="0.35" />
              <rect x="198" y="100" width="8" height="35" fill="#d8a26a" fillOpacity="0.35" />
            </g>

            {/* 16-bit Evergreen Pines flanking the canyon rim */}
            <g fill="#2b4a37">
              <rect x="70" y="96" width="8" height="14" />
              <rect x="66" y="102" width="16" height="8" />
              <rect x="72" y="90" width="4" height="6" fill="#406b4e" />
              <rect x="242" y="94" width="8" height="16" />
              <rect x="238" y="102" width="16" height="8" />
              <rect x="244" y="88" width="4" height="6" fill="#406b4e" />
            </g>

            {/* Sweeping Golden Stage Spotlight Beams */}
            <polygon points="88,136 130,36 160,36 142,136" fill={`url(#${prefix}-beam)`} />
            <polygon points="232,136 190,36 160,36 178,136" fill={`url(#${prefix}-beam)`} />

            {/* 2.5D Isometric Stage Deck & Wooden Acoustic Canopy */}
            <polygon points="44,176 74,136 246,136 276,176" fill="#3a282c" />
            <polygon points="56,170 80,140 240,140 264,170" fill="#5e4037" />
            {/* Pixel wood plank stripes on stage */}
            <rect x="76" y="146" width="168" height="2" fill="#7c5746" />
            <rect x="68" y="154" width="184" height="2" fill="#7c5746" />
            <rect x="60" y="162" width="200" height="2" fill="#7c5746" />
            {/* Stage front golden footlights */}
            <g fill={unlocked ? "#ffe88a" : "#7c6b4d"}>
              <rect x="84" y="138" width="6" height="3" />
              <rect x="116" y="138" width="6" height="3" />
              <rect x="157" y="138" width="6" height="3" />
              <rect x="198" y="138" width="6" height="3" />
              <rect x="230" y="138" width="6" height="3" />
            </g>

            {/* Illuminated 16-Bit Marquee Header Banner */}
            <rect x="88" y="14" width="144" height="18" fill="#2c1c28" stroke="#e5b94c" strokeWidth="2" />
            <text
              x="160"
              y="26"
              textAnchor="middle"
              fill="#fff3be"
              fontSize="8"
              fontWeight="800"
              letterSpacing="1.2"
              fontFamily="monospace"
            >
              REP ROCKS AMPHITHEATRE
            </text>
          </g>
        ) : (
          /* =========== ACT II: THE HOUSTON SUMMIT: MOTHERSHIP GYM-NECTION (2.5D HD 16-BIT) =========== */
          <g opacity={unlocked ? 1 : 0.62}>
            {/* Arena Ceiling Rafters & Neon Truss Grid */}
            <g stroke="#4b3280" strokeWidth="2">
              <line x1="0" y1="30" x2="320" y2="30" />
              <line x1="0" y1="42" x2="320" y2="42" />
              <line x1="36" y1="30" x2="54" y2="42" />
              <line x1="90" y1="30" x2="108" y2="42" />
              <line x1="212" y1="30" x2="194" y2="42" />
              <line x1="266" y1="30" x2="248" y2="42" />
            </g>
            {/* Truss neon lamps */}
            <g fill={unlocked ? "#7ce8f5" : "#445a6e"}>
              <rect x="26" y="38" width="6" height="4" />
              <rect x="74" y="38" width="6" height="4" fill="#f7ca45" />
              <rect x="240" y="38" width="6" height="4" fill="#f7ca45" />
              <rect x="288" y="38" width="6" height="4" />
            </g>

            {/* 2.5D Isometric Arena Upper & Lower Crowd Risers */}
            <g>
              {/* Left tiered arena wings */}
              <polygon points="0,148 0,68 92,98 92,148" fill="#291752" />
              <rect x="6" y="84" width="62" height="3" fill="#6b3fa8" />
              <rect x="6" y="96" width="76" height="3" fill="#8d4bc4" />
              <rect x="6" y="108" width="82" height="3" fill="#b454cf" />
              <rect x="6" y="120" width="84" height="3" fill="#46b6c9" />
              {/* Right tiered arena wings */}
              <polygon points="320,148 320,68 228,98 228,148" fill="#291752" />
              <rect x="252" y="84" width="62" height="3" fill="#6b3fa8" />
              <rect x="238" y="96" width="76" height="3" fill="#8d4bc4" />
              <rect x="232" y="108" width="82" height="3" fill="#b454cf" />
              <rect x="230" y="120" width="84" height="3" fill="#46b6c9" />
              {/* Back center arena balcony */}
              <rect x="92" y="96" width="136" height="40" fill="#1e1240" />
              <rect x="92" y="104" width="136" height="2" fill="#6b3fa8" />
              <rect x="92" y="114" width="136" height="2" fill="#9c48bd" />
              <rect x="92" y="124" width="136" height="2" fill="#49b9cc" />
            </g>

            {/* Overhead 16-Bit Chrome Mothership Saucer & Tractor Beam */}
            <g>
              <polygon points="124,62 196,62 224,144 96,144" fill={`url(#${prefix}-beam)`} />
              <rect x="132" y="42" width="56" height="10" fill="#b6c4d6" />
              <rect x="142" y="36" width="36" height="6" fill="#eef4fa" />
              <rect x="116" y="50" width="88" height="10" fill="#dce5f0" />
              <rect x="112" y="54" width="96" height="4" fill="#697b91" />
              {/* Saucer rim lights */}
              <rect x="122" y="53" width="6" height="4" fill="#7ce8f5" />
              <rect x="140" y="54" width="6" height="4" fill="#f7ca45" />
              <rect x="157" y="54" width="6" height="4" fill="#ff6ec7" />
              <rect x="174" y="54" width="6" height="4" fill="#f7ca45" />
              <rect x="192" y="53" width="6" height="4" fill="#7ce8f5" />
            </g>

            {/* Sweeping Cyan & Magenta Arena Lasers */}
            <polygon points="18,42 30,42 134,142 114,142" fill="#7ce8f5" fillOpacity={unlocked ? 0.22 : 0.08} />
            <polygon points="302,42 290,42 186,142 206,142" fill="#f272d4" fillOpacity={unlocked ? 0.22 : 0.08} />

            {/* 2.5D Isometric Chrome-Grid Funk Stage Floor */}
            <polygon points="36,178 72,136 248,136 284,178" fill="#171430" />
            <polygon points="48,172 78,140 242,140 272,172" fill="#261f4d" />
            {/* Isometric neon perspective floor grid */}
            <g stroke={unlocked ? "#7ce8f5" : "#4b5b70"} strokeWidth="1" strokeOpacity="0.65">
              <line x1="78" y1="140" x2="242" y2="140" />
              <line x1="68" y1="150" x2="252" y2="150" />
              <line x1="58" y1="160" x2="262" y2="160" />
              <line x1="48" y1="170" x2="272" y2="170" />
              <line x1="112" y1="140" x2="96" y2="172" />
              <line x1="160" y1="140" x2="160" y2="172" />
              <line x1="208" y1="140" x2="224" y2="172" />
            </g>
            {/* Stage front neon rim lights */}
            <g fill={unlocked ? "#f7ca45" : "#5e5a6b"}>
              <rect x="84" y="137" width="8" height="3" />
              <rect x="122" y="137" width="8" height="3" fill="#7ce8f5" />
              <rect x="156" y="137" width="8" height="3" fill="#ff6ec7" />
              <rect x="190" y="137" width="8" height="3" fill="#7ce8f5" />
              <rect x="228" y="137" width="8" height="3" />
            </g>

            {/* Illuminated 16-Bit Arena Marquee Banner */}
            <rect x="66" y="8" width="188" height="18" fill="#130d2b" stroke="#7ce8f5" strokeWidth="2" />
            <text
              x="160"
              y="20"
              textAnchor="middle"
              fill="#eef8ff"
              fontSize="7.6"
              fontWeight="800"
              letterSpacing="1"
              fontFamily="monospace"
            >
              MOTHERSHIP GYM-NECTION
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
