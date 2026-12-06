import {
  HABIT_BASELINE_KEYS,
  HABIT_BASELINE_LABELS,
  isValidTimezone,
  normalizeTimezone,
  type HabitBaselineKey,
} from "./onboarding-profile";

export { HABIT_BASELINE_KEYS, HABIT_BASELINE_LABELS, type HabitBaselineKey };

export type HabitCheckInRecord = {
  habitKey: HabitBaselineKey;
  localDate: string; // YYYY-MM-DD resolved in the user's IANA timezone
  completed: boolean;
  updatedAt?: string | null;
};

export type HabitStreakSummary = {
  habitKey: HabitBaselineKey;
  label: string;
  completedToday: boolean;
  currentStreak: number;
  longestStreak: number;
  totalCompletedDays: number;
  lastCompletedDate: string | null;
  last7Days: Array<{ dateKey: string; completed: boolean }>;
};

export const HABIT_LOGS_STORAGE_KEY = "collective-wellness:habit-logs";
const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const HABIT_KEY_SET = new Set<string>(HABIT_BASELINE_KEYS);

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = DATE_KEY_PATTERN.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day;
}

export function isValidHabitKey(value: unknown): value is HabitBaselineKey {
  return typeof value === "string" && HABIT_KEY_SET.has(value.trim().toLowerCase());
}

/**
 * Resolves a UTC instant into a YYYY-MM-DD calendar key in the user's IANA timezone.
 * Eliminates UTC midnight rollover bugs (e.g. 9pm PST rolling over to tomorrow UTC).
 */
