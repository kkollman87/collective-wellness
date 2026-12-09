import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  computeCropLayout,
  DANCING_WOLF_PRESETS,
  MAX_CUSTOM_AVATAR_CHARS,
  validateProfileAvatar,
  type UserProfileData,
} from "../../src/lib/profile-avatar";

type StoredProfileRow = {
  user_id: string;
  display_name: string | null;
  bio: string;
  avatar_kind: string;
  avatar_preset_id: string | null;
  avatar_image_data: string | null;
  updated_at: string;
};

const dbState = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000055" as string | null,
  profiles: new Map<string, StoredProfileRow>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (dbState.sessionUserId ? { value: "valid-token" } : undefined),
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && dbState.sessionUserId ? { sub: dbState.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.join("?").replace(/\s+/g, " ").trim();

    if (query.startsWith("SELECT display_name, bio")) {
      const userId = String(values[0]);
      const row = dbState.profiles.get(userId);
      return row ? [row] : [];
    }

    if (query.startsWith("SELECT display_name FROM users")) {
      return [{ display_name: "Casey River" }];
    }

    if (query.startsWith("INSERT INTO user_profiles")) {
      const [userId, displayName, bio, avatarKind, avatarPresetId, avatarImageData] = values as [
        string,
        string | null,
        string,
        string,
        string | null,
        string | null,
      ];
      const saved: StoredProfileRow = {
        user_id: userId,
        display_name: displayName,
        bio,
        avatar_kind: avatarKind,
        avatar_preset_id: avatarPresetId,
        avatar_image_data: avatarImageData,
        updated_at: new Date().toISOString(),
      };
      dbState.profiles.set(userId, saved);
      return [saved];
    }

    return [];
  },
}));

import { GET, PUT } from "../../src/app/api/profile/route";

const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2c0AAAAASUVORK5CYII=";

describe("Dancing wolf presets, circular cropper math, and Neon Postgres /api/profile route", () => {
  beforeEach(() => {
    dbState.sessionUserId = "00000000-0000-4000-8000-000000000055";
    dbState.profiles.clear();
  });

  test("defines 8 single-color dancing wolf presets and validates avatars strictly", () => {
    expect(DANCING_WOLF_PRESETS).toHaveLength(8);
    expect(validateProfileAvatar({ kind: "preset", presetId: "wolf-indigo" })).toMatchObject({ ok: true });
    expect(validateProfileAvatar({ kind: "preset", presetId: "not-a-wolf" })).toMatchObject({ ok: false });
    expect(validateProfileAvatar({ kind: "custom", imageDataUrl: TINY_PNG_DATA_URL })).toMatchObject({ ok: true });
    expect(validateProfileAvatar({ kind: "custom", imageDataUrl: "data:text/html;base64,PHNjcmlwdD4=" })).toMatchObject({ ok: false });
    expect(
      validateProfileAvatar({
        kind: "custom",
        imageDataUrl: `data:image/png;base64,${"A".repeat(MAX_CUSTOM_AVATAR_CHARS + 10)}`,
      }),
    ).toMatchObject({ ok: false });
  });

  test("computes cover-fit circular crop layout and clamps pan offsets cleanly", () => {
    // Wide 800x400 image inside a 240x240 circular viewport at zoom 1.5
    const layout = computeCropLayout({
      imageWidth: 800,
      imageHeight: 400,
      viewportSize: 240,
      zoom: 1.5,
      offsetX: 9999,
      offsetY: -9999,
    });
    expect(layout.drawHeight).toBeCloseTo(360, 1);
    expect(layout.drawWidth).toBeCloseTo(720, 1);
    expect(layout.clampedX).toBeCloseTo(layout.maxOffsetX, 1);
    expect(layout.clampedY).toBeCloseTo(-layout.maxOffsetY, 1);
    expect(layout.left).toBeLessThanOrEqual(0);
    expect(layout.top).toBeLessThanOrEqual(0);
    expect(layout.left + layout.drawWidth).toBeGreaterThanOrEqual(240);
    expect(layout.top + layout.drawHeight).toBeGreaterThanOrEqual(240);
  });

  test("persists dancing wolf preset and custom cropped photo via PUT and GET /api/profile", async () => {
    // 1. Save dancing wolf preset
    const wolfRes = await PUT(
      new Request("http://localhost/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Casey River",
          bio: "Trail miles and evening flow",
          avatar: { kind: "preset", presetId: "wolf-terracotta" },
        }),
      }),
    );
    expect(wolfRes.status).toBe(200);
    const wolfJson = await wolfRes.json() as { ok: boolean; profile: UserProfileData };
    expect(wolfJson.ok).toBe(true);
    expect(wolfJson.profile.avatar).toEqual({ kind: "preset", presetId: "wolf-terracotta" });

    // 2. Read back via GET
    const getRes = await GET();
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json() as { profile: UserProfileData };
    expect(getJson.profile.displayName).toBe("Casey River");
    expect(getJson.profile.bio).toBe("Trail miles and evening flow");
    expect(getJson.profile.avatar).toEqual({ kind: "preset", presetId: "wolf-terracotta" });

    // 3. Upgrade to custom circular cropped photo
    const customRes = await PUT(
      new Request("http://localhost/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          avatar: { kind: "custom", imageDataUrl: TINY_PNG_DATA_URL },
        }),
      }),
    );
    expect(customRes.status).toBe(200);
    const customJson = await customRes.json() as { profile: UserProfileData };
    expect(customJson.profile.avatar).toEqual({ kind: "custom", imageDataUrl: TINY_PNG_DATA_URL });
  });

  test("rejects unauthenticated requests to /api/profile with 401", async () => {
    dbState.sessionUserId = null;
    expect((await GET()).status).toBe(401);
  });
});
