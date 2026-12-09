export type DancingWolfPresetId =
  | "wolf-forest"
  | "wolf-terracotta"
  | "wolf-teal"
  | "wolf-plum"
  | "wolf-honey"
  | "wolf-indigo"
  | "wolf-crimson"
  | "wolf-violet";

export type DancingWolfPreset = {
  readonly id: DancingWolfPresetId;
  readonly name: string;
  readonly color: string;
  readonly collarColor: string;
  readonly bg: string;
  readonly ring: string;
};

export const DANCING_WOLF_PRESETS: readonly DancingWolfPreset[] = [
  { id: "wolf-forest", name: "Emerald Wolf", color: "#2f9e52", collarColor: "#f2c12e", bg: "#eef7ee", ring: "#b6dbb9" },
  { id: "wolf-terracotta", name: "Tangerine Wolf", color: "#ef6c26", collarColor: "#2e6bd1", bg: "#fef1e6", ring: "#f2c6a8" },
  { id: "wolf-teal", name: "Turquoise Wolf", color: "#1d9ca3", collarColor: "#e64a8c", bg: "#e7f6f7", ring: "#addcdf" },
  { id: "wolf-plum", name: "Magenta Wolf", color: "#d63b84", collarColor: "#25b3ba", bg: "#fbeaf2", ring: "#ebb7cf" },
  { id: "wolf-honey", name: "Sunshine Wolf", color: "#f2be1a", collarColor: "#2f64c2", bg: "#fef8e0", ring: "#f0da8d" },
  { id: "wolf-indigo", name: "Cobalt Wolf", color: "#2e64cc", collarColor: "#f28524", bg: "#eaf0fc", ring: "#b5c9f2" },
  { id: "wolf-crimson", name: "Scarlet Wolf", color: "#dc3236", collarColor: "#f4c425", bg: "#fdeaea", ring: "#f0b6b8" },
  { id: "wolf-violet", name: "Amethyst Wolf", color: "#8442c4", collarColor: "#33b060", bg: "#f4ecfc", ring: "#d4b9ec" },
] as const;

export const DEFAULT_WOLF_PRESET_ID: DancingWolfPresetId = "wolf-forest";

const PRESET_MAP = new Map<string, DancingWolfPreset>(
  DANCING_WOLF_PRESETS.map((preset) => [preset.id, preset]),
);

const DATA_URL_IMAGE_PATTERN = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
export const MAX_CUSTOM_AVATAR_CHARS = 260_000;

export const USER_PROFILE_STORAGE_KEY = "collective-wellness:user-profile:v1";
export const USER_PROFILE_UPDATED_EVENT = "collective-wellness:user-profile-updated";

export type UserProfileAvatar =
  | { kind: "preset"; presetId: DancingWolfPresetId }
  | { kind: "custom"; imageDataUrl: string };

export type UserProfileData = {
  displayName: string;
  bio: string;
  avatar: UserProfileAvatar;
  updatedAt: string | null;
};

export function getDancingWolfPreset(id: unknown): DancingWolfPreset {
  if (typeof id === "string") {
    const found = PRESET_MAP.get(id.trim());
    if (found) return found;
  }
  return DANCING_WOLF_PRESETS[0];
}

export function isValidWolfPresetId(id: unknown): id is DancingWolfPresetId {
  return typeof id === "string" && PRESET_MAP.has(id.trim());
}

export function createDefaultUserProfile(displayName = ""): UserProfileData {
  return {
    displayName,
    bio: "",
    avatar: { kind: "preset", presetId: DEFAULT_WOLF_PRESET_ID },
    updatedAt: null,
  };
}

export function validateProfileAvatar(
  raw: unknown,
): { ok: true; avatar: UserProfileAvatar } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "Invalid avatar payload." };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.kind === "preset") {
    if (!isValidWolfPresetId(obj.presetId)) {
      return { ok: false, error: "Unsupported dancing wolf preset." };
    }
    return { ok: true, avatar: { kind: "preset", presetId: obj.presetId } };
  }
  if (obj.kind === "custom") {
    if (typeof obj.imageDataUrl !== "string") {
      return { ok: false, error: "Custom avatar imageDataUrl must be a string." };
    }
    const trimmed = obj.imageDataUrl.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_CUSTOM_AVATAR_CHARS) {
      return { ok: false, error: "Custom avatar image exceeds size limit." };
    }
    if (!DATA_URL_IMAGE_PATTERN.test(trimmed)) {
      return { ok: false, error: "Custom avatar must be a valid PNG, JPEG, or WebP data URL." };
    }
    return { ok: true, avatar: { kind: "custom", imageDataUrl: trimmed } };
  }
  return { ok: false, error: "Avatar kind must be 'preset' or 'custom'." };
}

