import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildUmpConsentState,
  computeAdMobBannerDecision,
  PLAY_BILLING_PRODUCTS,
  PLAY_PACKAGE_NAME,
  type AdMobBannerDecision,
  type PlayEntitlementState,
  type UmpConsentState,
} from "../../src/lib/play-billing";

type StoredEntitlementRow = {
  user_id: string;
  ad_free: boolean;
  product_id: string | null;
  order_id: string | null;
  purchase_token_hash: string | null;
  purchase_state: string;
  acknowledged: boolean;
  ump_consent_status: string;
  personalized_ads: boolean;
  verified_at: string | null;
  expires_at: string | null;
};

const neon = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000009901" as string | null,
  entitlements: new Map<string, StoredEntitlementRow>(),
  schemaMissingOnce: false,
  createdTables: [] as string[],
  forcePoolError: false,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "cw_session" && neon.sessionUserId ? { value: "valid-billing-session" } : undefined,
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

      if (neon.forcePoolError) {
        const err = new Error("too many connections for role") as Error & { code?: string };
        err.code = "53300";
        throw err;
      }

      if (q.startsWith("CREATE TABLE IF NOT EXISTS")) {
        neon.createdTables.push(q);
        return [];
      }
      if (q.startsWith("CREATE INDEX IF NOT EXISTS")) {
        return [];
      }

      if (neon.schemaMissingOnce && q.includes("user_play_entitlements")) {
        neon.schemaMissingOnce = false;
        const err = new Error('relation "user_play_entitlements" does not exist') as Error & { code?: string };
        err.code = "42P01";
        throw err;
      }

      if (q.startsWith("SELECT user_id::text AS user_id FROM user_play_entitlements WHERE purchase_token_hash")) {
        const [tokenHash, userId] = values as [string, string];
        const match = Array.from(neon.entitlements.values()).find(
          (row) => row.purchase_token_hash === tokenHash && row.user_id !== userId,
        );
        return match ? [{ user_id: match.user_id }] : [];
      }

      if (q.startsWith("SELECT user_id::text AS user_id, ad_free")) {
        const userId = String(values[0]);
        const row = neon.entitlements.get(userId);
        return row ? [row] : [];
      }

      if (q.startsWith("INSERT INTO user_play_entitlements (user_id, ump_consent_status")) {
        const [userId, umpStatus, personalized] = values as [string, string, boolean];
        const prev = neon.entitlements.get(userId);
        neon.entitlements.set(userId, {
          user_id: userId,
          ad_free: prev?.ad_free ?? false,
          product_id: prev?.product_id ?? null,
          order_id: prev?.order_id ?? null,
          purchase_token_hash: prev?.purchase_token_hash ?? null,
          purchase_state: prev?.purchase_state ?? "none",
          acknowledged: prev?.acknowledged ?? false,
          ump_consent_status: umpStatus,
          personalized_ads: Boolean(personalized),
          verified_at: prev?.verified_at ?? null,
          expires_at: prev?.expires_at ?? null,
        });
        return [];
      }

      if (q.startsWith("INSERT INTO user_play_entitlements")) {
        const [userId, productId, orderId, tokenHash, purchaseState, acknowledged, expiresAt] = values as [
          string,
          string,
          string | null,
          string,
          string,
          boolean,
          string | null,
        ];
        const prev = neon.entitlements.get(userId);
        neon.entitlements.set(userId, {
          user_id: userId,
          ad_free: true,
          product_id: productId,
          order_id: orderId,
          purchase_token_hash: tokenHash,
          purchase_state: purchaseState,
          acknowledged: Boolean(acknowledged),
          ump_consent_status: prev?.ump_consent_status ?? "unknown",
          personalized_ads: prev?.personalized_ads ?? false,
          verified_at: "2026-12-23T00:50:00.000Z",
          expires_at: expiresAt,
        });
        return [];
      }

      if (q.startsWith("UPDATE user_play_entitlements SET ad_free = FALSE")) {
        const userId = String(values[0]);
        const prev = neon.entitlements.get(userId);
        if (prev) {
          neon.entitlements.set(userId, { ...prev, ad_free: false, purchase_state: "canceled" });
        }
        return [];
      }

      return [];
    },
  };
});

