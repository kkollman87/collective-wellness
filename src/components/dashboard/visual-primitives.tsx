"use client";

import type { CSSProperties } from "react";

export type PillarIconName =
  | "dashboard"
  | "fitness"
  | "sleep"
  | "mind"
  | "habits"
  | "nutrition"
  | "community"
  | "care"
  | "quiz"
  | "settings"
  | "alarm"
  | "calendar";

type ProgressRingProps = {
  percent: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  trackColor?: string;
  centerLabel?: string;
  ariaLabel: string;
  testId?: string;
};

export function ProgressRing({
  percent,
  size = 44,
  strokeWidth = 5,
  color = "var(--green)",
  trackColor = "#ebe3d5",
  centerLabel,
  ariaLabel,
  testId,
}: ProgressRingProps) {
  const clamped = Math.min(100, Math.max(0, Math.round(Number.isFinite(percent) ? percent : 0)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <div
      className="cw-progress-ring"
      style={{ width: size, height: size } as CSSProperties}
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      data-testid={testId}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={trackColor}
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="cw-progress-ring-arc"
        />
      </svg>
      <span className="cw-progress-ring-label">{centerLabel ?? `${clamped}%`}</span>
    </div>
  );
}

type HorizontalProgressBarProps = {
  percent: number;
  tone?: "green" | "teal" | "honey" | "terracotta" | "plum";
  ariaLabel: string;
  testId?: string;
  compact?: boolean;
};

export function HorizontalProgressBar({
  percent,
  tone = "green",
  ariaLabel,
  testId,
  compact = false,
}: HorizontalProgressBarProps) {
  const clamped = Math.min(100, Math.max(0, Math.round(Number.isFinite(percent) ? percent : 0)));
  return (
    <div
      className={compact ? "cw-hbar-track compact" : "cw-hbar-track"}
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      data-testid={testId}
    >
      <span className={`cw-hbar-fill tone-${tone}`} style={{ width: `${clamped}%` }} />
    </div>
  );
}

type PillarMiniIconProps = {
  name: PillarIconName;
  size?: number;
  className?: string;
};

export function PillarMiniIcon({ name, size = 18, className }: PillarMiniIconProps) {
  switch (name) {
    case "dashboard":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="3" width="8" height="8" rx="2.5" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.7" />
          <rect x="13" y="3" width="8" height="5.5" rx="2" fill="#f5ead3" stroke="var(--clay)" strokeWidth="1.7" />
          <rect x="13" y="11" width="8" height="10" rx="2.5" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.7" />
          <rect x="3" y="13.5" width="8" height="7.5" rx="2" fill="#f5ead3" stroke="var(--honey)" strokeWidth="1.7" />
        </svg>
      );
    case "fitness":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="8.5" width="3.5" height="7" rx="1.4" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.7" />
          <rect x="17.5" y="8.5" width="3.5" height="7" rx="1.4" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.7" />
          <rect x="6.5" y="6.5" width="2.5" height="11" rx="1.2" fill="var(--green)" />
          <rect x="15" y="6.5" width="2.5" height="11" rx="1.2" fill="var(--green)" />
          <path d="M9 12H15" stroke="var(--terracotta)" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case "sleep":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M15.8 14.9A6.8 6.8 0 0 1 9.1 8.2a6.8 6.8 0 0 1 1.4-4.1A7.5 7.5 0 1 0 19.9 13.5a6.8 6.8 0 0 1-4.1 1.4Z"
            fill="#efe8f0"
            stroke="var(--plum)"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M16.5 4.8L17.2 6.5L19 7.2L17.2 7.9L16.5 9.6L15.8 7.9L14 7.2L15.8 6.5L16.5 4.8Z" fill="var(--honey)" />
          <circle cx="19.5" cy="10.2" r="1" fill="var(--teal)" />
        </svg>
      );
    case "mind":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 4.5C14.2 7.2 15 10 12 13.5C9 10 9.8 7.2 12 4.5Z" fill="#f5ead3" stroke="var(--teal)" strokeWidth="1.6" />
          <path d="M6.5 9.5C9.5 9.5 11.2 11.2 12 14C8.8 14.4 6.6 12.6 6.5 9.5Z" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.6" />
          <path d="M17.5 9.5C14.5 9.5 12.8 11.2 12 14C15.2 14.4 17.4 12.6 17.5 9.5Z" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.6" />
          <path d="M5 17.5C8 16 16 16 19 17.5" stroke="var(--teal)" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "habits":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.8" />
          <path d="M8.5 12.2L11 14.7L15.8 9.6" stroke="var(--green)" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="18.5" cy="5.5" r="2.2" fill="var(--honey)" />
        </svg>
      );
    case "nutrition":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4.5 12.5H19.5C19.2 16.8 16 19.5 12 19.5C8 19.5 4.8 16.8 4.5 12.5Z" fill="#f5ead3" stroke="var(--clay)" strokeWidth="1.7" />
          <path d="M12 11.5C12 7.8 14.6 5.2 18.2 5C18 8.6 15.6 11.3 12 11.5Z" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.6" />
          <path d="M8.5 9.5C8.5 7.5 7.3 6.2 5.8 6C5.8 7.9 7 9.4 8.5 9.5Z" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.5" />
        </svg>
      );
    case "community":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="9" cy="8.5" r="3" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.7" />
          <circle cx="16" cy="9.5" r="2.5" fill="#f5ead3" stroke="var(--clay)" strokeWidth="1.6" />
          <path d="M4 18.5C4.5 15.3 6.6 13.8 9 13.8C11.4 13.8 13.5 15.3 14 18.5" stroke="var(--green)" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M14.5 14.3C16.8 14.4 18.8 15.7 19.5 18.5" stroke="var(--clay)" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case "care":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 19.2C12 19.2 4.5 14.7 4.5 9.2C4.5 6.8 6.4 5 8.7 5C10.2 5 11.4 5.8 12 7C12.6 5.8 13.8 5 15.3 5C17.6 5 19.5 6.8 19.5 9.2C19.5 14.7 12 19.2 12 19.2Z"
            fill="#fae8e5"
            stroke="var(--terracotta)"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M12 9.2V13.8M9.7 11.5H14.3" stroke="var(--green)" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "quiz":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3.5L14 9.5L20 11.5L14 13.5L12 19.5L10 13.5L4 11.5L10 9.5L12 3.5Z" fill="#f5ead3" stroke="var(--green)" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      );
    case "settings":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="3.2" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.7" />
          <path d="M12 3.8V6M12 18V20.2M3.8 12H6M18 12H20.2M6.2 6.2L7.8 7.8M16.2 16.2L17.8 17.8M17.8 6.2L16.2 7.8M7.8 16.2L6.2 17.8" stroke="var(--green)" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case "alarm":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="13" r="7" fill="var(--mint)" stroke="var(--green)" strokeWidth="1.7" />
          <path d="M12 9.5V13L14.5 14.5" stroke="var(--terracotta)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M5.5 6.5L8 4.5M18.5 6.5L16 4.5" stroke="var(--green)" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case "calendar":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="4" y="5.5" width="16" height="14.5" rx="3" fill="#fff" stroke="var(--green)" strokeWidth="1.7" />
          <path d="M4 10H20" stroke="var(--green)" strokeWidth="1.6" />
          <path d="M8.5 3.8V7M15.5 3.8V7" stroke="var(--terracotta)" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="9.5" cy="14.5" r="1.4" fill="var(--green)" />
          <circle cx="14.5" cy="14.5" r="1.4" fill="var(--honey)" />
        </svg>
      );
  }
}
