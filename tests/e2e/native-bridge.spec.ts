import { expect, test } from "@playwright/test";

test("Android native bridge handles cold/warm deep links, back-button navigation, and cookie flushing", async ({ page }) => {
  await page.addInitScript(() => {
    let initialDeepLink: string | null = "collectivewellness://habits";
    let flushCount = 0;

    (window as unknown as Record<string, unknown>).__flushCount = () => flushCount;
    (window as unknown as Record<string, unknown>).AndroidNativeBridge = {
      flushCookies: () => {
        flushCount += 1;
      },
      consumeInitialDeepLink: () => {
        const value = initialDeepLink;
        initialDeepLink = null;
        return value ?? "";
      },
      getPlatformInfo: () => JSON.stringify({ platform: "android", sdkInt: 34, versionName: "1.0.0" }),
      openExternalUrl: () => undefined,
    };
  });

  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));

  // Cold-start deep link redirects cleanly to /habits.
  const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
  await page.goto("/onboarding");
  await authReady;
  await expect(page).toHaveURL(/\/habits$/);

  // Warm-start deep link routes cleanly via __CW_NATIVE_BRIDGE__.handleDeepLink to /mindfulness.
  const warmResult = await page.evaluate(() =>
    window.__CW_NATIVE_BRIDGE__?.handleDeepLink("collectivewellness://mindfulness"),
  );
  expect(warmResult).toBe("handled");
  await expect(page).toHaveURL(/\/mindfulness$/);

  // Android back-button press navigates back to /habits via __CW_NATIVE_BRIDGE__.handleBack.
  const backResult = await page.evaluate(() => window.__CW_NATIVE_BRIDGE__?.handleBack());
  expect(backResult).toBe("handled");
  await expect(page).toHaveURL(/\/habits$/);

  // Triggering pagehide flushes native Android WebView session cookies.
  await page.evaluate(() => {
    window.dispatchEvent(new Event("pagehide"));
  });
  const flushed = await page.evaluate(() => (window as unknown as { __flushCount: () => number }).__flushCount());
  expect(flushed).toBeGreaterThanOrEqual(1);
});
