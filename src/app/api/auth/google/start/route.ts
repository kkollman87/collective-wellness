import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { NO_STORE_HEADERS } from "../../../../../lib/api-error";
import { setGoogleOAuthStateCookie } from "../../../../../lib/session";

export async function GET(request: Request) {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return Response.json({ error: "Invalid request URL." }, { status: 400, headers: NO_STORE_HEADERS });
  }
  const intent = url.searchParams.get("intent") === "signup" ? "signup" : "signin";
  const mode = intent === "signup" ? "create-account" : "sign-in";
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(new URL(`/sign-in?authError=google-not-configured&mode=${mode}`, url.origin));
  }
  try {
    const state = randomBytes(24).toString("base64url");
    const nonce = randomBytes(24).toString("base64url");
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || new URL("/api/auth/google/callback", url.origin).toString();
    await setGoogleOAuthStateCookie(JSON.stringify({ state, nonce, intent }));
    const authorization = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authorization.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      nonce,
      prompt: "select_account",
    }).toString();
    return NextResponse.redirect(authorization);
  } catch {
    return NextResponse.redirect(new URL(`/sign-in?authError=google-verification-failed&mode=${mode}`, url.origin));
  }
}
