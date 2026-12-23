"use client";

import type { BandMemberBadgeId, EmblemArtStyle } from "../../lib/gamification";

type PixelRect = readonly [x: number, y: number, w: number, h: number, fill: string];

/**
 * Handcrafted 16-bit HD pixel art likenesses (crisp multi-tone pixel shading & rim lighting)
 * for all 12 Grateful Tread & Parliament-Funkercise members.
 */
const PIXEL_PORTRAITS: Record<BandMemberBadgeId, readonly PixelRect[]> = {
  // Jerry Garcia-bed: shaggy silver-gray hair, full silver beard, round wire glasses, tie-dye collar
  "jerry-garcia-bed": [
    [3, 1, 10, 2, "#c6c4be"],
    [2, 3, 12, 5, "#b3b0a9"],
    [4, 4, 8, 5, "#efc4a2"],
    [2, 8, 3, 3, "#b3b0a9"],
    [11, 8, 3, 3, "#b3b0a9"],
    // Round wire glasses
    [5, 5, 2, 2, "#2f2a2d"],
    [9, 5, 2, 2, "#2f2a2d"],
    [7, 5, 2, 1, "#6f6864"],
    [5, 5, 1, 1, "#dce8f2"],
    [9, 5, 1, 1, "#dce8f2"],
    // Full silver-gray beard
    [3, 8, 10, 4, "#d6d4ce"],
    [4, 12, 8, 1, "#c2bfb8"],
    [6, 9, 4, 1, "#a96e5b"],
    // Tie-dye shirt collar
    [2, 13, 4, 3, "#a9473d"],
    [6, 13, 4, 3, "#536a50"],
    [10, 13, 4, 3, "#d49a3a"],
  ],
  // Bob Wear: wavy brown hair, classic headband/mustache-beard, terracotta strap
  "bob-wear": [
    [3, 1, 10, 2, "#6a432a"],
    [2, 3, 12, 3, "#7c5033"],
    [3, 3, 10, 1, "#a9473d"], // headband
    [4, 4, 8, 6, "#ebc09b"],
    [2, 6, 2, 4, "#6a432a"],
    [12, 6, 2, 4, "#6a432a"],
    [5, 6, 2, 1, "#2a201c"],
    [9, 6, 2, 1, "#2a201c"],
    [5, 8, 6, 1, "#5c3923"], // mustache
    [4, 9, 8, 3, "#6e462d"], // beard
    [2, 12, 12, 4, "#446e91"],
    [4, 12, 2, 4, "#c9623b"], // guitar strap
  ],
  // Phil Mesh: parted sandy-silver hair, tall wire-frame glasses, clean collar & bass pulse
  "phil-mesh": [
    [4, 1, 8, 2, "#b8ac98"],
    [3, 3, 10, 2, "#c8bca8"],
    [4, 4, 8, 7, "#f0c8a8"],
    [4, 5, 3, 2, "#4d4642"],
    [9, 5, 3, 2, "#4d4642"],
    [7, 5, 2, 1, "#4d4642"],
    [5, 5, 1, 1, "#e6f2f8"],
    [10, 5, 1, 1, "#e6f2f8"],
    [6, 9, 4, 1, "#b26f5a"],
    [2, 12, 12, 4, "#536a50"],
    [6, 12, 4, 2, "#fbf4e8"],
  ],
  // Bill Beats-man: retro cap, aviator shades, mustache
  "bill-beats-man": [
    [3, 1, 10, 3, "#3c5442"], // cap crown
    [2, 3, 13, 1, "#2b3f31"], // cap brim
    [4, 4, 8, 7, "#ecc09d"],
    [4, 5, 3, 2, "#242228"], // aviator left
    [9, 5, 3, 2, "#242228"], // aviator right
    [7, 5, 2, 1, "#c79a42"],
    [5, 8, 6, 2, "#7d5b42"], // bushy mustache
    [2, 12, 12, 4, "#b8792e"],
    [12, 10, 2, 5, "#e6c785"], // drumstick
  ],
  // Mickey Heart-rate: dark swept hair, expressive brows, red HR pulse backdrop
  "mickey-heart-rate": [
    [1, 6, 2, 1, "#d94b5c"],
    [13, 6, 2, 1, "#d94b5c"],
    [14, 5, 1, 2, "#d94b5c"],
    [3, 1, 10, 3, "#38353b"],
    [2, 4, 2, 4, "#57535c"],
    [12, 4, 2, 4, "#57535c"],
    [4, 4, 8, 7, "#e5b592"],
    [5, 5, 2, 1, "#242026"],
    [9, 5, 2, 1, "#242026"],
    [5, 6, 2, 1, "#302633"],
    [9, 6, 2, 1, "#302633"],
    [6, 9, 4, 1, "#8d5848"],
    [2, 12, 12, 4, "#302633"],
    [6, 13, 4, 2, "#d94b5c"],
  ],
  // Brent Mind-land: flowing golden-brown hair, full warm beard, keyboard collar
  "brent-mind-land": [
    [3, 1, 10, 2, "#8e5c34"],
    [2, 3, 12, 3, "#a16b3e"],
    [1, 5, 3, 6, "#8e5c34"],
    [12, 5, 3, 6, "#8e5c34"],
    [4, 4, 8, 5, "#efc2a0"],
    [5, 6, 2, 1, "#2a2324"],
    [9, 6, 2, 1, "#2a2324"],
    [4, 8, 8, 4, "#8e5c34"], // full warm beard
    [6, 9, 4, 1, "#b97a63"],
    [2, 12, 12, 4, "#3e7874"],
    // Mini keyboard keys along collar
    [4, 14, 8, 2, "#fbf4e8"],
    [5, 14, 1, 1, "#302633"],
    [7, 14, 1, 1, "#302633"],
    [9, 14, 1, 1, "#302633"],
  ],
  // George Hydration: iconic rainbow multicolor dreadlocks, oversized cosmic white shades
  "george-hydration": [
    [2, 1, 2, 7, "#e0487a"], // magenta dread
    [4, 0, 2, 5, "#f0b429"], // gold dread
    [6, 0, 2, 4, "#3bb2b8"], // cyan dread
    [8, 0, 2, 4, "#7cc443"], // lime dread
    [10, 0, 2, 5, "#ee6c3b"], // orange dread
    [12, 1, 2, 7, "#8c4bc2"], // violet dread
    [1, 6, 2, 5, "#3bb2b8"],
    [13, 6, 2, 5, "#f0b429"],
    [4, 4, 8, 7, "#7d4c32"],
    // Oversized cosmic white-rim shades
    [3, 5, 4, 3, "#ffffff"],
    [9, 5, 4, 3, "#ffffff"],
    [4, 6, 2, 1, "#2a193d"],
    [10, 6, 2, 1, "#2a193d"],
    [7, 6, 2, 1, "#ffffff"],
    [6, 9, 4, 1, "#f7e7da"], // smile
    [2, 12, 12, 4, "#7b3fa0"],
    [6, 13, 4, 2, "#3bb2b8"],
  ],
  // Bootsy Cardio: signature glittering gold star-shaped sunglasses & tall top hat!
  "bootsy-cardio": [
    [4, 0, 8, 3, "#362148"], // top hat crown
    [4, 2, 8, 1, "#f2c14e"], // gold hatband
    [2, 3, 12, 1, "#362148"], // hat brim
    [4, 4, 8, 7, "#875235"],
    // Star-shaped golden sunglasses
    [3, 5, 4, 3, "#f7ca45"],
    [9, 5, 4, 3, "#f7ca45"],
    [4, 6, 2, 1, "#4a1f5c"],
    [10, 6, 2, 1, "#4a1f5c"],
    [7, 6, 2, 1, "#f7ca45"],
    [6, 9, 4, 1, "#ffffff"], // wide grin
    [7, 10, 2, 2, "#241918"], // goatee
    [2, 12, 12, 4, "#c9963a"],
    [6, 13, 4, 2, "#ffffff"],
  ],
  // Bernie Workout: full sculpted afro, sleek dark wrap shades, mustache & synth bars
  "bernie-workout": [
    [3, 0, 10, 2, "#241d21"],
    [2, 2, 12, 5, "#241d21"],
    [4, 4, 8, 7, "#865336"],
    [4, 5, 8, 2, "#14181f"], // wraparound shades
    [5, 5, 2, 1, "#4ba3b5"], // lens glint
    [5, 8, 6, 1, "#241d21"], // mustache
    [6, 9, 4, 1, "#d9a282"],
    [2, 12, 12, 4, "#35687a"],
    [4, 14, 2, 2, "#f2c14e"],
    [7, 14, 2, 2, "#fbf4e8"],
    [10, 14, 2, 2, "#f2c14e"],
  ],
  // Eddie Hazel-nut: rounded classic afro, soulful eyes, soul-patch goatee, golden guitar aura
  "eddie-hazel-nut": [
    [3, 0, 10, 2, "#251c1d"],
    [2, 2, 12, 5, "#2b2021"],
    [4, 4, 8, 7, "#8d583a"],
    [5, 6, 2, 1, "#1e1616"],
    [9, 6, 2, 1, "#1e1616"],
    [6, 9, 4, 1, "#c58668"],
    [7, 10, 2, 1, "#251c1d"], // soul patch
    [2, 12, 12, 4, "#a85a32"],
    [5, 13, 6, 2, "#f2c14e"],
  ],
  // Muscle Parker: sleek hat, dark shades & gleaming brass saxophone bell!
  "muscle-parker": [
    [3, 1, 10, 2, "#2a332d"], // hat
    [2, 3, 12, 1, "#1f2622"], // brim
    [4, 4, 8, 7, "#7d4b31"],
    [4, 5, 3, 2, "#15151a"],
    [9, 5, 3, 2, "#15151a"],
    [7, 5, 2, 1, "#15151a"],
    [6, 9, 3, 1, "#b47659"],
    [2, 12, 10, 4, "#2d6a4f"],
    // Brass saxophone bell on right
    [12, 8, 2, 6, "#e3b341"],
    [11, 11, 4, 3, "#f7d060"],
    [12, 12, 2, 1, "#9a6b18"],
  ],
  // Flex Wesley: wide-brim fedora, warm mustache smile & gleaming brass trombone!
  "flex-wesley": [
    [4, 1, 8, 2, "#5c3b2e"], // fedora crown
    [4, 2, 8, 1, "#c9963a"], // gold ribbon
    [1, 3, 14, 1, "#4a2e23"], // wide brim
    [4, 4, 8, 7, "#845034"],
    [5, 6, 2, 1, "#1f1716"],
    [9, 6, 2, 1, "#1f1716"],
    [5, 8, 6, 1, "#2a1e1c"], // mustache
    [6, 9, 4, 1, "#f7e7da"], // warm smile
    [2, 12, 10, 4, "#b04538"],
    // Brass trombone slide & bell
    [12, 7, 1, 8, "#e3b341"],
    [13, 9, 2, 3, "#f7d060"],
  ],
};

