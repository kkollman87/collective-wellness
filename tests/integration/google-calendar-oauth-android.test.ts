import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildAndroidCalendarDeepLink,
  isEmbeddedWebViewUserAgent,
  mapGoogleOAuthErrorCode,
  resolveGoogleCalendarRedirectUri,
} from "../../src/lib/calendar-oauth";
import {
  clearNativeBackHandlers,
  installNativeBridgeRuntime,
  openAuthUrlInCustomTab,
  requestNativeCalendarAccountPermissions,
} from "../../src/lib/native/bridge";

type StoredOAuthState = {
  state: string;
  user_id: string;
  return_to: string;
  redirect_uri: string;
  code_verifier: string | null;
  native_handoff: boolean;
};

type StoredCalendarRow = {
  user_id: string;
  google_connected: boolean;
  google_events: unknown[];
  ics_url: string | null;
  ics_calendar_name: string | null;
  ics_events: unknown[];
  synced_at: string;
};

const neon = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000007777" as string | null,
  cookies: new Map<string, string>(),
  oauthStates: new Map<string, StoredOAuthState>(),
  calendarRows: new Map<string, StoredCalendarRow>(),
  schemaMissingOnce: false,
  createdTables: [] as string[],
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      if (name === "cw_session") {
        return neon.sessionUserId ? { value: "valid-native-session" } : undefined;
      }
      const val = neon.cookies.get(name);
      return val !== undefined ? { value: val } : undefined;
    },
    set: (name: string, value: string, options?: { maxAge?: number }) => {
      if (!value || options?.maxAge === 0) neon.cookies.delete(name);
      else neon.cookies.set(name, value);
    },
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && neon.sessionUserId ? { sub: neon.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/db")>();
  return {
    ...actual,
    sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?").replace(/\s+/g, " ").trim();

      if (q.startsWith("CREATE TABLE")) {
        neon.createdTables.push(q);
        return [];
      }
      if (q.startsWith("ALTER TABLE") || q.startsWith("CREATE INDEX")) {
        return [];
      }

      if (neon.schemaMissingOnce && q.includes("calendar_oauth_states")) {
        neon.schemaMissingOnce = false;
        const err = new Error('relation "calendar_oauth_states" does not exist') as Error & { code?: string };
        err.code = "42P01";
        throw err;
      }

      if (q.startsWith("INSERT INTO calendar_oauth_states")) {
        const [state, userId, returnTo, redirectUri, codeVerifier, nativeHandoff] = values as [
          string,
          string,
          string,
          string,
          string | null,
          boolean,
        ];
        neon.oauthStates.set(state, {
          state,
          user_id: userId,
          return_to: returnTo,
          redirect_uri: redirectUri,
          code_verifier: codeVerifier,
          native_handoff: Boolean(nativeHandoff),
        });
        return [];
      }

      if (q.startsWith("DELETE FROM calendar_oauth_states")) {
        const state = String(values[0]);
        const found = neon.oauthStates.get(state);
        if (!found) return [];
        neon.oauthStates.delete(state);
        return [found];
      }

      if (q.startsWith("INSERT INTO user_calendar_sync")) {
        const [userId, eventsJson] = values as [string, string];
        neon.calendarRows.set(userId, {
          user_id: userId,
          google_connected: true,
          google_events: JSON.parse(eventsJson) as unknown[],
          ics_url: null,
          ics_calendar_name: null,
          ics_events: [],
          synced_at: "2026-12-23T00:15:00.000Z",
        });
        return [];
      }

      if (q.startsWith("UPDATE user_calendar_sync SET google_connected = FALSE")) {
        const userId = String(values[0]);
        const existing = neon.calendarRows.get(userId);
        if (existing) {
          neon.calendarRows.set(userId, { ...existing, google_connected: false, google_events: [] });
        }
        return [];
      }

      if (q.startsWith("SELECT") && q.includes("FROM user_calendar_sync")) {
        const userId = String(values[0]);
        const row = neon.calendarRows.get(userId);
        return row ? [row] : [];
      }

      return [];
    },
  };
});

