import { cookies } from "next/headers";
import { createSchemaHealer, handleApiError, NO_STORE_HEADERS, parseJsonObject } from "../../../lib/api-error";
import { sql } from "../../../lib/db";
import {
  buildCuratedCommunityEvents,
  EVENT_CATEGORIES,
  filterCommunityEvents,
  isValidRsvpStatus,
  NEIGHBORHOOD_TAGS,
  normalizeCommunityLocation,
  resolveCommunityLocation,
  reverseGeocodeCoordinates,
  validateRsvpInput,
  type CommunityLocation,
  type RsvpStatus,
} from "../../../lib/events";
import { getZonedDateKey, isValidDateKey } from "../../../lib/habits";
import { isValidTimezone } from "../../../lib/onboarding-profile";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";

type CommunityLocationRow = {
  location_label: string;
  city: string;
  state: string;
  zip: string;
  latitude: number | null;
  longitude: number | null;
  source: string;
  updated_at: string | null;
};

const withEventsSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS event_rsvps (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'going',
    event_title TEXT,
    event_date DATE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, event_id),
    CHECK (status IN ('going', 'interested', 'none'))
  )`;
  await sql`CREATE INDEX IF NOT EXISTS event_rsvps_user_status_idx ON event_rsvps (user_id, status)`;
  await sql`CREATE TABLE IF NOT EXISTS user_community_locations (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    location_label TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT '',
    zip TEXT NOT NULL DEFAULT '',
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    source TEXT NOT NULL DEFAULT 'manual',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
});

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

async function loadUserRsvps(userId: string): Promise<Record<string, RsvpStatus>> {
  const rows = (await withEventsSchemaHeal(
    () => sql`SELECT event_id, status FROM event_rsvps WHERE user_id = ${userId} AND status <> 'none'`,
  )) as Array<{ event_id: string; status: string }>;

  const result: Record<string, RsvpStatus> = {};
  for (const row of rows) {
    if (isValidRsvpStatus(row.status) && row.status !== "none") {
      result[row.event_id] = row.status;
    }
  }
  return result;
}

async function loadUserCommunityLocation(userId: string): Promise<CommunityLocation | null> {
  const rows = (await withEventsSchemaHeal(
    () => sql`SELECT location_label, city, state, zip, latitude, longitude, source, updated_at::text AS updated_at
      FROM user_community_locations
      WHERE user_id = ${userId}
      LIMIT 1`,
  )) as CommunityLocationRow[];

  const row = rows[0];
  if (!row || typeof row.location_label !== "string" || !row.location_label.trim()) return null;

  return normalizeCommunityLocation({
    label: row.location_label,
    city: row.city,
    state: row.state,
    zip: row.zip,
    latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null,
    longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null,
    source: row.source,
    updatedAt: row.updated_at,
  });
}

async function persistUserCommunityLocation(userId: string, location: CommunityLocation): Promise<void> {
  await withEventsSchemaHeal(
    () => sql`INSERT INTO user_community_locations (
        user_id, location_label, city, state, zip, latitude, longitude, source, updated_at
      )
      VALUES (
        ${userId},
        ${location.label},
        ${location.city},
        ${location.state},
        ${location.zip},
        ${location.latitude},
        ${location.longitude},
        ${location.source},
        NOW()
      )
      ON CONFLICT (user_id) DO UPDATE SET
        location_label = EXCLUDED.location_label,
        city = EXCLUDED.city,
        state = EXCLUDED.state,
        zip = EXCLUDED.zip,
        latitude = EXCLUDED.latitude,
        longitude = EXCLUDED.longitude,
        source = EXCLUDED.source,
        updated_at = NOW()`,
  );
}

/**
 * Resolves GPS coordinates to a CommunityLocation: checks our deterministic metro database first,
 * and if remote & reverse geocoder URL is explicitly configured, falls back to Nominatim reverse lookup.
 */
