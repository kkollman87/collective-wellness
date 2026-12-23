import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  buildCuratedCommunityEvents,
  EVENT_CATEGORIES,
  filterCommunityEvents,
  loadLocalCommunityLocation,
  loadLocalEventRsvps,
  NEIGHBORHOOD_TAGS,
  resolveCommunityLocation,
  reverseGeocodeCoordinates,
  saveLocalCommunityLocation,
  saveLocalEventRsvps,
  type CommunityLocation,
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

type StoredCommunityRow = {
  user_id: string;
  location_label: string;
  city: string;
  state: string;
  zip: string;
  latitude: number | null;
  longitude: number | null;
  source: string;
  updated_at: string;
};

const dbState = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000040" as string | null,
  rsvps: new Map<string, StoredRsvpRow>(),
  communityLocations: new Map<string, StoredCommunityRow>(),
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

    if (query.startsWith("SELECT location_label, city, state, zip, latitude, longitude, source")) {
      const userId = String(values[0]);
      const row = dbState.communityLocations.get(userId);
      return row ? [row] : [];
    }

    if (query.startsWith("INSERT INTO user_community_locations")) {
      const [userId, locationLabel, city, state, zip, latitude, longitude, source] = values as [
        string,
        string,
        string,
        string,
        string,
        number | null,
        number | null,
        string,
      ];
      dbState.communityLocations.set(userId, {
        user_id: userId,
        location_label: locationLabel,
        city,
        state,
        zip,
        latitude,
        longitude,
        source,
        updated_at: new Date().toISOString(),
      });
      return [];
    }

    if (query.startsWith("DELETE FROM user_community_locations")) {
      const userId = String(values[0]);
      dbState.communityLocations.delete(userId);
      return [];
    }

    return [];
  },
}));

import { GET, PATCH, POST } from "../../src/app/api/events/route";

