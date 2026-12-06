import { cookies } from "next/headers";
import { createSchemaHealer, handleApiError, NO_STORE_HEADERS, parseJsonObject } from "../../../lib/api-error";
import { sql } from "../../../lib/db";
import {
  buildCuratedCommunityEvents,
  EVENT_CATEGORIES,
  filterCommunityEvents,
  isValidRsvpStatus,
  NEIGHBORHOOD_TAGS,
  validateRsvpInput,
  type RsvpStatus,
} from "../../../lib/events";
import { getZonedDateKey, isValidDateKey } from "../../../lib/habits";
import { isValidTimezone } from "../../../lib/onboarding-profile";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";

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
});

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

async function loadUserRsvps(userId: string): Promise<Record<string, RsvpStatus>> {
  const rows = await withEventsSchemaHeal(
    () => sql`SELECT event_id, status FROM event_rsvps WHERE user_id = ${userId} AND status <> 'none'`,
  ) as Array<{ event_id: string; status: string }>;

  const result: Record<string, RsvpStatus> = {};
  for (const row of rows) {
    if (isValidRsvpStatus(row.status) && row.status !== "none") {
      result[row.event_id] = row.status;
    }
  }
  return result;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
  const startDate = url.searchParams.get("startDate");
  const endDate = url.searchParams.get("endDate");
  const category = url.searchParams.get("category");
  const neighborhood = url.searchParams.get("neighborhood");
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

  const timezone = tzParam && isValidTimezone(tzParam) ? tzParam.trim() : "UTC";
  const anchorDateKey = getZonedDateKey(new Date(), timezone);
  const userId = await sessionUserId();

  let rsvps: Record<string, RsvpStatus> = {};
  if (userId) {
    try {
      rsvps = await loadUserRsvps(userId);
    } catch {
      rsvps = {};
    }
  }

  const validRsvpFilter =
    rsvpParam === "going" || rsvpParam === "interested" || rsvpParam === "saved" ? rsvpParam : "all";

  const catalog = buildCuratedCommunityEvents(anchorDateKey);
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

async function saveEventRsvp(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return Response.json({ error: "Sign in to save event RSVPs." }, { status: 401, headers: NO_STORE_HEADERS });

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;
    const validated = validateRsvpInput(parsed.body);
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
    return handleApiError(error, "events/save", "Unable to save RSVP right now.");
  }
}

export async function POST(request: Request) {
  return saveEventRsvp(request);
}

export async function PATCH(request: Request) {
  return saveEventRsvp(request);
}
