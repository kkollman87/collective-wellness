import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  buildCuratedCommunityEvents,
  EVENT_CATEGORIES,
  filterCommunityEvents,
  loadLocalEventRsvps,
  NEIGHBORHOOD_TAGS,
  saveLocalEventRsvps,
  type EventWithRsvp,
  type RsvpStatus,
} from "../../src/lib/events";
import { addDaysToDateKey, getZonedDateKey } from "../../src/lib/habits";
import {
  buildConsolidatedAgenda,
  formatAgendaTime,
  loadSyncedCalendarAppointments,
  saveSyncedCalendarAppointments,
} from "../../src/lib/calendar-agenda";

type StoredRsvpRow = {
  user_id: string;
  event_id: string;
  status: RsvpStatus;
  event_title: string | null;
  event_date: string | null;
};

const dbState = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000040" as string | null,
  rsvps: new Map<string, StoredRsvpRow>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (dbState.sessionUserId ? { value: "valid-token" } : undefined),
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && dbState.sessionUserId ? { sub: dbState.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.join("?").replace(/\s+/g, " ").trim();

    if (query.startsWith("SELECT event_id, status FROM event_rsvps")) {
      const userId = String(values[0]);
      return [...dbState.rsvps.values()]
        .filter((row) => row.user_id === userId && row.status !== "none")
        .map((row) => ({ event_id: row.event_id, status: row.status }));
    }

    if (query.startsWith("INSERT INTO event_rsvps")) {
      const [userId, eventId, status, eventTitle, eventDate] = values as [
        string,
        string,
        RsvpStatus,
        string | null,
        string | null,
      ];
      dbState.rsvps.set(`${userId}:${eventId}`, {
        user_id: userId,
        event_id: eventId,
        status,
        event_title: eventTitle,
        event_date: eventDate,
      });
      return [];
    }

    return [];
  },
}));

import { GET, POST } from "../../src/app/api/events/route";