import { GET as googleCalStart } from "../../src/app/api/calendar/google/start/route";
import { GET as googleCalCallback } from "../../src/app/api/calendar/google/callback/route";
import { DELETE as deleteCalendarEvents, GET as getCalendarEvents } from "../../src/app/api/calendar/events/route";

const ANDROID_WEBVIEW_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36";

describe("Google Calendar OAuth Android Custom Tabs, Redirect URI, Native Permissions & Neon Sync Integration", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    neon.sessionUserId = "00000000-0000-4000-8000-000000007777";
    neon.cookies.clear();
    neon.oauthStates.clear();
    neon.calendarRows.clear();
    neon.schemaMissingOnce = false;
    neon.createdTables = [];
    process.env.GOOGLE_CLIENT_ID = "cw-test-google-client.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "cw-test-google-secret";
    delete process.env.GOOGLE_CALENDAR_REDIRECT_URI;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearNativeBackHandlers();
    delete (globalThis as { window?: unknown }).window;
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    delete process.env.GOOGLE_CALENDAR_REDIRECT_URI;
  });

  it("transitions cleanly from Not Connected to Connected in Neon PostgreSQL via Chrome Custom Tabs without disallowed_useragent errors", async () => {
    // 0. Baseline state in Neon PostgreSQL is explicitly Not Connected
    const beforeRes = await getCalendarEvents();
    expect(beforeRes.status).toBe(200);
    const beforeBody = (await beforeRes.json()) as {
      googleConnected: boolean;
      connectedProviders: string[];
      appointments: unknown[];
    };
    expect(beforeBody.googleConnected).toBe(false);
    expect(beforeBody.connectedProviders).not.toContain("google");
    expect(beforeBody.appointments).toHaveLength(0);

    // 1. Authenticated Android WebView (with `; wv)` UA) calls mode=native behind Vercel HTTPS proxy headers
    //    and receives a clean Chrome Custom Tabs authorization URL (no disallowed_useragent error).
    const startReq = new Request("http://internal-edge/api/calendar/google/start?mode=native&returnTo=%2Fmindfulness%23calendar", {
      headers: {
        Accept: "application/json",
        "user-agent": ANDROID_WEBVIEW_UA,
        "x-forwarded-proto": "https",
        "x-forwarded-host": "collective-wellness-zeta.vercel.app",
      },
    });
    const startRes = await googleCalStart(startReq);
    expect(startRes.status).toBe(200);

    const startBody = (await startRes.json()) as {
      ok: boolean;
      authorizationUrl: string;
      redirectUri: string;
      state: string;
      nativeHandoff: boolean;
      deepLinkScheme: string;
    };
    expect(startBody.ok).toBe(true);
    expect(startBody.nativeHandoff).toBe(true);
    expect(startBody.deepLinkScheme).toBe("collectivewellness");
    expect(startBody.redirectUri).toBe("https://collective-wellness-zeta.vercel.app/api/calendar/google/callback");

    const authUrl = new URL(startBody.authorizationUrl);
    expect(authUrl.origin).toBe("https://accounts.google.com");
    expect(authUrl.searchParams.get("redirect_uri")).toBe(startBody.redirectUri);
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authUrl.searchParams.get("code_challenge")).toBeTruthy();
    expect(authUrl.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/calendar.readonly");

    // 2. Simulate Chrome Custom Tabs callback: isolated browser jar has NO cw_session or cw_google_cal_oauth cookie!
    neon.sessionUserId = null;
    neon.cookies.clear();

    const capturedTokenParams: { value: URLSearchParams | null } = { value: null };
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const target = String(input);
      if (target.includes("oauth2.googleapis.com/token")) {
        capturedTokenParams.value = new URLSearchParams(String(init?.body ?? ""));
        return new Response(JSON.stringify({ access_token: "gcal-custom-tab-token" }), { status: 200 });
      }
      if (target.includes("googleapis.com/calendar/v3/calendars/primary/events")) {
        return new Response(
          JSON.stringify({
            timeZone: "UTC",
            items: [
              {
                id: "ct-evt-1",
                summary: "Morning Breathwork Session",
                location: "Studio B",
                start: { dateTime: "2026-12-23T16:00:00.000Z" },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("Not found", { status: 404 });
    }) as typeof fetch;

    const cbRes = await googleCalCallback(
      new Request(
        `http://internal-edge/api/calendar/google/callback?code=ct-auth-code&state=${encodeURIComponent(startBody.state)}`,
        {
          headers: {
            "x-forwarded-proto": "https",
            "x-forwarded-host": "collective-wellness-zeta.vercel.app",
          },
        },
      ),
    );

    // Must return 302 directly to the Android deep link scheme to close Chrome Custom Tabs and return to MainActivity!
    expect(cbRes.status).toBe(302);
    expect(cbRes.headers.get("location")).toBe("collectivewellness://mindfulness?calendarSynced=google#calendar");

    // Token exchange used the exact redirect_uri and PKCE code_verifier
    expect(capturedTokenParams.value?.get("redirect_uri")).toBe(
      "https://collective-wellness-zeta.vercel.app/api/calendar/google/callback",
    );
    expect(capturedTokenParams.value?.get("code_verifier")).toBeTruthy();

    // Replaying the consumed single-use state fails cleanly (no session, no state)
    const replayRes = await googleCalCallback(
      new Request(
        `https://collective-wellness-zeta.vercel.app/api/calendar/google/callback?code=ct-auth-code&state=${encodeURIComponent(startBody.state)}`,
      ),
    );
    expect(replayRes.status).toBe(307);
    expect(replayRes.headers.get("location")).toContain("/sign-in");

    // 3. Back inside WebView, Neon PostgreSQL now reports Connected (googleConnected = true + synced events)
    neon.sessionUserId = "00000000-0000-4000-8000-000000007777";
    const eventsRes = await getCalendarEvents();
    expect(eventsRes.status).toBe(200);
    const eventsBody = (await eventsRes.json()) as {
      googleConnected: boolean;
      connectedProviders: string[];
      appointments: Array<{ title: string }>;
    };
    expect(eventsBody.googleConnected).toBe(true);
    expect(eventsBody.connectedProviders).toContain("google");
    expect(eventsBody.appointments.some((a) => a.title === "Morning Breathwork Session")).toBe(true);
    expect(neon.calendarRows.get(neon.sessionUserId)?.google_connected).toBe(true);

    // 4. Disconnecting Google Calendar updates Neon cleanly back to Not Connected
    const disconnectRes = await deleteCalendarEvents(
      new Request("https://collective-wellness-zeta.vercel.app/api/calendar/events?provider=google", { method: "DELETE" }),
    );
    expect(disconnectRes.status).toBe(200);
    const afterDisconnect = (await (await getCalendarEvents()).json()) as { googleConnected: boolean };
    expect(afterDisconnect.googleConnected).toBe(false);
  });

  it("blocks direct Android WebView OAuth user-agents and maps Google OAuth error codes cleanly", async () => {
    expect(isEmbeddedWebViewUserAgent(ANDROID_WEBVIEW_UA)).toBe(true);
    expect(
      isEmbeddedWebViewUserAgent(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
      ),
    ).toBe(false);

    // Direct WebView navigation (non-JSON) is intercepted before reaching accounts.google.com
    const wvRes = await googleCalStart(
      new Request("https://collective-wellness-zeta.vercel.app/api/calendar/google/start?returnTo=%2Fmindfulness%23calendar", {
        headers: { "user-agent": ANDROID_WEBVIEW_UA },
      }),
    );
    expect(wvRes.status).toBe(307);
    expect(wvRes.headers.get("location")).toBe(
      "https://collective-wellness-zeta.vercel.app/mindfulness?calendarError=google-calendar-disallowed-useragent#calendar",
    );

    // Explicit GOOGLE_CALENDAR_REDIRECT_URI overrides derived origin cleanly
    process.env.GOOGLE_CALENDAR_REDIRECT_URI = "https://collective-wellness-zeta.vercel.app/api/calendar/google/callback/";
    expect(
      resolveGoogleCalendarRedirectUri(
        new Request("http://localhost:3000/api/calendar/google/start"),
        new URL("http://localhost:3000/api/calendar/google/start"),
      ),
    ).toBe("https://collective-wellness-zeta.vercel.app/api/calendar/google/callback");

    expect(mapGoogleOAuthErrorCode("disallowed_useragent")).toBe("google-calendar-disallowed-useragent");
    expect(mapGoogleOAuthErrorCode("redirect_uri_mismatch")).toBe("google-calendar-redirect-mismatch");
    expect(mapGoogleOAuthErrorCode("access_denied")).toBe("google-calendar-access-denied");
    expect(buildAndroidCalendarDeepLink("/mindfulness#calendar", "calendarSynced", "google")).toBe(
      "collectivewellness://mindfulness?calendarSynced=google#calendar",
    );
  });

  it("auto-heals missing calendar_oauth_states table (42P01) and routes OAuth callback errors back to Android deep link", async () => {
    neon.schemaMissingOnce = true;

    const startRes = await googleCalStart(
      new Request("https://collective-wellness-zeta.vercel.app/api/calendar/google/start?mode=native&returnTo=%2Fmindfulness%23calendar", {
        headers: { Accept: "application/json" },
      }),
    );
    expect(startRes.status).toBe(200);
    expect(neon.createdTables.some((sqlText) => sqlText.includes("calendar_oauth_states"))).toBe(true);
    const { state } = (await startRes.json()) as { state: string };

    // Google returns ?error=access_denied to Chrome Custom Tabs callback -> 302 deep link back to app
    neon.sessionUserId = null;
    neon.cookies.clear();
    const deniedRes = await googleCalCallback(
      new Request(
        `https://collective-wellness-zeta.vercel.app/api/calendar/google/callback?error=access_denied&state=${encodeURIComponent(state)}`,
      ),
    );
    expect(deniedRes.status).toBe(302);
    expect(deniedRes.headers.get("location")).toBe(
      "collectivewellness://mindfulness?calendarError=google-calendar-access-denied#calendar",
    );

    // Token endpoint returning redirect_uri_mismatch also routes cleanly via deep link
    neon.sessionUserId = "00000000-0000-4000-8000-000000007777";
    const startRes2 = await googleCalStart(
      new Request("https://collective-wellness-zeta.vercel.app/api/calendar/google/start?mode=native&returnTo=%2Fsettings%23calendar", {
        headers: { Accept: "application/json" },
      }),
    );
    const { state: state2 } = (await startRes2.json()) as { state: string };

    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ error: "redirect_uri_mismatch" }), { status: 400 }),
    ) as typeof fetch;

    neon.sessionUserId = null;
    const mismatchRes = await googleCalCallback(
      new Request(
        `https://collective-wellness-zeta.vercel.app/api/calendar/google/callback?code=bad-code&state=${encodeURIComponent(state2)}`,
      ),
    );
    expect(mismatchRes.status).toBe(302);
    expect(mismatchRes.headers.get("location")).toBe(
      "collectivewellness://settings?calendarError=google-calendar-redirect-mismatch#calendar",
    );
  });

  it("bridges native Android calendar/account permission prompts and Chrome Custom Tabs launch cleanly, and verifies Android project wiring", async () => {
    const openAuthTabSpy = vi.fn(() => true);
    const requestPermsSpy = vi.fn(() => {
      // Simulate Android MainActivity.onRequestPermissionsResult firing asynchronously
      setTimeout(() => {
        const runtime = (globalThis as { window?: { __CW_NATIVE_BRIDGE__?: { onCalendarPermissionsResult?: (s: string) => void } } }).window
          ?.__CW_NATIVE_BRIDGE__;
        runtime?.onCalendarPermissionsResult?.(
          JSON.stringify({ readCalendar: true, writeCalendar: true, getAccounts: true, allGranted: true }),
        );
      }, 5);
      return true;
    });

    (globalThis as { window?: unknown }).window = {
      history: { length: 1 },
      setTimeout,
      clearTimeout,
      AndroidNativeBridge: {
        openAuthUrlInCustomTab: openAuthTabSpy,
        requestCalendarAndAccountPermissions: requestPermsSpy,
        getCalendarPermissionStatus: () =>
          JSON.stringify({ readCalendar: false, writeCalendar: false, getAccounts: false, allGranted: false }),
      },
    };

    const teardown = installNativeBridgeRuntime({
      getCurrentPath: () => "/mindfulness",
      onNavigate: vi.fn(),
      onBack: vi.fn(),
    });

    const permStatus = await requestNativeCalendarAccountPermissions(1000);
    expect(requestPermsSpy).toHaveBeenCalledTimes(1);
    expect(permStatus).toMatchObject({
      readCalendar: true,
      writeCalendar: true,
      getAccounts: true,
      allGranted: true,
      supported: true,
    });

    expect(openAuthUrlInCustomTab("https://accounts.google.com/o/oauth2/v2/auth?client_id=test")).toBe(true);
    expect(openAuthTabSpy).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/v2/auth?client_id=test");
    teardown();

    // Verify sibling Android project removes accounts.google.com from WebView in-app hosts,
    // configures Chrome Custom Tabs + calendar/account permissions in AndroidManifest & Java sources.
    const androidMainDir = path.resolve(
      process.cwd(),
      "..",
      "android",
      "Collective_Wellness_Android_Project",
      "app",
      "src",
      "main",
    );
    const manifestPath = path.join(androidMainDir, "AndroidManifest.xml");
    if (!fs.existsSync(manifestPath)) return;

    const manifest = fs.readFileSync(manifestPath, "utf8");
    const mainActivity = fs.readFileSync(
      path.join(androidMainDir, "java", "com", "collectivewellness", "app", "MainActivity.java"),
      "utf8",
    );
    const nativeBridge = fs.readFileSync(
      path.join(androidMainDir, "java", "com", "collectivewellness", "app", "NativeAppBridge.java"),
      "utf8",
    );

    expect(manifest).toContain("android.permission.READ_CALENDAR");
    expect(manifest).toContain("android.permission.WRITE_CALENDAR");
    expect(manifest).toContain("android.permission.GET_ACCOUNTS");
    expect(manifest).toContain("android.support.customtabs.action.CustomTabsService");

    // accounts.google.com MUST NOT be loaded inside Android WebView (isInAppHost must only allow LIVE_HOST)
    expect(mainActivity).not.toMatch(/isInAppHost[\s\S]{0,200}accounts\.google\.com/);
    expect(mainActivity).toContain("isGoogleOAuthNavigation(uri)");
    expect(mainActivity).toContain("nativeBridge.openAuthUrlInCustomTab(");
    expect(mainActivity).toContain("requestCalendarAndAccountPermissionsNative");
    expect(mainActivity).toContain("onRequestPermissionsResult");
    expect(mainActivity).toContain("onCalendarPermissionsResult");

    expect(nativeBridge).toContain("openAuthUrlInCustomTab");
    expect(nativeBridge).toContain("android.support.customtabs.extra.SESSION");
    expect(nativeBridge).toContain("requestCalendarAndAccountPermissions");
    expect(nativeBridge).toContain("getCalendarPermissionStatus");
  });
});
