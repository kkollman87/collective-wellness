import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EVENT_CATEGORIES,
  type CommunityLocation,
  type EventWithRsvp,
  type RsvpStatus,
} from "../../src/lib/events";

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

type StoredRsvpRow = {
  user_id: string;
  event_id: string;
  status: RsvpStatus;
  event_title: string | null;
  event_date: string | null;
};

const neon = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000001123" as string | null,
  communityLocations: new Map<string, StoredCommunityRow>(),
  rsvps: new Map<string, StoredRsvpRow>(),
  schemaMissingOnce: false,
  schemaCreatedTables: [] as string[],
  forcePoolError: false,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "cw_session" && neon.sessionUserId ? { value: "cw-1123-session-token" } : undefined,
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && neon.sessionUserId ? { sub: neon.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/db")>();
  return {
    ...actual,
    sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?").replace(/\s+/g, " ").trim();

      if (neon.forcePoolError) {
        const err = new Error("too many connections for role") as Error & { code?: string };
        err.code = "53300";
        throw err;
      }

      if (q.startsWith("CREATE TABLE IF NOT EXISTS")) {
        neon.schemaCreatedTables.push(q);
        return [];
      }
      if (q.startsWith("CREATE INDEX IF NOT EXISTS")) {
        return [];
      }

      if (neon.schemaMissingOnce && q.includes("user_community_locations")) {
        neon.schemaMissingOnce = false;
        const err = new Error('relation "user_community_locations" does not exist') as Error & { code?: string };
        err.code = "42P01";
        throw err;
      }

      if (q.startsWith("SELECT event_id, status FROM event_rsvps")) {
        const userId = String(values[0]);
        return Array.from(neon.rsvps.values())
          .filter((r) => r.user_id === userId && r.status !== "none")
          .map((r) => ({ event_id: r.event_id, status: r.status }));
      }

      if (q.startsWith("INSERT INTO event_rsvps")) {
        const [userId, eventId, status, eventTitle, eventDate] = values as [
          string,
          string,
          RsvpStatus,
          string | null,
          string | null,
        ];
        neon.rsvps.set(`${userId}:${eventId}`, {
          user_id: userId,
          event_id: eventId,
          status,
          event_title: eventTitle,
          event_date: eventDate,
        });
        return [];
      }

      if (q.startsWith("SELECT location_label, city, state, zip, latitude, longitude, source")) {
        const userId = String(values[0]);
        const row = neon.communityLocations.get(userId);
        return row ? [row] : [];
      }

      if (q.startsWith("INSERT INTO user_community_locations")) {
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
        neon.communityLocations.set(userId, {
          user_id: userId,
          location_label: locationLabel,
          city,
          state,
          zip,
          latitude,
          longitude,
          source,
          updated_at: "2026-12-23T00:00:00.000Z",
        });
        return [];
      }

      if (q.startsWith("DELETE FROM user_community_locations")) {
        const userId = String(values[0]);
        neon.communityLocations.delete(userId);
        return [];
      }

      return [];
    },
  };
});

import { GET, PATCH, POST } from "../../src/app/api/events/route";