export function getZonedDateKey(date: Date = new Date(), timezone?: string | null): string {
  const safeTz = timezone && isValidTimezone(timezone) ? timezone.trim() : Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((part) => part.type === "year")?.value ?? "1970";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  const day = parts.find((part) => part.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

function dateKeyToUtcDayNumber(dateKey: string): number {
  const match = DATE_KEY_PATTERN.exec(dateKey);
  if (!match) throw new Error(`Invalid date key: "${dateKey}"`);
  return Math.floor(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000);
}

/** Pure integer-day difference immune to DST 23h/25h transitions. */
export function dateKeyDifferenceInDays(fromKey: string, toKey: string): number {
  return dateKeyToUtcDayNumber(toKey) - dateKeyToUtcDayNumber(fromKey);
}

/** Pure calendar addition immune to DST transitions. */
export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const match = DATE_KEY_PATTERN.exec(dateKey);
  if (!match) throw new Error(`Invalid date key: "${dateKey}"`);
  const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseTimestampMs(value?: string | null): number {
  if (!value) return -1;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : -1;
}

/** Deduplicates logs strictly on (habitKey, localDate), keeping the latest record per pair. */
export function deduplicateHabitLogs(logs: readonly HabitCheckInRecord[]): HabitCheckInRecord[] {
  const byKey = new Map<string, HabitCheckInRecord>();
  for (const log of logs) {
    if (!isValidHabitKey(log.habitKey) || !isValidDateKey(log.localDate)) continue;
    const habitKey = log.habitKey.trim().toLowerCase() as HabitBaselineKey;
    const localDate = log.localDate.trim();
    const composite = `${habitKey}:${localDate}`;
    const existing = byKey.get(composite);

    if (!existing) {
      byKey.set(composite, { habitKey, localDate, completed: Boolean(log.completed), updatedAt: log.updatedAt ?? null });
      continue;
    }

    const existingTs = parseTimestampMs(existing.updatedAt);
    const incomingTs = parseTimestampMs(log.updatedAt);
    if (incomingTs >= existingTs) {
      byKey.set(composite, { habitKey, localDate, completed: Boolean(log.completed), updatedAt: log.updatedAt ?? null });
    }
  }
  return [...byKey.values()].sort((a, b) =>
    a.localDate === b.localDate ? a.habitKey.localeCompare(b.habitKey) : b.localDate.localeCompare(a.localDate),
  );
}

/**
 * Computes current streak, longest streak, and rolling 7-day history for a single habit
 * relative to `todayKey` (resolved in the user's timezone).
 */
export function calculateHabitStreak(
  habitKey: HabitBaselineKey,
  logs: readonly HabitCheckInRecord[],
  todayKey: string,
): HabitStreakSummary {
  const deduped = deduplicateHabitLogs(logs);
  const completedDatesSet = new Set<string>();
  for (const log of deduped) {
    if (log.habitKey === habitKey && log.completed && log.localDate <= todayKey) {
      completedDatesSet.add(log.localDate);
    }
  }

  const sortedAsc = [...completedDatesSet].sort((a, b) => a.localeCompare(b));
  const completedToday = completedDatesSet.has(todayKey);
  const yesterdayKey = addDaysToDateKey(todayKey, -1);

  // Current streak counts backwards from today if completed today, otherwise from yesterday (grace until local midnight).
  let currentStreak = 0;
  let cursor = completedToday ? todayKey : completedDatesSet.has(yesterdayKey) ? yesterdayKey : null;
  while (cursor && completedDatesSet.has(cursor)) {
    currentStreak += 1;
    cursor = addDaysToDateKey(cursor, -1);
  }

  // Longest streak across all deduplicated completed dates.
  let longestStreak = 0;
  let run = 0;
  let prev: string | null = null;
  for (const dateKey of sortedAsc) {
    if (prev && dateKeyDifferenceInDays(prev, dateKey) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prev = dateKey;
  }

  const last7Days = Array.from({ length: 7 }, (_, idx) => {
    const dateKey = addDaysToDateKey(todayKey, idx - 6);
    return { dateKey, completed: completedDatesSet.has(dateKey) };
  });

  return {
    habitKey,
    label: HABIT_BASELINE_LABELS[habitKey],
    completedToday,
    currentStreak,
    longestStreak,
    totalCompletedDays: sortedAsc.length,
    lastCompletedDate: sortedAsc.length > 0 ? sortedAsc[sortedAsc.length - 1] : null,
    last7Days,
  };
}

export function calculateAllHabitStreaks(
  logs: readonly HabitCheckInRecord[],
  todayKey: string,
  habitKeys: readonly HabitBaselineKey[] = HABIT_BASELINE_KEYS,
): HabitStreakSummary[] {
  const deduped = deduplicateHabitLogs(logs);
  return habitKeys.map((key) => calculateHabitStreak(key, deduped, todayKey));
}

export function validateHabitCheckInInput(
  value: unknown,
  now: Date = new Date(),
): {
  ok: true;
  data: { habitKey: HabitBaselineKey; localDate: string; completed: boolean; timezone: string };
} | { ok: false; error: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, error: "Invalid habit check-in payload." };
  }
  const raw = value as Record<string, unknown>;
  if (!isValidHabitKey(raw.habitKey)) {
    return { ok: false, error: "Invalid habitKey." };
  }
  const habitKey = (raw.habitKey as string).trim().toLowerCase() as HabitBaselineKey;

  if (raw.timezone !== undefined && raw.timezone !== null && !isValidTimezone(raw.timezone)) {
    return { ok: false, error: "Invalid timezone." };
  }
  const timezone = normalizeTimezone(raw.timezone);
  const zonedToday = getZonedDateKey(now, timezone);

  let localDate = zonedToday;
  if (raw.localDate !== undefined && raw.localDate !== null) {
    if (!isValidDateKey(raw.localDate)) {
      return { ok: false, error: "localDate must be a valid YYYY-MM-DD date." };
    }
    localDate = raw.localDate.trim();
    // Prevent future-date check-ins beyond +1 day skew from the user's timezone date.
    if (dateKeyDifferenceInDays(zonedToday, localDate) > 1) {
      return { ok: false, error: "Cannot check in for a future date." };
    }
  }

  const completed = raw.completed === undefined ? true : Boolean(raw.completed);
  return { ok: true, data: { habitKey, localDate, completed, timezone } };
}

export function habitLogsStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${HABIT_LOGS_STORAGE_KEY}:${trimmed}` : HABIT_LOGS_STORAGE_KEY;
}

type HabitStorage = Pick<Storage, "getItem" | "setItem">;

export function loadLocalHabitLogs(storage: HabitStorage, scope?: string | null): HabitCheckInRecord[] {
  try {
    const raw = storage.getItem(habitLogsStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? deduplicateHabitLogs(parsed as HabitCheckInRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalHabitLogs(logs: readonly HabitCheckInRecord[], storage: HabitStorage, scope?: string | null): HabitCheckInRecord[] {
  const deduped = deduplicateHabitLogs(logs);
  try {
    storage.setItem(habitLogsStorageKey(scope), JSON.stringify(deduped));
  } catch {
    /* ignore storage quota restrictions */
  }
  return deduped;
}