export function validateUserProfileUpdate(
  raw: unknown,
): { ok: true; data: { displayName?: string; bio?: string; avatar?: UserProfileAvatar } } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "Invalid profile update payload." };
  }
  const obj = raw as Record<string, unknown>;
  const out: { displayName?: string; bio?: string; avatar?: UserProfileAvatar } = {};

  if (obj.displayName !== undefined) {
    if (typeof obj.displayName !== "string") {
      return { ok: false, error: "displayName must be a string." };
    }
    const clean = obj.displayName.trim().slice(0, 80);
    if (clean.length === 0) {
      return { ok: false, error: "displayName cannot be empty." };
    }
    out.displayName = clean;
  }

  if (obj.bio !== undefined) {
    if (typeof obj.bio !== "string") {
      return { ok: false, error: "bio must be a string." };
    }
    out.bio = obj.bio.trim().slice(0, 240);
  }

  if (obj.avatar !== undefined) {
    const validatedAvatar = validateProfileAvatar(obj.avatar);
    if (!validatedAvatar.ok) return validatedAvatar;
    out.avatar = validatedAvatar.avatar;
  }

  if (out.displayName === undefined && out.bio === undefined && out.avatar === undefined) {
    return { ok: false, error: "No profile fields provided." };
  }

  return { ok: true, data: out };
}

export function normalizeUserProfile(raw: unknown, fallbackName = ""): UserProfileData {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return createDefaultUserProfile(fallbackName);
  }
  const obj = raw as Record<string, unknown>;
  const displayName =
    typeof obj.displayName === "string" && obj.displayName.trim()
      ? obj.displayName.trim().slice(0, 80)
      : fallbackName;
  const bio = typeof obj.bio === "string" ? obj.bio.trim().slice(0, 240) : "";
  const validatedAvatar = validateProfileAvatar(obj.avatar);
  const avatar: UserProfileAvatar = validatedAvatar.ok
    ? validatedAvatar.avatar
    : { kind: "preset", presetId: DEFAULT_WOLF_PRESET_ID };
  const updatedAt = typeof obj.updatedAt === "string" ? obj.updatedAt : null;

  return { displayName, bio, avatar, updatedAt };
}

/**
 * Pure geometry helpers for the interactive circular photo cropper.
 * Guarantees the photo always covers the entire circular aperture (cover-fit * zoom)
 * and clamps pan offsets so empty edges never appear inside the circle.
 */
export function computeCropLayout(input: {
  imageWidth: number;
  imageHeight: number;
  viewportSize: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
}): {
  drawWidth: number;
  drawHeight: number;
  clampedX: number;
  clampedY: number;
  maxOffsetX: number;
  maxOffsetY: number;
  left: number;
  top: number;
} {
  const safeW = Math.max(1, Number.isFinite(input.imageWidth) ? input.imageWidth : 1);
  const safeH = Math.max(1, Number.isFinite(input.imageHeight) ? input.imageHeight : 1);
  const vp = Math.max(1, Number.isFinite(input.viewportSize) ? input.viewportSize : 240);
  const zoom = Math.min(3.5, Math.max(1, Number.isFinite(input.zoom) ? input.zoom : 1));

  // Cover scale ensures the shorter dimension fills the circular aperture at zoom = 1.
  const baseScale = Math.max(vp / safeW, vp / safeH);
  const drawWidth = safeW * baseScale * zoom;
  const drawHeight = safeH * baseScale * zoom;

  const maxOffsetX = Math.max(0, (drawWidth - vp) / 2);
  const maxOffsetY = Math.max(0, (drawHeight - vp) / 2);
  const clampedX = Math.min(maxOffsetX, Math.max(-maxOffsetX, Number.isFinite(input.offsetX) ? input.offsetX : 0));
  const clampedY = Math.min(maxOffsetY, Math.max(-maxOffsetY, Number.isFinite(input.offsetY) ? input.offsetY : 0));

  const left = (vp - drawWidth) / 2 + clampedX;
  const top = (vp - drawHeight) / 2 + clampedY;

  return {
    drawWidth,
    drawHeight,
    clampedX,
    clampedY,
    maxOffsetX,
    maxOffsetY,
    left,
    top,
  };
}

export function userProfileStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${USER_PROFILE_STORAGE_KEY}:${trimmed}` : USER_PROFILE_STORAGE_KEY;
}

type ProfileStorage = Pick<Storage, "getItem" | "setItem">;

export function loadLocalUserProfile(
  storage: ProfileStorage,
  scope?: string | null,
  fallbackName = "",
): UserProfileData {
  try {
    const raw = storage.getItem(userProfileStorageKey(scope));
    if (!raw) return createDefaultUserProfile(fallbackName);
    return normalizeUserProfile(JSON.parse(raw), fallbackName);
  } catch {
    return createDefaultUserProfile(fallbackName);
  }
}

export function saveLocalUserProfile(
  profile: UserProfileData,
  storage: ProfileStorage,
  scope?: string | null,
): UserProfileData {
  const normalized = normalizeUserProfile(profile);
  try {
    storage.setItem(userProfileStorageKey(scope), JSON.stringify(normalized));
  } catch {
    /* ignore storage quota failures */
  }
  return normalized;
}

export function dispatchUserProfileUpdated(profile: UserProfileData): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<UserProfileData>(USER_PROFILE_UPDATED_EVENT, { detail: profile }));
}
