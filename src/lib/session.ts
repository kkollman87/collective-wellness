import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const SESSION_COOKIE = "cw_session";
const SESSION_SECONDS = 60 * 60 * 24 * 30;
const DEFAULT_SESSION_SECONDS = 60 * 60 * 12;
type Claims = { sub: string; exp: number; kind?: "session" | "mfa"; rememberMe?: boolean };

function secret() {
  const value = process.env.NEXTAUTH_SECRET;
  if (!value) throw new Error("NEXTAUTH_SECRET is required to sign sessions.");
  return value;
}
function signature(payload: string) { return createHmac("sha256", secret()).update(payload).digest("base64url"); }

export function createSessionToken(userId: string, rememberMe = true) {
  const maxAge = rememberMe ? SESSION_SECONDS : DEFAULT_SESSION_SECONDS;
  const payload = Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + maxAge, kind: "session", rememberMe } satisfies Claims)).toString("base64url");
  return `${payload}.${signature(payload)}`;
}

function verifySignedToken(token: string | undefined): Claims | null {
  if (!token) return null;
  const [payload, provided, extra] = token.split(".");
  if (!payload || !provided || extra) return null;
  const expected = Buffer.from(signature(payload));
  const actual = Buffer.from(provided);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Claims;
    return typeof claims.sub === "string" && claims.exp > Math.floor(Date.now() / 1000) ? claims : null;
  } catch { return null; }
}

export function verifySessionToken(token: string | undefined): Claims | null {
  const claims = verifySignedToken(token);
  return claims && claims.kind !== "mfa" ? claims : null;
}

export async function setSessionCookie(userId: string, rememberMe = true) {
  const store = await cookies();
  const maxAge = rememberMe ? SESSION_SECONDS : DEFAULT_SESSION_SECONDS;
  store.set(SESSION_COOKIE, createSessionToken(userId, rememberMe), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge,
  });
}

export async function setMfaChallengeCookie(userId: string, rememberMe = false) {
  const store = await cookies();
  const payload = Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + 5 * 60, kind: "mfa", rememberMe } satisfies Claims)).toString("base64url");
  store.set("cw_mfa_challenge", `${payload}.${signature(payload)}`, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 300 });
}

export async function clearMfaChallengeCookie() {
  const store = await cookies();
  store.set("cw_mfa_challenge", "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
}

export async function setGoogleOAuthStateCookie(value: string) {
  const store = await cookies();
  store.set("cw_google_oauth", value, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 600 });
}

export async function clearGoogleOAuthStateCookie() {
  const store = await cookies();
  store.set("cw_google_oauth", "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
}

export function verifySignedChallenge(token: string | undefined, kind: "mfa" | "oauth" = "mfa"): Claims | null {
  const claims = verifySignedToken(token);
  if (!claims) return null;
  if (kind === "mfa") return claims.kind === "mfa" ? claims : null;
  return null;
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
}