function VectorHeadshot({ memberId }: { memberId: BandMemberBadgeId }) {
  switch (memberId) {
    case "jerry-garcia-bed":
      return (
        <g>
          {/* Shaggy silver-gray hair */}
          <path d="M18 44 C14 20 26 10 40 10 C54 10 66 20 62 44 C64 56 58 64 50 66 L30 66 C22 64 16 56 18 44 Z" fill="#bcb9b1" />
          {/* Tie-dye shoulders */}
          <path d="M14 76 C16 62 28 58 40 58 C52 58 64 62 66 76 Z" fill="#a9473d" />
          <path d="M26 76 C28 64 34 60 40 60 C46 60 52 64 54 76 Z" fill="#536a50" />
          <path d="M34 76 L40 62 L46 76 Z" fill="#d9a13b" />
          {/* Face */}
          <ellipse cx="40" cy="38" rx="15" ry="17" fill="#efc5a4" />
          {/* Full silver beard */}
          <path d="M24 41 C24 58 32 65 40 65 C48 65 56 58 56 41 C51 46 46 47 40 47 C34 47 29 46 24 41 Z" fill="#dfddd7" />
          <path d="M33 48 Q40 52 47 48" stroke="#9e6452" strokeWidth="2.4" fill="none" strokeLinecap="round" />
          {/* Round wire glasses */}
          <circle cx="33" cy="36" r="5.5" fill="#e6f2fa" fillOpacity="0.65" stroke="#423b3c" strokeWidth="2" />
          <circle cx="47" cy="36" r="5.5" fill="#e6f2fa" fillOpacity="0.65" stroke="#423b3c" strokeWidth="2" />
          <line x1="38.5" y1="36" x2="41.5" y2="36" stroke="#423b3c" strokeWidth="2" />
          <circle cx="33" cy="36" r="1.7" fill="#2d2529" />
          <circle cx="47" cy="36" r="1.7" fill="#2d2529" />
        </g>
      );
    case "bob-wear":
      return (
        <g>
          <path d="M18 46 C16 20 26 11 40 11 C54 11 64 20 62 46 Z" fill="#6b442a" />
          <path d="M14 76 C16 62 28 58 40 58 C52 58 64 62 66 76 Z" fill="#446e91" />
          <path d="M24 60 L34 76 L27 76 L19 62 Z" fill="#c9623b" />
          <ellipse cx="40" cy="39" rx="15" ry="17" fill="#ecc09c" />
          {/* Headband */}
          <rect x="23" y="22" width="34" height="5" rx="2.5" fill="#a9473d" />
          {/* Mustache & beard */}
          <path d="M26 44 C27 56 33 61 40 61 C47 61 53 56 54 44 C49 48 45 49 40 49 C35 49 31 48 26 44 Z" fill="#6e462d" />
          <circle cx="34" cy="37" r="2" fill="#2b201c" />
          <circle cx="46" cy="37" r="2" fill="#2b201c" />
          <path d="M35 48 Q40 51 45 48" stroke="#f7e8dc" strokeWidth="2" fill="none" strokeLinecap="round" />
        </g>
      );
    case "phil-mesh":
      return (
        <g>
          <path d="M14 76 C16 62 28 58 40 58 C52 58 64 62 66 76 Z" fill="#536a50" />
          <path d="M32 58 L40 67 L48 58 Z" fill="#fbf4e8" />
          <path d="M22 36 C21 17 29 11 40 11 C51 11 59 17 58 36 Z" fill="#c2b6a2" />
          <ellipse cx="40" cy="39" rx="14.5" ry="17" fill="#f1caa9" />
          <path d="M24 26 Q36 16 55 24" stroke="#a99c87" strokeWidth="4" fill="none" strokeLinecap="round" />
          <rect x="26" y="32" width="11" height="8" rx="2.5" fill="#e6f2fa" fillOpacity="0.65" stroke="#4a4340" strokeWidth="2" />
          <rect x="43" y="32" width="11" height="8" rx="2.5" fill="#e6f2fa" fillOpacity="0.65" stroke="#4a4340" strokeWidth="2" />
          <line x1="37" y1="36" x2="43" y2="36" stroke="#4a4340" strokeWidth="2" />
          <circle cx="31.5" cy="36" r="1.7" fill="#2c2529" />
          <circle cx="48.5" cy="36" r="1.7" fill="#2c2529" />
          <path d="M34 48 Q40 52 46 48" stroke="#a66855" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </g>
      );
    case "bill-beats-man":
      return (
        <g>
          <path d="M14 76 C16 62 28 58 40 58 C52 58 64 62 66 76 Z" fill="#b8792e" />
          {/* Drumstick */}
          <line x1="60" y1="74" x2="67" y2="48" stroke="#e8c882" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="67.5" cy="46.5" r="2.6" fill="#f5deb0" />
          <ellipse cx="40" cy="41" rx="15" ry="16.5" fill="#ecc09d" />
          {/* Baseball cap */}
          <path d="M22 28 C23 15 31 11 40 11 C49 11 57 15 58 28 Z" fill="#3c5442" />
          <path d="M18 28 Q40 24 64 29 L62 32 Q40 28 19 31 Z" fill="#2a3d2f" />
          {/* Aviator shades */}
          <path d="M26 35 L38 35 L37 43 Q31 45 27 42 Z" fill="#26242a" stroke="#c79a42" strokeWidth="1.5" />
          <path d="M42 35 L54 35 L53 42 Q49 45 43 43 Z" fill="#26242a" stroke="#c79a42" strokeWidth="1.5" />
          <line x1="38" y1="36" x2="42" y2="36" stroke="#c79a42" strokeWidth="1.8" />
          {/* Mustache */}
          <path d="M31 49 Q40 44 49 49 Q40 52 31 49 Z" fill="#7d5b42" />
        </g>
      );
    case "mickey-heart-rate":
      return (
        <g>
          {/* Heart-rate pulse wave behind portrait */}
          <polyline points="6,42 18,42 23,31 28,50 33,38 48,38 54,28 59,48 64,42 74,42" fill="none" stroke="#d94b5c" strokeWidth="2.5" strokeOpacity="0.65" />
          <path d="M14 76 C16 62 28 58 40 58 C52 58 64 62 66 76 Z" fill="#302633" />
          <path d="M20 40 C18 18 28 11 40 11 C52 11 62 18 60 40 Z" fill="#3f3b44" />
          <ellipse cx="40" cy="40" rx="14.5" ry="16.5" fill="#e6b693" />
          <path d="M25 26 Q40 18 55 26" stroke="#66606b" strokeWidth="3.5" fill="none" />
          <line x1="29" y1="33" x2="37" y2="35" stroke="#2a2227" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="51" y1="33" x2="43" y2="35" stroke="#2a2227" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="33" cy="38" r="2" fill="#2a2227" />
          <circle cx="47" cy="38" r="2" fill="#2a2227" />
          <path d="M34 49 Q40 51 46 49" stroke="#8f5646" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </g>
      );
    case "brent-mind-land":
      return (
        <g>
          <path d="M14 54 C14 20 24 10 40 10 C56 10 66 20 66 54 L58 62 L22 62 Z" fill="#925f36" />
          <path d="M14 76 C16 62 28 58 40 58 C52 58 64 62 66 76 Z" fill="#3e7874" />
          {/* Keyboard keys motif */}
          <rect x="26" y="66" width="28" height="8" rx="2" fill="#fbf4e8" />
          <rect x="30" y="66" width="3" height="4.5" fill="#302633" />
          <rect x="36" y="66" width="3" height="4.5" fill="#302633" />
          <rect x="44" y="66" width="3" height="4.5" fill="#302633" />
          <ellipse cx="40" cy="38" rx="14.5" ry="16" fill="#efc3a1" />
          <path d="M25 42 C25 56 32 62 40 62 C48 62 55 56 55 42 C49 47 45 48 40 48 C35 48 31 47 25 42 Z" fill="#966238" />
          <circle cx="34" cy="36" r="2" fill="#2b2223" />
          <circle cx="46" cy="36" r="2" fill="#2b2223" />
          <path d="M35 48 Q40 51 45 48" stroke="#f7e5d8" strokeWidth="2" fill="none" strokeLinecap="round" />
        </g>
      );
    case "george-hydration":
      return (
        <g>
          {/* Iconic rainbow multicolor dreadlocks */}
          <rect x="13" y="18" width="6" height="36" rx="3" fill="#e0487a" />
          <rect x="19" y="10" width="6" height="34" rx="3" fill="#f0b429" />
          <rect x="27" y="7" width="6" height="24" rx="3" fill="#3bb2b8" />
          <rect x="37" y="6" width="6" height="22" rx="3" fill="#7cc443" />
          <rect x="47" y="7" width="6" height="24" rx="3" fill="#ee6c3b" />
          <rect x="55" y="10" width="6" height="34" rx="3" fill="#8c4bc2" />
          <rect x="61" y="18" width="6" height="36" rx="3" fill="#3bb2b8" />
          <path d="M14 76 C16 62 28 58 40 58 C52 58 64 62 66 76 Z" fill="#7b3fa0" />
          <path d="M31 60 L40 72 L49 60 Z" fill="#3bb2b8" />
          <ellipse cx="40" cy="40" rx="15" ry="17" fill="#7e4d33" />
          {/* Oversized cosmic white-rimmed shades */}
          <rect x="22" y="32" width="16" height="11" rx="5.5" fill="#2a193d" stroke="#ffffff" strokeWidth="2.8" />
          <rect x="42" y="32" width="16" height="11" rx="5.5" fill="#2a193d" stroke="#ffffff" strokeWidth="2.8" />
          <line x1="38" y1="37" x2="42" y2="37" stroke="#ffffff" strokeWidth="2.8" />
          <path d="M33 50 Q40 55 47 50" stroke="#ffffff" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        </g>
      );
    case "bootsy-cardio":
      return (
        <g>
          <path d="M14 76 C16 62 28 58 40 58 C52 58 64 62 66 76 Z" fill="#c9963a" />
          <path d="M32 60 L40 73 L48 60 Z" fill="#fbf4e8" />
          <ellipse cx="40" cy="43" rx="15" ry="16" fill="#875235" />
          {/* Tall funk top hat */}
          <rect x="25" y="7" width="30" height="18" rx="3" fill="#3a2050" />
          <rect x="25" y="20" width="30" height="4" fill="#f5c644" />
          <ellipse cx="40" cy="25" rx="22" ry="4" fill="#3a2050" />
          {/* Signature star-shaped sunglasses! */}
          <polygon
            points="31,31 33.5,36 39,36.5 34.5,40 36,45.5 31,42.5 26,45.5 27.5,40 23,36.5 28.5,36"
            fill="#f7ca45"
            stroke="#fff7d6"
            strokeWidth="1.2"
          />
          <polygon
            points="49,31 51.5,36 57,36.5 52.5,40 54,45.5 49,42.5 44,45.5 45.5,40 41,36.5 46.5,36"
            fill="#f7ca45"
            stroke="#fff7d6"
            strokeWidth="1.2"
          />
          <circle cx="31" cy="39" r="3" fill="#4a1f5c" />
          <circle cx="49" cy="39" r="3" fill="#4a1f5c" />
          <line x1="38" y1="39" x2="42" y2="39" stroke="#f7ca45" strokeWidth="2.2" />
          {/* Wide funk grin & goatee */}
          <path d="M32 50 Q40 56 48 50 Z" fill="#ffffff" />
          <path d="M36 56 L40 62 L44 56 Z" fill="#231817" />
        </g>
      );
    case "bernie-workout":
      return (
        <g>
          <circle cx="40" cy="31" r="22" fill="#231c20" />
          <path d="M14 76 C16 62 28 58 40 58 C52 58 64 62 66 76 Z" fill="#35687a" />
          <rect x="28" y="67" width="24" height="6" rx="2" fill="#f2c14e" />
          <ellipse cx="40" cy="41" rx="14.5" ry="16" fill="#865336" />
          {/* Cool wraparound shades */}
          <rect x="24" y="34" width="32" height="9" rx="4" fill="#141820" />
          <line x1="27" y1="37" x2="34" y2="37" stroke="#5cc4d6" strokeWidth="1.8" strokeLinecap="round" />
          {/* Mustache */}
          <path d="M32 49 Q40 46 48 49" stroke="#231c20" strokeWidth="3.2" fill="none" strokeLinecap="round" />
          <path d="M35 53 Q40 55 45 53" stroke="#e4b092" strokeWidth="2" fill="none" strokeLinecap="round" />
        </g>
      );
    case "eddie-hazel-nut":
      return (
        <g>
          <circle cx="40" cy="38" r="28" fill="#f2c14e" fillOpacity="0.22" />
          <circle cx="40" cy="32" r="22" fill="#271d1e" />
          <path d="M14 76 C16 62 28 58 40 58 C52 58 64 62 66 76 Z" fill="#a85a32" />
          <path d="M32 60 L40 70 L48 60 Z" fill="#f2c14e" />
          <ellipse cx="40" cy="41" rx="14.5" ry="16" fill="#8d583a" />
          <circle cx="34" cy="39" r="2.2" fill="#1e1616" />
          <circle cx="46" cy="39" r="2.2" fill="#1e1616" />
          <path d="M34 49 Q40 53 46 49" stroke="#e3a989" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <ellipse cx="40" cy="54.5" rx="3" ry="2" fill="#271d1e" />
        </g>
      );
    case "muscle-parker":
      return (
        <g>
          <path d="M14 76 C16 62 28 58 40 58 C52 58 64 62 66 76 Z" fill="#2d6a4f" />
          <ellipse cx="38" cy="41" rx="14.5" ry="16" fill="#7d4b31" />
          {/* Sleek hat */}
          <path d="M22 28 C24 16 30 12 38 12 C46 12 52 16 54 28 Z" fill="#29332d" />
          <ellipse cx="38" cy="28" rx="19" ry="3.5" fill="#1e2621" />
          {/* Sharp dark shades */}
          <rect x="25" y="34" width="11" height="7" rx="2" fill="#141418" />
          <rect x="40" y="34" width="11" height="7" rx="2" fill="#141418" />
          <line x1="36" y1="37" x2="40" y2="37" stroke="#141418" strokeWidth="2" />
          <path d="M33 49 Q38 52 43 49" stroke="#d59a7a" strokeWidth="2" fill="none" strokeLinecap="round" />
          {/* Gleaming brass saxophone */}
          <path d="M58 38 L58 64 Q58 72 65 69 L69 57" fill="none" stroke="#e3b341" strokeWidth="4.5" strokeLinecap="round" />
          <ellipse cx="69" cy="56" rx="5.5" ry="3.5" transform="rotate(-20 69 56)" fill="#f7d060" stroke="#9e6d18" strokeWidth="1.5" />
        </g>
      );
    case "flex-wesley":
      return (
        <g>
          <path d="M14 76 C16 62 28 58 40 58 C52 58 64 62 66 76 Z" fill="#b04538" />
          <ellipse cx="38" cy="42" rx="14.5" ry="15.5" fill="#845034" />
          {/* Wide-brim fedora */}
          <path d="M23 27 L27 12 Q38 9 49 12 L53 27 Z" fill="#5c3b2e" />
          <rect x="24" y="22" width="28" height="3.5" fill="#c9963a" />
          <ellipse cx="38" cy="27" rx="23" ry="4" fill="#4a2e23" />
          <circle cx="32" cy="39" r="2.1" fill="#1e1615" />
          <circle cx="44" cy="39" r="2.1" fill="#1e1615" />
          <path d="M31 47 Q38 44 45 47" stroke="#281c1a" strokeWidth="2.8" fill="none" strokeLinecap="round" />
          <path d="M33 50 Q38 54 43 50" stroke="#ffffff" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          {/* Brass trombone bell & slide */}
          <line x1="60" y1="36" x2="60" y2="74" stroke="#e3b341" strokeWidth="3.2" strokeLinecap="round" />
          <line x1="65" y1="40" x2="65" y2="74" stroke="#f7d060" strokeWidth="2.4" strokeLinecap="round" />
          <polygon points="56,42 68,36 68,48" fill="#f7d060" stroke="#9e6d18" strokeWidth="1.2" />
        </g>
      );
  }
}