describe("CW-1123 Community Location Filter Integration — GPS Reverse Geocoding, Manual Search & Neon Persistence", () => {
  const originalGeocoderUrl = process.env.COMMUNITY_REVERSE_GEOCODER_URL;

  beforeEach(() => {
    neon.sessionUserId = "00000000-0000-4000-8000-000000001123";
    neon.communityLocations.clear();
    neon.rsvps.clear();
    neon.schemaMissingOnce = false;
    neon.schemaCreatedTables = [];
    neon.forcePoolError = false;
    delete process.env.COMMUNITY_REVERSE_GEOCODER_URL;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    if (originalGeocoderUrl === undefined) {
      delete process.env.COMMUNITY_REVERSE_GEOCODER_URL;
    } else {
      process.env.COMMUNITY_REVERSE_GEOCODER_URL = originalGeocoderUrl;
    }
  });

  it("reverse-geocodes GPS coordinates (metro lookup, remote geocoder, and coordinate fallback) and persists in Neon PostgreSQL", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-23T15:00:00.000Z"));

    // 1. GPS coordinates within deterministic metro range (Denver, CO)
    const denverRes = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_community",
          latitude: 39.7392,
          longitude: -104.9903,
          timezone: "UTC",
        }),
      }),
    );
    expect(denverRes.status).toBe(200);
    const denverBody = (await denverRes.json()) as {
      ok: boolean;
      communityLocation: CommunityLocation;
      events: EventWithRsvp[];
    };
    expect(denverBody.ok).toBe(true);
    expect(denverBody.communityLocation).toMatchObject({
      label: "Denver, CO",
      city: "Denver",
      state: "CO",
      source: "gps",
    });
    expect(denverBody.events).toHaveLength(10);
    expect(new Set(denverBody.events.map((e) => e.category))).toEqual(new Set(EVENT_CATEGORIES));
    expect(denverBody.events.every((e) => e.community === "Denver, CO")).toBe(true);

    // Persisted Neon row matches
    const storedDenver = neon.communityLocations.get(neon.sessionUserId!);
    expect(storedDenver).toMatchObject({
      location_label: "Denver, CO",
      source: "gps",
      city: "Denver",
      state: "CO",
    });

    // 2. Remote GPS coordinates outside major metro radius fall back cleanly to coordinate label when no remote geocoder is configured
    const remoteFallbackRes = await PATCH(
      new Request("http://localhost/api/events", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_community",
          latitude: 46.8721,
          longitude: -113.994,
          timezone: "UTC",
        }),
      }),
    );
    expect(remoteFallbackRes.status).toBe(200);
    const remoteFallbackBody = (await remoteFallbackRes.json()) as {
      communityLocation: CommunityLocation;
      events: EventWithRsvp[];
    };
    expect(remoteFallbackBody.communityLocation.label).toBe("Near 46.872, -113.994");
    expect(remoteFallbackBody.communityLocation.source).toBe("gps");
    expect(remoteFallbackBody.events.every((e) => e.community === "Near 46.872, -113.994")).toBe(true);

    // 3. When COMMUNITY_REVERSE_GEOCODER_URL is configured, remote coordinates resolve via reverse geocoder
    process.env.COMMUNITY_REVERSE_GEOCODER_URL = "https://geocoder.example.test/reverse";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            address: { city: "Missoula", state: "MT", postcode: "59801-1234" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const remoteResolvedRes = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_community",
          latitude: 46.8721,
          longitude: -113.994,
          timezone: "UTC",
        }),
      }),
    );
    expect(remoteResolvedRes.status).toBe(200);
    const remoteResolvedBody = (await remoteResolvedRes.json()) as {
      communityLocation: CommunityLocation;
      events: EventWithRsvp[];
    };
    expect(remoteResolvedBody.communityLocation).toMatchObject({
      label: "Missoula, MT",
      city: "Missoula",
      state: "MT",
      zip: "59801",
      source: "gps",
    });
    expect(remoteResolvedBody.events.every((e) => e.community === "Missoula, MT")).toBe(true);

    // 4. Remote reverse geocoder failure gracefully falls back to coordinate label without erroring
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("geocoder network timeout");
      }),
    );
    const timeoutFallbackRes = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_community",
          latitude: 46.8721,
          longitude: -113.994,
          timezone: "UTC",
        }),
      }),
    );
    expect(timeoutFallbackRes.status).toBe(200);
    const timeoutBody = (await timeoutFallbackRes.json()) as { communityLocation: CommunityLocation };
    expect(timeoutBody.communityLocation.label).toBe("Near 46.872, -113.994");

    // 5. Out-of-bounds GPS coordinates are rejected with 400
    const badPost = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_community", latitude: 95, longitude: -104 }),
      }),
    );
    expect(badPost.status).toBe(400);

    const badGet = await GET(new Request("http://localhost/api/events?lat=40&lng=200"));
    expect(badGet.status).toBe(400);
  });

  it("resolves manual city, state, and ZIP inputs, applies active location across all 6 event categories, and isolates per-user Neon rows", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-23T15:00:00.000Z"));

    const manualCases: Array<{ input: string; expectedLabel: string; expectedState: string; expectedZip: string }> = [
      { input: "78701", expectedLabel: "Austin, TX 78701", expectedState: "TX", expectedZip: "78701" },
      { input: "59715", expectedLabel: "ZIP 59715", expectedState: "", expectedZip: "59715" },
      { input: "CO", expectedLabel: "CO", expectedState: "CO", expectedZip: "" },
      { input: "Santa Fe, NM", expectedLabel: "Santa Fe, NM", expectedState: "NM", expectedZip: "" },
      { input: "Portland, OR", expectedLabel: "Portland, OR", expectedState: "OR", expectedZip: "97201" },
    ];

    for (const tc of manualCases) {
      const res = await POST(
        new Request("http://localhost/api/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "set_community", query: tc.input, timezone: "UTC" }),
        }),
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as { communityLocation: CommunityLocation };
      expect(body.communityLocation.label).toBe(tc.expectedLabel);
      expect(body.communityLocation.state).toBe(tc.expectedState);
      expect(body.communityLocation.zip).toBe(tc.expectedZip);
      expect(body.communityLocation.source).toBe("manual");
    }

    // Active persisted community for User A is now "Portland, OR".
    // Query EVERY canonical event category and confirm Neon-persisted community applies uniformly.
    for (const category of EVENT_CATEGORIES) {
      const catRes = await GET(
        new Request(`http://localhost/api/events?category=${encodeURIComponent(category)}&timezone=UTC`),
      );
      expect(catRes.status).toBe(200);
      const catBody = (await catRes.json()) as {
        communityLocation: CommunityLocation | null;
        events: EventWithRsvp[];
      };
      expect(catBody.communityLocation?.label).toBe("Portland, OR");
      expect(catBody.events.length).toBeGreaterThanOrEqual(1);
      expect(catBody.events.every((e) => e.category === category)).toBe(true);
      expect(catBody.events.every((e) => e.community === "Portland, OR")).toBe(true);
      expect(catBody.events.every((e) => e.location.includes("Portland, OR"))).toBe(true);
      expect(catBody.events.every((e) => e.source.includes("Portland, OR"))).toBe(true);
    }

    // Persist an RSVP alongside the active Community and verify combined hydration
    const rsvpRes = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: "cw-evt-sunrise-river-yoga",
          status: "going",
          eventTitle: "Sunrise Mobility & Flow by the River",
          eventDate: "2026-12-23",
        }),
      }),
    );
    expect(rsvpRes.status).toBe(200);

    const combinedRes = await GET(new Request("http://localhost/api/events?rsvp=going&timezone=UTC"));
    expect(combinedRes.status).toBe(200);
    const combinedBody = (await combinedRes.json()) as {
      communityLocation: CommunityLocation | null;
      events: EventWithRsvp[];
    };
    expect(combinedBody.communityLocation?.label).toBe("Portland, OR");
    expect(combinedBody.events).toHaveLength(1);
    expect(combinedBody.events[0].community).toBe("Portland, OR");
    expect(combinedBody.events[0].rsvpStatus).toBe("going");

    // Multi-user Neon isolation: User B sets "Seattle, WA" without affecting User A's "Portland, OR"
    const userAId = neon.sessionUserId!;
    const userBId = "00000000-0000-4000-8000-000000001124";
    neon.sessionUserId = userBId;

    const userBPost = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_community", query: "Seattle, WA", timezone: "UTC" }),
      }),
    );
    expect(userBPost.status).toBe(200);

    const userBGet = await GET(new Request("http://localhost/api/events?timezone=UTC"));
    const userBBody = (await userBGet.json()) as { communityLocation: CommunityLocation | null };
    expect(userBBody.communityLocation?.label).toBe("Seattle, WA");

    // Switch back to User A and confirm "Portland, OR" is intact, then clear it
    neon.sessionUserId = userAId;
    const userAGet = await GET(new Request("http://localhost/api/events?timezone=UTC"));
    const userABody = (await userAGet.json()) as { communityLocation: CommunityLocation | null };
    expect(userABody.communityLocation?.label).toBe("Portland, OR");

    const clearA = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear_community", timezone: "UTC" }),
      }),
    );
    expect(clearA.status).toBe(200);
    expect(neon.communityLocations.has(userAId)).toBe(false);
    expect(neon.communityLocations.get(userBId)?.location_label).toBe("Seattle, WA");
  });

  it("auto-heals missing user_community_locations table (42P01), enforces 401/503 contracts, and replaces Neighborhoods UI with Community selector", async () => {
    // 1. Auto-heal 42P01 schema drift cleanly without returning 500
    neon.schemaMissingOnce = true;
    const healRes = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_community", query: "Asheville, NC", timezone: "UTC" }),
      }),
    );
    expect(healRes.status).toBe(200);
    expect(healRes.headers.get("Cache-Control")).toContain("no-store");
    expect(neon.schemaCreatedTables.some((q) => q.includes("user_community_locations"))).toBe(true);
    expect(neon.communityLocations.get(neon.sessionUserId!)?.location_label).toBe("Asheville, NC");

    // 2. DB pool saturation maps to structured 503 (never unhandled 500)
    neon.forcePoolError = true;
    const busyRes = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_community", query: "Denver, CO" }),
      }),
    );
    expect(busyRes.status).toBe(503);
    expect(busyRes.headers.get("Cache-Control")).toContain("no-store");

    // 3. Unauthenticated mutations return 401
    neon.forcePoolError = false;
    neon.sessionUserId = null;
    const unauthRes = await PATCH(
      new Request("http://localhost/api/events", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_community", query: "Denver, CO" }),
      }),
    );
    expect(unauthRes.status).toBe(401);

    // 4. Verify EventCalendar replaces Neighborhoods filter UI with Community selector controls
    const calendarSrc = fs.readFileSync(
      path.resolve(__dirname, "../../src/components/events/event-calendar.tsx"),
      "utf8",
    );
    expect(calendarSrc).not.toContain('aria-label="Filter by neighborhood"');
    expect(calendarSrc).not.toContain("NEIGHBORHOOD_TAGS");
    expect(calendarSrc).toContain('data-testid="community-selector"');
    expect(calendarSrc).toContain('data-testid="community-gps-btn"');
    expect(calendarSrc).toContain('data-testid="community-location-input"');
    expect(calendarSrc).toContain('data-testid="community-gps-error"');
  });
});
