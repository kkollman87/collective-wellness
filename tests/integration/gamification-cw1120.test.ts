import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  GRATEFUL_TREAD_MEMBERS,
  PARLIAMENT_FUNKERCISE_MEMBERS,
  XP_LEVELS,
  type BandMemberBadgeId,
  type GamificationProgressState,
} from "../../src/lib/gamification";

type ProgressRow = {
  user_id: string;
  total_xp: number;
  bonus_xp: number;
  unlocked_badge_ids: string[];
  unlocked_trophy_ids: string[];
  preferred_art_style: string;
  updated_at: string;
};

type EventRow = {
  user_id: string;
  event_type: string;
  badge_id: string | null;
  xp_delta: number;
};

const neon = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000001120" as string | null,
  progressRows: new Map<string, ProgressRow>(),
  eventRows: [] as EventRow[],
  simulateMissingTableOnce: false,
  schemaCreated: false,
  simulateDbBusy: false,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "cw_session" && neon.sessionUserId ? { value: "valid-cw1120-session" } : undefined,
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && neon.sessionUserId ? { sub: neon.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/db")>();
  return {
    ...actual,
    sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?").replace(/\s+/g, " ").trim();

      if (neon.simulateDbBusy) {
        const err = new Error("too many clients already") as Error & { code?: string };
        err.code = "53300";
        throw err;
      }

      if (q.startsWith("CREATE TABLE") || q.startsWith("ALTER TABLE")) {
        neon.schemaCreated = true;
        return [];
      }

      if (neon.simulateMissingTableOnce && !neon.schemaCreated) {
        const err = new Error('relation "user_gamification_progress" does not exist') as Error & { code?: string };
        err.code = "42P01";
        throw err;
      }

      if (q.startsWith("SELECT total_xp")) {
        const row = neon.progressRows.get(String(values[0]));
        return row ? [row] : [];
      }

      if (q.startsWith("INSERT INTO user_gamification_progress")) {
        const [userId, totalXp, bonusXp, badgesJson, trophiesJson, artStyle] = values as [
          string,
          number,
          number,
          string,
          string,
          string,
        ];
        neon.progressRows.set(userId, {
          user_id: userId,
          total_xp: totalXp,
          bonus_xp: bonusXp,
          unlocked_badge_ids: JSON.parse(badgesJson) as string[],
          unlocked_trophy_ids: JSON.parse(trophiesJson) as string[],
          preferred_art_style: artStyle,
          updated_at: "2026-12-23T02:20:00.000Z",
        });
        return [];
      }

      if (q.startsWith("INSERT INTO user_gamification_events")) {
        const [userId, eventType, badgeId, xpDelta] = values as [string, string, string | null, number];
        neon.eventRows.push({
          user_id: userId,
          event_type: eventType,
          badge_id: badgeId,
          xp_delta: xpDelta,
        });
        return [];
      }

      return [];
    },
  };
});

import {
  GET as getGamification,
  PATCH as patchGamification,
  POST as postGamification,
} from "../../src/app/api/gamification/route";

