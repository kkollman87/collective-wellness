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

const INK = "#1e1722";

/**
 * Individual Grateful Dead Dancing Bear-style wolf icon:
 * Classic high-stepping marching bear strut (back arm swinging up, front paw
 * forward, lively lifted marching kick, plump joyful belly, iconic contrasting
 * jagged jester collar) reimagined as an individual wolf with tall pointed wolf
 * ears, expressive grinning wolf snout, and a bushy curled wolf tail.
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
      <circle cx="32" cy="32" r="30.5" fill={preset.bg} stroke={preset.ring} strokeWidth="1.8" />

      {/* Bushy curved wolf tail sweeping behind lower hip (cleanly separated from back arm) */}
      <path
        d="M24.2 42.4C17.4 44.2 11.4 41.2 9.4 35.6C8.9 34.2 10.4 33 11.6 33.9C13.6 35.3 14.8 34.8 15.4 33.4C16.1 32 17.9 33.2 18.1 35C18.4 37.8 21 39.2 25 39Z"
        fill={preset.color}
        stroke={INK}
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
      />

      {/* Back arm swung high & joyfully behind (classic Dead Bear marching swing) */}
      <path
        d="M26.6 28.4C22.2 28.4 17.6 26.2 14.8 22.8C13.5 21.2 15.2 18.8 17.2 19.8C20.2 21.4 23.8 23.4 27.6 24.4Z"
        fill={preset.color}
        stroke={INK}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />

      {/* Far pointed wolf ear */}
      <path
        d="M34.6 13.6L39.2 5.8L40.8 15Z"
        fill={preset.color}
        stroke={INK}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />

      {/* Back planted leg pushing off the stride */}
      <path
        d="M26.4 42.8C24.4 47.8 21.8 51.8 19.2 53.8C17.9 54.8 18.9 57 21 56.8L25.4 56.1C27.2 55.7 28.2 53.8 29 51.4L31.4 44.8Z"
        fill={preset.color}
        stroke={INK}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />

      {/* High-stepping lifted front marching leg (iconic Dead Bear kick!) */}
      <path
        d="M34.8 41.4L42.8 42.6C44.8 42.9 46.2 44.2 47.2 46.2L49.4 50.4C50.6 51.4 49.4 54 47.2 54L42.4 53.4C40.8 53.2 39.8 52 39.2 50.4L37.8 47.4L31.2 46.4Z"
        fill={preset.color}
        stroke={INK}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />

      {/* Plump joyful marching belly & chest */}
      <path
        d="M25.6 26.6C29.4 25 36 25 39 27.4C42.4 30.2 42.8 38.4 39.4 43.2C36.6 47 28.2 47.2 25.2 43.2C22.4 39.4 22.8 28 25.6 26.6Z"
        fill={preset.color}
        stroke={INK}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />

      {/* Front marching arm reaching cheerfully forward */}
      <path
        d="M37.4 28.6C41.4 28 45.4 26 48.2 27.2C50 28 49.8 31 47.6 31.8C44.2 33.2 40.4 34.2 36.8 34"
        fill={preset.color}
        stroke={INK}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Iconic Grateful Dead contrasting jagged jester collar */}
      <path
        d="M24.2 25.6L26.8 31.2L30 27.4L33.2 31.8L36.4 27.4L39.6 30.8L40 25.2C35.4 26.8 29.2 26.8 24.2 25.6Z"
        fill={preset.collarColor}
        stroke={INK}
        strokeWidth="1.65"
        strokeLinejoin="round"
      />

      {/* Expressive joyful wolf head with pointed snout & cheek tufts */}
      <path
        d="M24.6 19.4C24.8 14.6 28.8 12 34.4 12.6C37.8 13 40.4 15 42.4 16.4L48.8 17.2C50.1 17.5 50.2 19.4 49 20.3L44.6 22.6C42.4 24.8 38.6 26.4 34.2 26.6C29.4 26.8 26.4 25.4 24.4 23.8L22.2 23.2L24 21.2L22.6 19.6Z"
        fill={preset.color}
        stroke={INK}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />

      {/* Near pointed wolf ear (tall & lively) */}
      <path
        d="M26 16.2L24.4 6.6L32.4 13.2Z"
        fill={preset.color}
        stroke={INK}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path d="M27.1 14.4L26.3 9.8L30.2 13.2Z" fill={preset.collarColor} opacity="0.82" />

      {/* Wolf nose tip, happy eye & big cheerful Dead-style grin */}
      <circle cx="49" cy="18.3" r="1.6" fill={INK} />
      <circle cx="37.8" cy="17" r="1.55" fill={INK} />
      <circle cx="38.3" cy="16.5" r="0.48" fill="#ffffff" />
      <path
        d="M40.6 21.6C42.8 22.4 45.2 21.8 46.8 20.4"
        stroke={INK}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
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
