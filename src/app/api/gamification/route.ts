import { cookies } from "next/headers";
import {
  createSchemaHealer,
  handleApiError,
  NO_STORE_HEADERS,
  parseJsonObject,
} from "../../../lib/api-error";
import { sql } from "../../../lib/db";
import {
  applyBadgeUnlock,
  applyBonusXp,
  BAND_ROSTERS,
  computeGamificationActs,
  isValidArtStyle,
  isValidBadgeId,
  normalizeGamificationState,
  XP_LEVELS,
  type GamificationProgressState,
} from "../../../lib/gamification";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";

type GamificationDbRow = {
  total_xp: number;
  bonus_xp: number;
  unlocked_badge_ids: unknown;
  unlocked_trophy_ids: unknown;
  preferred_art_style: string | null;
  updated_at: string | null;
};

const withGamificationSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS user_gamification_progress (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    total_xp INTEGER NOT NULL DEFAULT 0,
    bonus_xp INTEGER NOT NULL DEFAULT 0,
    unlocked_badge_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    unlocked_trophy_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    preferred_art_style TEXT NOT NULL DEFAULT 'pixel',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`ALTER TABLE user_gamification_progress ADD COLUMN IF NOT EXISTS bonus_xp INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE user_gamification_progress ADD COLUMN IF NOT EXISTS preferred_art_style TEXT NOT NULL DEFAULT 'pixel'`;
  await sql`CREATE TABLE IF NOT EXISTS user_gamification_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    badge_id TEXT,
    xp_delta INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
});

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

async function loadProgress(userId: string): Promise<GamificationProgressState> {
  const rows = (await withGamificationSchemaHeal(
    () => sql`SELECT total_xp, bonus_xp, unlocked_badge_ids, unlocked_trophy_ids, preferred_art_style, updated_at::text AS updated_at
      FROM user_gamification_progress
      WHERE user_id = ${userId}
      LIMIT 1`,
  )) as GamificationDbRow[];

  const row = rows[0];
  if (!row) return normalizeGamificationState();

  return normalizeGamificationState({
    totalXp: row.total_xp,
    bonusXp: row.bonus_xp,
    unlockedBadgeIds: row.unlocked_badge_ids,
    unlockedTrophyIds: row.unlocked_trophy_ids,
    preferredArtStyle: row.preferred_art_style,
    updatedAt: row.updated_at,
  });
}

async function persistProgress(userId: string, state: GamificationProgressState): Promise<void> {
  const badgesJson = JSON.stringify(state.unlockedBadgeIds);
  const trophiesJson = JSON.stringify(state.unlockedTrophyIds);
  await withGamificationSchemaHeal(
    () => sql`INSERT INTO user_gamification_progress (
        user_id, total_xp, bonus_xp, unlocked_badge_ids, unlocked_trophy_ids, preferred_art_style, updated_at
      )
      VALUES (
        ${userId},
        ${state.totalXp},
        ${state.bonusXp},
        ${badgesJson}::jsonb,
        ${trophiesJson}::jsonb,
        ${state.preferredArtStyle},
        NOW()
      )
      ON CONFLICT (user_id) DO UPDATE SET
        total_xp = EXCLUDED.total_xp,
        bonus_xp = EXCLUDED.bonus_xp,
        unlocked_badge_ids = EXCLUDED.unlocked_badge_ids,
        unlocked_trophy_ids = EXCLUDED.unlocked_trophy_ids,
        preferred_art_style = EXCLUDED.preferred_art_style,
        updated_at = NOW()`,
  );
}

async function logEvent(userId: string, eventType: string, badgeId: string | null, xpDelta: number): Promise<void> {
  await withGamificationSchemaHeal(
    () => sql`INSERT INTO user_gamification_events (user_id, event_type, badge_id, xp_delta, created_at)
      VALUES (${userId}, ${eventType}, ${badgeId}, ${xpDelta}, NOW())`,
  );
}

export async function GET() {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to load your gamification badges and XP level." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const progress = await loadProgress(userId);
    const acts = computeGamificationActs(progress);
    return Response.json(
      {
        progress,
        rosters: BAND_ROSTERS,
        acts,
        levels: XP_LEVELS,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "gamification/GET", "Unable to load gamification progress right now.");
  }
}

async function handleMutation(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to unlock badges and save XP progress." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
    const action = typeof body.action === "string" ? body.action.trim() : "unlock_badge";

    const current = await loadProgress(userId);

    if (action === "set_art_style") {
      if (!isValidArtStyle(body.artStyle)) {
        return Response.json(
          { error: "artStyle must be 'pixel' or 'vector'." },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }
      const next = normalizeGamificationState({
        ...current,
        preferredArtStyle: body.artStyle,
        updatedAt: new Date().toISOString(),
      });
      await persistProgress(userId, next);
      return Response.json({ ok: true, progress: next }, { headers: NO_STORE_HEADERS });
    }

    if (action === "award_xp") {
      const xpDelta = Number(body.xpDelta);
      if (!Number.isFinite(xpDelta) || xpDelta <= 0 || xpDelta > 2000) {
        return Response.json(
          { error: "xpDelta must be a positive number up to 2000." },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }
      const result = applyBonusXp(current, xpDelta);
      await persistProgress(userId, result.progress);
      await logEvent(userId, "award_xp", null, result.xpEarned);
      return Response.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
    }

    if (action === "unlock_badge") {
      if (!isValidBadgeId(body.badgeId)) {
        return Response.json(
          { error: "Valid band member badgeId is required." },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }
      const result = applyBadgeUnlock(current, body.badgeId);
      if (result.newlyUnlockedBadges.length > 0) {
        await persistProgress(userId, result.progress);
        await logEvent(userId, "badge_unlocked", body.badgeId, result.xpEarned);
        for (const trophyId of result.newlyUnlockedTrophies) {
          await logEvent(userId, "trophy_unlocked", trophyId, 500);
        }
      }
      return Response.json(
        {
          ok: true,
          deduplicated: result.newlyUnlockedBadges.length === 0,
          ...result,
        },
        { status: result.newlyUnlockedBadges.length > 0 ? 201 : 200, headers: NO_STORE_HEADERS },
      );
    }

    return Response.json(
      { error: `Unsupported gamification action: ${action}` },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "gamification/POST", "Unable to update gamification progress right now.");
  }
}

export async function POST(request: Request) {
  return handleMutation(request);
}

export async function PATCH(request: Request) {
  return handleMutation(request);
}
