import {
  HABIT_BASELINE_KEYS,
  HABIT_BASELINE_LABELS,
  isValidTimezone,
  normalizeTimezone,
  type HabitBaselineKey,
} from "./onboarding-profile";

export { HABIT_BASELINE_KEYS, HABIT_BASELINE_LABELS, type HabitBaselineKey };

export type CustomHabitKey = `custom-${string}`;
export type HabitKey = HabitBaselineKey | CustomHabitKey;

export type HabitCheckInRecord = {
  habitKey: HabitKey;
  localDate: string; // YYYY-MM-DD resolved in the user's IANA timezone
  completed: boolean;
  updatedAt?: string | null;
};

export const HABIT_WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export type HabitWeekDay = {
  dateKey: string;
  weekdayIndex: number; // 0 = Monday .. 6 = Sunday
  weekdayName: (typeof HABIT_WEEKDAY_NAMES)[number];
  shortName: string;
  dayOfMonth: string;
  isToday: boolean;
  isPast: boolean;
  isFuture: boolean;
};

export type HabitMonthlyItemSummary = {
  habitKey: HabitKey;
  label: string;
  completedDaysInMonth: number;
  daysInMonth: number;
  completionRate: number;
};

export type HabitMonthlySummary = {
  monthKey: string;
  monthLabel: string;
  daysInMonth: number;
  daysElapsedInMonth: number;
  totalCompletions: number;
  possibleCompletionsSoFar: number;
  possibleCompletionsMonth: number;
  completionRate: number;
  activeDaysCount: number;
  perHabit: HabitMonthlyItemSummary[];
};

export type HabitStreakSummary = {
  habitKey: HabitKey;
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
const CUSTOM_HABIT_KEY_PATTERN = /^custom-[a-z0-9][a-z0-9-]{0,50}$/;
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

export function isValidCustomHabitKey(value: unknown): value is CustomHabitKey {
  return typeof value === "string" && CUSTOM_HABIT_KEY_PATTERN.test(value.trim().toLowerCase());
}

export function isValidAnyHabitKey(value: unknown): value is HabitKey {
  return isValidHabitKey(value) || isValidCustomHabitKey(value);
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

/**
 * Returns the 7 calendar days covering Monday through Sunday for the week containing `todayKey`.
 * Pure UTC date arithmetic ensures DST transitions never duplicate or skip a weekday.
 */
export function getCurrentWeekDays(todayKey: string): HabitWeekDay[] {
  const match = DATE_KEY_PATTERN.exec(todayKey);
  if (!match) throw new Error(`Invalid date key: "${todayKey}"`);
  const utcDate = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  const mondayOffset = (utcDate.getUTCDay() + 6) % 7;
  const mondayKey = addDaysToDateKey(todayKey, -mondayOffset);

  return HABIT_WEEKDAY_NAMES.map((weekdayName, weekdayIndex) => {
    const dateKey = addDaysToDateKey(mondayKey, weekdayIndex);
    return {
      dateKey,
      weekdayIndex,
      weekdayName,
      shortName: weekdayName.slice(0, 3),
      dayOfMonth: String(Number(dateKey.slice(8, 10))),
      isToday: dateKey === todayKey,
      isPast: dateKey < todayKey,
      isFuture: dateKey > todayKey,
    };
  });
}

export function formatDateKeyLong(dateKey: string, locale = "en-US"): string {
  const match = DATE_KEY_PATTERN.exec(dateKey);
  if (!match) return dateKey;
  const utcMidday = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0));
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(utcMidday);
}

export function formatWeekRangeLabel(weekDays: readonly HabitWeekDay[], locale = "en-US"): string {
  if (weekDays.length === 0) return "";
  const first = weekDays[0].dateKey;
  const last = weekDays[weekDays.length - 1].dateKey;
  const firstMatch = DATE_KEY_PATTERN.exec(first);
  const lastMatch = DATE_KEY_PATTERN.exec(last);
  if (!firstMatch || !lastMatch) return `${first} – ${last}`;
  const firstDate = new Date(Date.UTC(Number(firstMatch[1]), Number(firstMatch[2]) - 1, Number(firstMatch[3]), 12, 0, 0));
  const lastDate = new Date(Date.UTC(Number(lastMatch[1]), Number(lastMatch[2]) - 1, Number(lastMatch[3]), 12, 0, 0));
  const shortFmt = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" });
  return `${shortFmt.format(firstDate)} – ${shortFmt.format(lastDate)}, ${lastMatch[1]}`;
}

export function buildHabitCompletionLookup(logs: readonly HabitCheckInRecord[]): Set<string> {
  const completed = new Set<string>();
  for (const log of deduplicateHabitLogs(logs)) {
    if (log.completed) {
      completed.add(`${log.habitKey}:${log.localDate}`);
    }
  }
  return completed;
}

/**
 * Computes monthly habit check-in counts for the calendar month of `todayKey` (`YYYY-MM`).
 */
