import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { NO_STORE_HEADERS } from "../../../../../lib/api-error";
import { isHttpsRequest, withCalendarSchemaHeal } from "../../../../../lib/calendar-db";
import {
  ANDROID_OAUTH_DEEP_LINK_SCHEME,
  buildGoogleCalendarAuthUrl,
  CALENDAR_OAUTH_COOKIE,
  generatePkcePair,
  isEmbeddedWebViewUserAgent,
  resolveGoogleCalendarPublicOrigin,
  resolveGoogleCalendarRedirectUri,
  safeCalendarReturnTo,
} from "../../../../../lib/calendar-oauth";
import { sql } from "../../../../../lib/db";
import { SESSION_COOKIE, verifySessionToken } from "../../../../../lib/session";

export async function GET(request: Request) {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return Response.json({ error: "Invalid request URL." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const returnTo = safeCalendarReturnTo(url.searchParams.get("returnTo"));
  const mode = url.searchParams.get("mode")?.trim().toLowerCase();
  const wantsNativeJson =
    mode === "native" ||
    mode === "custom-tab" ||
    mode === "json" ||
    (request.headers.get("accept") ?? "").includes("application/json");
  const publicOrigin = resolveGoogleCalendarPublicOrigin(request, url);

  const store = await cookies();
  const claims = verifySessionToken(store.get(SESSION_COOKIE)?.value);
  if (!claims) {
    if (wantsNativeJson) {
      return Response.json(
        { ok: false, error: "Sign in to connect Google Calendar.", code: "unauthenticated" },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }
    return NextResponse.redirect(new URL("/sign-in?mode=sign-in", publicOrigin));
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    if (wantsNativeJson) {
      return Response.json(
        {
          ok: false,
          code: "google-calendar-not-configured",
          error: "Google Calendar OAuth needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET configured.",
        },
        { status: 503, headers: NO_STORE_HEADERS },
      );
    }
    const base = returnTo.split("#")[0] || "/settings";
    return NextResponse.redirect(new URL(`${base}?calendarError=google-calendar-not-configured#calendar`, publicOrigin));
  }

  // Block direct navigation inside embedded Android/iOS WebViews so Google never serves
  // HTTP 403 disallowed_useragent; native WebViews must request mode=native and launch Chrome Custom Tabs.
  if (!wantsNativeJson && isEmbeddedWebViewUserAgent(request.headers.get("user-agent"))) {
    const base = returnTo.split("#")[0] || "/settings";
    return NextResponse.redirect(
      new URL(`${base}?calendarError=google-calendar-disallowed-useragent#calendar`, publicOrigin),
    );
  }

  try {
    const state = randomBytes(24).toString("base64url");
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const redirectUri = resolveGoogleCalendarRedirectUri(request, url);
    const nativeHandoff = mode === "native" || mode === "custom-tab";

    store.set(
      CALENDAR_OAUTH_COOKIE,
      JSON.stringify({
        state,
        returnTo,
        redirectUri,
        codeVerifier,
        nativeHandoff,
      }),
      {
        httpOnly: true,
        secure: isHttpsRequest(request, url),
        sameSite: "lax",
        path: "/",
        maxAge: 600,
      },
    );

    // Persist single-use 10-minute state handoff in Neon PostgreSQL so Chrome Custom Tabs /
    // external system browser callbacks authenticate cleanly without sharing WebView cookies.
    const persistState = async () => {
      await withCalendarSchemaHeal(
        () => sql`INSERT INTO calendar_oauth_states (
            state, user_id, return_to, redirect_uri, code_verifier, native_handoff, expires_at
          )
          VALUES (
            ${state},
            ${claims.sub},
            ${returnTo},
            ${redirectUri},
            ${codeVerifier},
            ${nativeHandoff},
            NOW() + INTERVAL '10 minutes'
          )
          ON CONFLICT (state) DO UPDATE SET
            user_id = EXCLUDED.user_id,
            return_to = EXCLUDED.return_to,
            redirect_uri = EXCLUDED.redirect_uri,
            code_verifier = EXCLUDED.code_verifier,
            native_handoff = EXCLUDED.native_handoff,
            expires_at = EXCLUDED.expires_at`,
      );
    };

    if (nativeHandoff) {
      await persistState();
    } else {
      await persistState().catch(() => {
        /* browser flow still succeeds via signed HttpOnly cookie */
      });
    }

    const authorization = buildGoogleCalendarAuthUrl({
      clientId,
      redirectUri,
      state,
      codeChallenge,
    });

    if (wantsNativeJson) {
      return Response.json(
        {
          ok: true,
          authorizationUrl: authorization.toString(),
          redirectUri,
          state,
          nativeHandoff,
          deepLinkScheme: ANDROID_OAUTH_DEEP_LINK_SCHEME,
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    return NextResponse.redirect(authorization);
  } catch {
    if (wantsNativeJson) {
      return Response.json(
        {
          ok: false,
          code: "google-calendar-failed",
          error: "Unable to initialize Google Calendar authorization right now.",
        },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }
    const base = returnTo.split("#")[0] || "/settings";
    return NextResponse.redirect(new URL(`${base}?calendarError=google-calendar-failed#calendar`, publicOrigin));
  }
}
