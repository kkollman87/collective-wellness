import { createHash, randomBytes } from "node:crypto";
import { isHttpsRequest } from "./calendar-db";

export const CALENDAR_OAUTH_COOKIE = "cw_google_cal_oauth";
export const GOOGLE_CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
export const ANDROID_OAUTH_DEEP_LINK_SCHEME = "collectivewellness";

export function safeCalendarReturnTo(raw: string | null | undefined): string {
  if (!raw) return "/settings#calendar";
  const trimmed = raw.trim();
  if (trimmed === "/mindfulness" || trimmed === "/mindfulness#calendar") return "/mindfulness#calendar";
  if (trimmed === "/settings" || trimmed === "/settings#calendar") return "/settings#calendar";
  if (trimmed === "/habits" || trimmed === "/habits#calendar") return "/habits";
  if (trimmed === "/") return "/";
  return "/settings#calendar";
}

/**
 * Resolves the canonical public origin behind Vercel/reverse proxies so Google OAuth
 * redirect_uri values match registered OAuth client URIs without http/https mismatches.
 */
export function resolveGoogleCalendarPublicOrigin(request: Request, url: URL): string {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwardedHost && /^[a-z0-9.-]+(?::\d+)?$/i.test(forwardedHost)) {
    const proto = isHttpsRequest(request, url) ? "https" : "http";
    return `${proto}://${forwardedHost}`;
  }
  const hostHeader = request.headers.get("host")?.trim();
  if (hostHeader && /^[a-z0-9.-]+(?::\d+)?$/i.test(hostHeader) && hostHeader !== url.host) {
    const proto = isHttpsRequest(request, url) ? "https" : "http";
    return `${proto}://${hostHeader}`;
  }
  return url.origin;
}

/**
 * Resolves the exact Google Calendar OAuth redirect URI:
 * 1. Explicit GOOGLE_CALENDAR_REDIRECT_URI env var (when configured with http/https).
 * 2. Canonical public origin + /api/calendar/google/callback.
 */
export function resolveGoogleCalendarRedirectUri(request: Request, url: URL): string {
  const configured = process.env.GOOGLE_CALENDAR_REDIRECT_URI?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.toString().replace(/\/+$/, "");
      }
    } catch {
      /* fall back to origin-derived callback URI */
    }
  }
  const publicOrigin = resolveGoogleCalendarPublicOrigin(request, url);
  return new URL("/api/calendar/google/callback", publicOrigin).toString();
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function buildGoogleCalendarAuthUrl(options: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge?: string;
}): URL {
  const authorization = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  const params = new URLSearchParams({
    client_id: options.clientId,
    redirect_uri: options.redirectUri,
    response_type: "code",
    scope: GOOGLE_CALENDAR_SCOPE,
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent select_account",
    state: options.state,
  });
  if (options.codeChallenge) {
    params.set("code_challenge", options.codeChallenge);
    params.set("code_challenge_method", "S256");
  }
  authorization.search = params.toString();
  return authorization;
}

/**
 * Builds the Android custom-scheme deep link used to return from Chrome Custom Tabs
 * back into MainActivity after completing Google Calendar OAuth.
 */
export function buildAndroidCalendarDeepLink(returnTo: string, param: string, value: string): string {
  const safe = safeCalendarReturnTo(returnTo);
  const [rawPath, rawHash] = safe.split("#");
  const cleanRoute = (rawPath || "/settings").replace(/^\/+/, "") || "settings";
  const hashSuffix = rawHash ? `#${rawHash}` : "";
  return `${ANDROID_OAUTH_DEEP_LINK_SCHEME}://${cleanRoute}?${encodeURIComponent(param)}=${encodeURIComponent(value)}${hashSuffix}`;
}

/**
 * Detects embedded Android WebView / iOS WKWebView user agents that Google OAuth blocks
 * with HTTP 403 disallowed_useragent under RFC 8252.
 */
export function isEmbeddedWebViewUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  const ua = userAgent.trim();
  if (!ua) return false;
  // Standard Android WebView marker ("; wv)") or legacy "Version/X.X Chrome/..."
  if (/;\s*wv\)/i.test(ua)) return true;
  if (/\bAndroid\b/i.test(ua) && /\bVersion\/\d+\.\d+\s+Chrome\/\d+/i.test(ua) && !/\b(EdgA|OPR|SamsungBrowser)\b/i.test(ua)) {
    return true;
  }
  // iOS WKWebView omits "Safari/" while including AppleWebKit
  if (/\b(iPhone|iPad|iPod)\b/i.test(ua) && /\bAppleWebKit\b/i.test(ua) && !/\bSafari\b/i.test(ua) && !/\bCriOS\b/i.test(ua) && !/\bFxiOS\b/i.test(ua)) {
    return true;
  }
  return false;
}

/**
 * Maps Google OAuth callback `?error=...` codes to clear, user-actionable app error codes.
 */
export function mapGoogleOAuthErrorCode(googleError: string | null | undefined): string {
  const normalized = (googleError ?? "").trim().toLowerCase();
  if (normalized === "disallowed_useragent") return "google-calendar-disallowed-useragent";
  if (normalized === "redirect_uri_mismatch") return "google-calendar-redirect-mismatch";
  if (normalized === "access_denied") return "google-calendar-access-denied";
  if (normalized === "org_internal" || normalized === "unauthorized_client" || normalized === "invalid_client") {
    return "google-calendar-authorization-blocked";
  }
  return "google-calendar-authorization-blocked";
}