export function calculateMonthlyHabitSummary(
  logs: readonly HabitCheckInRecord[],
  todayKey: string,
  habitKeys: readonly HabitBaselineKey[] = HABIT_BASELINE_KEYS,
  locale = "en-US",
): HabitMonthlySummary {
  const match = DATE_KEY_PATTERN.exec(todayKey);
  if (!match) throw new Error(`Invalid date key: "${todayKey}"`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const daysElapsedInMonth = Number(match[3]);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthKey = `${match[1]}-${match[2]}`;
  const monthLabel = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 15, 12, 0, 0)));

  const deduped = deduplicateHabitLogs(logs);
  const perHabitDateSets = new Map<HabitKey, Set<string>>();
  for (const key of habitKeys) {
    perHabitDateSets.set(key, new Set<string>());
  }
  const activeDays = new Set<string>();

  for (const log of deduped) {
    if (!log.completed || !log.localDate.startsWith(monthKey)) continue;
    const habitSet = perHabitDateSets.get(log.habitKey);
    if (!habitSet) continue;
    habitSet.add(log.localDate);
    activeDays.add(log.localDate);
  }

  const perHabit: HabitMonthlyItemSummary[] = habitKeys.map((habitKey) => {
    const completedDaysInMonth = perHabitDateSets.get(habitKey)?.size ?? 0;
    const completionRate = daysInMonth > 0 ? Math.min(100, Math.round((completedDaysInMonth / daysInMonth) * 100)) : 0;
    return {
      habitKey,
      label: HABIT_BASELINE_LABELS[habitKey],
      completedDaysInMonth,
      daysInMonth,
      completionRate,
    };
  });

  const totalCompletions = perHabit.reduce((sum, item) => sum + item.completedDaysInMonth, 0);
  const possibleCompletionsSoFar = habitKeys.length * Math.max(1, daysElapsedInMonth);
  const possibleCompletionsMonth = habitKeys.length * daysInMonth;
  const completionRate =
    possibleCompletionsMonth > 0 ? Math.min(100, Math.round((totalCompletions / possibleCompletionsMonth) * 100)) : 0;

  return {
    monthKey,
    monthLabel,
    daysInMonth,
    daysElapsedInMonth,
    totalCompletions,
    possibleCompletionsSoFar,
    possibleCompletionsMonth,
    completionRate,
    activeDaysCount: activeDays.size,
    perHabit,
  };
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
    if (!isValidAnyHabitKey(log.habitKey) || !isValidDateKey(log.localDate)) continue;
    const habitKey = log.habitKey.trim().toLowerCase() as HabitKey;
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
 * (built-in baseline or user-created custom habit) relative to `todayKey`.
 */
export function calculateHabitStreak(
  habitKey: HabitKey,
  logs: readonly HabitCheckInRecord[],
  todayKey: string,
  labelOverride?: string,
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

  const resolvedLabel =
    labelOverride ??
    (isValidHabitKey(habitKey) ? HABIT_BASELINE_LABELS[habitKey] : habitKey);

  return {
    habitKey,
    label: resolvedLabel,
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

export function calculateCustomHabitStreaks(
  logs: readonly HabitCheckInRecord[],
  customHabits: ReadonlyArray<{ key: string; label: string }>,
  todayKey: string,
): HabitStreakSummary[] {
  const deduped = deduplicateHabitLogs(logs);
  const results: HabitStreakSummary[] = [];
  for (const item of customHabits) {
    const normalizedKey = item.key.trim().toLowerCase();
    if (!isValidCustomHabitKey(normalizedKey)) continue;
    results.push(calculateHabitStreak(normalizedKey, deduped, todayKey, item.label));
  }
  return results;
}

export function calculateCustomMonthlyItems(
  logs: readonly HabitCheckInRecord[],
  customHabits: ReadonlyArray<{ key: string; label: string }>,
  todayKey: string,
): HabitMonthlyItemSummary[] {
  const match = DATE_KEY_PATTERN.exec(todayKey);
  if (!match) throw new Error(`Invalid date key: "${todayKey}"`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthKey = `${match[1]}-${match[2]}`;

  const deduped = deduplicateHabitLogs(logs);
  const dateSets = new Map<string, Set<string>>();
  for (const item of customHabits) {
    const normalizedKey = item.key.trim().toLowerCase();
    if (isValidCustomHabitKey(normalizedKey)) {
      dateSets.set(normalizedKey, new Set<string>());
    }
  }

  for (const log of deduped) {
    if (!log.completed || !log.localDate.startsWith(monthKey)) continue;
    const targetSet = dateSets.get(log.habitKey);
    if (targetSet) targetSet.add(log.localDate);
  }

  const results: HabitMonthlyItemSummary[] = [];
  for (const item of customHabits) {
    const normalizedKey = item.key.trim().toLowerCase();
    if (!isValidCustomHabitKey(normalizedKey)) continue;
    const completedDaysInMonth = dateSets.get(normalizedKey)?.size ?? 0;
    const completionRate = daysInMonth > 0 ? Math.min(100, Math.round((completedDaysInMonth / daysInMonth) * 100)) : 0;
    results.push({
      habitKey: normalizedKey,
      label: item.label,
      completedDaysInMonth,
      daysInMonth,
      completionRate,
    });
  }
  return results;
}

export function validateHabitCheckInInput(
  value: unknown,
  now: Date = new Date(),
): {
  ok: true;
  data: { habitKey: HabitKey; localDate: string; completed: boolean; timezone: string };
} | { ok: false; error: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, error: "Invalid habit check-in payload." };
  }
  const raw = value as Record<string, unknown>;
  if (!isValidAnyHabitKey(raw.habitKey)) {
    return { ok: false, error: "Invalid habitKey." };
  }
  const habitKey = (raw.habitKey as string).trim().toLowerCase() as HabitKey;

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
