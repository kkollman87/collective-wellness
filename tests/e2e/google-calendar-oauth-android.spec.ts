import { expect, test } from "@playwright/test";

test("Android WebView triggers native calendar/account permissions, opens Google Calendar OAuth in Chrome Custom Tabs, and syncs via deep link return", async ({
  page,
}) => {
  let googleConnected = false;
  let calendarEvents: Array<{
    id: string;
    title: string;
    localDate: string;
    startTime: string;
    calendarName: string;
    location?: string;
  }> = [];

  await page.addInitScript(() => {
    const win = window as unknown as {
      __cwPermAttempt?: number;
      __cwPermState?: { readCalendar: boolean; writeCalendar: boolean; getAccounts: boolean; allGranted: boolean };
      __cwOpenedCustomTabs?: string[];
      AndroidNativeBridge?: Record<string, unknown>;
      __CW_NATIVE_BRIDGE__?: { onCalendarPermissionsResult?: (raw: string) => void };
    };
    win.__cwPermAttempt = 0;
    win.__cwPermState = { readCalendar: false, writeCalendar: false, getAccounts: false, allGranted: false };
    win.__cwOpenedCustomTabs = [];

    win.AndroidNativeBridge = {
      getPlatformInfo: () =>
        JSON.stringify({ platform: "android", sdkInt: 34, versionName: "1.0.0", supportsCustomTabs: true }),
      getCalendarPermissionStatus: () => JSON.stringify(win.__cwPermState),
      requestCalendarAndAccountPermissions: () => {
        win.__cwPermAttempt = (win.__cwPermAttempt ?? 0) + 1;
        // First tap simulates phone permission denied; second tap simulates phone permission granted.
        if (win.__cwPermAttempt >= 2) {
          win.__cwPermState = { readCalendar: true, writeCalendar: true, getAccounts: true, allGranted: true };
        }
        setTimeout(() => {
          win.__CW_NATIVE_BRIDGE__?.onCalendarPermissionsResult?.(JSON.stringify(win.__cwPermState));
        }, 20);
        return true;
      },
      openAuthUrlInCustomTab: (url: string) => {
        win.__cwOpenedCustomTabs?.push(url);
        return true;
      },
      flushCookies: () => undefined,
      consumeInitialDeepLink: () => "",
    };
  });

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "android-cal-user-1", email: "alex@example.test", displayName: "Alex Rivera" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        timeFormat: "12h",
        profileVersion: 1,
        onboardingProfile: { workoutDays: 3 },
      },
    }),
  );
  await page.route("**/api/mindfulness/prompts**", (route) =>
    route.fulfill({
      json: {
        dateKey: "2026-12-23",
        source: "curated",
        sourceName: "UC Berkeley Greater Good in Action",
        sourceUrl: "https://ggia.berkeley.edu/",
        prompts: [],
      },
    }),
  );
  await page.route("**/api/mindfulness/journal", (route) =>
    route.fulfill({ json: { encryptedAtRest: true, algorithm: "AES-256-GCM", entries: [] } }),
  );
  await page.route("**/api/calendar/google/start**", async (route) => {
    const reqUrl = new URL(route.request().url());
    expect(reqUrl.searchParams.get("mode")).toBe("native");
    await route.fulfill({
      status: 200,
      json: {
        ok: true,
        authorizationUrl:
          "https://accounts.google.com/o/oauth2/v2/auth?client_id=test-client&redirect_uri=https%3A%2F%2Fcollective-wellness-zeta.vercel.app%2Fapi%2Fcalendar%2Fgoogle%2Fcallback&response_type=code&code_challenge_method=S256",
        redirectUri: "https://collective-wellness-zeta.vercel.app/api/calendar/google/callback",
        state: "native-state-123",
        nativeHandoff: true,
        deepLinkScheme: "collectivewellness",
      },
    });
  });
  await page.route("**/api/calendar/events**", async (route) => {
    await route.fulfill({
      json: {
        googleConnected,
        icsConnected: false,
        icsUrl: null,
        icsCalendarName: null,
        appointments: calendarEvents,
      },
    });
  });

  await page.goto("/mindfulness");
  await expect(page.getByTestId("google-calendar-status")).toHaveText("Not connected");
  await expect(page.getByTestId("google-calendar-connect-link")).toHaveAttribute("data-oauth-mode", "custom-tab");
  await expect(page.getByTestId("native-calendar-permission-status")).toHaveText("Phone permission required");

  // 1. First click: phone permissions declined -> warns cleanly without opening WebView OAuth.
  await page.getByTestId("google-calendar-connect-link").click();
  await expect(page.locator(".calendar-sync-status")).toContainText("Device calendar & account permissions were declined");
  const openedAfterDeny = await page.evaluate(
    () => (window as unknown as { __cwOpenedCustomTabs?: string[] }).__cwOpenedCustomTabs ?? [],
  );
  expect(openedAfterDeny).toHaveLength(0);

  // 2. Second click: phone permissions granted -> updates permission badge, requests mode=native, opens Chrome Custom Tabs!
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/calendar/google/start") && res.url().includes("mode=native")),
    page.getByTestId("google-calendar-connect-link").click(),
  ]);

  await expect(page.getByTestId("native-calendar-permission-status")).toHaveText("Device permissions ✓");
  await expect(page.locator(".calendar-sync-status")).toContainText("Chrome Custom Tabs");

  const openedUrls = await page.evaluate(
    () => (window as unknown as { __cwOpenedCustomTabs?: string[] }).__cwOpenedCustomTabs ?? [],
  );
  expect(openedUrls).toHaveLength(1);
  expect(openedUrls[0]).toContain("https://accounts.google.com/o/oauth2/v2/auth");
  expect(openedUrls[0]).toContain("code_challenge_method=S256");

  // 3. Simulate Chrome Custom Tabs returning to MainActivity via collectivewellness:// deep link after Neon persistence.
  googleConnected = true;
  calendarEvents = [
    {
      id: "gcal-native-1",
      title: "Morning Mobility Check-In",
      localDate: "2026-12-23",
      startTime: "09:00",
      calendarName: "Google Calendar",
      location: "Studio A",
    },
  ];

  await page.evaluate(() => {
    const win = window as unknown as {
      __CW_NATIVE_BRIDGE__?: { handleDeepLink?: (url: string) => string };
    };
    win.__CW_NATIVE_BRIDGE__?.handleDeepLink?.("collectivewellness://mindfulness?calendarSynced=google#calendar");
  });

  await expect(page.getByTestId("google-calendar-status")).toHaveText("Connected ✓");
  await expect(page.getByTestId("calendar-synced-preview")).toContainText("Morning Mobility Check-In");
});

