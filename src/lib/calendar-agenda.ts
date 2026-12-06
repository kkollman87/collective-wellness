import { buildCuratedCommunityEvents, type CommunityEvent, type RsvpStatus } from "./events";
import { addDaysToDateKey, isValidDateKey } from "./habits";

export type CalendarAppointment = {
  id: string;
  title: string;
  localDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  calendarName: string;
  location?: string;
};

export type ConsolidatedAgendaItem = {
  id: string;
  source: "calendar" | "local-event";
  title: string;
  localDate: string;
  startTime: string;
  detail: string;
  rsvpStatus?: RsvpStatus;
  href: string;
};

export const CALENDAR_APPOINTMENTS_STORAGE_KEY = "collective-wellness:calendar-appointments";

export function calendarAppointmentsStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${CALENDAR_APPOINTMENTS_STORAGE_KEY}:${trimmed}` : CALENDAR_APPOINTMENTS_STORAGE_KEY;
}

type AgendaStorage = Pick<Storage, "getItem" | "setItem">;

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function loadSyncedCalendarAppointments(storage: AgendaStorage, scope?: string | null): CalendarAppointment[] {
  try {
    const raw = storage.getItem(calendarAppointmentsStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is CalendarAppointment => {
        if (typeof item !== "object" || item === null) return false;
        const candidate = item as Record<string, unknown>;
        return (
          typeof candidate.id === "string" &&
          candidate.id.trim().length > 0 &&
          typeof candidate.title === "string" &&
          candidate.title.trim().length > 0 &&
          isValidDateKey(candidate.localDate) &&
          typeof candidate.startTime === "string" &&
          TIME_PATTERN.test(candidate.startTime.trim())
        );
      })
      .map((item) => ({
        id: item.id.trim(),
        title: item.title.trim(),
        localDate: item.localDate.trim(),
        startTime: item.startTime.trim(),
        calendarName: typeof item.calendarName === "string" && item.calendarName.trim() ? item.calendarName.trim() : "Synced Calendar",
        location: typeof item.location === "string" && item.location.trim() ? item.location.trim() : undefined,
      }));
  } catch {
    return [];
  }
}

export function saveSyncedCalendarAppointments(
  appointments: readonly CalendarAppointment[],
  storage: AgendaStorage,
  scope?: string | null,
): void {
  try {
    storage.setItem(calendarAppointmentsStorageKey(scope), JSON.stringify(appointments));
  } catch {
    /* ignore storage quota failures */
  }
}

export function formatAgendaTime(time24: string): string {
  const match = TIME_PATTERN.exec(time24.trim());
  if (!match) return time24;
  const hours = Number(match[1]);
  const minutes = match[2];
  const suffix = hours >= 12 ? "PM" : "AM";
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${minutes} ${suffix}`;
}

export function formatRelativeAgendaDay(localDate: string, todayDateKey: string): string {
  if (localDate === todayDateKey) return "Today";
  if (isValidDateKey(todayDateKey) && localDate === addDaysToDateKey(todayDateKey, 1)) return "Tomorrow";
  return localDate;
}

/**
 * Builds a chronologically sorted, consolidated bullet-list agenda combining
 * local community events with synced calendar appointments.
 */
export function buildConsolidatedAgenda(options: {
  todayDateKey: string;
  localEvents?: readonly CommunityEvent[];
  rsvps?: Record<string, RsvpStatus>;
  calendarAppointments?: readonly CalendarAppointment[];
  meditationAlarm?: string;
  workoutTitle?: string;
  isRestDay?: boolean;
  maxItems?: number;
}): ConsolidatedAgendaItem[] {
  const {
    todayDateKey,
    localEvents,
    rsvps = {},
    calendarAppointments = [],
    meditationAlarm = "07:00",
    workoutTitle,
    isRestDay = false,
    maxItems = 5,
  } = options;

  const eventsSource = localEvents && localEvents.length > 0 ? localEvents : buildCuratedCommunityEvents(todayDateKey);
  const windowEnd = isValidDateKey(todayDateKey) ? addDaysToDateKey(todayDateKey, 7) : todayDateKey;

  const calendarItems: ConsolidatedAgendaItem[] = calendarAppointments
    .filter((appt) => appt.localDate >= todayDateKey && appt.localDate <= windowEnd)
    .map((appt) => ({
      id: `cal:${appt.id}`,
      source: "calendar",
      title: appt.title,
      localDate: appt.localDate,
      startTime: appt.startTime,
      detail: appt.location ? `${appt.calendarName} · ${appt.location}` : appt.calendarName,
      href: "/settings#notifications",
    }));

  // If the user has no externally synced appointments stored yet, surface their synced daily wellness schedule blocks.
  if (calendarItems.length === 0 && isValidDateKey(todayDateKey)) {
    const safeAlarm = TIME_PATTERN.test(meditationAlarm) ? meditationAlarm : "07:00";
    calendarItems.push({
      id: `cal:meditation-${todayDateKey}`,
      source: "calendar",
      title: "10-min Guided Meditation",
      localDate: todayDateKey,
      startTime: safeAlarm,
      detail: "Synced calendar · Mindfulness",
      href: "/mindfulness",
    });
    if (workoutTitle && !isRestDay) {
      calendarItems.push({
        id: `cal:workout-${todayDateKey}`,
        source: "calendar",
        title: workoutTitle,
        localDate: todayDateKey,
        startTime: "17:30",
        detail: "Synced calendar · Fitness split",
        href: "/fitness",
      });
    }
  }

  const localEventItems: ConsolidatedAgendaItem[] = eventsSource
    .filter((event) => event.localDate >= todayDateKey && event.localDate <= windowEnd)
    .map((event) => ({
      id: `evt:${event.id}`,
      source: "local-event",
      title: event.title,
      localDate: event.localDate,
      startTime: event.startTime,
      detail: `${event.neighborhood} · ${event.venue}`,
      rsvpStatus: rsvps[event.id] && rsvps[event.id] !== "none" ? rsvps[event.id] : undefined,
      href: `/community#${event.id}`,
    }));

  const combined = [...calendarItems, ...localEventItems].sort((a, b) => {
    if (a.localDate !== b.localDate) return a.localDate.localeCompare(b.localDate);
    if (a.startTime !== b.startTime) return a.startTime.localeCompare(b.startTime);
    if (a.source !== b.source) return a.source === "calendar" ? -1 : 1;
    return a.title.localeCompare(b.title);
  });

  // Ensure both synced calendar appointments and local events remain represented in the compact above-the-fold list.
  const limit = Math.max(2, maxItems);
  const sliced = combined.slice(0, limit);
  const hasLocalEvent = sliced.some((item) => item.source === "local-event");
  if (!hasLocalEvent && localEventItems.length > 0) {
    sliced[sliced.length - 1] = localEventItems[0];
  }
  const hasCalendar = sliced.some((item) => item.source === "calendar");
  if (!hasCalendar && calendarItems.length > 0) {
    sliced[sliced.length - 1] = calendarItems[0];
  }

  return sliced;
}