describe("community event calendar location resolution, filtering, and Neon persistence", () => {
  beforeEach(() => {
    dbState.sessionUserId = "00000000-0000-4000-8000-000000000040";
    dbState.rsvps.clear();
    dbState.communityLocations.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("resolves manual city, state, ZIP code, and GPS coordinates deterministically and applies community across all categories", () => {
    const zipResolved = resolveCommunityLocation("78701", "manual");
    expect(zipResolved).not.toBeNull();
    expect(zipResolved?.city).toBe("Austin");
    expect(zipResolved?.state).toBe("TX");
    expect(zipResolved?.zip).toBe("78701");
    expect(zipResolved?.label).toBe("Austin, TX 78701");
    expect(zipResolved?.source).toBe("manual");

    const cityStateResolved = resolveCommunityLocation("Denver, CO", "manual");
    expect(cityStateResolved?.label).toBe("Denver, CO");
    expect(cityStateResolved?.zip).toBe("80202");

    const customCity = resolveCommunityLocation("Boulder, CO", "manual");
    expect(customCity?.label).toBe("Boulder, CO");
    expect(customCity?.city).toBe("Boulder");
    expect(customCity?.state).toBe("CO");

    expect(resolveCommunityLocation("   ", "manual")).toBeNull();

    // Reverse geocoding GPS coordinates within US metro radius.
    const gpsDenver = reverseGeocodeCoordinates(39.7392, -104.9903);
    expect(gpsDenver).not.toBeNull();
    expect(gpsDenver?.label).toBe("Denver, CO");
    expect(gpsDenver?.source).toBe("gps");
    expect(gpsDenver?.latitude).toBeCloseTo(39.7392, 4);

    // Out-of-metro coordinates gracefully format a coordinate-based community label.
    const gpsRemote = reverseGeocodeCoordinates(46.8721, -113.994);
    expect(gpsRemote).not.toBeNull();
    expect(gpsRemote?.label).toContain("46.87");
    expect(gpsRemote?.source).toBe("gps");

    // Invalid coordinates return null.
    expect(reverseGeocodeCoordinates(120, -104)).toBeNull();
    expect(reverseGeocodeCoordinates(Number.NaN, -104)).toBeNull();

    // Applying a resolved community localizes every event across all 6 categories.
    const localized = buildCuratedCommunityEvents("2026-12-05", zipResolved);
    expect(new Set(localized.map((e) => e.category))).toEqual(new Set(EVENT_CATEGORIES));
    expect(localized.every((e) => e.community === "Austin, TX 78701")).toBe(true);
    expect(localized.every((e) => e.location.includes("Austin, TX 78701"))).toBe(true);
    expect(localized.every((e) => e.source.includes("Austin, TX 78701"))).toBe(true);
  });

  test("filters accurately by inclusive date range, community, neighborhood legacy tag, category tag, and RSVP status", () => {
    const anchor = "2026-12-05";
    const events = buildCuratedCommunityEvents(anchor);

    // Covers all 6 canonical categories and all 6 legacy neighborhood tags.
    expect(new Set(events.map((event) => event.category))).toEqual(new Set(EVENT_CATEGORIES));
    expect(new Set(events.map((event) => event.neighborhood))).toEqual(new Set(NEIGHBORHOOD_TAGS));

    // Inclusive date range [2026-12-05, 2026-12-08] (offsets 0, 1, 2, 3 -> 4 events).
    const firstFourDays = filterCommunityEvents(events, {
      startDate: "2026-12-05",
      endDate: "2026-12-08",
    });
    expect(firstFourDays).toHaveLength(4);
    expect(firstFourDays.every((event) => event.localDate >= "2026-12-05" && event.localDate <= "2026-12-08")).toBe(true);

    // Combined legacy neighborhood + category filter still supported by API.
    const riverfrontClasses = filterCommunityEvents(events, {
      neighborhood: "Riverfront",
      category: "Free community classes",
    });
    expect(riverfrontClasses).toHaveLength(2);
    expect(riverfrontClasses.every((event) => event.neighborhood === "Riverfront" && event.category === "Free community classes")).toBe(true);

    // Community filter matches localized events across categories.
    const denver = resolveCommunityLocation("Denver, CO", "manual");
    const denverEvents = buildCuratedCommunityEvents(anchor, denver);
    const denverClasses = filterCommunityEvents(denverEvents, {
      community: "Denver, CO",
      category: "Free community classes",
    });
    expect(denverClasses).toHaveLength(2);
    expect(denverClasses.every((event) => event.community === "Denver, CO")).toBe(true);

    // RSVP filter with going status increments rsvpCount by 1.
    const goingOnly = filterCommunityEvents(events, {
      rsvpFilter: "going",
      rsvps: { "cw-evt-sunrise-river-yoga": "going", "cw-evt-eastside-farmers-fair": "interested" },
    });
    expect(goingOnly).toHaveLength(1);
    expect(goingOnly[0].id).toBe("cw-evt-sunrise-river-yoga");
    expect(goingOnly[0].rsvpCount).toBe(goingOnly[0].baseRsvpCount + 1);
  });

  test("persists manual and GPS community location in Neon PostgreSQL via /api/events and applies it across all categories", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-05T15:00:00.000Z"));

    // 1. Save manual ZIP code ("78701") -> Austin, TX 78701.
    const manualRes = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_community", query: "78701", timezone: "UTC" }),
      }),
    );
    expect(manualRes.status).toBe(200);
    const manualBody = (await manualRes.json()) as {
      ok: boolean;
      communityLocation: CommunityLocation;
      events: EventWithRsvp[];
    };
    expect(manualBody.ok).toBe(true);
    expect(manualBody.communityLocation.label).toBe("Austin, TX 78701");
    expect(manualBody.communityLocation.source).toBe("manual");
    expect(manualBody.events).toHaveLength(10);
    expect(new Set(manualBody.events.map((e) => e.category))).toEqual(new Set(EVENT_CATEGORIES));
    expect(manualBody.events.every((e) => e.community === "Austin, TX 78701")).toBe(true);

    // 2. Subsequent GET hydrates the persisted Neon community automatically across all categories.
    const hydratedRes = await GET(new Request("http://localhost/api/events?timezone=UTC"));
    expect(hydratedRes.status).toBe(200);
    const hydratedBody = (await hydratedRes.json()) as {
      communityLocation: CommunityLocation | null;
      events: EventWithRsvp[];
    };
    expect(hydratedBody.communityLocation?.label).toBe("Austin, TX 78701");
    expect(hydratedBody.events.every((e) => e.community === "Austin, TX 78701")).toBe(true);

    // 3. Save GPS coordinates via PATCH -> Denver, CO (source: "gps").
    const gpsRes = await PATCH(
      new Request("http://localhost/api/events", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_community",
          latitude: 39.7392,
          longitude: -104.9903,
          timezone: "UTC",
        }),
      }),
    );
    expect(gpsRes.status).toBe(200);
    const gpsBody = (await gpsRes.json()) as { communityLocation: CommunityLocation; events: EventWithRsvp[] };
    expect(gpsBody.communityLocation.label).toBe("Denver, CO");
    expect(gpsBody.communityLocation.source).toBe("gps");
    expect(gpsBody.events.every((e) => e.community === "Denver, CO")).toBe(true);

    // 4. Reject invalid GPS coordinates & empty query with 400.
    const badCoords = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_community", latitude: 999, longitude: -104 }),
      }),
    );
    expect(badCoords.status).toBe(400);

    const emptyQuery = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_community", query: "   " }),
      }),
    );
    expect(emptyQuery.status).toBe(400);

    // 5. Clear community deletes row from Neon and restores default catalog.
    const clearRes = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear_community", timezone: "UTC" }),
      }),
    );
    expect(clearRes.status).toBe(200);
    const clearBody = (await clearRes.json()) as { communityLocation: CommunityLocation | null };
    expect(clearBody.communityLocation).toBeNull();
    expect(dbState.communityLocations.size).toBe(0);

    // 6. Unauthenticated GET still supports ?lat=&lng= reverse geocoding without writing to DB.
    dbState.sessionUserId = null;
    const anonGpsRes = await GET(new Request("http://localhost/api/events?lat=30.2672&lng=-97.7431&timezone=UTC"));
    expect(anonGpsRes.status).toBe(200);
    const anonGpsBody = (await anonGpsRes.json()) as {
      communityLocation: CommunityLocation | null;
      events: EventWithRsvp[];
    };
    expect(anonGpsBody.communityLocation?.label).toBe("Austin, TX");
    expect(anonGpsBody.events.every((e) => e.community === "Austin, TX")).toBe(true);

    // Unauthenticated POST returns 401.
    const unauthPost = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_community", query: "Denver, CO" }),
      }),
    );
    expect(unauthPost.status).toBe(401);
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
    const badCoordsGet = await GET(new Request("http://localhost/api/events?lat=95&lng=10"));
    expect(badCoordsGet.status).toBe(400);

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
    const goingBody = (await goingRes.json()) as { status: RsvpStatus; rsvps: Record<string, RsvpStatus> };
    expect(goingBody.status).toBe("going");
    expect(goingBody.rsvps["cw-evt-sunrise-river-yoga"]).toBe("going");

    // GET with date range + neighborhood + rsvp=going returns the persisted event.
    const filteredRes = await GET(
      new Request(`http://localhost/api/events?startDate=${today}&endDate=${nextWeek}&neighborhood=Riverfront&rsvp=going&timezone=UTC`),
    );
    expect(filteredRes.status).toBe(200);
    const filtered = (await filteredRes.json()) as { events: EventWithRsvp[]; rsvps: Record<string, RsvpStatus> };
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
    const clearBody = (await clearRes.json()) as { rsvps: Record<string, RsvpStatus> };
    expect(clearBody.rsvps["cw-evt-sunrise-river-yoga"]).toBeUndefined();
  });

  test("isolates local RSVP and community location storage per user scope", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
      removeItem: (key: string) => {
        map.delete(key);
      },
    };
    saveLocalEventRsvps({ "cw-evt-sunrise-river-yoga": "going" }, storage, "user-a");
    saveLocalEventRsvps({ "cw-evt-downtown-run-club": "interested" }, storage, "user-b");

    expect(loadLocalEventRsvps(storage, "user-a")).toEqual({ "cw-evt-sunrise-river-yoga": "going" });
    expect(loadLocalEventRsvps(storage, "user-b")).toEqual({ "cw-evt-downtown-run-club": "interested" });

    const denver = resolveCommunityLocation("Denver, CO", "manual");
    const austin = resolveCommunityLocation("78701", "manual");
    saveLocalCommunityLocation(denver, storage, "user-a");
    saveLocalCommunityLocation(austin, storage, "user-b");

    expect(loadLocalCommunityLocation(storage, "user-a")?.label).toBe("Denver, CO");
    expect(loadLocalCommunityLocation(storage, "user-b")?.label).toBe("Austin, TX 78701");

    saveLocalCommunityLocation(null, storage, "user-a");
    expect(loadLocalCommunityLocation(storage, "user-a")).toBeNull();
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
