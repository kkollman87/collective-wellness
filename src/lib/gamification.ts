export type BandId = "grateful-tread" | "parliament-funkercise";
export type EmblemArtStyle = "pixel" | "vector";

export type BandMemberBadgeId =
  | "jerry-garcia-bed"
  | "bob-wear"
  | "phil-mesh"
  | "bill-beats-man"
  | "mickey-heart-rate"
  | "brent-mind-land"
  | "george-hydration"
  | "bootsy-cardio"
  | "bernie-workout"
  | "eddie-hazel-nut"
  | "muscle-parker"
  | "flex-wesley";

export type BandTrophyId = "grateful-tread-statue" | "parliament-funkercise-statue";
export type BandVenueId = "rep-rocks-amphitheatre" | "houston-summit-mothership-gymnection";

export type BandVenueDef = {
  id: BandVenueId;
  actNumber: 1 | 2;
  name: string;
  alternatePunName: string;
  locationTag: string;
  styleLabel: string;
  marqueeText: string;
  description: string;
  accentHex: string;
};

export type XpLevelSpec = {
  level: 1 | 2 | 3 | 4 | 5;
  title: string;
  minXp: number;
  tagline: string;
  accentHex: string;
};

/**
 * CW-1120 — 5 XP Level Thresholds from Novice to Mothership Maestro.
 */
export const XP_LEVELS: readonly XpLevelSpec[] = [
  { level: 1, title: "Novice", minXp: 0, tagline: "Stepping onto the trail & finding your beat", accentHex: "#536a50" },
  { level: 2, title: "Groove Seeker", minXp: 250, tagline: "Building steady movement, sleep & hydration cadence", accentHex: "#3e7874" },
  { level: 3, title: "Rhythm Keeper", minXp: 750, tagline: "Locking in weekly splits & mindful daily streaks", accentHex: "#c9963a" },
  { level: 4, title: "Cosmic Jammer", minXp: 1500, tagline: "Harmonizing recovery, fasting, and band mastery", accentHex: "#b85c38" },
  { level: 5, title: "Mothership Maestro", minXp: 3000, tagline: "Peak groove across every wellness pillar & band roster", accentHex: "#7b3fa0" },
] as const;

export type BandMemberBadgeDef = {
  id: BandMemberBadgeId;
  bandId: BandId;
  name: string;
  instrumentRole: string;
  wellnessPillar: string;
  unlockCriteria: string;
  xpReward: number;
  accentHex: string;
  bgHex: string;
  likenessSummary: string;
};

export type BandRosterDef = {
  id: BandId;
  actNumber: 1 | 2;
  actTitle: string;
  actSubtitle: string;
  name: string;
  subtitle: string;
  venue: BandVenueDef;
  trophyId: BandTrophyId;
  trophyName: string;
  trophyFinish: "gold" | "chrome";
  trophyBonusXp: number;
  trophySubtitle: string;
  stageEquipmentSummary: string;
  accentHex: string;
  members: readonly BandMemberBadgeDef[];
};

