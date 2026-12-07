import { cookies } from "next/headers";
import { createSchemaHealer, handleApiError, NO_STORE_HEADERS, parseJsonObject } from "../../../../lib/api-error";
import { sql } from "../../../../lib/db";
import { isSafeExternalIcsUrl, parseIcsFeed } from "../../../../lib/ics-parser";
import { SESSION_COOKIE, verifySessionToken } from "../../../../lib/session";

const MAX_ICS_BYTES = 512 * 1024;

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

export async function POST(request: Request) {
  try {
    const parsed = await parseJsonObject(request, "Invalid ICS sync request body.", MAX_ICS_BYTES);
    if (!parsed.ok) return parsed.response;

    const body = parsed.body as {
      icsUrl?: unknown;
      icsContent?: unknown;
      calendarName?: unknown;
      timezone?: unknown;
      anchorDateKey?: unknown;
    };

    const calendarName =
      typeof body.calendarName === "string" && body.calendarName.trim()
        ? body.calendarName.trim().slice(0, 80)
        : undefined;
    const timezone = typeof body.timezone === "string" ? body.timezone.trim() : undefined;
    const anchorDateKey = typeof body.anchorDateKey === "string" ? body.anchorDateKey.trim() : undefined;

    let rawIcs = "";
    let storedUrl: string | null = null;

    if (typeof body.icsContent === "string" && body.icsContent.trim()) {
      rawIcs = body.icsContent;
    } else if (typeof body.icsUrl === "string" && body.icsUrl.trim()) {
      const checked = isSafeExternalIcsUrl(body.icsUrl);
      if (!checked.ok) {
        return Response.json({ error: checked.error }, { status: 400, headers: NO_STORE_HEADERS });
      }
      storedUrl = checked.url.toString();

      let feedResponse: Response;
      try {
        feedResponse = await fetch(storedUrl, {
          headers: { Accept: "text/calendar, text/plain;q=0.9, */*;q=0.1" },
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
      } catch {
        return Response.json(
          { error: "Unable to reach that ICS feed URL. Check the link and try again." },
          { status: 502, headers: NO_STORE_HEADERS },
        );
      }

      if (!feedResponse.ok) {
        return Response.json(
          { error: `ICS feed returned HTTP ${feedResponse.status}.` },
          { status: 502, headers: NO_STORE_HEADERS },
        );
      }

      rawIcs = await feedResponse.text();
      if (Buffer.byteLength(rawIcs, "utf8") > MAX_ICS_BYTES) {
        return Response.json({ error: "ICS feed exceeds 512 KB size limit." }, { status: 413, headers: NO_STORE_HEADERS });
      }
    } else {
      return Response.json(
        { error: "Provide either an ICS feed URL (icsUrl) or raw ICS file content (icsContent)." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    if (!rawIcs.includes("BEGIN:VCALENDAR") && !rawIcs.includes("BEGIN:VEVENT")) {
      return Response.json(
        { error: "The provided feed does not appear to be a valid iCalendar (.ics) file." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const appointments = parseIcsFeed(rawIcs, {
      calendarName,
      timeZone: timezone,
      anchorDateKey,
    });

    const userId = await sessionUserId();
    if (userId) {
      const eventsJson = JSON.stringify(appointments);
      const resolvedName = calendarName ?? appointments[0]?.calendarName ?? "ICS Calendar";
      try {
        await withCalendarSchemaHeal(
          () => sql`INSERT INTO user_calendar_sync (user_id, ics_url, ics_calendar_name, ics_events, synced_at, updated_at)
            VALUES (${userId}, ${storedUrl}, ${resolvedName}, ${eventsJson}::jsonb, NOW(), NOW())
            ON CONFLICT (user_id) DO UPDATE SET
              ics_url = COALESCE(EXCLUDED.ics_url, user_calendar_sync.ics_url),
              ics_calendar_name = EXCLUDED.ics_calendar_name,
              ics_events = EXCLUDED.ics_events,
              synced_at = NOW(),
              updated_at = NOW()`,
        );
      } catch (dbError) {
        // Return parsed events cleanly even if optional DB persistence is unavailable.
        console.error("[api:calendar/ics:persist]", dbError instanceof Error ? dbError.name : "unknown");
      }
    }

    return Response.json(
      {
        ok: true,
        count: appointments.length,
        icsUrl: storedUrl,
        calendarName: calendarName ?? appointments[0]?.calendarName ?? "ICS Calendar",
        appointments,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "calendar/ics", "Unable to parse ICS feed right now.");
  }
}
