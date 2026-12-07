import { addDaysToDateKey, getZonedDateKey, isValidDateKey } from "./habits";
import type { CalendarAppointment } from "./calendar-agenda";

export type GoogleCalendarApiEvent = {
  id?: string;
  summary?: string;
  status?: string;
  location?: string;
  start?: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
};

function unfoldIcsLines(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawLines = normalized.split("\n");
  const unfolded: string[] = [];
  for (const line of rawLines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
  }
  return unfolded;
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, " ")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

function resolveSafeTz(timeZone?: string | null): string {
  if (typeof timeZone === "string" && timeZone.trim()) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: timeZone.trim() });
      return timeZone.trim();
    } catch {
      /* fallback */
    }
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function formatZonedTimeHHMM(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = parts.find((p) => p.type === "hour")?.value ?? "09";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
  const safeHour = hour === "24" ? "00" : hour.padStart(2, "0");
  return `${safeHour}:${minute.padStart(2, "0")}`;
}

function parseIcsDateTime(
  rawValue: string,
  params: string,
  targetTimeZone: string,
): { localDate: string; startTime: string } | null {
  const value = rawValue.trim();

  // All-day date: YYYYMMDD
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (dateOnly || /VALUE=DATE\b/i.test(params)) {
    const match = dateOnly ?? /^(\d{4})(\d{2})(\d{2})/.exec(value);
    if (!match) return null;
    const localDate = `${match[1]}-${match[2]}-${match[3]}`;
    return isValidDateKey(localDate) ? { localDate, startTime: "09:00" } : null;
  }

  // Date-time: YYYYMMDDTHHMMSS(Z)?
  const dtMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(value);
  if (!dtMatch) return null;

  const [, y, m, d, hh, mm, ss = "00", isUtc] = dtMatch;
  const isoDate = `${y}-${m}-${d}`;
  if (!isValidDateKey(isoDate)) return null;

  if (isUtc) {
    const utcInstant = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss)));
    if (Number.isNaN(utcInstant.getTime())) return null;
    return {
      localDate: getZonedDateKey(utcInstant, targetTimeZone),
      startTime: formatZonedTimeHHMM(utcInstant, targetTimeZone),
    };
  }

  // Floating or TZID-qualified wall-clock time.
  const safeHh = Math.min(23, Math.max(0, Number(hh)));
  const safeMm = Math.min(59, Math.max(0, Number(mm)));
  return {
    localDate: isoDate,
    startTime: `${String(safeHh).padStart(2, "0")}:${String(safeMm).padStart(2, "0")}`,
  };
}

/**
 * Parses an RFC 5545 iCalendar (.ics) feed into normalized CalendarAppointment entries
 * filtered to the upcoming window starting at `anchorDateKey`.
 */
