import { expect, test } from "@playwright/test";
import {
  buildUmpConsentState,
  computeAdMobBannerDecision,
  PLAY_PACKAGE_NAME,
  type PlayBillingProductId,
  type PlayEntitlementState,
  type UmpConsentStatus,
} from "../../src/lib/play-billing";

test("Settings verifies Google UMP consent flow, native AdMob banner toggles, Play Billing purchase verification, and ad-free persistence across reload", async ({
  page,
}) => {
  let storedUmpStatus: UmpConsentStatus = "unknown";
  let storedEntitlement: PlayEntitlementState = {
    adFree: false,
    productId: null,
    orderId: null,
    purchaseState: "none",
    acknowledged: false,
    verifiedAt: null,
    expiresAt: null,
  };

  await page.addInitScript(() => {
    const win = window as unknown as {
      __cwAdMobCalls?: Array<{ visible: boolean; adFree: boolean }>;
      __cwUmpCalls?: Array<{ status: string; personalizedAds: boolean }>;
      __cwBillingLaunched?: string[];
      AndroidNativeBridge?: Record<string, unknown>;
    };
    win.__cwAdMobCalls = [];
    win.__cwUmpCalls = [];
    win.__cwBillingLaunched = [];

    win.AndroidNativeBridge = {
      getPlatformInfo: () => JSON.stringify({ platform: "android", sdkInt: 34, versionName: "1.0.0" }),
      setUmpConsentStatus: (status: string, personalizedAds: boolean) => {
        win.__cwUmpCalls?.push({ status, personalizedAds });
        return JSON.stringify({ status, personalizedAds, canRequestAds: status !== "denied" && status !== "unknown" });
      },
      setAdMobBannerVisible: (visible: boolean, adFree: boolean) => {
        win.__cwAdMobCalls?.push({ visible, adFree });
        return visible && !adFree;
      },
      launchPlayBillingPurchase: (productId: string) => {
        win.__cwBillingLaunched?.push(productId);
        return JSON.stringify({
          ok: true,
          packageName: "com.collectivewellness.app",
          productId,
          purchaseToken: `cw_play_token_e2e_${productId}_99887766`,
          orderId: "GPA.3340-8812-4490-55112",
        });
      },
      flushCookies: () => undefined,
      consumeInitialDeepLink: () => "",
    };
  });

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "play-e2e-1", email: "maya@example.test", displayName: "Maya Chen" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        timeFormat: "12h",
        wearableRemindersDisabled: false,
        onboardingProfile: { workoutDays: 3 },
      },
    }),
  );
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], snapshots: [], reminders: null } }),
  );
  await page.route("**/api/calendar/events**", (route) =>
    route.fulfill({ json: { googleConnected: false, icsConnected: false, appointments: [] } }),
  );
  await page.route("**/api/auth/totp/status", (route) =>
    route.fulfill({ json: { enabled: false } }),
  );

  await page.route("**/api/billing/verify", async (route) => {
    if (route.request().method() === "GET") {
      const umpConsent = buildUmpConsentState(storedUmpStatus);
      await route.fulfill({
        json: {
          ok: true,
          packageName: PLAY_PACKAGE_NAME,
          entitlement: storedEntitlement,
          umpConsent,
          adMobDecision: computeAdMobBannerDecision({ entitlement: storedEntitlement, umpConsent }),
        },
      });
      return;
    }

    const body = route.request().postDataJSON() as {
      action?: string;
      status?: UmpConsentStatus;
      productId?: PlayBillingProductId;
      orderId?: string;
    };

    if (body.action === "save_ump_consent" && body.status) {
      storedUmpStatus = body.status;
      const umpConsent = buildUmpConsentState(storedUmpStatus);
      await route.fulfill({
        json: {
          ok: true,
          entitlement: storedEntitlement,
          umpConsent,
          adMobDecision: computeAdMobBannerDecision({ entitlement: storedEntitlement, umpConsent }),
        },
      });
      return;
    }

    if (body.action === "verify_purchase" && body.productId) {
      storedEntitlement = {
        adFree: true,
        productId: body.productId,
        orderId: body.orderId ?? "GPA.3340-8812-4490-55112",
        purchaseState: "purchased",
        acknowledged: true,
        verifiedAt: "2026-12-23T00:52:00.000Z",
        expiresAt: "2027-12-23T00:52:00.000Z",
      };
      const umpConsent = buildUmpConsentState(storedUmpStatus);
      await route.fulfill({
        json: {
          ok: true,
          verified: true,
          entitlement: storedEntitlement,
          umpConsent,
          adMobDecision: computeAdMobBannerDecision({ entitlement: storedEntitlement, umpConsent }),
        },
      });
      return;
    }

    await route.fulfill({ status: 400, json: { error: "Unsupported action" } });
  });

  await page.goto("/settings");
  const panel = page.getByTestId("play-store-monetization-panel");
  await expect(panel).toBeVisible();

  // 1. Initial Free Tier + unknown UMP consent -> AdMob banner is hidden until UMP consent is obtained
  await expect(page.getByTestId("ump-consent-status")).toHaveText("Consent required");
  await expect(page.getByTestId("ad-free-entitlement-badge")).toHaveText("Free Tier");
  await expect(page.getByTestId("admob-native-banner")).toHaveCount(0);

  // 2. Choose Non-personalized UMP consent -> AdMob banner appears (non-personalized) & native bridge toggles ON
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/billing/verify") && res.request().method() === "POST"),
    page.getByTestId("ump-non-personalized-btn").click(),
  ]);
  await expect(page.getByTestId("ump-consent-status")).toHaveText("Non-personalized");
  await expect(page.getByTestId("admob-native-banner")).toBeVisible();
  await expect(page.getByTestId("admob-native-banner")).toHaveAttribute("data-personalized", "false");

  const callsAfterNonPers = await page.evaluate(
    () => (window as unknown as { __cwAdMobCalls?: Array<{ visible: boolean; adFree: boolean }> }).__cwAdMobCalls ?? [],
  );
  expect(callsAfterNonPers.at(-1)).toEqual({ visible: true, adFree: false });

  // 3. Decline UMP consent -> AdMob banner hides immediately & native bridge toggles OFF
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/billing/verify") && res.request().method() === "POST"),
    page.getByTestId("ump-decline-btn").click(),
  ]);
  await expect(page.getByTestId("ump-consent-status")).toHaveText("Consent declined");
  await expect(page.getByTestId("admob-native-banner")).toHaveCount(0);

  // 4. Re-accept Personalized UMP consent -> AdMob banner returns (personalized)
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/billing/verify") && res.request().method() === "POST"),
    page.getByTestId("ump-accept-personalized-btn").click(),
  ]);
  await expect(page.getByTestId("admob-native-banner")).toHaveAttribute("data-personalized", "true");

  // 5. Purchase Ad-Free Annual via Play Billing -> verifies receipt in Neon, grants Ad-Free, suppresses AdMob banner!
  await page.getByTestId("play-billing-sku-select").selectOption("cw_ad_free_annual");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/billing/verify") && res.request().method() === "POST"),
    page.getByTestId("play-billing-purchase-btn").click(),
  ]);

  await expect(page.getByTestId("ad-free-entitlement-badge")).toHaveText("Ad-Free Active ✓");
  await expect(page.getByTestId("admob-banner-status")).toHaveText("Ad-Free Active (Banner Suppressed)");
  await expect(page.getByTestId("admob-native-banner")).toHaveCount(0);

  const finalNativeCalls = await page.evaluate(() => ({
    adMob: (window as unknown as { __cwAdMobCalls?: Array<{ visible: boolean; adFree: boolean }> }).__cwAdMobCalls ?? [],
    billing: (window as unknown as { __cwBillingLaunched?: string[] }).__cwBillingLaunched ?? [],
  }));
  expect(finalNativeCalls.billing).toEqual(["cw_ad_free_annual"]);
  expect(finalNativeCalls.adMob.at(-1)).toEqual({ visible: false, adFree: true });

  // 6. Reload /settings -> Ad-Free entitlement persists from Neon and banner remains suppressed
  const reloadHydrate = page.waitForResponse((res) => res.url().includes("/api/billing/verify") && res.request().method() === "GET");
  await page.reload();
  await reloadHydrate;
  await expect(page.getByTestId("ad-free-entitlement-badge")).toHaveText("Ad-Free Active ✓");
  await expect(page.getByTestId("admob-native-banner")).toHaveCount(0);

  // 7. Zero horizontal overflow on 375px mobile viewport & zero "vitals" text
  await page.setViewportSize({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  expect((await page.locator("main").textContent()) ?? "").not.toMatch(/\bvitals\b/i);
});

test("Live /api/billing/verify enforces 401 authentication guard for GET and POST requests", async ({ request }) => {
  const getRes = await request.get("/api/billing/verify");
  expect(getRes.status()).toBe(401);

  const postRes = await request.post("/api/billing/verify", {
    data: {
      action: "verify_purchase",
      productId: "cw_ad_free_annual",
      packageName: PLAY_PACKAGE_NAME,
      purchaseToken: "cw_play_token_unauth_1234567890",
    },
  });
  expect(postRes.status()).toBe(401);
});