export const GRATEFUL_TREAD_MEMBERS: readonly BandMemberBadgeDef[] = [
  {
    id: "jerry-garcia-bed",
    bandId: "grateful-tread",
    name: "Jerry Garcia-bed",
    instrumentRole: "Lead Sleep & Recovery Guitarist",
    wellnessPillar: "Sleep & Recovery",
    unlockCriteria: "Log restorative sleep nights & protect your bedtime routine",
    xpReward: 150,
    accentHex: "#a9473d",
    bgHex: "#f9ece9",
    likenessSummary: "Silver shaggy hair, full silver beard, round wire-frame glasses & tie-dye collar",
  },
  {
    id: "bob-wear",
    bandId: "grateful-tread",
    name: "Bob Wear",
    instrumentRole: "Wearable Sync Rhythm Guitarist",
    wellnessPillar: "Wearables & Splits",
    unlockCriteria: "Connect a wearable partner or complete a weekly workout split",
    xpReward: 150,
    accentHex: "#446e91",
    bgHex: "#edf3f8",
    likenessSummary: "Wavy chestnut hair, classic mustache-beard silhouette & terracotta rhythm strap",
  },
  {
    id: "phil-mesh",
    bandId: "grateful-tread",
    name: "Phil Mesh",
    instrumentRole: "Endurance & Mobility Bassist",
    wellnessPillar: "Cardio & Mobility",
    unlockCriteria: "Complete endurance movement or mobility flow sessions",
    xpReward: 150,
    accentHex: "#536a50",
    bgHex: "#eef4ec",
    likenessSummary: "Parted sandy-silver hair, tall wire-frame glasses & bass-line pulse emblem",
  },
  {
    id: "bill-beats-man",
    bandId: "grateful-tread",
    name: "Bill Beats-man",
    instrumentRole: "Habit Cadence Drummer",
    wellnessPillar: "Habits & Streaks",
    unlockCriteria: "Build a steady daily habit streak across the week",
    xpReward: 150,
    accentHex: "#b8792e",
    bgHex: "#faf3e6",
    likenessSummary: "Retro cap, tinted aviator shades, warm mustache & rhythmic drumstick crest",
  },
  {
    id: "mickey-heart-rate",
    bandId: "grateful-tread",
    name: "Mickey Heart-rate",
    instrumentRole: "Live Telemetry Percussionist",
    wellnessPillar: "Heart Rate Zones",
    unlockCriteria: "Stream live workout heart-rate zones or Zone 2–4 telemetry",
    xpReward: 150,
    accentHex: "#9e3b5c",
    bgHex: "#faedf2",
    likenessSummary: "Swept dark-silver hair, intense percussion brow & glowing HR pulse backdrop",
  },
  {
    id: "brent-mind-land",
    bandId: "grateful-tread",
    name: "Brent Mind-land",
    instrumentRole: "Mindfulness & Journal Keyboardist",
    wellnessPillar: "Mindfulness & Breath",
    unlockCriteria: "Complete guided breathwork, meditation, or a Mindfulness Journal reflection",
    xpReward: 150,
    accentHex: "#3e7874",
    bgHex: "#eaf5f4",
    likenessSummary: "Flowing golden-brown hair, full warm beard & serene keyboard keys motif",
  },
];

export const PARLIAMENT_FUNKERCISE_MEMBERS: readonly BandMemberBadgeDef[] = [
  {
    id: "george-hydration",
    bandId: "parliament-funkercise",
    name: "George Hydration",
    instrumentRole: "Captain of Hydration & Electrolytes",
    wellnessPillar: "Hydration",
    unlockCriteria: "Hit your daily water target and keep electrolytes dialed in",
    xpReward: 150,
    accentHex: "#7b3fa0",
    bgHex: "#f5eef9",
    likenessSummary: "Iconic multicolor rainbow dreadlocks, oversized cosmic shades & vibrant collar",
  },
  {
    id: "bootsy-cardio",
    bandId: "parliament-funkercise",
    name: "Bootsy Cardio",
    instrumentRole: "Star-Powered Cardio Bassist",
    wellnessPillar: "Cardio & Steps",
    unlockCriteria: "Log active cardio sessions or daily step goals with funk energy",
    xpReward: 150,
    accentHex: "#c9963a",
    bgHex: "#fcf6e8",
    likenessSummary: "Signature glittering star-shaped sunglasses, tall top hat & starry goatee smile",
  },
  {
    id: "bernie-workout",
    bandId: "parliament-funkercise",
    name: "Bernie Workout",
    instrumentRole: "Progressive Overload Synth Wizard",
    wellnessPillar: "Strength Training",
    unlockCriteria: "Complete strength sets and progressive overload workouts",
    xpReward: 150,
    accentHex: "#35687a",
    bgHex: "#eaf3f6",
    likenessSummary: "Sculpted afro, cool wraparound shades, sharp mustache & synth-bar accent",
  },
  {
    id: "eddie-hazel-nut",
    bandId: "parliament-funkercise",
    name: "Eddie Hazel-nut",
    instrumentRole: "Whole-Food Nutrition Lead Guitarist",
    wellnessPillar: "Nutrition & Fasting",
    unlockCriteria: "Stay aligned with your fasting window and whole-food macro targets",
    xpReward: 150,
    accentHex: "#a85a32",
    bgHex: "#faefe8",
    likenessSummary: "Classic sculpted afro, soul-patch goatee & warm golden-amber acoustic halo",
  },
  {
    id: "muscle-parker",
    bandId: "parliament-funkercise",
    name: "Muscle Parker",
    instrumentRole: "Body Comp & Power Saxophonist",
    wellnessPillar: "Body Composition",
    unlockCriteria: "Track body composition check-ins and targeted strength volume",
    xpReward: 150,
    accentHex: "#2d6a4f",
    bgHex: "#ebf5ef",
    likenessSummary: "Sleek brimmed hat, sharp dark shades & gleaming brass saxophone bell",
  },
  {
    id: "flex-wesley",
    bandId: "parliament-funkercise",
    name: "Flex Wesley",
    instrumentRole: "Mobility, Care & Community Trombonist",
    wellnessPillar: "Mobility & Community",
    unlockCriteria: "Complete mobility recovery, Care resources, or a Community RSVP",
    xpReward: 150,
    accentHex: "#b04538",
    bgHex: "#fbeef0",
    likenessSummary: "Wide-brim fedora hat, warm mustache smile & gleaming brass trombone slide",
  },
];