export function parseIcsFeed(
  rawIcs: string,
  options?: {
    calendarName?: string;
    timeZone?: string;
    anchorDateKey?: string;
    windowDays?: number;
    maxEvents?: number;
  },
): CalendarAppointment[] {
  if (typeof rawIcs !== "string" || !rawIcs.trim()) return [];
  const tz = resolveSafeTz(options?.timeZone);
  const anchor = options?.anchorDateKey && isValidDateKey(options.anchorDateKey)
    ? options.anchorDateKey
    : getZonedDateKey(new Date(), tz);
  const windowDays = Math.max(1, Math.min(90, options?.windowDays ?? 14));
  const endDate = addDaysToDateKey(anchor, windowDays);
  const maxEvents = Math.max(1, Math.min(100, options?.maxEvents ?? 30));

  const lines = unfoldIcsLines(rawIcs);
  let feedName = options?.calendarName?.trim() || "";
  let inEvent = false;
  let uid = "";
  let summary = "";
  let location = "";
  let status = "";
  let dtStartRaw = "";
  let dtStartParams = "";
  let idx = 0;

  const parsed: CalendarAppointment[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (trimmed === "BEGIN:VEVENT") {
      inEvent = true;
      uid = "";
      summary = "";
      location = "";
      status = "";
      dtStartRaw = "";
      dtStartParams = "";
      continue;
    }

    if (trimmed === "END:VEVENT") {
      if (inEvent && status.toUpperCase() !== "CANCELLED" && summary && dtStartRaw) {
        const dt = parseIcsDateTime(dtStartRaw, dtStartParams, tz);
        if (dt && dt.localDate >= anchor && dt.localDate <= endDate) {
          idx += 1;
          parsed.push({
            id: uid ? `ics-${uid.slice(0, 80)}` : `ics-${dt.localDate}-${dt.startTime}-${idx}`,
            title: summary.slice(0, 140),
            localDate: dt.localDate,
            startTime: dt.startTime,
            calendarName: feedName || "ICS Calendar",
            ...(location ? { location: location.slice(0, 120) } : {}),
          });
        }
      }
      inEvent = false;
      continue;
    }

    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0) continue;
    const keyPart = trimmed.slice(0, colonIdx);
    const valPart = trimmed.slice(colonIdx + 1);
    const semiIdx = keyPart.indexOf(";");
    const propName = (semiIdx >= 0 ? keyPart.slice(0, semiIdx) : keyPart).toUpperCase();
    const propParams = semiIdx >= 0 ? keyPart.slice(semiIdx + 1) : "";

    if (!inEvent) {
      if (propName === "X-WR-CALNAME" && !feedName) {
        feedName = unescapeIcsText(valPart).slice(0, 80);
      }
      continue;
    }

    if (propName === "UID") uid = unescapeIcsText(valPart);
    else if (propName === "SUMMARY") summary = unescapeIcsText(valPart);
    else if (propName === "LOCATION") location = unescapeIcsText(valPart);
    else if (propName === "STATUS") status = valPart.trim();
    else if (propName === "DTSTART") {
      dtStartRaw = valPart.trim();
      dtStartParams = propParams;
    }
  }

  return parsed
    .sort((a, b) =>
      a.localDate === b.localDate ? a.startTime.localeCompare(b.startTime) : a.localDate.localeCompare(b.localDate),
    )
    .slice(0, maxEvents);
}

/**
 * Normalizes Google Calendar API v3 event items into CalendarAppointment entries.
 */
export function normalizeGoogleCalendarEvents(
  items: readonly GoogleCalendarApiEvent[],
  options?: { calendarName?: string; timeZone?: string; maxEvents?: number },
): CalendarAppointment[] {
  const tz = resolveSafeTz(options?.timeZone);
  const calendarName = options?.calendarName?.trim() || "Google Calendar";
  const maxEvents = Math.max(1, Math.min(100, options?.maxEvents ?? 25));
  const result: CalendarAppointment[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item || item.status === "cancelled") continue;
    const title = typeof item.summary === "string" && item.summary.trim() ? item.summary.trim().slice(0, 140) : "";
    if (!title) continue;

    let localDate = "";
    let startTime = "09:00";

    if (item.start?.dateTime) {
      const parsed = new Date(item.start.dateTime);
      if (Number.isNaN(parsed.getTime())) continue;
      localDate = getZonedDateKey(parsed, tz);
      startTime = formatZonedTimeHHMM(parsed, tz);
    } else if (item.start?.date && isValidDateKey(item.start.date)) {
      localDate = item.start.date;
      startTime = "09:00";
    } else {
      continue;
    }

    result.push({
      id: item.id ? `gcal-${item.id.slice(0, 80)}` : `gcal-${localDate}-${i}`,
      title,
      localDate,
      startTime,
      calendarName,
      ...(typeof item.location === "string" && item.location.trim()
        ? { location: item.location.trim().slice(0, 120) }
        : {}),
    });
  }

  return result
    .sort((a, b) =>
      a.localDate === b.localDate ? a.startTime.localeCompare(b.startTime) : a.localDate.localeCompare(b.localDate),
    )
    .slice(0, maxEvents);
}

/**
 * Validates that an external ICS URL is safe to fetch server-side (blocks SSRF to private/loopback networks).
 */
export function isSafeExternalIcsUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: "Provide a valid ICS feed URL." };
  }
  const normalizedScheme = trimmed.replace(/^webcal:\/\//i, "https://");
  let parsed: URL;
  try {
    parsed = new URL(normalizedScheme);
  } catch {
    return { ok: false, error: "Invalid ICS feed URL format." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "ICS feed URL must use https://, http://, or webcal://." };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^0\./.test(host)
  ) {
    return { ok: false, error: "Private or local network ICS URLs are not allowed." };
  }
  return { ok: true, url: parsed };
}
