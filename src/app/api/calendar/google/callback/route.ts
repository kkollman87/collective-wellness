import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createSchemaHealer, extractPgCode, NO_STORE_HEADERS } from "../../../../../lib/api-error";
import { sql } from "../../../../../lib/db";
import { normalizeGoogleCalendarEvents, type GoogleCalendarApiEvent } from "../../../../../lib/ics-parser";
import { SESSION_COOKIE, verifySessionToken } from "../../../../../lib/session";

const CALENDAR_OAUTH_COOKIE = "cw_google_cal_oauth";

type CalendarOAuthState = {
  state: string;
  returnTo: string;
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

function redirectWithStatus(origin: string, returnTo: string, param: string, value: string) {
  const base = returnTo.split("#")[0] || "/settings";
  return NextResponse.redirect(new URL(`${base}?${param}=${encodeURIComponent(value)}#calendar`, origin));
}

export async function GET(request: Request) {
  let requestUrl: URL;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return Response.json({ error: "Invalid callback URL." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  let oauth: CalendarOAuthState | null = null;
  try {
    const store = await cookies();
    const rawState = store.get(CALENDAR_OAUTH_COOKIE)?.value;
    store.set(CALENDAR_OAUTH_COOKIE, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });

    try {
      const parsed = rawState ? (JSON.parse(rawState) as Partial<CalendarOAuthState>) : null;
      if (parsed && typeof parsed.state === "string" && typeof parsed.returnTo === "string") {
        oauth = { state: parsed.state, returnTo: parsed.returnTo };
      }
    } catch {
      /* invalid cookie JSON */
    }

    const returnTo = oauth?.returnTo ?? "/settings#calendar";
    const claims = verifySessionToken(store.get(SESSION_COOKIE)?.value);
    if (!claims) {
      return NextResponse.redirect(new URL("/sign-in?mode=sign-in", requestUrl.origin));
    }

    const state = requestUrl.searchParams.get("state");
    const code = requestUrl.searchParams.get("code");
    if (
      !oauth ||
      !state ||
      state !== oauth.state ||
      !code ||
      !process.env.GOOGLE_CLIENT_ID ||
      !process.env.GOOGLE_CLIENT_SECRET
    ) {
      return redirectWithStatus(requestUrl.origin, returnTo, "calendarError", "google-calendar-verification-failed");
    }

    const redirectUri =
      process.env.GOOGLE_CALENDAR_REDIRECT_URI ||
      new URL("/api/calendar/google/callback", requestUrl.origin).toString();

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    const tokenData = (await tokenRes.json().catch(() => ({}))) as { access_token?: string };
    if (!tokenRes.ok || !tokenData.access_token) {
      return redirectWithStatus(requestUrl.origin, returnTo, "calendarError", "google-calendar-token-failed");
    }

    const now = new Date();
    const horizon = new Date(now.getTime() + 14 * 86_400_000);
    const eventsUrl = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
    eventsUrl.search = new URLSearchParams({
      singleEvents: "true",
      orderBy: "startTime",
      timeMin: now.toISOString(),
      timeMax: horizon.toISOString(),
      maxResults: "25",
    }).toString();

    const eventsRes = await fetch(eventsUrl, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    const eventsPayload = (await eventsRes.json().catch(() => ({}))) as {
      items?: GoogleCalendarApiEvent[];
      timeZone?: string;
    };

    const normalized = normalizeGoogleCalendarEvents(
      Array.isArray(eventsPayload.items) ? eventsPayload.items : [],
      { calendarName: "Google Calendar", timeZone: eventsPayload.timeZone },
    );

    const eventsJson = JSON.stringify(normalized);
    await withCalendarSchemaHeal(
      () => sql`INSERT INTO user_calendar_sync (user_id, google_connected, google_events, synced_at, updated_at)
        VALUES (${claims.sub}, TRUE, ${eventsJson}::jsonb, NOW(), NOW())
        ON CONFLICT (user_id) DO UPDATE SET
          google_connected = TRUE,
          google_events = EXCLUDED.google_events,
          synced_at = NOW(),
          updated_at = NOW()`,
    );

    return redirectWithStatus(requestUrl.origin, returnTo, "calendarSynced", "google");
  } catch (error) {
    console.error("Google Calendar callback failed.", extractPgCode(error) ?? (error instanceof Error ? error.name : "unknown"));
    return redirectWithStatus(requestUrl.origin, oauth?.returnTo ?? "/settings#calendar", "calendarError", "google-calendar-failed");
  }
}
