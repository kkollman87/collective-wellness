import { workoutIndicesFor } from "./lib/onboarding-profile";

/** Local calendar helpers for UI that must follow the user's current IANA timezone. */
export type LocalCalendarDate = {
  date: Date;
  dayOfWeek: number;
  mondayFirstDayIndex: number;
  dateKey: string;
  weekdayName: string;
  timeZone: string;
};

export type FiveWeekMilestone = {
  week: number;
  startDay: number;
  endDay: number;
  startDateKey: string;
  endDateKey: string;
  dateRangeLabel: string;
  relativeDayLabel: string;
  status: "completed" | "current" | "upcoming";
};

export type FiveWeekCycleProgress = {
  cycleStartDate: string;
  todayDateKey: string;
  elapsedDays: number;
  isFuture: boolean;
  daysUntilStart: number;
  isCompleted: boolean;
  currentWeek: number;
  dayInWeek: number;
  cycleDay: number;
  totalDays: number;
  progressLabel: string;
  milestones: FiveWeekMilestone[];
};

export type WeeklySplitDaySlot = {
  mondayFirstIndex: number;
  weekdayName: string;
  shortName: string;
  isRest: boolean;
  workoutDayNumber: number | null;
  dayKey: string | null;
};

export type WeeklySplitSchedule = {
  frequency: number;
  todayIndex: number;
  todaySlot: WeeklySplitDaySlot;
  activeWorkoutDayNumber: number;
  activeWorkoutDayKey: string;
  slots: WeeklySplitDaySlot[];
};

export const CYCLE_START_DATE_STORAGE_KEY = "collective-wellness:cycle-start-date";

const WEEKDAY_NAMES_SUNDAY_FIRST = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const WEEKDAY_NAMES_MONDAY_FIRST = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

const WEEKDAY_INDEX_MAP: Record<string, number> = {
  Sunday: 0,
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
};

/** Resolve the active local IANA timezone via Intl.DateTimeFormat. */
export function getLocalTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return tz;
    }
  } catch {
    /* fall through to UTC */
  }
  return "UTC";
}

function resolveSafeTimeZone(timeZone?: string | null): string {
  if (typeof timeZone === "string" && timeZone.trim()) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: timeZone.trim() });
      return timeZone.trim();
    } catch {
      /* fall back to local timezone */
    }
  }
  return getLocalTimeZone();
}

/**
 * Resolve the current calendar date and weekday in the user's local IANA timezone
 * using Intl.DateTimeFormat (Monday-first index: Monday=0 .. Sunday=6).
 */
export function getLocalCalendarDate(now: Date = new Date(), timeZone?: string): LocalCalendarDate {
  const resolvedTz = resolveSafeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: resolvedTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "long",
  }).formatToParts(now);

  const year = Number(parts.find((part) => part.type === "year")?.value ?? now.getFullYear());
  const month = Number(parts.find((part) => part.type === "month")?.value ?? now.getMonth() + 1);
  const day = Number(parts.find((part) => part.type === "day")?.value ?? now.getDate());
  const weekdayPart = parts.find((part) => part.type === "weekday")?.value;

  const date = new Date(year, month - 1, day);
  const dayOfWeek = weekdayPart && weekdayPart in WEEKDAY_INDEX_MAP ? WEEKDAY_INDEX_MAP[weekdayPart] : date.getDay();
  const weekdayName = WEEKDAY_NAMES_SUNDAY_FIRST[dayOfWeek] ?? "Monday";
  const pad = (value: number) => String(value).padStart(2, "0");

  return {
    date,
    dayOfWeek,
    mondayFirstDayIndex: (dayOfWeek + 6) % 7,
    dateKey: `${year}-${pad(month)}-${pad(day)}`,
    weekdayName,
    timeZone: resolvedTz,
  };
}

export function getLocalDayName(now: Date = new Date(), locale?: string, timeZone?: string): string {
  const resolvedTz = resolveSafeTimeZone(timeZone);
  return new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: resolvedTz }).format(now);
}

export function formatLocalDateDisplay(now: Date = new Date(), locale?: string, timeZone?: string): string {
  const resolvedTz = resolveSafeTimeZone(timeZone);
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: resolvedTz,
  }).format(now);
}

export function parseLocalDateKey(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.getFullYear() === Number(match[1]) && date.getMonth() === Number(match[2]) - 1 && date.getDate() === Number(match[3]) ? date : null;
}

export function localDateDifferenceInDays(from: Date, to: Date): number {
  const fromUtc = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toUtc = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.floor((toUtc - fromUtc) / 86_400_000);
}

