import { expect, test } from "@playwright/test";

const ALL_ELEVEN_PROVIDERS = [
  "apple-health",
  "garmin",
  "samsung-health",
  "nothing-x",
  "google-fit",
  "oura",
  "whoop",
  "strava",
  "withings",
  "fitbit",
  "polar-flow",
] as const;

test("wearable biometric sync persists deterministically across reloads, updates Today Hub, serves hardened security headers, and passes accessibility checks", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-09T14:00:00.000Z") });

  const syncedSnapshots: Array<Record<string, unknown>> = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "wearable-user-1", email: "taylor@example.test", displayName: "Taylor Chen" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        profileVersion: 1,
        onboardingProfile: {
          workoutDays: 3,
          hardware: ["Polar", "Nothing X"],
          habitBaselines: {
            meditationAlarm: "07:15",
            careerModule: false,
            timezone: "UTC",
            dailyHabits: ["meditation", "hydration", "sleep"],
          },
        },
      },
    }),
  );
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { timezone: "UTC", logs: [] } }));
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events", (route) => route.fulfill({ json: { googleConnected: false, appointments: [] } }));
  await page.route("**/api/workouts**", (route) => route.fulfill({ json: { activities: [] } }));
  await page.route("**/api/sleep**", (route) => route.fulfill({ json: { logs: [], latestLog: null } }));
  await page.route("**/api/wearables/sync**", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      await route.fulfill({ json: { snapshots: syncedSnapshots } });
      return;
    }
    if (method === "POST") {
      const body = route.request().postDataJSON() as {
        provider: string;
        eventId: string;
        localDate: string;
        recordedAt: string;
        metrics: { steps: number; activeMinutes: number; activeCalories: number; sleepScore: number; recoveryScore: number };
      };
      const nameMap: Record<string, string> = {
        "nothing-x": "Nothing X",
        "polar-flow": "Polar Flow",
        "apple-health": "Apple Health",
      };
      const snap = {
        eventId: body.eventId,
        provider: body.provider,
        providerName: nameMap[body.provider] ?? body.provider,
        localDate: body.localDate,
        recordedAt: body.recordedAt,
        steps: body.metrics.steps,
        activeMinutes: body.metrics.activeMinutes,
        activeCalories: body.metrics.activeCalories,
        sleepDurationMinutes: null,
        sleepScore: body.metrics.sleepScore,
        recoveryScore: body.metrics.recoveryScore,
        hrvMs: 62,
        restingHeartRateBpm: 58,
        distanceMeters: null,
        activityType: "Daily Biometric Sync",
      };
      const idx = syncedSnapshots.findIndex((s) => s.provider === snap.provider && s.eventId === snap.eventId);
      if (idx >= 0) syncedSnapshots[idx] = snap;
      else syncedSnapshots.unshift(snap);
      await route.fulfill({ json: { ok: true, deduplicated: idx >= 0, snapshot: snap, snapshots: syncedSnapshots } });
      return;
    }
    await route.continue();
  });

  // 1. Verify hardened HTTP security headers on /settings.
  await page.setViewportSize({ width: 1440, height: 900 });
  const settingsResponse = await page.goto("/settings");
  expect(settingsResponse).not.toBeNull();
  const headers = settingsResponse!.headers();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["content-security-policy"]).toContain("default-src 'self'");
  expect(headers["permissions-policy"]).toContain("camera=()");

  // 2. Verify all 11 wearable webhook providers render on /settings with HMAC-SHA256 badges.
  await expect(page.getByTestId("wearable-sync-panel")).toBeVisible();
  for (const providerId of ALL_ELEVEN_PROVIDERS) {
    await expect(page.getByTestId(`wearable-provider-${providerId}`)).toBeVisible();
  }

  // 3. Trigger real-time biometric sync for Nothing X and Polar Flow, then verify deterministic reload persistence.
  const nxSync = page.waitForRequest((req) => req.url().includes("/api/wearables/sync") && req.method() === "POST");
  await page.getByTestId("sync-wearable-nothing-x").click();
  await nxSync;
  await expect(page.getByTestId("wearables-live-summary")).toContainText("6,940 steps");

  const pfSync = page.waitForRequest((req) => req.url().includes("/api/wearables/sync") && req.method() === "POST");
  await page.getByTestId("sync-wearable-polar-flow").click();
  await pfSync;
  await expect(page.getByTestId("wearables-live-summary")).toContainText("8,490 steps");
  await expect(page.getByTestId("wearables-synced-count")).toContainText("2/11 synced today");

  // Reload /settings and assert exact deterministic state persisted.
  await page.reload();
  await expect(page.getByTestId("wearables-live-summary")).toContainText("8,490 steps");
  await expect(page.getByTestId("wearables-synced-count")).toContainText("2/11 synced today");

  // 4. Navigate to Today Hub and confirm real-time synced biometrics render cleanly above the fold.
  await page.goto("/");
  await expect(page.getByTestId("today-metric-steps")).toContainText("8,490");
  await expect(page.getByTestId("today-metric-active-minutes")).toContainText("56");
  await expect(page.getByTestId("today-metric-active-calories")).toContainText("540");

  const hubBox = await page.getByTestId("today-workout-hub").boundingBox();
  expect(hubBox).not.toBeNull();
  expect((hubBox?.y ?? 0) + (hubBox?.height ?? 9999)).toBeLessThanOrEqual(900);
  expect((await page.locator("main").textContent()) ?? "").not.toMatch(/\bvitals\b/i);

  // 5. Playwright accessibility checks across /, /settings, /fitness, /sleep, and /mindfulness.
  for (const route of ["/", "/settings", "/fitness", "/sleep", "/mindfulness"]) {
    await page.goto(route);
    const a11yAudit = await page.evaluate(() => {
      const h1Count = document.querySelectorAll("h1").length;
      const hasMain = Boolean(document.querySelector("main"));
      const hasHeader = Boolean(document.querySelector("header"));
      const unnamedControls: string[] = [];
      for (const el of document.querySelectorAll("button, a[href], input:not([type='hidden']), select")) {
        const htmlEl = el as HTMLElement;
        if (htmlEl.offsetParent === null) continue;
        const label =
          htmlEl.getAttribute("aria-label")?.trim() ||
          htmlEl.getAttribute("aria-labelledby")?.trim() ||
          htmlEl.textContent?.trim() ||
          (htmlEl instanceof HTMLInputElement ? htmlEl.placeholder?.trim() : "") ||
          (htmlEl.closest("label")?.textContent?.trim() ?? "");
        if (!label) {
          unnamedControls.push(`${htmlEl.tagName.toLowerCase()}.${htmlEl.className}`);
        }
      }
      return { h1Count, hasMain, hasHeader, unnamedControls };
    });
    expect(a11yAudit.hasMain, `${route} has <main>`).toBe(true);
    expect(a11yAudit.hasHeader, `${route} has <header>`).toBe(true);
    expect(a11yAudit.h1Count, `${route} has unique <h1>`).toBe(1);
    expect(a11yAudit.unnamedControls, `${route} has no unnamed interactive controls`).toEqual([]);
  }

  // 6. Zero horizontal overflow on 375px mobile across /settings and /.
  await page.setViewportSize({ width: 375, height: 812 });
  for (const route of ["/settings", "/"]) {
    await page.goto(route);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${route} at 375px`).toBeLessThanOrEqual(0);
  }
});
