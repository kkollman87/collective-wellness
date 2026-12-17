export type TimeFormat = "12h" | "24h";

export const DEFAULT_TIME_FORMAT: TimeFormat = "12h";
export const TIME_FORMAT_STORAGE_KEY = "collective-wellness:time-format";
export const TIME_FORMAT_UPDATED_EVENT = "collective-wellness:time-format-updated";

const CLOCK_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function normalizeTimeFormat(value: unknown): TimeFormat {
  if (typeof value === "string") {
    const cleaned = value.trim().toLowerCase();
    if (cleaned === "24h" || cleaned === "24" || cleaned === "24-hour") return "24h";
    if (cleaned === "12h" || cleaned === "12" || cleaned === "12-hour") return "12h";
  }
  return DEFAULT_TIME_FORMAT;
}

export function isValidTimeFormat(value: unknown): value is TimeFormat {
  return value === "12h" || value === "24h";
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export function loadLocalTimeFormat(storage: StorageLike): TimeFormat {
  try {
    return normalizeTimeFormat(storage.getItem(TIME_FORMAT_STORAGE_KEY));
  } catch {
    return DEFAULT_TIME_FORMAT;
  }
}

export function saveLocalTimeFormat(format: TimeFormat, storage: StorageLike): TimeFormat {
  const normalized = normalizeTimeFormat(format);
  try {
    storage.setItem(TIME_FORMAT_STORAGE_KEY, normalized);
  } catch {
    /* ignore storage quota failures */
  }
  return normalized;
}

export function dispatchTimeFormatUpdated(format: TimeFormat): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<TimeFormat>(TIME_FORMAT_UPDATED_EVENT, { detail: format }));
}

export function formatClockTime(time24: string, format: TimeFormat = DEFAULT_TIME_FORMAT): string {
  const match = CLOCK_PATTERN.exec(time24.trim());
  if (!match) return time24;
  const hours = Number(match[1]);
  const minutes = match[2];
  if (format === "24h") {
    return `${String(hours).padStart(2, "0")}:${minutes}`;
  }
  const suffix = hours >= 12 ? "PM" : "AM";
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${minutes} ${suffix}`;
}

export function formatTimeRange(
  start24: string,
  end24: string,
  format: TimeFormat = DEFAULT_TIME_FORMAT,
  separator = " - ",
): string {
  return `${formatClockTime(start24, format)}${separator}${formatClockTime(end24, format)}`;
}

export function formatIsoTimestamp(
  iso: string | null,
  format: TimeFormat = DEFAULT_TIME_FORMAT,
): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, {
    hour: format === "24h" ? "2-digit" : "numeric",
    minute: "2-digit",
    hour12: format === "12h",
  }).format(parsed);
}

/**
 * Questionnaire & Profile fasting window option order, prioritizing the 4 clear labels
 * while keeping legacy protocol values available for existing plans and automated personas.
 */
export const QUESTIONNAIRE_FASTING_WINDOW_ORDER = [
  "Standard",
  "16:8",
  "20:4",
  "21:3",
  "12:12",
  "14:10",
  "18:6",
  "OMAD",
  "Custom",
] as const;

/**
 * Formats fasting window labels dynamically according to the global 12h / 24h time format setting.
 * 12h defaults:
 *   Standard -> "Standard (12:12)"
 *   16:8     -> "2:00 PM - 10:00 PM (2 to 10)"
 *   20:4     -> "4:00 PM - 8:00 PM (4 to 8)"
 *   21:3     -> "6:00 PM - 9:00 PM (6 to 9)"
 * 24h mode:
 *   Standard -> "Standard (12:12 · 12:00 - 00:00)"
 *   16:8     -> "14:00 - 22:00 (2 to 10)"
 *   20:4     -> "16:00 - 20:00 (4 to 8)"
 *   21:3     -> "18:00 - 21:00 (6 to 9)"
 */
export function formatFastingWindowLabel(
  windowValue: string,
  format: TimeFormat = DEFAULT_TIME_FORMAT,
): string {
  switch (windowValue) {
    case "Standard":
      return format === "24h" ? "Standard (12:12 · 12:00 - 00:00)" : "Standard (12:12)";
    case "16:8":
      return format === "24h" ? "14:00 - 22:00 (16:8)" : "2:00 PM - 10:00 PM (2 to 10)";
    case "20:4":
      return format === "24h" ? "16:00 - 20:00 (20:4)" : "4:00 PM - 8:00 PM (4 to 8)";
    case "21:3":
      return format === "24h" ? "18:00 - 21:00 (21:3)" : "6:00 PM - 9:00 PM (6 to 9)";
    case "12:12":
      return format === "24h" ? "12:00 - 00:00 (12:12)" : "12:00 PM - 12:00 AM (12:12)";
    case "14:10":
      return format === "24h" ? "10:00 - 20:00 (14:10)" : "10:00 AM - 8:00 PM (14:10)";
    case "18:6":
      return format === "24h" ? "13:00 - 19:00 (18:6)" : "1:00 PM - 7:00 PM (18:6)";
    case "OMAD":
      return format === "24h" ? "18:00 - 19:00 (OMAD)" : "6:00 PM - 7:00 PM (OMAD)";
    case "Custom":
      return "Custom window";
    default:
      return windowValue;
  }
}