function jsonPost(body: Record<string, unknown>, method: "POST" | "PATCH" = "POST") {
  return new Request("http://localhost/api/gamification", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("CW-1120 Gamification Integration — Neon Postgres XP Thresholds, Band Rosters & 3D Statue Trophies", () => {
  beforeEach(() => {
    neon.sessionUserId = "00000000-0000-4000-8000-000000001120";
    neon.progressRows.clear();
    neon.eventRows.length = 0;
    neon.simulateMissingTableOnce = false;
    neon.schemaCreated = false;
    neon.simulateDbBusy = false;
  });

  it("advances cleanly across all 5 XP level thresholds (Novice -> Mothership Maestro) and persists every step in Neon PostgreSQL", async () => {
    // Baseline: 0 XP -> Level 1 Novice, Act I active & Act II pending
    const initialRes = await getGamification();
    expect(initialRes.status).toBe(200);
    expect(initialRes.headers.get("Cache-Control")).toBe("no-store");
    const initial = (await initialRes.json()) as {
      progress: GamificationProgressState;
      levels: typeof XP_LEVELS;
      rosters: Array<{
        id: string;
        actNumber: number;
        stageEquipmentSummary: string;
        venue: { id: string; name: string; alternatePunName: string; styleLabel: string };
      }>;
      acts: Array<{ actNumber: number; isActiveAct: boolean; venueReached: boolean; collectedCount: number }>;
    };
    expect(initial.rosters).toHaveLength(2);
    expect(initial.rosters[0]).toMatchObject({
      id: "grateful-tread",
      actNumber: 1,
      venue: {
        id: "rep-rocks-amphitheatre",
        name: "Rep Rocks Amphitheatre",
        alternatePunName: "Barton Haul at Core-nell",
        styleLabel: "2.5D HD 16-Bit Venue",
      },
    });
    expect(initial.rosters[0].stageEquipmentSummary).toMatch(/guitars.*bass.*dual drum kits.*percussion.*keyboard/i);
    expect(initial.rosters[1]).toMatchObject({
      id: "parliament-funkercise",
      actNumber: 2,
      venue: {
        id: "houston-summit-mothership-gymnection",
        name: "The Houston Summit: Mothership Gym-nection",
        alternatePunName: "Apollo Flex-ater",
        styleLabel: "2.5D HD 16-Bit Venue",
      },
    });
    expect(initial.rosters[1].stageEquipmentSummary).toMatch(/Star Bass.*synth.*guitar.*saxophone.*trombone/i);
    expect(initial.acts[0]).toMatchObject({ actNumber: 1, isActiveAct: true, venueReached: false, collectedCount: 0 });
    expect(initial.acts[1]).toMatchObject({ actNumber: 2, isActiveAct: false, venueReached: false, collectedCount: 0 });
    expect(initial.levels.map((l) => [l.level, l.title, l.minXp])).toEqual([
      [1, "Novice", 0],
      [2, "Groove Seeker", 250],
      [3, "Rhythm Keeper", 750],
      [4, "Cosmic Jammer", 1500],
      [5, "Mothership Maestro", 3000],
    ]);
    expect(initial.progress.levelProgress).toMatchObject({
      level: 1,
      title: "Novice",
      totalXp: 0,
      xpToNext: 250,
      progressPct: 0,
      isMaxLevel: false,
    });

    // Step 1: 249 XP -> still Level 1 Novice (1 XP shy of Groove Seeker)
    const almostL2Res = await postGamification(jsonPost({ action: "award_xp", xpDelta: 249 }));
    expect(almostL2Res.status).toBe(200);
    const almostL2 = (await almostL2Res.json()) as { leveledUp: boolean; progress: GamificationProgressState };
    expect(almostL2.leveledUp).toBe(false);
    expect(almostL2.progress.levelProgress).toMatchObject({
      level: 1,
      title: "Novice",
      totalXp: 249,
      xpToNext: 1,
    });

    // Step 2: +1 XP -> 250 XP -> Level 2 Groove Seeker
    const l2Res = await postGamification(jsonPost({ action: "award_xp", xpDelta: 1 }));
    expect(l2Res.status).toBe(200);
    const l2 = (await l2Res.json()) as {
      leveledUp: boolean;
      previousLevel: number;
      currentLevel: number;
      progress: GamificationProgressState;
    };
    expect(l2).toMatchObject({ leveledUp: true, previousLevel: 1, currentLevel: 2 });
    expect(l2.progress.levelProgress).toMatchObject({
      level: 2,
      title: "Groove Seeker",
      totalXp: 250,
      nextLevelXp: 750,
      xpToNext: 500,
    });

    // Step 3: +500 XP -> 750 XP -> Level 3 Rhythm Keeper
    const l3Res = await postGamification(jsonPost({ action: "award_xp", xpDelta: 500 }));
    const l3 = (await l3Res.json()) as {
      leveledUp: boolean;
      previousLevel: number;
      currentLevel: number;
      progress: GamificationProgressState;
    };
    expect(l3).toMatchObject({ leveledUp: true, previousLevel: 2, currentLevel: 3 });
    expect(l3.progress.levelProgress).toMatchObject({
      level: 3,
      title: "Rhythm Keeper",
      totalXp: 750,
      nextLevelXp: 1500,
      xpToNext: 750,
    });

    // Step 4: +750 XP -> 1500 XP -> Level 4 Cosmic Jammer
    const l4Res = await postGamification(jsonPost({ action: "award_xp", xpDelta: 750 }));
    const l4 = (await l4Res.json()) as {
      leveledUp: boolean;
      previousLevel: number;
      currentLevel: number;
      progress: GamificationProgressState;
    };
    expect(l4).toMatchObject({ leveledUp: true, previousLevel: 3, currentLevel: 4 });
    expect(l4.progress.levelProgress).toMatchObject({
      level: 4,
      title: "Cosmic Jammer",
      totalXp: 1500,
      nextLevelXp: 3000,
      xpToNext: 1500,
    });

    // Step 5: +1500 XP -> 3000 XP -> Level 5 Mothership Maestro (Max Rank)
    const l5Res = await postGamification(jsonPost({ action: "award_xp", xpDelta: 1500 }));
    const l5 = (await l5Res.json()) as {
      leveledUp: boolean;
      previousLevel: number;
      currentLevel: number;
      progress: GamificationProgressState;
    };
    expect(l5).toMatchObject({ leveledUp: true, previousLevel: 4, currentLevel: 5 });
    expect(l5.progress.levelProgress).toMatchObject({
      level: 5,
      title: "Mothership Maestro",
      totalXp: 3000,
      xpToNext: 0,
      progressPct: 100,
      isMaxLevel: true,
    });

    // Verify exact Neon row + audit events + GET hydration
    const stored = neon.progressRows.get("00000000-0000-4000-8000-000000001120");
    expect(stored?.total_xp).toBe(3000);
    expect(stored?.bonus_xp).toBe(3000);
    expect(neon.eventRows.filter((e) => e.event_type === "award_xp")).toHaveLength(5);

    const hydratedRes = await getGamification();
    const hydrated = (await hydratedRes.json()) as { progress: GamificationProgressState };
    expect(hydrated.progress.levelProgress.title).toBe("Mothership Maestro");
    expect(hydrated.progress.totalXp).toBe(3000);
  });

  it("unlocks 3D metallic statue trophies strictly upon completing each 6-member band roster, deduplicates repeat claims, and isolates users in Neon", async () => {
    const userA = "00000000-0000-4000-8000-000000001120";
    const userB = "00000000-0000-4000-8000-000000002240";

    // Unlock first 5 Grateful Tread members -> no statue trophy yet (750 XP, Level 3 Rhythm Keeper)
    const gratefulIds: BandMemberBadgeId[] = GRATEFUL_TREAD_MEMBERS.map((m) => m.id);
    for (const id of gratefulIds.slice(0, 5)) {
      const res = await postGamification(jsonPost({ action: "unlock_badge", badgeId: id }));
      expect(res.status).toBe(201);
      const data = (await res.json()) as { newlyUnlockedTrophies: string[]; xpEarned: number };
      expect(data.xpEarned).toBe(150);
      expect(data.newlyUnlockedTrophies).toEqual([]);
    }
    expect(neon.progressRows.get(userA)?.unlocked_trophy_ids).toEqual([]);
    expect(neon.progressRows.get(userA)?.total_xp).toBe(750);

    // Unlock 6th Grateful Tread member (Brent Mind-land) -> triggers Golden Stealie Stride Statue (+500 XP bonus)
    const gtCompleteRes = await postGamification(jsonPost({ action: "unlock_badge", badgeId: gratefulIds[5] }));
    expect(gtCompleteRes.status).toBe(201);
    const gtComplete = (await gtCompleteRes.json()) as {
      newlyUnlockedBadges: string[];
      newlyUnlockedTrophies: string[];
      xpEarned: number;
      progress: GamificationProgressState;
    };
    expect(gtComplete.newlyUnlockedBadges).toEqual(["brent-mind-land"]);
    expect(gtComplete.newlyUnlockedTrophies).toEqual(["grateful-tread-statue"]);
    expect(gtComplete.xpEarned).toBe(650);
    expect(gtComplete.progress.totalXp).toBe(1400);
    expect(gtComplete.progress.unlockedTrophyIds).toEqual(["grateful-tread-statue"]);

    // Verify sequential act handoff in Neon: Act I venueReached=true -> Act II becomes active!
    const midGet = (await (await getGamification()).json()) as {
      acts: Array<{ actNumber: number; isActiveAct: boolean; venueReached: boolean; collectedCount: number }>;
    };
    expect(midGet.acts[0]).toMatchObject({ actNumber: 1, venueReached: true, isActiveAct: false, collectedCount: 6 });
    expect(midGet.acts[1]).toMatchObject({ actNumber: 2, venueReached: false, isActiveAct: true, collectedCount: 0 });

    // Repeat unlock is idempotent (0 extra XP, no duplicate trophy event)
    const repeatRes = await postGamification(jsonPost({ action: "unlock_badge", badgeId: "brent-mind-land" }));
    expect(repeatRes.status).toBe(200);
    const repeatData = (await repeatRes.json()) as {
      deduplicated: boolean;
      xpEarned: number;
      newlyUnlockedTrophies: string[];
    };
    expect(repeatData).toMatchObject({ deduplicated: true, xpEarned: 0, newlyUnlockedTrophies: [] });

    // Unlock all 6 Parliament-Funkercise members -> 6th unlocks Chrome Mothership Statue (2,800 XP, Level 4 Cosmic Jammer)
    const pfIds: BandMemberBadgeId[] = PARLIAMENT_FUNKERCISE_MEMBERS.map((m) => m.id);
    for (let i = 0; i < pfIds.length; i++) {
      const res = await postGamification(jsonPost({ action: "unlock_badge", badgeId: pfIds[i] }));
      expect(res.status).toBe(201);
      const data = (await res.json()) as {
        newlyUnlockedTrophies: string[];
        xpEarned: number;
        progress: GamificationProgressState;
      };
      if (i < 5) {
        expect(data.newlyUnlockedTrophies).toEqual([]);
      } else {
        expect(data.newlyUnlockedTrophies).toEqual(["parliament-funkercise-statue"]);
        expect(data.xpEarned).toBe(650);
        expect(data.progress.totalXp).toBe(2800);
        expect(data.progress.levelProgress).toMatchObject({ level: 4, title: "Cosmic Jammer" });
        expect(data.progress.unlockedTrophyIds).toEqual([
          "grateful-tread-statue",
          "parliament-funkercise-statue",
        ]);
      }
    }

    // Verify Neon trophy audit events logged for both statues
    const trophyEvents = neon.eventRows.filter((e) => e.event_type === "trophy_unlocked");
    expect(trophyEvents.map((e) => e.badge_id)).toEqual([
      "grateful-tread-statue",
      "parliament-funkercise-statue",
    ]);

    // Verify GET /api/gamification returns Act I (Rep Rocks Amphitheatre) & Act II (Mothership Gym-nection) completion
    const completedGetRes = await getGamification();
    expect(completedGetRes.status).toBe(200);
    const completedPayload = (await completedGetRes.json()) as {
      acts: Array<{ actNumber: number; venueReached: boolean; venue: { id: string; name: string } }>;
    };
    expect(completedPayload.acts).toHaveLength(2);
    expect(completedPayload.acts[0]).toMatchObject({
      actNumber: 1,
      venueReached: true,
      venue: { id: "rep-rocks-amphitheatre", name: "Rep Rocks Amphitheatre" },
    });
    expect(completedPayload.acts[1]).toMatchObject({
      actNumber: 2,
      venueReached: true,
      venue: {
        id: "houston-summit-mothership-gymnection",
        name: "The Houston Summit: Mothership Gym-nection",
      },
    });

    // Switch to User B -> strict per-user isolation in Neon PostgreSQL
    neon.sessionUserId = userB;
    const userBRes = await getGamification();
    expect(userBRes.status).toBe(200);
    const userBData = (await userBRes.json()) as { progress: GamificationProgressState };
    expect(userBData.progress.totalXp).toBe(0);
    expect(userBData.progress.unlockedBadgeIds).toEqual([]);
    expect(userBData.progress.unlockedTrophyIds).toEqual([]);
    expect(userBData.progress.levelProgress.title).toBe("Novice");
  });

  it("auto-heals missing Neon tables (42P01), persists pixel/vector art preference via PATCH, and enforces 400/401/503 contracts", async () => {
    // 1. Auto-heal schema drift when tables do not yet exist
    neon.simulateMissingTableOnce = true;
    const healedGet = await getGamification();
    expect(healedGet.status).toBe(200);
    expect(neon.schemaCreated).toBe(true);

    // 2. Toggle preferred artwork style via PATCH /api/gamification
    const toVector = await patchGamification(jsonPost({ action: "set_art_style", artStyle: "vector" }, "PATCH"));
    expect(toVector.status).toBe(200);
    expect(((await toVector.json()) as { progress: GamificationProgressState }).progress.preferredArtStyle).toBe("vector");

    const toPixel = await patchGamification(jsonPost({ action: "set_art_style", artStyle: "pixel" }, "PATCH"));
    expect(toPixel.status).toBe(200);
    expect(((await toPixel.json()) as { progress: GamificationProgressState }).progress.preferredArtStyle).toBe("pixel");

    // 3. Strict 400 input validation
    expect((await patchGamification(jsonPost({ action: "set_art_style", artStyle: "voxel" }, "PATCH"))).status).toBe(400);
    expect((await postGamification(jsonPost({ action: "award_xp", xpDelta: 0 }))).status).toBe(400);
    expect((await postGamification(jsonPost({ action: "award_xp", xpDelta: 5000 }))).status).toBe(400);
    expect((await postGamification(jsonPost({ action: "unlock_badge", badgeId: "invalid-id" }))).status).toBe(400);
    expect((await postGamification(jsonPost({ action: "unknown_op" }))).status).toBe(400);

    // 4. 503 on database saturation (never unhandled 500)
    neon.simulateDbBusy = true;
    expect((await getGamification()).status).toBe(503);
    neon.simulateDbBusy = false;

    // 5. 401 when unauthenticated
    neon.sessionUserId = null;
    expect((await getGamification()).status).toBe(401);
    expect((await postGamification(jsonPost({ action: "unlock_badge", badgeId: "jerry-garcia-bed" }))).status).toBe(401);
    expect((await patchGamification(jsonPost({ action: "set_art_style", artStyle: "vector" }, "PATCH"))).status).toBe(401);
  });
});
