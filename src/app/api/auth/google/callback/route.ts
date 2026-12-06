import { createPublicKey, randomBytes, verify as verifySignature } from "node:crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { extractPgCode, NO_STORE_HEADERS } from "../../../../../lib/api-error";
import { sql } from "../../../../../lib/db";
import { clearGoogleOAuthStateCookie, setMfaChallengeCookie, setSessionCookie } from "../../../../../lib/session";

type GoogleClaims = { iss: string; aud: string | string[]; exp: number; nonce: string; sub: string; email: string; email_verified: boolean; name?: string };
type OAuthState = { state: string; nonce: string; intent: "signin" | "signup" };
type DbUser = { id: string; email: string; display_name: string | null; totp_secret: string | null; totp_enabled: boolean };

async function verifyGoogleIdToken(idToken: string, nonce: string): Promise<GoogleClaims> {
  const [encodedHeader, encodedPayload, encodedSignature, extra] = idToken.split(".");
  if (!encodedHeader || !encodedPayload || !encodedSignature || extra) throw new Error("Invalid provider token.");
  const header = JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8")) as { kid?: string; alg?: string };
  const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as GoogleClaims;
  if (!header.kid || header.alg !== "RS256") throw new Error("Unsupported provider token.");
  const keysResponse = await fetch("https://www.googleapis.com/oauth2/v3/certs", { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!keysResponse.ok) throw new Error("Unable to verify provider token.");
  const keys = await keysResponse.json().catch(() => ({ keys: [] })) as { keys?: (JsonWebKey & { kid?: string })[] };
  const jwk = Array.isArray(keys.keys) ? keys.keys.find((key) => key.kid === header.kid) : undefined;
  if (!jwk) throw new Error("Unable to verify provider token.");
  const key = createPublicKey({ key: jwk as unknown as import("node:crypto").JsonWebKey, format: "jwk" });
  const valid = verifySignature("RSA-SHA256", Buffer.from(`${encodedHeader}.${encodedPayload}`), key, Buffer.from(encodedSignature, "base64url"));
  const audienceMatches = Array.isArray(payload.aud) ? payload.aud.includes(process.env.GOOGLE_CLIENT_ID ?? "") : payload.aud === process.env.GOOGLE_CLIENT_ID;
  if (!valid || !["accounts.google.com", "https://accounts.google.com"].includes(payload.iss) || !audienceMatches || payload.exp <= Math.floor(Date.now() / 1000) || payload.nonce !== nonce || !payload.email_verified || !payload.email || !payload.sub) throw new Error("Google sign-in could not be verified.");
  return payload;
}

function returnToSignIn(origin: string, reason: string, intent: string) {
  return NextResponse.redirect(new URL(`/sign-in?authError=${encodeURIComponent(reason)}&mode=${intent === "signup" ? "create-account" : "sign-in"}`, origin));
}

export async function GET(request: Request) {
  let requestUrl: URL;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return Response.json({ error: "Invalid callback URL." }, { status: 400, headers: NO_STORE_HEADERS });
  }
  let oauth: OAuthState | null = null;
  try {
    const store = await cookies();
    const rawState = store.get("cw_google_oauth")?.value;
    await clearGoogleOAuthStateCookie();
    try {
      const parsed = rawState ? JSON.parse(rawState) as Partial<OAuthState> : null;
      if (parsed && typeof parsed.state === "string" && typeof parsed.nonce === "string" && (parsed.intent === "signin" || parsed.intent === "signup")) oauth = parsed as OAuthState;
    } catch { /* invalid state */ }
    const state = requestUrl.searchParams.get("state");
    const code = requestUrl.searchParams.get("code");
    if (!oauth || !state || state !== oauth.state || !code || !process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) return returnToSignIn(requestUrl.origin, "google-verification-failed", oauth?.intent ?? "signin");
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || new URL("/api/auth/google/callback", requestUrl.origin).toString();
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri, grant_type: "authorization_code" }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const tokenBody = await tokenResponse.json().catch(() => ({})) as { id_token?: string };
    if (!tokenResponse.ok || !tokenBody.id_token) throw new Error("Google sign-in could not be completed.");
    const claims = await verifyGoogleIdToken(tokenBody.id_token, oauth.nonce);
    let rows = await sql`SELECT id, email, display_name, totp_secret, totp_enabled FROM users WHERE google_sub = ${claims.sub} OR LOWER(email) = ${claims.email.toLowerCase()} LIMIT 1`;
    let user: DbUser | undefined = rows[0] as DbUser | undefined;
    let isNewRegistration = false;
    if (oauth.intent === "signup" && user) return returnToSignIn(requestUrl.origin, "google-account-exists", oauth.intent);
    if (!user) {
      const passwordHash = await bcrypt.hash(randomPlaceholder(), 12);
      try {
        rows = await sql`INSERT INTO users (email, display_name, google_sub, password_hash) VALUES (${claims.email.toLowerCase()}, ${claims.name ?? claims.email.split("@")[0]}, ${claims.sub}, ${passwordHash}) RETURNING id, email, display_name, totp_secret, totp_enabled`;
        user = rows[0] as DbUser | undefined;
        isNewRegistration = Boolean(user);
      } catch (insertError) {
        if (extractPgCode(insertError) === "23505") {
          rows = await sql`SELECT id, email, display_name, totp_secret, totp_enabled FROM users WHERE google_sub = ${claims.sub} OR LOWER(email) = ${claims.email.toLowerCase()} LIMIT 1`;
          user = rows[0] as DbUser | undefined;
        } else {
          throw insertError;
        }
      }
    } else if (!user.totp_enabled) {
      await sql`UPDATE users SET google_sub = COALESCE(google_sub, ${claims.sub}) WHERE id = ${user.id}`;
    }
    if (!user) throw new Error("Account could not be loaded.");
    await sql`INSERT INTO user_settings (user_id) VALUES (${user.id}) ON CONFLICT (user_id) DO NOTHING`;
    if (user.totp_enabled && user.totp_secret) {
      await setMfaChallengeCookie(user.id, true);
      return NextResponse.redirect(new URL("/sign-in?auth=totp&mode=sign-in", requestUrl.origin));
    }
    await setSessionCookie(user.id, true);
    return NextResponse.redirect(new URL(isNewRegistration ? "/onboarding" : "/", requestUrl.origin));
  } catch (error) {
    console.error("Google sign-in callback failed.", extractPgCode(error) ?? (error instanceof Error ? error.name : "unknown"));
    return returnToSignIn(requestUrl.origin, "google-verification-failed", oauth?.intent ?? "signin");
  }
}

function randomPlaceholder() {
  return `${randomBytes(32).toString("base64url")}-google-account-unusable-password`;
}