async function reverseGeocodeWithOptionalRemote(lat: number, lng: number): Promise<CommunityLocation | null> {
  const local = reverseGeocodeCoordinates(lat, lng);
  if (!local) return null;
  if (local.city || !process.env.COMMUNITY_REVERSE_GEOCODER_URL) return local;

  try {
    const endpoint = new URL(process.env.COMMUNITY_REVERSE_GEOCODER_URL);
    endpoint.searchParams.set("lat", String(lat));
    endpoint.searchParams.set("lon", String(lng));
    endpoint.searchParams.set("format", "jsonv2");
    const response = await fetch(endpoint, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
      headers: { Accept: "application/json", "User-Agent": "CollectiveWellness/1.0 (community locator)" },
    });
    if (!response.ok) return local;
    const data = (await response.json()) as {
      address?: { city?: string; town?: string; village?: string; state?: string; postcode?: string };
    };
    const city = data.address?.city || data.address?.town || data.address?.village || "";
    const state = data.address?.state || "";
    const zip = data.address?.postcode?.slice(0, 5) || "";
    if (city) {
      const label = state ? `${city}, ${state}` : city;
      return {
        label,
        city,
        state,
        zip,
        latitude: local.latitude,
        longitude: local.longitude,
        source: "gps",
        updatedAt: new Date().toISOString(),
      };
    }
  } catch {
    /* keep deterministic coordinate fallback */
  }
  return local;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const startDate = url.searchParams.get("startDate");
    const endDate = url.searchParams.get("endDate");
    const category = url.searchParams.get("category");
    const communityParam = url.searchParams.get("community");
    const neighborhood = url.searchParams.get("neighborhood");
    const latParam = url.searchParams.get("lat");
    const lngParam = url.searchParams.get("lng");
    const rsvpParam = url.searchParams.get("rsvp");
    const query = url.searchParams.get("q");
    const tzParam = url.searchParams.get("timezone");

    if (startDate && !isValidDateKey(startDate)) {
      return Response.json({ error: "startDate must be a valid YYYY-MM-DD date." }, { status: 400, headers: NO_STORE_HEADERS });
    }
    if (endDate && !isValidDateKey(endDate)) {
      return Response.json({ error: "endDate must be a valid YYYY-MM-DD date." }, { status: 400, headers: NO_STORE_HEADERS });
    }
    if (startDate && endDate && startDate > endDate) {
      return Response.json({ error: "startDate cannot be after endDate." }, { status: 400, headers: NO_STORE_HEADERS });
    }

    let explicitLocation: CommunityLocation | null = null;
    if (latParam !== null || lngParam !== null) {
      const lat = Number(latParam);
      const lng = Number(lngParam);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        return Response.json({ error: "lat and lng must be valid geographic coordinates." }, { status: 400, headers: NO_STORE_HEADERS });
      }
      explicitLocation = await reverseGeocodeWithOptionalRemote(lat, lng);
    } else if (communityParam && communityParam.trim()) {
      explicitLocation = resolveCommunityLocation(communityParam, "manual");
    }

    const timezone = tzParam && isValidTimezone(tzParam) ? tzParam.trim() : "UTC";
    const anchorDateKey = getZonedDateKey(new Date(), timezone);
    const userId = await sessionUserId();

    let rsvps: Record<string, RsvpStatus> = {};
    let savedLocation: CommunityLocation | null = null;
    if (userId) {
      try {
        [rsvps, savedLocation] = await Promise.all([
          loadUserRsvps(userId),
          loadUserCommunityLocation(userId),
        ]);
      } catch {
        rsvps = {};
        savedLocation = null;
      }
    }

    const activeCommunity = explicitLocation ?? savedLocation;
    const validRsvpFilter =
      rsvpParam === "going" || rsvpParam === "interested" || rsvpParam === "saved" ? rsvpParam : "all";

    const catalog = buildCuratedCommunityEvents(anchorDateKey, activeCommunity);
    const events = filterCommunityEvents(catalog, {
      startDate,
      endDate,
      category,
      neighborhood,
      rsvpFilter: validRsvpFilter,
      query,
      rsvps,
    });

    return Response.json(
      {
        anchorDateKey,
        timezone,
        communityLocation: activeCommunity,
        events,
        rsvps,
        categories: EVENT_CATEGORIES,
        neighborhoods: NEIGHBORHOOD_TAGS,
        totalCount: events.length,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "events/GET", "Unable to load events right now.");
  }
}

