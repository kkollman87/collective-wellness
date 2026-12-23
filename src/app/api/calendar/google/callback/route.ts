import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { extractPgCode, NO_STORE_HEADERS } from "../../../../../lib/api-error";
import { isHttpsRequest, withCalendarSchemaHeal } from "../../../../../lib/calendar-db";
import {
  buildAndroidCalendarDeepLink,
  CALENDAR_OAUTH_COOKIE,
  mapGoogleOAuthErrorCode,
  resolveGoogleCalendarPublicOrigin,
  resolveGoogleCalendarRedirectUri,
  safeCalendarReturnTo,
} from "../../../../../lib/calendar-oauth";
import { sql } from "../../../../../lib/db";
import { normalizeGoogleCalendarEvents, type GoogleCalendarApiEvent } from "../../../../../lib/ics-parser";
import { SESSION_COOKIE, verifySessionToken } from "../../../../../lib/session";

type CalendarOAuthState = {
  state: string;
  returnTo: string;
  redirectUri?: string;
  codeVerifier?: string | null;
  nativeHandoff?: boolean;
  userId?: string;
};

type DbOAuthStateRow = {
  state: string;
  user_id: string;
  return_to: string;
  redirect_uri: string;
  code_verifier: string | null;
  native_handoff: boolean;
};

function redirectWithStatus(
  origin: string,
  returnTo: string,
  param: string,
  value: string,
  nativeHandoff = false,
) {
  if (nativeHandoff) {
    const deepLink = buildAndroidCalendarDeepLink(returnTo, param, value);
    return new Response(null, {
      status: 302,
      headers: {
        Location: deepLink,
        ...NO_STORE_HEADERS,
      },
    });
  }
  const base = safeCalendarReturnTo(returnTo).split("#")[0] || "/settings";
  return NextResponse.redirect(new URL(`${base}?${param}=${encodeURIComponent(value)}#calendar`, origin));
}

async function consumeDbOAuthState(state: string): Promise<DbOAuthStateRow | null> {
  try {
    const rows = (await withCalendarSchemaHeal(
      () => sql`DELETE FROM calendar_oauth_states
        WHERE state = ${state} AND expires_at > NOW()
        RETURNING state, user_id::text AS user_id, return_to, redirect_uri, code_verifier, native_handoff`,
    )) as DbOAuthStateRow[];
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  let requestUrl: URL;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return Response.json({ error: "Invalid callback URL." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const publicOrigin = resolveGoogleCalendarPublicOrigin(request, requestUrl);
  let oauth: CalendarOAuthState | null = null;

  try {
    const store = await cookies();
    const rawState = store.get(CALENDAR_OAUTH_COOKIE)?.value;
    store.set(CALENDAR_OAUTH_COOKIE, "", {
      httpOnly: true,
      secure: isHttpsRequest(request, requestUrl),
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });

    try {
      const parsed = rawState ? (JSON.parse(rawState) as Partial<CalendarOAuthState>) : null;
      if (parsed && typeof parsed.state === "string" && typeof parsed.returnTo === "string") {
        oauth = {
          state: parsed.state,
          returnTo: safeCalendarReturnTo(parsed.returnTo),
          redirectUri: typeof parsed.redirectUri === "string" ? parsed.redirectUri : undefined,
          codeVerifier: typeof parsed.codeVerifier === "string" ? parsed.codeVerifier : null,
          nativeHandoff: Boolean(parsed.nativeHandoff),
        };
      }
    } catch {
      /* invalid cookie JSON */
    }

    const stateParam = requestUrl.searchParams.get("state");
    const dbState = stateParam ? await consumeDbOAuthState(stateParam) : null;
    if (dbState) {
      oauth = {
        state: dbState.state,
        returnTo: safeCalendarReturnTo(dbState.return_to),
        redirectUri: dbState.redirect_uri,
        codeVerifier: dbState.code_verifier,
        nativeHandoff: Boolean(dbState.native_handoff),
        userId: dbState.user_id,
      };
    }

    const returnTo = oauth?.returnTo ?? "/settings#calendar";
    const nativeHandoff = Boolean(oauth?.nativeHandoff);

    // Handle explicit OAuth error responses from Google (e.g., access_denied, disallowed_useragent, redirect_uri_mismatch)
    const googleError = requestUrl.searchParams.get("error");
    if (googleError) {
      return redirectWithStatus(
        publicOrigin,
        returnTo,
        "calendarError",
        mapGoogleOAuthErrorCode(googleError),
        nativeHandoff,
      );
    }

    const claims = verifySessionToken(store.get(SESSION_COOKIE)?.value);
    const resolvedUserId = claims?.sub ?? oauth?.userId ?? null;
    if (!resolvedUserId) {
      return NextResponse.redirect(new URL("/sign-in?mode=sign-in", publicOrigin));
    }

    const code = requestUrl.searchParams.get("code");
    if (
      !oauth ||
      !stateParam ||
      stateParam !== oauth.state ||
      !code ||
      !process.env.GOOGLE_CLIENT_ID ||
      !process.env.GOOGLE_CLIENT_SECRET
    ) {
      return redirectWithStatus(
        publicOrigin,
        returnTo,
        "calendarError",
        "google-calendar-verification-failed",
        nativeHandoff,
      );
    }

    const redirectUri = oauth.redirectUri || resolveGoogleCalendarRedirectUri(request, requestUrl);
    const tokenParams = new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    });
    if (oauth.codeVerifier) {
      tokenParams.set("code_verifier", oauth.codeVerifier);
    }

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: tokenParams,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    const tokenData = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; error?: string };
    if (!tokenRes.ok || !tokenData.access_token) {
      const tokenErr =
        tokenData.error === "redirect_uri_mismatch"
          ? "google-calendar-redirect-mismatch"
          : "google-calendar-token-failed";
      return redirectWithStatus(publicOrigin, returnTo, "calendarError", tokenErr, nativeHandoff);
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

    if (eventsRes.status === 401 || eventsRes.status === 403) {
      return redirectWithStatus(publicOrigin, returnTo, "calendarError", "google-calendar-api-denied", nativeHandoff);
    }

    const eventsPayload = eventsRes.ok
      ? ((await eventsRes.json().catch(() => ({}))) as {
          items?: GoogleCalendarApiEvent[];
          timeZone?: string;
        })
      : { items: [] };

    const normalized = normalizeGoogleCalendarEvents(
      Array.isArray(eventsPayload.items) ? eventsPayload.items : [],
      { calendarName: "Google Calendar", timeZone: eventsPayload.timeZone },
    );

    const eventsJson = JSON.stringify(normalized);
    await withCalendarSchemaHeal(
      () => sql`INSERT INTO user_calendar_sync (user_id, google_connected, google_events, synced_at, updated_at)
        VALUES (${resolvedUserId}, TRUE, ${eventsJson}::jsonb, NOW(), NOW())
        ON CONFLICT (user_id) DO UPDATE SET
          google_connected = TRUE,
          google_events = EXCLUDED.google_events,
          synced_at = NOW(),
          updated_at = NOW()`,
    );

    return redirectWithStatus(publicOrigin, returnTo, "calendarSynced", "google", nativeHandoff);
  } catch (error) {
    console.error("Google Calendar callback failed.", extractPgCode(error) ?? (error instanceof Error ? error.name : "unknown"));
    return redirectWithStatus(
      publicOrigin,
      oauth?.returnTo ?? "/settings#calendar",
      "calendarError",
      "google-calendar-failed",
      Boolean(oauth?.nativeHandoff),
    );
  }
}