export const BAND_ROSTERS: readonly BandRosterDef[] = [
  {
    id: "grateful-tread",
    actNumber: 1,
    actTitle: "Act I · The Grateful Tread Trail",
    actSubtitle: "Collect all 6 Grateful Tread legends along the twilight wellness trail to headline Rep Rocks Amphitheatre",
    name: "Grateful Tread",
    subtitle: "Six-piece endurance, recovery & mindful groove roster",
    venue: {
      id: "rep-rocks-amphitheatre",
      actNumber: 1,
      name: "Rep Rocks Amphitheatre",
      alternatePunName: "Barton Haul at Core-nell",
      locationTag: "Morrison, CO · Red Sandstone Wellness Arena",
      styleLabel: "2.5D HD 16-Bit Venue",
      marqueeText: "REP ROCKS AMPHITHEATRE",
      description:
        "Twin sculpted red-sandstone monoliths, terraced amphitheatre risers, twilight pine silhouettes, and golden spotlights welcoming the full Grateful Tread ensemble.",
      accentHex: "#e5b94c",
    },
    trophyId: "grateful-tread-statue",
    trophyName: "Golden Stealie Stride Statue",
    trophyFinish: "gold",
    trophyBonusXp: 500,
    trophySubtitle:
      "3D Burnished Gold 6-Member Full-Band Statue at Rep Rocks Amphitheatre · Collect all 6 Grateful Tread badges",
    stageEquipmentSummary: "Lead & rhythm guitars, 4-string bass, twin dual drum kits, percussion rig & Hammond keyboard stack",
    accentHex: "#a9473d",
    members: GRATEFUL_TREAD_MEMBERS,
  },
  {
    id: "parliament-funkercise",
    actNumber: 2,
    actTitle: "Act II · The Mothership Funk Odyssey",
    actSubtitle: "Collect all 6 Parliament-Funkercise legends across the cosmic groove circuit to land at The Houston Summit: Mothership Gym-nection",
    name: "Parliament-Funkercise",
    subtitle: "Six-piece hydration, strength, nutrition & funk cardio roster",
    venue: {
      id: "houston-summit-mothership-gymnection",
      actNumber: 2,
      name: "The Houston Summit: Mothership Gym-nection",
      alternatePunName: "Apollo Flex-ater",
      locationTag: "Houston, TX · Cosmic Chrome Funk Arena",
      styleLabel: "2.5D HD 16-Bit Venue",
      marqueeText: "MOTHERSHIP GYM-NECTION",
      description:
        "Neon-tiered arena seating, holographic isometric stage grid, sweeping laser beams, and the descending chrome Mothership saucer honoring the complete Parliament-Funkercise lineup.",
      accentHex: "#7ce8f5",
    },
    trophyId: "parliament-funkercise-statue",
    trophyName: "Chrome Mothership Statue",
    trophyFinish: "chrome",
    trophyBonusXp: 500,
    trophySubtitle:
      "3D Polished Chrome 6-Member Full-Band Statue at The Houston Summit: Mothership Gym-nection · Collect all 6 Parliament-Funkercise badges",
    stageEquipmentSummary: "Ringmaster chrome mic, Star Bass, dual analog synth stack, lead funk guitar, alto saxophone & brass trombone",
    accentHex: "#7b3fa0",
    members: PARLIAMENT_FUNKERCISE_MEMBERS,
  },
] as const;