import { DELETE as deleteBilling, GET as getBilling, POST as postBilling } from "../../src/app/api/billing/verify/route";

describe("Play Store Launch Readiness, Google UMP Consent, AdMob Banner Toggle, Play Billing & R8/ProGuard Integration", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    neon.sessionUserId = "00000000-0000-4000-8000-000000009901";
    neon.entitlements.clear();
    neon.schemaMissingOnce = false;
    neon.createdTables = [];
    neon.forcePoolError = false;
    delete process.env.GOOGLE_PLAY_VERIFY_API_URL;
    delete process.env.GOOGLE_PLAY_ACCESS_TOKEN;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete process.env.GOOGLE_PLAY_VERIFY_API_URL;
    delete process.env.GOOGLE_PLAY_ACCESS_TOKEN;
  });

  it("verifies Android Play Store launch readiness, signed AAB splits, R8/ProGuard keep rules, and native UMP/AdMob/Billing bindings", () => {
    expect(PLAY_PACKAGE_NAME).toBe("com.collectivewellness.app");
    expect(PLAY_BILLING_PRODUCTS.map((p) => p.productId)).toEqual([
      "cw_ad_free_monthly",
      "cw_ad_free_annual",
      "cw_ad_free_lifetime",
    ]);

    const androidAppDir = path.resolve(
      process.cwd(),
      "..",
      "android",
      "Collective_Wellness_Android_Project",
      "app",
    );
    const buildGradlePath = path.join(androidAppDir, "build.gradle");
    if (!fs.existsSync(buildGradlePath)) {
      // Standalone web CI checkout without sibling ../android directory
      return;
    }

    const buildGradle = fs.readFileSync(buildGradlePath, "utf8");
    const proguard = fs.readFileSync(path.join(androidAppDir, "proguard-rules.pro"), "utf8");
    const manifest = fs.readFileSync(path.join(androidAppDir, "src", "main", "AndroidManifest.xml"), "utf8");
    const nativeBridge = fs.readFileSync(
      path.join(androidAppDir, "src", "main", "java", "com", "collectivewellness", "app", "NativeAppBridge.java"),
      "utf8",
    );

    // 1. Signed Release Android App Bundle (AAB) + R8 minification & resource shrinking
    expect(buildGradle).toContain('applicationId "com.collectivewellness.app"');
    expect(buildGradle).toContain("targetSdk 34");
    expect(buildGradle).toContain("minifyEnabled true");
    expect(buildGradle).toContain("shrinkResources true");
    expect(buildGradle).toContain("proguard-android-optimize.txt");
    expect(buildGradle).toContain("proguard-rules.pro");
    expect(buildGradle).toContain("CW_RELEASE_STORE_FILE");
    expect(buildGradle).toContain("CW_RELEASE_KEY_ALIAS");
    expect(buildGradle).toContain("enableSplit = true");

    // 2. R8 / ProGuard rules keep JS bridge, Play Billing, Google UMP, AdMob, and crash line numbers
    expect(proguard).toContain("@android.webkit.JavascriptInterface");
    expect(proguard).toContain("com.collectivewellness.app.NativeAppBridge");
    expect(proguard).toContain("com.collectivewellness.app.MainActivity");
    expect(proguard).toContain("com.android.billingclient.api.**");
    expect(proguard).toContain("com.google.android.ump.**");
    expect(proguard).toContain("com.google.android.gms.ads.**");
    expect(proguard).toContain("SourceFile,LineNumberTable");
    expect(proguard).toContain("android.util.Log");

    // 3. Manifest Play Store security, Billing, AdMob AD_ID & APPLICATION_ID metadata
    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).toContain('android:usesCleartextTraffic="false"');
    expect(manifest).toContain("com.android.vending.BILLING");
    expect(manifest).toContain("com.google.android.gms.permission.AD_ID");
    expect(manifest).toContain("com.google.android.gms.ads.APPLICATION_ID");

    // 4. NativeAppBridge exposes UMP, AdMob banner toggle, and Play Billing bindings
    expect(nativeBridge).toContain("getUmpConsentStatus");
    expect(nativeBridge).toContain("setUmpConsentStatus");
    expect(nativeBridge).toContain("setAdMobBannerVisible");
    expect(nativeBridge).toContain("getAdMobBannerStatus");
    expect(nativeBridge).toContain("launchPlayBillingPurchase");
  });

  it("enforces Google UMP consent gating and suppresses AdMob banners unconditionally when ad-free entitlement is active", async () => {
    // Pure policy verification
    expect(
      computeAdMobBannerDecision({
        entitlement: { adFree: false },
        umpConsent: buildUmpConsentState("unknown"),
      }),
    ).toEqual({ showBanner: false, personalized: false, reason: "ump_consent_required" });

    expect(
      computeAdMobBannerDecision({
        entitlement: { adFree: true },
        umpConsent: buildUmpConsentState("obtained_personalized"),
      }),
    ).toEqual({ showBanner: false, personalized: false, reason: "ad_free_entitlement" });

    // 1. Initial GET /api/billing/verify starts with Free Tier + unknown UMP -> banner hidden
    const initRes = await getBilling();
    expect(initRes.status).toBe(200);
    const initBody = (await initRes.json()) as {
      entitlement: PlayEntitlementState;
      umpConsent: UmpConsentState;
      adMobDecision: AdMobBannerDecision;
    };
    expect(initBody.entitlement.adFree).toBe(false);
    expect(initBody.umpConsent.status).toBe("unknown");
    expect(initBody.adMobDecision.showBanner).toBe(false);

    // 2. Grant non-personalized UMP consent -> banner enabled (non-personalized)
    const npRes = await postBilling(
      new Request("http://localhost/api/billing/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_ump_consent", status: "obtained_non_personalized" }),
      }),
    );
    expect(npRes.status).toBe(200);
    const npBody = (await npRes.json()) as { adMobDecision: AdMobBannerDecision; umpConsent: UmpConsentState };
    expect(npBody.umpConsent.status).toBe("obtained_non_personalized");
    expect(npBody.adMobDecision).toEqual({ showBanner: true, personalized: false, reason: "banner_allowed" });

    // 3. Grant personalized UMP consent -> banner enabled (personalized)
    const pRes = await postBilling(
      new Request("http://localhost/api/billing/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_ump_consent", status: "obtained_personalized" }),
      }),
    );
    const pBody = (await pRes.json()) as { adMobDecision: AdMobBannerDecision };
    expect(pBody.adMobDecision).toEqual({ showBanner: true, personalized: true, reason: "banner_allowed" });

    // 4. Decline UMP consent -> banner hidden
    const denyRes = await postBilling(
      new Request("http://localhost/api/billing/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_ump_consent", status: "denied" }),
      }),
    );
    const denyBody = (await denyRes.json()) as { adMobDecision: AdMobBannerDecision };
    expect(denyBody.adMobDecision).toEqual({ showBanner: false, personalized: false, reason: "ump_denied" });
  });

  it("verifies Google Play Billing receipts via Developer API, prevents cross-account token replay, auto-heals 42P01, and suppresses AdMob banners", async () => {
    process.env.GOOGLE_PLAY_VERIFY_API_URL = "https://androidpublisher.example.test/verify";
    process.env.GOOGLE_PLAY_ACCESS_TOKEN = "play-service-account-token";

    // Enable UMP personalized consent first so banner is initially active
    await postBilling(
      new Request("http://localhost/api/billing/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_ump_consent", status: "obtained_personalized" }),
      }),
    );

    // 1. Mock Google Play Developer API returning verified purchaseState=0 + trigger 42P01 schema auto-heal
    neon.schemaMissingOnce = true;
    const playApiSpy = vi.fn(async () =>
      new Response(
        JSON.stringify({
          purchaseState: 0,
          acknowledgementState: 1,
          orderId: "GPA.3311-2222-3333-44444",
          expiryTimeMillis: String(Date.now() + 365 * 86_400_000),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    globalThis.fetch = playApiSpy as typeof fetch;

    const rawToken = "cw_play_token_annual_verified_9988776655";
    const verifyRes = await postBilling(
      new Request("http://localhost/api/billing/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify_purchase",
          productId: "cw_ad_free_annual",
          packageName: PLAY_PACKAGE_NAME,
          purchaseToken: rawToken,
        }),
      }),
    );
    expect(verifyRes.status).toBe(200);
    expect(playApiSpy).toHaveBeenCalledTimes(1);
    expect(neon.createdTables.some((t) => t.includes("user_play_entitlements"))).toBe(true);

    const verifyBody = (await verifyRes.json()) as {
      verified: boolean;
      provider: string;
      entitlement: PlayEntitlementState;
      adMobDecision: AdMobBannerDecision;
    };
    expect(verifyBody.verified).toBe(true);
    expect(verifyBody.provider).toBe("google-play-developer-api");
    expect(verifyBody.entitlement).toMatchObject({
      adFree: true,
      productId: "cw_ad_free_annual",
      orderId: "GPA.3311-2222-3333-44444",
      purchaseState: "purchased",
      acknowledged: true,
    });
    // Ad-free entitlement suppresses AdMob banner even though UMP consent is personalized!
    expect(verifyBody.adMobDecision).toEqual({
      showBanner: false,
      personalized: false,
      reason: "ad_free_entitlement",
    });

    // Confirm raw purchase token is NEVER stored in Neon (only SHA-256 hash)
    const storedRow = neon.entitlements.get(neon.sessionUserId!);
    expect(storedRow?.purchase_token_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(storedRow)).not.toContain(rawToken);

    // 2. Cross-account replay of the same purchaseToken is blocked with 409 Conflict
    neon.sessionUserId = "00000000-0000-4000-8000-000000009902";
    const replayRes = await postBilling(
      new Request("http://localhost/api/billing/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify_purchase",
          productId: "cw_ad_free_annual",
          packageName: PLAY_PACKAGE_NAME,
          purchaseToken: rawToken,
        }),
      }),
    );
    expect(replayRes.status).toBe(409);

    // 3. Canceled receipt from Google Play returns 422 without granting ad-free entitlement
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ purchaseState: 1, acknowledgementState: 0 }), { status: 200 }),
    ) as typeof fetch;

    const canceledRes = await postBilling(
      new Request("http://localhost/api/billing/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify_purchase",
          productId: "cw_ad_free_monthly",
          packageName: PLAY_PACKAGE_NAME,
          purchaseToken: "cw_play_token_canceled_receipt_123456",
        }),
      }),
    );
    expect(canceledRes.status).toBe(422);
    expect(neon.entitlements.get("00000000-0000-4000-8000-000000009902")?.ad_free).toBeUndefined();

    // 4. Invalid SKU / wrong packageName return 400; revoking entitlement via DELETE restores ad eligibility
    neon.sessionUserId = "00000000-0000-4000-8000-000000009901";
    const badPkg = await postBilling(
      new Request("http://localhost/api/billing/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: "cw_ad_free_annual",
          packageName: "com.spoofed.app",
          purchaseToken: "cw_play_token_spoofed_package_12345",
        }),
      }),
    );
    expect(badPkg.status).toBe(400);

    const revokeRes = await deleteBilling();
    expect(revokeRes.status).toBe(200);
    const revokeBody = (await revokeRes.json()) as { entitlement: PlayEntitlementState; adMobDecision: AdMobBannerDecision };
    expect(revokeBody.entitlement.adFree).toBe(false);
    expect(revokeBody.adMobDecision.showBanner).toBe(true);

    // 5. DB pool exhaustion returns structured 503; unauthenticated returns 401
    neon.forcePoolError = true;
    const busyRes = await getBilling();
    expect(busyRes.status).toBe(503);

    neon.forcePoolError = false;
    neon.sessionUserId = null;
    const unauthRes = await getBilling();
    expect(unauthRes.status).toBe(401);
  });
});
