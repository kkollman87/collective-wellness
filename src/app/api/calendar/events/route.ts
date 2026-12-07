import { cookies } from "next/headers";
import { createSchemaHealer, handleApiError, NO_STORE_HEADERS, parseJsonObject } from "../../../../lib/api-error";
import type { CalendarAppointment } from "../../../../lib/calendar-agenda";
import { sql } from "../../../../lib/db";
import { SESSION_COOKIE, verifySessionToken } from "../../../../lib/session";

type CalendarSyncRow = {
  google_connected: boolean;
  google_events: CalendarAppointment[] | null;
  ics_url: string | null;
  ics_calendar_name: string | null;
  ics_events: CalendarAppointment[] | null;
  synced_at: string | null;
};

const withCalendarSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS user_calendar_sync (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    google_connected BOOLEAN NOT NULL DEFAULT FALSE,
    google_events JSONB NOT NULL DEFAULT '[]'::jsonb,
    ics_url TEXT,
    ics_calendar_name TEXT,
    ics_events JSONB NOT NULL DEFAULT '[]'::jsonb,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
});

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

function mergeAppointments(row?: CalendarSyncRow): CalendarAppointment[] {
  const google = Array.isArray(row?.google_events) ? row.google_events : [];
  const ics = Array.isArray(row?.ics_events) ? row.ics_events : [];
  const deduped = new Map<string, CalendarAppointment>();
  for (const item of [...google, ...ics]) {
    if (item && typeof item.id === "string" && typeof item.title === "string") {
      deduped.set(item.id, item);
    }
  }
  return [...deduped.values()].sort((a, b) =>
    a.localDate === b.localDate ? a.startTime.localeCompare(b.startTime) : a.localDate.localeCompare(b.localDate),
  );
}

export async function GET() {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json({ error: "Sign in to load synced calendars." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const rows = (await withCalendarSchemaHeal(
      () => sql`SELECT
          google_connected,
          google_events,
          ics_url,
          ics_calendar_name,
          ics_events,
          synced_at::text AS synced_at
        FROM user_calendar_sync
        WHERE user_id = ${userId}
        LIMIT 1`,
    )) as CalendarSyncRow[];

    const row = rows[0];
    const appointments = mergeAppointments(row);
    const connectedProviders: Array<"google" | "ics"> = [];
    if (row?.google_connected) connectedProviders.push("google");
    if (row?.ics_url || (Array.isArray(row?.ics_events) && row.ics_events.length > 0)) {
      connectedProviders.push("ics");
    }

    return Response.json(
      {
        connectedProviders,
        googleConnected: Boolean(row?.google_connected),
        icsUrl: row?.ics_url ?? null,
        icsCalendarName: row?.ics_calendar_name ?? null,
        syncedAt: row?.synced_at ?? null,
        appointments,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "calendar/events/GET", "Unable to load synced calendars right now.");
  }
}

export async function DELETE(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json({ error: "Sign in to manage synced calendars." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const url = new URL(request.url);
    let provider = url.searchParams.get("provider");
    if (!provider) {
      const parsed = await parseJsonObject(request).catch(() => null);
      if (parsed && parsed.ok && typeof parsed.body.provider === "string") {
        provider = parsed.body.provider;
      }
    }

    if (provider === "google") {
      await withCalendarSchemaHeal(
        () => sql`UPDATE user_calendar_sync
          SET google_connected = FALSE, google_events = '[]'::jsonb, updated_at = NOW()
          WHERE user_id = ${userId}`,
      );
    } else if (provider === "ics") {
      await withCalendarSchemaHeal(
        () => sql`UPDATE user_calendar_sync
          SET ics_url = NULL, ics_calendar_name = NULL, ics_events = '[]'::jsonb, updated_at = NOW()
          WHERE user_id = ${userId}`,
      );
    } else {
      await withCalendarSchemaHeal(() => sql`DELETE FROM user_calendar_sync WHERE user_id = ${userId}`);
    }

    return Response.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleApiError(error, "calendar/events/DELETE", "Unable to clear calendar sync right now.");
  }
}