export const VENUE_BY_ID: ReadonlyMap<BandVenueId, BandVenueDef> = new Map(
  BAND_ROSTERS.map((r) => [r.venue.id, r.venue]),
);

export const ALL_BAND_BADGES: readonly BandMemberBadgeDef[] = [
  ...GRATEFUL_TREAD_MEMBERS,
  ...PARLIAMENT_FUNKERCISE_MEMBERS,
];

export const BADGE_BY_ID: ReadonlyMap<BandMemberBadgeId, BandMemberBadgeDef> = new Map(
  ALL_BAND_BADGES.map((b) => [b.id, b]),
);

export const BAND_BY_ID: ReadonlyMap<BandId, BandRosterDef> = new Map(
  BAND_ROSTERS.map((r) => [r.id, r]),
);

export const TROPHY_BY_ID: ReadonlyMap<BandTrophyId, BandRosterDef> = new Map(
  BAND_ROSTERS.map((r) => [r.trophyId, r]),
);

export function isValidBadgeId(value: unknown): value is BandMemberBadgeId {
  return typeof value === "string" && BADGE_BY_ID.has(value as BandMemberBadgeId);
}

export function isValidTrophyId(value: unknown): value is BandTrophyId {
  return typeof value === "string" && TROPHY_BY_ID.has(value as BandTrophyId);
}

export function isValidArtStyle(value: unknown): value is EmblemArtStyle {
  return value === "pixel" || value === "vector";
}

export type XpLevelProgress = {
  level: 1 | 2 | 3 | 4 | 5;
  title: string;
  tagline: string;
  accentHex: string;
  totalXp: number;
  currentLevelMinXp: number;
  nextLevelXp: number | null;
  nextLevelTitle: string | null;
  xpToNext: number;
  progressPct: number;
  isMaxLevel: boolean;
};

export function computeXpLevelProgress(rawTotalXp: number): XpLevelProgress {
  const totalXp = Math.max(0, Math.round(Number.isFinite(rawTotalXp) ? rawTotalXp : 0));
  let active = XP_LEVELS[0];
  let next: XpLevelSpec | null = XP_LEVELS[1];

  for (let i = XP_LEVELS.length - 1; i >= 0; i--) {
    if (totalXp >= XP_LEVELS[i].minXp) {
      active = XP_LEVELS[i];
      next = XP_LEVELS[i + 1] ?? null;
      break;
    }
  }

  if (!next) {
    return {
      level: active.level,
      title: active.title,
      tagline: active.tagline,
      accentHex: active.accentHex,
      totalXp,
      currentLevelMinXp: active.minXp,
      nextLevelXp: null,
      nextLevelTitle: null,
      xpToNext: 0,
      progressPct: 100,
      isMaxLevel: true,
    };
  }

  const span = Math.max(1, next.minXp - active.minXp);
  const progressPct = Math.min(100, Math.max(0, Math.round(((totalXp - active.minXp) / span) * 100)));

  return {
    level: active.level,
    title: active.title,
    tagline: active.tagline,
    accentHex: active.accentHex,
    totalXp,
    currentLevelMinXp: active.minXp,
    nextLevelXp: next.minXp,
    nextLevelTitle: next.title,
    xpToNext: Math.max(0, next.minXp - totalXp),
    progressPct,
    isMaxLevel: false,
  };
}

export type GamificationProgressState = {
  totalXp: number;
  bonusXp: number;
  unlockedBadgeIds: BandMemberBadgeId[];
  unlockedTrophyIds: BandTrophyId[];
  preferredArtStyle: EmblemArtStyle;
  levelProgress: XpLevelProgress;
  updatedAt: string | null;
};

