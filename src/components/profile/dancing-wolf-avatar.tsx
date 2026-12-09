"use client";

import {
  getDancingWolfPreset,
  type DancingWolfPresetId,
  type UserProfileAvatar,
} from "../../lib/profile-avatar";

type DancingWolfSvgProps = {
  presetId: DancingWolfPresetId;
  size?: number;
  className?: string;
};

/**
 * Single-color dancing wolf silhouette inspired by the playful marching/dancing
 * posture of classic Grateful Dead dancing bears — rendered as a clean,
 * unmistakable single-color wolf silhouette (pointed ears, snout, fluffy tail,
 * joyous dancing stride).
 */
export function DancingWolfSvg({ presetId, size = 34, className }: DancingWolfSvgProps) {
  const preset = getDancingWolfPreset(presetId);
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      role="img"
      aria-label={preset.name}
    >
      <circle cx="32" cy="32" r="30" fill={preset.bg} stroke={preset.ring} strokeWidth="2" />
      <g fill={preset.color}>
        {/* Pointed wolf ears */}
        <path d="M25.5 18.5L23.5 9.2L30.2 14.8Z" />
        <path d="M33.2 14.8L38.8 8.8L38.2 18.2Z" />
        {/* Wolf head with upturned joyful snout */}
        <path d="M23.6 20.4C23.6 15.6 27.6 13.4 33.2 13.8C37.4 14.1 40.2 16.4 42.4 17.3L47.8 18.2C49.2 18.5 49.4 20.4 48.1 21.3L43.2 23.4C41.2 25.4 38.2 26.8 34.4 26.9C28.4 27 23.6 24.4 23.6 20.4Z" />
        {/* Dancing torso leaning joyfully forward */}
        <path d="M25.4 26.2C28.6 25.1 35.8 25.1 38.8 27.2C41.8 29.4 41.6 37.8 39.2 42.8C36.8 47.4 28.4 47.8 25.2 43.2C22.4 39.2 22.8 27.4 25.4 26.2Z" />
        {/* Raised front paw (classic dancing salute) */}
        <path d="M37.4 28.4C41.4 26.8 45.6 24.4 49.2 25.4C51.2 26 51.6 28.4 49.8 29.6C46.4 31.6 42.4 33 38.6 33.8Z" />
        {/* Swinging back paw */}
        <path d="M25.8 29.2C21.6 30.8 17.6 29.2 14.8 26.6C13.4 25.2 14.4 23 16.4 23.4C19.8 24.2 23 25.6 26.4 26.2Z" />
        {/* Fluffy upturned wolf tail */}
        <path d="M25.6 39.6C19.6 40.4 14.2 37.4 11.4 32.8C10.2 30.8 12.6 29.2 14.4 30.4C17.2 32.2 18.8 31.2 20.6 33.4C22.4 35.6 24 36.2 26.2 36.4Z" />
        {/* Back planted dancing leg */}
        <path d="M27.4 42.8C26.2 47.8 23.8 52 21.8 54.4C20.6 55.8 22.2 57.6 24.2 57.2L27.8 55.8C30 52.6 31.6 48.2 32.4 44.2Z" />
        {/* High-stepping forward dancing leg */}
        <path d="M35.2 43.2C38.6 46.8 42.2 48.8 46.4 48.8C48.4 48.8 49 51.6 47.2 52.8C42.6 54.8 37.2 52.4 33 47.2Z" />
      </g>
      {/* Subtle single-color negative-space eye & collar notch for wolf expression */}
      <circle cx="38.2" cy="18.6" r="1.4" fill={preset.bg} />
      <path d="M26.2 26.8C30 28.4 34.4 28.4 38.2 26.8" stroke={preset.bg} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

type ProfileAvatarCircleProps = {
  avatar: UserProfileAvatar;
  size?: number;
  alt?: string;
  className?: string;
};

export function ProfileAvatarCircle({
  avatar,
  size = 34,
  alt = "User profile avatar",
  className = "",
}: ProfileAvatarCircleProps) {
  if (avatar.kind === "custom") {
    return (
      <span
        className={`cw-avatar-circle custom ${className}`.trim()}
        style={{ width: size, height: size }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={avatar.imageDataUrl}
          alt={alt}
          width={size}
          height={size}
          className="cw-avatar-img"
        />
      </span>
    );
  }

  return (
    <span
      className={`cw-avatar-circle preset ${className}`.trim()}
      style={{ width: size, height: size }}
    >
      <DancingWolfSvg presetId={avatar.presetId} size={size} />
    </span>
  );
}