export function addDaysToLocalDateKey(dateKey: string, deltaDays: number): string {
  const parsed = parseLocalDateKey(dateKey);
  if (!parsed) throw new Error(`Invalid local date key: "${dateKey}"`);
  const utc = new Date(Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate() + deltaDays));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`;
}

export function formatShortMilestoneDate(dateKey: string, locale = "en-US"): string {
  const parsed = parseLocalDateKey(dateKey);
  if (!parsed) return dateKey;
  const utcMidday = new Date(Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 12, 0, 0));
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(utcMidday);
}

/**
 * Dynamically calculates five-week cycle progress and per-week relative day milestones
 * from the configured Week 1 · Day 1 start date and the user's current local date.
 */
export function computeFiveWeekCycleProgress(
  cycleStartDateKey: string | null | undefined,
  todayDateKey: string,
  locale = "en-US",
): FiveWeekCycleProgress {
  const safeToday = parseLocalDateKey(todayDateKey) ? todayDateKey : getLocalCalendarDate().dateKey;
  const safeStart = cycleStartDateKey && parseLocalDateKey(cycleStartDateKey) ? cycleStartDateKey : safeToday;
  const startDate = parseLocalDateKey(safeStart)!;
  const todayDate = parseLocalDateKey(safeToday)!;

  const elapsedDays = localDateDifferenceInDays(startDate, todayDate);
  const isFuture = elapsedDays < 0;
  const daysUntilStart = isFuture ? Math.abs(elapsedDays) : 0;
  const isCompleted = elapsedDays >= 35;
  const currentWeek = isFuture ? 1 : Math.min(5, Math.floor(elapsedDays / 7) + 1);
  const dayInWeek = isFuture ? 1 : isCompleted ? 7 : (elapsedDays % 7) + 1;
  const cycleDay = isFuture ? 1 : Math.min(35, elapsedDays + 1);

  const milestones: FiveWeekMilestone[] = Array.from({ length: 5 }, (_, index) => {
    const week = index + 1;
    const startOffset = index * 7;
    const endOffset = startOffset + 6;
    const startKey = addDaysToLocalDateKey(safeStart, startOffset);
    const endKey = addDaysToLocalDateKey(safeStart, endOffset);
    const status: FiveWeekMilestone["status"] = isFuture
      ? "upcoming"
      : isCompleted || elapsedDays > endOffset
        ? "completed"
        : elapsedDays >= startOffset
          ? "current"
          : "upcoming";

    return {
      week,
      startDay: startOffset + 1,
      endDay: endOffset + 1,
      startDateKey: startKey,
      endDateKey: endKey,
      dateRangeLabel: `${formatShortMilestoneDate(startKey, locale)} – ${formatShortMilestoneDate(endKey, locale)}`,
      relativeDayLabel: `Days ${startOffset + 1}–${endOffset + 1}`,
      status,
    };
  });

  const progressLabel = isFuture
    ? `Starts in ${daysUntilStart} ${daysUntilStart === 1 ? "day" : "days"} (${formatShortMilestoneDate(safeStart, locale)})`
    : isCompleted
      ? "Cycle complete · Day 35 of 35"
      : `Week ${currentWeek} · Day ${cycleDay} of 35 (Day ${dayInWeek} of week)`;

  return {
    cycleStartDate: safeStart,
    todayDateKey: safeToday,
    elapsedDays,
    isFuture,
    daysUntilStart,
    isCompleted,
    currentWeek,
    dayInWeek,
    cycleDay,
    totalDays: 35,
    progressLabel,
    milestones,
  };
}

/**
 * Maps a 2-to-5-day workout split onto the 7-day calendar week and automatically
 * resolves today's slot based on the user's current local day of week.
 */
export function resolveWeeklySplitSchedule(frequency: number, mondayFirstDayIndex: number): WeeklySplitSchedule {
  const safeTodayIndex = ((Math.trunc(mondayFirstDayIndex) % 7) + 7) % 7;
  const trainingIndices = workoutIndicesFor(frequency);
  const indexToWorkoutDay = new Map<number, number>();
  trainingIndices.forEach((dayIdx, slotIdx) => {
    indexToWorkoutDay.set(dayIdx, slotIdx + 1);
  });

  const slots: WeeklySplitDaySlot[] = WEEKDAY_NAMES_MONDAY_FIRST.map((weekdayName, index) => {
    const workoutDayNumber = indexToWorkoutDay.get(index) ?? null;
    return {
      mondayFirstIndex: index,
      weekdayName,
      shortName: weekdayName.slice(0, 3),
      isRest: workoutDayNumber === null,
      workoutDayNumber,
      dayKey: workoutDayNumber !== null ? `day-${workoutDayNumber}` : null,
    };
  });

  const todaySlot = slots[safeTodayIndex];
  let activeWorkoutDayNumber = todaySlot.workoutDayNumber;
  if (activeWorkoutDayNumber === null) {
    // On a rest day, point to the next scheduled training day in the rolling 7-day week.
    for (let offset = 1; offset <= 7; offset += 1) {
      const candidate = slots[(safeTodayIndex + offset) % 7];
      if (candidate.workoutDayNumber !== null) {
        activeWorkoutDayNumber = candidate.workoutDayNumber;
        break;
      }
    }
  }
  const resolvedDayNum = activeWorkoutDayNumber ?? 1;

  return {
    frequency: trainingIndices.length,
    todayIndex: safeTodayIndex,
    todaySlot,
    activeWorkoutDayNumber: resolvedDayNum,
    activeWorkoutDayKey: `day-${resolvedDayNum}`,
    slots,
  };
}

type CycleStorage = Pick<Storage, "getItem" | "setItem">;

export function cycleStartDateStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${CYCLE_START_DATE_STORAGE_KEY}:${trimmed}` : CYCLE_START_DATE_STORAGE_KEY;
}

export function loadCycleStartDate(storage: CycleStorage, scope?: string | null): string | null {
  try {
    const scopedValue = storage.getItem(cycleStartDateStorageKey(scope));
    if (scopedValue && parseLocalDateKey(scopedValue)) return scopedValue;
    if (scope) {
      const legacyValue = storage.getItem(CYCLE_START_DATE_STORAGE_KEY);
      if (legacyValue && parseLocalDateKey(legacyValue)) return legacyValue;
    }
  } catch {
    /* ignore storage access errors */
  }
  return null;
}

export function saveCycleStartDate(dateKey: string, storage: CycleStorage, scope?: string | null): string | null {
  if (!parseLocalDateKey(dateKey)) return null;
  try {
    storage.setItem(cycleStartDateStorageKey(scope), dateKey);
    if (!scope) {
      storage.setItem(CYCLE_START_DATE_STORAGE_KEY, dateKey);
    }
  } catch {
    /* ignore storage quota errors */
  }
  return dateKey;
}
