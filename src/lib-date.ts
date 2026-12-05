/** Local calendar helpers for UI that must follow the user's current timezone. */
export type LocalCalendarDate = {
  date: Date;
  dayOfWeek: number;
  mondayFirstDayIndex: number;
  dateKey: string;
};

/** Resolve the current date at local midnight (Monday-first index: Monday=0). */
export function getLocalCalendarDate(now: Date = new Date()): LocalCalendarDate {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayOfWeek = date.getDay();
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    date,
    dayOfWeek,
    mondayFirstDayIndex: (dayOfWeek + 6) % 7,
    dateKey: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
  };
}

export function getLocalDayName(now: Date = new Date(), locale?: string): string {
  return getLocalCalendarDate(now).date.toLocaleDateString(locale, { weekday: "long" });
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