describe("community event calendar date-range filtering, tags, and RSVP persistence", () => {
  beforeEach(() => {
    dbState.sessionUserId = "00000000-0000-4000-8000-000000000040";
    dbState.rsvps.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("filters accurately by inclusive date range, neighborhood tag, category tag, and RSVP status", () => {
    const anchor = "2026-12-05";
    const events = buildCuratedCommunityEvents(anchor);

    // Covers all 6 canonical categories and all 6 neighborhood tags.
    expect(new Set(events.map((event) => event.category))).toEqual(new Set(EVENT_CATEGORIES));
    expect(new Set(events.map((event) => event.neighborhood))).toEqual(new Set(NEIGHBORHOOD_TAGS));

    // Inclusive date range [2026-12-05, 2026-12-08] (offsets 0, 1, 2, 3 -> 4 events).
    const firstFourDays = filterCommunityEvents(events, {
      startDate: "2026-12-05",
      endDate: "2026-12-08",
    });
    expect(firstFourDays).toHaveLength(4);
    expect(firstFourDays.every((event) => event.localDate >= "2026-12-05" && event.localDate <= "2026-12-08")).toBe(true);

    // Combined neighborhood + category filter.
    const riverfrontClasses = filterCommunityEvents(events, {
      neighborhood: "Riverfront",
      category: "Free community classes",
    });
    expect(riverfrontClasses).toHaveLength(2);
    expect(riverfrontClasses.every((event) => event.neighborhood === "Riverfront" && event.category === "Free community classes")).toBe(true);

    // RSVP filter with going status increments rsvpCount by 1.
    const goingOnly = filterCommunityEvents(events, {
      rsvpFilter: "going",
      rsvps: { "cw-evt-sunrise-river-yoga": "going", "cw-evt-eastside-farmers-fair": "interested" },
    });
    expect(goingOnly).toHaveLength(1);
    expect(goingOnly[0].id).toBe("cw-evt-sunrise-river-yoga");
    expect(goingOnly[0].rsvpCount).toBe(goingOnly[0].baseRsvpCount + 1);
  });

  test("persists RSVP transitions via /api/events and validates query date ranges", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-05T15:00:00.000Z"));
    const today = getZonedDateKey(new Date(), "UTC");
    const nextWeek = addDaysToDateKey(today, 7);

    // Reject inverted date range (startDate > endDate) and impossible date.
    const badRange = await GET(new Request(`http://localhost/api/events?startDate=${nextWeek}&endDate=${today}`));
    expect(badRange.status).toBe(400);
    const badDate = await GET(new Request("http://localhost/api/events?startDate=2026-02-30"));
    expect(badDate.status).toBe(400);

    // Persist "going" RSVP.
    const goingRes = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: "cw-evt-sunrise-river-yoga",
          status: "going",
          eventTitle: "Sunrise Mobility & Flow by the River",
          eventDate: today,
        }),
      }),
    );
    expect(goingRes.status).toBe(200);
    const goingBody = await goingRes.json() as { status: RsvpStatus; rsvps: Record<string, RsvpStatus> };
    expect(goingBody.status).toBe("going");
    expect(goingBody.rsvps["cw-evt-sunrise-river-yoga"]).toBe("going");

    // GET with date range + neighborhood + rsvp=going returns the persisted event.
    const filteredRes = await GET(
      new Request(`http://localhost/api/events?startDate=${today}&endDate=${nextWeek}&neighborhood=Riverfront&rsvp=going&timezone=UTC`),
    );
    expect(filteredRes.status).toBe(200);
    const filtered = await filteredRes.json() as { events: EventWithRsvp[]; rsvps: Record<string, RsvpStatus> };
    expect(filtered.events).toHaveLength(1);
    expect(filtered.events[0].rsvpStatus).toBe("going");

    // Clearing RSVP ("none") removes it from active RSVPs.
    const clearRes = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId: "cw-evt-sunrise-river-yoga", status: "none" }),
      }),
    );
    expect(clearRes.status).toBe(200);
    const clearBody = await clearRes.json() as { rsvps: Record<string, RsvpStatus> };
    expect(clearBody.rsvps["cw-evt-sunrise-river-yoga"]).toBeUndefined();
  });

  test("isolates local RSVP storage per user scope", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };
    saveLocalEventRsvps({ "cw-evt-sunrise-river-yoga": "going" }, storage, "user-a");
    saveLocalEventRsvps({ "cw-evt-downtown-run-club": "interested" }, storage, "user-b");

    expect(loadLocalEventRsvps(storage, "user-a")).toEqual({ "cw-evt-sunrise-river-yoga": "going" });
    expect(loadLocalEventRsvps(storage, "user-b")).toEqual({ "cw-evt-downtown-run-club": "interested" });
  });

  test("consolidates local events with synced calendar appointments chronologically and formats agenda times", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };

    saveSyncedCalendarAppointments(
      [
        {
          id: "appt-1",
          title: "Physical Therapy Check-in",
          localDate: "2026-12-09",
          startTime: "09:30",
          calendarName: "Google Calendar",
          location: "Downtown Clinic",
        },
        {
          id: "appt-2",
          title: "Evening Walk with Sam",
          localDate: "2026-12-10",
          startTime: "18:15",
          calendarName: "Apple Calendar",
        },
      ],
      storage,
      "user-agenda",
    );

    const loaded = loadSyncedCalendarAppointments(storage, "user-agenda");
    expect(loaded).toHaveLength(2);
    expect(formatAgendaTime("07:00")).toBe("7:00 AM");
    expect(formatAgendaTime("18:15")).toBe("6:15 PM");

    const agenda = buildConsolidatedAgenda({
      todayDateKey: "2026-12-09",
      calendarAppointments: loaded,
      rsvps: { "cw-evt-sunrise-river-yoga": "going" },
      maxItems: 4,
    });
    expect(agenda).toHaveLength(4);
    expect(agenda.some((item) => item.source === "calendar" && item.title === "Physical Therapy Check-in")).toBe(true);
    expect(agenda.some((item) => item.source === "local-event" && item.rsvpStatus === "going")).toBe(true);
    // Chronological order: 08:00 local event on Dec 9 comes before 09:30 calendar appointment on Dec 9.
    expect(agenda[0].startTime).toBe("08:00");
    expect(agenda[1].startTime).toBe("09:30");
  });
});