test("CalendarSyncPanel displays actionable diagnostics for disallowed_useragent and redirect_uri_mismatch OAuth blocks", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "cal-diag-1", email: "diag@example.test", displayName: "Diag User" } } }),
  );
  await page.route("**/api/calendar/events**", (route) =>
    route.fulfill({ json: { googleConnected: false, icsConnected: false, appointments: [] } }),
  );
  await page.route("**/api/mindfulness/prompts**", (route) =>
    route.fulfill({ json: { dateKey: "2026-12-23", source: "curated", sourceUrl: "https://ggia.berkeley.edu/", prompts: [] } }),
  );
  await page.route("**/api/mindfulness/journal", (route) =>
    route.fulfill({ json: { encryptedAtRest: true, entries: [] } }),
  );

  await page.goto("/mindfulness?calendarError=google-calendar-disallowed-useragent#calendar");
  await expect(page.locator(".calendar-sync-status")).toContainText("disallowed_useragent");
  await expect(page.locator(".calendar-sync-status")).toContainText("Chrome Custom Tabs");

  await page.goto("/mindfulness?calendarError=google-calendar-redirect-mismatch#calendar");
  await expect(page.locator(".calendar-sync-status")).toContainText("redirect URI mismatch");
  await expect(page.locator(".calendar-sync-status")).toContainText("/api/calendar/google/callback");
});