async function handleCommunityMutation(
  userId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const action = typeof body.action === "string" ? body.action.trim() : "set_community";
  const timezone = typeof body.timezone === "string" && isValidTimezone(body.timezone) ? body.timezone.trim() : "UTC";
  const anchorDateKey = getZonedDateKey(new Date(), timezone);

  if (action === "clear_community") {
    await withEventsSchemaHeal(() => sql`DELETE FROM user_community_locations WHERE user_id = ${userId}`);
    const events = buildCuratedCommunityEvents(anchorDateKey, null);
    return Response.json(
      { ok: true, communityLocation: null, events, anchorDateKey },
      { headers: NO_STORE_HEADERS },
    );
  }

  let resolved: CommunityLocation | null = null;
  if (body.latitude !== undefined && body.longitude !== undefined && body.latitude !== null && body.longitude !== null) {
    const lat = Number(body.latitude);
    const lng = Number(body.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return Response.json(
        { error: "latitude and longitude must be valid geographic coordinates." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    resolved = await reverseGeocodeWithOptionalRemote(lat, lng);
  } else {
    const rawQuery =
      typeof body.query === "string"
        ? body.query
        : typeof body.community === "string"
          ? body.community
          : typeof body.location === "string"
            ? body.location
            : "";
    resolved = resolveCommunityLocation(rawQuery, "manual");
  }

  if (!resolved) {
    return Response.json(
      { error: "Enter a valid city, state, ZIP code, or GPS coordinates." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  await persistUserCommunityLocation(userId, resolved);
  const events = buildCuratedCommunityEvents(anchorDateKey, resolved);

  return Response.json(
    {
      ok: true,
      communityLocation: resolved,
      events,
      anchorDateKey,
    },
    { headers: NO_STORE_HEADERS },
  );
}

async function saveEventMutation(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return Response.json({ error: "Sign in to save event RSVPs or community location." }, { status: 401, headers: NO_STORE_HEADERS });

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;

    if (
      body.action === "set_community" ||
      body.action === "clear_community" ||
      (body.eventId === undefined && (body.community !== undefined || body.query !== undefined || body.latitude !== undefined))
    ) {
      return await handleCommunityMutation(userId, body);
    }

    const validated = validateRsvpInput(body);
    if (!validated.ok) {
      return Response.json({ error: validated.error }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const { eventId, status, eventTitle, eventDate } = validated.data;

    await withEventsSchemaHeal(
      () => sql`INSERT INTO event_rsvps (user_id, event_id, status, event_title, event_date, updated_at)
        VALUES (${userId}, ${eventId}, ${status}, ${eventTitle ?? null}, ${eventDate ?? null}::date, NOW())
        ON CONFLICT (user_id, event_id) DO UPDATE SET
          status = EXCLUDED.status,
          event_title = COALESCE(EXCLUDED.event_title, event_rsvps.event_title),
          event_date = COALESCE(EXCLUDED.event_date, event_rsvps.event_date),
          updated_at = NOW()`,
    );

    const rsvps = await loadUserRsvps(userId);

    return Response.json(
      {
        eventId,
        status,
        rsvps,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "events/save", "Unable to save event changes right now.");
  }
}

export async function POST(request: Request) {
  return saveEventMutation(request);
}

export async function PATCH(request: Request) {
  return saveEventMutation(request);
}
