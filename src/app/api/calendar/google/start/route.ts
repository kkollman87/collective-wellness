import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { NO_STORE_HEADERS } from "../../../../../lib/api-error";
import { isHttpsRequest } from "../../../../../lib/calendar-db";
import { SESSION_COOKIE, verifySessionToken } from "../../../../../lib/session";

const CALENDAR_OAUTH_COOKIE = "cw_google_cal_oauth";

function safeReturnTo(raw: string | null): string {
  if (!raw) return "/settings#calendar";
  if (raw === "/mindfulness" || raw === "/mindfulness#calendar") return "/mindfulness#calendar";
  if (raw === "/settings" || raw === "/settings#calendar") return "/settings#calendar";
  if (raw === "/") return "/";
  return "/settings#calendar";
}

export async function GET(request: Request) {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return Response.json({ error: "Invalid request URL." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const returnTo = safeReturnTo(url.searchParams.get("returnTo"));
  const store = await cookies();
  const claims = verifySessionToken(store.get(SESSION_COOKIE)?.value);
  if (!claims) {
    return NextResponse.redirect(new URL("/sign-in?mode=sign-in", url.origin));
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    const base = returnTo.split("#")[0] || "/settings";
    return NextResponse.redirect(new URL(`${base}?calendarError=google-calendar-not-configured#calendar`, url.origin));
  }

  try {
    const state = randomBytes(24).toString("base64url");
    const redirectUri =
      process.env.GOOGLE_CALENDAR_REDIRECT_URI ||
      new URL("/api/calendar/google/callback", url.origin).toString();

    store.set(CALENDAR_OAUTH_COOKIE, JSON.stringify({ state, returnTo }), {
      httpOnly: true,
      secure: isHttpsRequest(request, url),
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });

    const authorization = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authorization.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "https://www.googleapis.com/auth/calendar.readonly",
      access_type: "offline",
      prompt: "consent",
      state,
    }).toString();

    return NextResponse.redirect(authorization);
  } catch {
    const base = returnTo.split("#")[0] || "/settings";
    return NextResponse.redirect(new URL(`${base}?calendarError=google-calendar-failed#calendar`, url.origin));
  }
}