export function normalizeGamificationState(raw?: {
  bonusXp?: number;
  totalXp?: number;
  unlockedBadgeIds?: unknown;
  unlockedTrophyIds?: unknown;
  preferredArtStyle?: unknown;
  updatedAt?: string | null;
}): GamificationProgressState {
  const badgeSet = new Set<BandMemberBadgeId>();
  if (Array.isArray(raw?.unlockedBadgeIds)) {
    for (const item of raw.unlockedBadgeIds) {
      if (isValidBadgeId(item)) badgeSet.add(item);
    }
  }

  // Automatically derive completed band trophies whenever all 6 members of a band are unlocked
  const trophySet = new Set<BandTrophyId>();
  if (Array.isArray(raw?.unlockedTrophyIds)) {
    for (const t of raw.unlockedTrophyIds) {
      if (isValidTrophyId(t)) trophySet.add(t);
    }
  }
  for (const roster of BAND_ROSTERS) {
    if (roster.members.every((m) => badgeSet.has(m.id))) {
      trophySet.add(roster.trophyId);
    }
  }

  const badgeXp = Array.from(badgeSet).reduce((sum, id) => sum + (BADGE_BY_ID.get(id)?.xpReward ?? 0), 0);
  const trophyXp = Array.from(trophySet).reduce((sum, id) => sum + (TROPHY_BY_ID.get(id)?.trophyBonusXp ?? 0), 0);
  const explicitBonus = Math.max(0, Math.round(Number(raw?.bonusXp ?? 0) || 0));
  const computedXp = badgeXp + trophyXp + explicitBonus;
  const totalXp = Math.max(computedXp, Math.max(0, Math.round(Number(raw?.totalXp ?? 0) || 0)));

  return {
    totalXp,
    bonusXp: Math.max(explicitBonus, totalXp - badgeXp - trophyXp),
    unlockedBadgeIds: Array.from(badgeSet),
    unlockedTrophyIds: Array.from(trophySet),
    preferredArtStyle: isValidArtStyle(raw?.preferredArtStyle) ? raw.preferredArtStyle : "pixel",
    levelProgress: computeXpLevelProgress(totalXp),
    updatedAt: typeof raw?.updatedAt === "string" ? raw.updatedAt : null,
  };
}

export type GamificationUnlockResult = {
  progress: GamificationProgressState;
  newlyUnlockedBadges: BandMemberBadgeId[];
  newlyUnlockedTrophies: BandTrophyId[];
  xpEarned: number;
  previousLevel: number;
  currentLevel: number;
  leveledUp: boolean;
};

export function applyBadgeUnlock(
  current: GamificationProgressState,
  badgeId: BandMemberBadgeId,
): GamificationUnlockResult {
  const prevLevel = current.levelProgress.level;
  if (current.unlockedBadgeIds.includes(badgeId)) {
    return {
      progress: current,
      newlyUnlockedBadges: [],
      newlyUnlockedTrophies: [],
      xpEarned: 0,
      previousLevel: prevLevel,
      currentLevel: prevLevel,
      leveledUp: false,
    };
  }

  const nextBadges = [...current.unlockedBadgeIds, badgeId];
  const nextTrophies = [...current.unlockedTrophyIds];
  const newlyUnlockedTrophies: BandTrophyId[] = [];
  let xpEarned = BADGE_BY_ID.get(badgeId)?.xpReward ?? 150;

  for (const roster of BAND_ROSTERS) {
    if (!nextTrophies.includes(roster.trophyId) && roster.members.every((m) => nextBadges.includes(m.id))) {
      nextTrophies.push(roster.trophyId);
      newlyUnlockedTrophies.push(roster.trophyId);
      xpEarned += roster.trophyBonusXp;
    }
  }

  const nextState = normalizeGamificationState({
    bonusXp: current.bonusXp,
    totalXp: current.totalXp + xpEarned,
    unlockedBadgeIds: nextBadges,
    unlockedTrophyIds: nextTrophies,
    preferredArtStyle: current.preferredArtStyle,
    updatedAt: new Date().toISOString(),
  });

  return {
    progress: nextState,
    newlyUnlockedBadges: [badgeId],
    newlyUnlockedTrophies,
    xpEarned,
    previousLevel: prevLevel,
    currentLevel: nextState.levelProgress.level,
    leveledUp: nextState.levelProgress.level > prevLevel,
  };
}

