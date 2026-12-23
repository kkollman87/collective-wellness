import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ALL_BAND_BADGES,
  BAND_ROSTERS,
  computeXpLevelProgress,
  GRATEFUL_TREAD_MEMBERS,
  PARLIAMENT_FUNKERCISE_MEMBERS,
  XP_LEVELS,
  type BandMemberBadgeId,
  type GamificationProgressState,
} from "../../src/lib/gamification";

type MockGamificationRow = {
  user_id: string;
  total_xp: number;
  bonus_xp: number;
  unlocked_badge_ids: string[];
  unlocked_trophy_ids: string[];
  preferred_art_style: string;
  updated_at: string;
};

const db = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000001120" as string | null,
  rows: new Map<string, MockGamificationRow>(),
  events: [] as Array<{ userId: string; eventType: string; badgeId: string | null; xpDelta: number }>,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "cw_session" && db.sessionUserId ? { value: "valid-cw1120-token" } : undefined,
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && db.sessionUserId ? { sub: db.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/db")>();
  return {
    ...actual,
    sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?").replace(/\s+/g, " ").trim();
      if (q.startsWith("CREATE TABLE") || q.startsWith("ALTER TABLE")) return [];

      if (q.startsWith("SELECT total_xp")) {
        const row = db.rows.get(String(values[0]));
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
        db.rows.set(userId, {
          user_id: userId,
          total_xp: totalXp,
          bonus_xp: bonusXp,
          unlocked_badge_ids: JSON.parse(badgesJson) as string[],
          unlocked_trophy_ids: JSON.parse(trophiesJson) as string[],
          preferred_art_style: artStyle,
          updated_at: "2026-12-22T23:55:00.000Z",
        });
        return [];
      }

      if (q.startsWith("INSERT INTO user_gamification_events")) {
        const [userId, eventType, badgeId, xpDelta] = values as [string, string, string | null, number];
        db.events.push({ userId, eventType, badgeId, xpDelta });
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

describe("CW-1120 Band Rosters & 5 XP Level Thresholds", () => {
  it("defines all 6 Grateful Tread and 6 Parliament-Funkercise members plus 5 XP levels from Novice to Mothership Maestro", () => {
    expect(BAND_ROSTERS).toHaveLength(2);
    expect(ALL_BAND_BADGES).toHaveLength(12);

    expect(GRATEFUL_TREAD_MEMBERS.map((m) => m.name)).toEqual([
      "Jerry Garcia-bed",
      "Bob Wear",
      "Phil Mesh",
      "Bill Beats-man",
      "Mickey Heart-rate",
      "Brent Mind-land",
    ]);
    expect(PARLIAMENT_FUNKERCISE_MEMBERS.map((m) => m.name)).toEqual([
      "George Hydration",
      "Bootsy Cardio",
      "Bernie Workout",
      "Eddie Hazel-nut",
      "Muscle Parker",
      "Flex Wesley",
    ]);

    expect(XP_LEVELS.map((l) => l.title)).toEqual([
      "Novice",
      "Groove Seeker",
      "Rhythm Keeper",
      "Cosmic Jammer",
      "Mothership Maestro",
    ]);

    expect(computeXpLevelProgress(0)).toMatchObject({ level: 1, title: "Novice", progressPct: 0 });
    expect(computeXpLevelProgress(250)).toMatchObject({ level: 2, title: "Groove Seeker", progressPct: 0 });
    expect(computeXpLevelProgress(750)).toMatchObject({ level: 3, title: "Rhythm Keeper" });
    expect(computeXpLevelProgress(1500)).toMatchObject({ level: 4, title: "Cosmic Jammer" });
    expect(computeXpLevelProgress(3000)).toMatchObject({
      level: 5,
      title: "Mothership Maestro",
      isMaxLevel: true,
      progressPct: 100,
    });
  });
});

describe("/api/gamification Neon Postgres Persistence & 3D Metallic Trophy Unlocks", () => {
  beforeEach(() => {
    db.sessionUserId = "00000000-0000-4000-8000-000000001120";
    db.rows.clear();
    db.events.length = 0;
  });

  it("persists badge unlocks idempotently, awards 3D metallic statue trophy on 6th member, and reaches Mothership Maestro", async () => {
    // 1. Unlock all 6 Grateful Tread members via POST /api/gamification
    const gratefulIds: BandMemberBadgeId[] = GRATEFUL_TREAD_MEMBERS.map((m) => m.id);
    for (let i = 0; i < gratefulIds.length; i++) {
      const res = await postGamification(
        new Request("http://localhost/api/gamification", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "unlock_badge", badgeId: gratefulIds[i] }),
        }),
      );
      expect(res.status).toBe(201);
      const data = (await res.json()) as {
        newlyUnlockedBadges: string[];
        newlyUnlockedTrophies: string[];
        progress: GamificationProgressState;
      };
      expect(data.newlyUnlockedBadges).toEqual([gratefulIds[i]]);
      if (i < 5) {
        expect(data.newlyUnlockedTrophies).toEqual([]);
      } else {
        // 6th member unlocks the Golden Stealie Stride Statue (+500 XP bonus!)
        expect(data.newlyUnlockedTrophies).toEqual(["grateful-tread-statue"]);
        expect(data.progress.totalXp).toBe(6 * 150 + 500);
        expect(data.progress.levelProgress.level).toBe(3); // Rhythm Keeper (1400 XP)
      }
    }

    // 2. Re-unlocking Jerry Garcia-bed is idempotent (0 extra XP)
    const dupRes = await postGamification(
      new Request("http://localhost/api/gamification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unlock_badge", badgeId: "jerry-garcia-bed" }),
      }),
    );
    expect(dupRes.status).toBe(200);
    const dupJson = (await dupRes.json()) as { deduplicated: boolean; xpEarned: number };
    expect(dupJson.deduplicated).toBe(true);
    expect(dupJson.xpEarned).toBe(0);

    // 3. Unlock all 6 Parliament-Funkercise members -> Chrome Mothership Statue unlocked
    for (const member of PARLIAMENT_FUNKERCISE_MEMBERS) {
      await postGamification(
        new Request("http://localhost/api/gamification", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "unlock_badge", badgeId: member.id }),
        }),
      );
    }

    // 4. Award 200 bonus XP -> 2800 + 200 = 3000 XP -> Level 5 Mothership Maestro!
    const bonusRes = await postGamification(
      new Request("http://localhost/api/gamification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "award_xp", xpDelta: 200 }),
      }),
    );
    expect(bonusRes.status).toBe(200);
    const bonusJson = (await bonusRes.json()) as { leveledUp: boolean; progress: GamificationProgressState };
    expect(bonusJson.leveledUp).toBe(true);
    expect(bonusJson.progress.levelProgress.level).toBe(5);
    expect(bonusJson.progress.levelProgress.title).toBe("Mothership Maestro");
    expect(bonusJson.progress.unlockedTrophyIds).toEqual([
      "grateful-tread-statue",
      "parliament-funkercise-statue",
    ]);

    // 5. Switch art style to vector & hydrate via GET /api/gamification
    const styleRes = await patchGamification(
      new Request("http://localhost/api/gamification", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_art_style", artStyle: "vector" }),
      }),
    );
    expect(styleRes.status).toBe(200);

    const getRes = await getGamification();
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("Cache-Control")).toBe("no-store");
    const hydrated = (await getRes.json()) as { progress: GamificationProgressState };
    expect(hydrated.progress.preferredArtStyle).toBe("vector");
    expect(hydrated.progress.unlockedBadgeIds).toHaveLength(12);
    expect(db.events.some((e) => e.eventType === "trophy_unlocked")).toBe(true);
  });

  it("enforces 401 when unauthenticated and 400 on invalid inputs", async () => {
    const badBadge = await postGamification(
      new Request("http://localhost/api/gamification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unlock_badge", badgeId: "not-a-member" }),
      }),
    );
    expect(badBadge.status).toBe(400);

    db.sessionUserId = null;
    expect((await getGamification()).status).toBe(401);
  });
});
