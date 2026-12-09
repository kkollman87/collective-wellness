import { cookies } from "next/headers";
import {
  createSchemaHealer,
  handleApiError,
  NO_STORE_HEADERS,
  parseJsonObject,
} from "../../../lib/api-error";
import { sql } from "../../../lib/db";
import {
  DEFAULT_WOLF_PRESET_ID,
  isValidWolfPresetId,
  normalizeUserProfile,
  validateUserProfileUpdate,
  type UserProfileAvatar,
  type UserProfileData,
} from "../../../lib/profile-avatar";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";

const MAX_PROFILE_BODY_BYTES = 340_000;

type UserProfileRow = {
  display_name: string | null;
  bio: string | null;
  avatar_kind: string | null;
  avatar_preset_id: string | null;
  avatar_image_data: string | null;
  updated_at: string | null;
};

const withProfileSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS user_profiles (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    display_name TEXT,
    bio TEXT NOT NULL DEFAULT '',
    avatar_kind TEXT NOT NULL DEFAULT 'preset',
    avatar_preset_id TEXT,
    avatar_image_data TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS display_name TEXT`;
  await sql`ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS avatar_kind TEXT NOT NULL DEFAULT 'preset'`;
  await sql`ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS avatar_preset_id TEXT`;
  await sql`ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS avatar_image_data TEXT`;
  await sql`ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`;
});

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

function rowToProfile(row?: UserProfileRow, fallbackName = ""): UserProfileData {
  if (!row) {
    return normalizeUserProfile(undefined, fallbackName);
  }
  const avatar: UserProfileAvatar =
    row.avatar_kind === "custom" && row.avatar_image_data
      ? { kind: "custom", imageDataUrl: row.avatar_image_data }
      : {
          kind: "preset",
          presetId: isValidWolfPresetId(row.avatar_preset_id)
            ? row.avatar_preset_id
            : DEFAULT_WOLF_PRESET_ID,
        };

  return normalizeUserProfile(
    {
      displayName: row.display_name || fallbackName,
      bio: row.bio ?? "",
      avatar,
      updatedAt: row.updated_at ?? null,
    },
    fallbackName,
  );
}

async function selectProfileRow(userId: string): Promise<UserProfileRow | undefined> {
  const rows = await withProfileSchemaHeal(
    () => sql`SELECT
        display_name,
        bio,
        avatar_kind,
        avatar_preset_id,
        avatar_image_data,
        updated_at::text AS updated_at
      FROM user_profiles
      WHERE user_id = ${userId}
      LIMIT 1`,
  );
  return rows[0] as UserProfileRow | undefined;
}

export async function GET() {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to load your profile." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const row = await selectProfileRow(userId);
    let fallbackName = "";
    if (!row?.display_name) {
      try {
        const userRows = await sql`SELECT display_name FROM users WHERE id = ${userId} LIMIT 1`;
        fallbackName = String((userRows[0] as { display_name?: string | null } | undefined)?.display_name ?? "");
      } catch {
        /* ignore optional user display_name fallback */
      }
    }

    return Response.json(
      { profile: rowToProfile(row, fallbackName) },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "profile/GET", "Unable to load your profile right now.");
  }
}

async function saveProfile(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to save your profile." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = await parseJsonObject(request, "Invalid profile payload.", MAX_PROFILE_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const validated = validateUserProfileUpdate(parsed.body);
    if (!validated.ok) {
      return Response.json({ error: validated.error }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const existing = rowToProfile(await selectProfileRow(userId));
    const nextDisplayName = validated.data.displayName ?? existing.displayName;
    const nextBio = validated.data.bio ?? existing.bio;
    const nextAvatar = validated.data.avatar ?? existing.avatar;

    const avatarKind = nextAvatar.kind;
    const avatarPresetId = nextAvatar.kind === "preset" ? nextAvatar.presetId : null;
    const avatarImageData = nextAvatar.kind === "custom" ? nextAvatar.imageDataUrl : null;

    const savedRows = await withProfileSchemaHeal(
      () => sql`INSERT INTO user_profiles (
          user_id,
          display_name,
          bio,
          avatar_kind,
          avatar_preset_id,
          avatar_image_data,
          updated_at
        )
        VALUES (
          ${userId},
          ${nextDisplayName || null},
          ${nextBio},
          ${avatarKind},
          ${avatarPresetId},
          ${avatarImageData},
          NOW()
        )
        ON CONFLICT (user_id) DO UPDATE SET
          display_name = EXCLUDED.display_name,
          bio = EXCLUDED.bio,
          avatar_kind = EXCLUDED.avatar_kind,
          avatar_preset_id = EXCLUDED.avatar_preset_id,
          avatar_image_data = EXCLUDED.avatar_image_data,
          updated_at = NOW()
        RETURNING display_name,
          bio,
          avatar_kind,
          avatar_preset_id,
          avatar_image_data,
          updated_at::text AS updated_at`,
    );

    const savedRow = savedRows[0] as UserProfileRow | undefined;
    const profile = savedRow
      ? rowToProfile(savedRow, nextDisplayName)
      : normalizeUserProfile({
          displayName: nextDisplayName,
          bio: nextBio,
          avatar: nextAvatar,
          updatedAt: new Date().toISOString(),
        });

    return Response.json({ ok: true, profile }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleApiError(error, "profile/save", "Unable to save your profile right now.");
  }
}

export async function PUT(request: Request) {
  return saveProfile(request);
}

export async function PATCH(request: Request) {
  return saveProfile(request);
}

export async function POST(request: Request) {
  return saveProfile(request);
}