export function applyBonusXp(
  current: GamificationProgressState,
  xpDelta: number,
): GamificationUnlockResult {
  const safeDelta = Math.min(2000, Math.max(0, Math.round(Number.isFinite(xpDelta) ? xpDelta : 0)));
  const prevLevel = current.levelProgress.level;
  const nextState = normalizeGamificationState({
    bonusXp: current.bonusXp + safeDelta,
    totalXp: current.totalXp + safeDelta,
    unlockedBadgeIds: current.unlockedBadgeIds,
    unlockedTrophyIds: current.unlockedTrophyIds,
    preferredArtStyle: current.preferredArtStyle,
    updatedAt: new Date().toISOString(),
  });

  return {
    progress: nextState,
    newlyUnlockedBadges: [],
    newlyUnlockedTrophies: [],
    xpEarned: safeDelta,
    previousLevel: prevLevel,
    currentLevel: nextState.levelProgress.level,
    leveledUp: nextState.levelProgress.level > prevLevel,
  };
}

export type GamificationActSummary = {
  actNumber: 1 | 2;
  bandId: BandId;
  actTitle: string;
  venue: BandVenueDef;
  collectedCount: number;
  totalCount: number;
  progressPct: number;
  venueReached: boolean;
  isActiveAct: boolean;
};

export function computeGamificationActs(state: GamificationProgressState): GamificationActSummary[] {
  const act1Roster = BAND_ROSTERS[0];
  const act2Roster = BAND_ROSTERS[1];
  const act1Collected = act1Roster.members.filter((m) => state.unlockedBadgeIds.includes(m.id)).length;
  const act2Collected = act2Roster.members.filter((m) => state.unlockedBadgeIds.includes(m.id)).length;
  const act1Complete = act1Collected === act1Roster.members.length;
  const act2Complete = act2Collected === act2Roster.members.length;

  return [
    {
      actNumber: 1,
      bandId: act1Roster.id,
      actTitle: act1Roster.actTitle,
      venue: act1Roster.venue,
      collectedCount: act1Collected,
      totalCount: act1Roster.members.length,
      progressPct: Math.round((act1Collected / act1Roster.members.length) * 100),
      venueReached: act1Complete,
      isActiveAct: !act1Complete,
    },
    {
      actNumber: 2,
      bandId: act2Roster.id,
      actTitle: act2Roster.actTitle,
      venue: act2Roster.venue,
      collectedCount: act2Collected,
      totalCount: act2Roster.members.length,
      progressPct: Math.round((act2Collected / act2Roster.members.length) * 100),
      venueReached: act2Complete,
      isActiveAct: act1Complete && !act2Complete,
    },
  ];
}

export const GAMIFICATION_STORAGE_KEY = "collective-wellness:gamification:v1";

export function gamificationStorageKey(scope?: string | null): string {
  const clean = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return clean ? `${GAMIFICATION_STORAGE_KEY}:${clean}` : GAMIFICATION_STORAGE_KEY;
}

export function loadLocalGamificationState(storage: Storage, scope?: string | null): GamificationProgressState {
  try {
    const raw = storage.getItem(gamificationStorageKey(scope));
    if (!raw) return normalizeGamificationState();
    return normalizeGamificationState(JSON.parse(raw) as Record<string, unknown>);
  } catch {
    return normalizeGamificationState();
  }
}

export function saveLocalGamificationState(
  state: GamificationProgressState,
  storage: Storage,
  scope?: string | null,
): GamificationProgressState {
  const normalized = normalizeGamificationState(state);
  try {
    storage.setItem(gamificationStorageKey(scope), JSON.stringify(normalized));
  } catch {
    /* ignore storage quota errors */
  }
  return normalized;
}