export type BandMemberEmblemProps = {
  memberId: BandMemberBadgeId;
  name: string;
  artStyle: EmblemArtStyle;
  unlocked: boolean;
  accentHex: string;
  bgHex: string;
  size?: number;
};

export default function BandMemberEmblem({
  memberId,
  name,
  artStyle,
  unlocked,
  accentHex,
  bgHex,
  size = 76,
}: BandMemberEmblemProps) {
  if (!unlocked) {
    return (
      <div
        className="band-emblem-slot is-locked"
        style={{ width: size, height: size }}
        aria-label={`${name} badge locked`}
        data-testid={`emblem-${memberId}`}
        data-art-style={artStyle}
        data-unlocked="false"
      >
        <svg viewBox="0 0 80 80" width={size} height={size} role="img" aria-hidden="true">
          <circle cx="40" cy="40" r="37" fill="#efe9dd" stroke="#d5cbb9" strokeWidth="3" strokeDasharray="5 4" />
          <circle cx="40" cy="31" r="11" fill="#c9c0b0" />
          <path d="M21 63 C23 50 31 45 40 45 C49 45 57 50 59 63 Z" fill="#c9c0b0" />
          <rect x="31" y="39" width="18" height="14" rx="3" fill="#5e5559" />
          <path d="M35 39 V34 A5 5 0 0 1 45 34 V39" fill="none" stroke="#5e5559" strokeWidth="3" />
        </svg>
      </div>
    );
  }

  const pixelRects = PIXEL_PORTRAITS[memberId];

  return (
    <div
      className={`band-emblem-slot is-unlocked style-${artStyle}`}
      style={{
        width: size,
        height: size,
        borderColor: accentHex,
        backgroundColor: bgHex,
      }}
      data-testid={`emblem-${memberId}`}
      data-art-style={artStyle}
      data-unlocked="true"
    >
      {artStyle === "pixel" ? (
        <svg
          viewBox="0 0 16 16"
          width={size - 8}
          height={size - 8}
          shapeRendering="crispEdges"
          role="img"
          aria-label={`${name} 16-bit pixel art portrait`}
        >
          <defs>
            <linearGradient id={`px16-bg-${memberId}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.45" />
              <stop offset="100%" stopColor={accentHex} stopOpacity="0.16" />
            </linearGradient>
          </defs>
          <rect x="0" y="0" width="16" height="16" fill={bgHex} />
          <rect x="0" y="0" width="16" height="16" fill={`url(#px16-bg-${memberId})`} />
          {pixelRects.map(([x, y, w, h, fill], idx) => (
            <rect key={idx} x={x} y={y} width={w} height={h} fill={fill} />
          ))}
          {/* 16-bit SNES-style specular highlight pixels */}
          <rect x="0" y="0" width="16" height="1" fill="#ffffff" fillOpacity="0.24" />
          <rect x="0" y="15" width="16" height="1" fill="#302633" fillOpacity="0.14" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 80 80"
          width={size - 6}
          height={size - 6}
          role="img"
          aria-label={`${name} vector headshot emblem`}
        >
          <circle cx="40" cy="40" r="38" fill={bgHex} stroke={accentHex} strokeWidth="3" />
          <VectorHeadshot memberId={memberId} />
        </svg>
      )}
    </div>
  );
}
