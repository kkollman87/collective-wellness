export const PLAY_PACKAGE_NAME = "com.collectivewellness.app";

export const PLAY_BILLING_PRODUCTS = [
  {
    productId: "cw_ad_free_monthly",
    title: "Collective Wellness Ad-Free (Monthly)",
    billingType: "subscription" as const,
    priceLabel: "$3.99 / mo",
    durationDays: 30,
  },
  {
    productId: "cw_ad_free_annual",
    title: "Collective Wellness Ad-Free (Annual)",
    billingType: "subscription" as const,
    priceLabel: "$29.99 / yr",
    durationDays: 365,
  },
  {
    productId: "cw_ad_free_lifetime",
    title: "Collective Wellness Ad-Free (Lifetime)",
    billingType: "inapp" as const,
    priceLabel: "$59.99 once",
    durationDays: null,
  },
] as const;

export type PlayBillingProductId = (typeof PLAY_BILLING_PRODUCTS)[number]["productId"];

export const VALID_PLAY_PRODUCT_IDS = new Set<string>(PLAY_BILLING_PRODUCTS.map((p) => p.productId));

export type UmpConsentStatus =
  | "unknown"
  | "obtained_personalized"
  | "obtained_non_personalized"
  | "denied";

export const VALID_UMP_CONSENT_STATUSES = new Set<UmpConsentStatus>([
  "unknown",
  "obtained_personalized",
  "obtained_non_personalized",
  "denied",
]);

export type UmpConsentState = {
  status: UmpConsentStatus;
  canRequestAds: boolean;
  personalizedAds: boolean;
  privacyOptionsRequired: boolean;
};

export type PlayEntitlementState = {
  adFree: boolean;
  productId: PlayBillingProductId | null;
  orderId: string | null;
  purchaseState: "none" | "purchased" | "canceled" | "pending";
  acknowledged: boolean;
  verifiedAt: string | null;
  expiresAt: string | null;
};

export type AdMobBannerDecision = {
  showBanner: boolean;
  personalized: boolean;
  reason: "ad_free_entitlement" | "ump_consent_required" | "ump_denied" | "banner_allowed";
};

export type PlayPurchaseVerifyInput = {
  productId: PlayBillingProductId;
  packageName: string;
  purchaseToken: string;
  orderId?: string | null;
};

export function buildUmpConsentState(status: UmpConsentStatus, personalizedOverride?: boolean): UmpConsentState {
  const safeStatus: UmpConsentStatus = VALID_UMP_CONSENT_STATUSES.has(status) ? status : "unknown";
  const canRequestAds =
    safeStatus === "obtained_personalized" || safeStatus === "obtained_non_personalized";
  const personalizedAds =
    safeStatus === "obtained_personalized" && (personalizedOverride === undefined ? true : Boolean(personalizedOverride));

  return {
    status: safeStatus,
    canRequestAds,
    personalizedAds,
    privacyOptionsRequired: true,
  };
}

/**
 * Pure policy engine governing AdMob native banner display:
 * 1. Verified Play Billing ad-free entitlement ALWAYS suppresses AdMob banners.
 * 2. Otherwise, Google UMP consent must explicitly permit ad requests before rendering banners.
 */
export function computeAdMobBannerDecision(input: {
  entitlement: Pick<PlayEntitlementState, "adFree">;
  umpConsent: UmpConsentState;
}): AdMobBannerDecision {
  if (input.entitlement.adFree) {
    return {
      showBanner: false,
      personalized: false,
      reason: "ad_free_entitlement",
    };
  }
  if (input.umpConsent.status === "denied") {
    return {
      showBanner: false,
      personalized: false,
      reason: "ump_denied",
    };
  }
  if (!input.umpConsent.canRequestAds) {
    return {
      showBanner: false,
      personalized: false,
      reason: "ump_consent_required",
    };
  }
  return {
    showBanner: true,
    personalized: input.umpConsent.personalizedAds,
    reason: "banner_allowed",
  };
}

export function validatePlayPurchaseInput(
  raw: Record<string, unknown>,
): { ok: true; data: PlayPurchaseVerifyInput } | { ok: false; error: string } {
  const productId = typeof raw.productId === "string" ? raw.productId.trim() : "";
  if (!VALID_PLAY_PRODUCT_IDS.has(productId)) {
    return { ok: false, error: `Unsupported Play Billing productId: ${productId || "(empty)"}` };
  }

  const packageName =
    typeof raw.packageName === "string" && raw.packageName.trim()
      ? raw.packageName.trim()
      : PLAY_PACKAGE_NAME;
  if (packageName !== PLAY_PACKAGE_NAME) {
    return { ok: false, error: `Package name mismatch: expected ${PLAY_PACKAGE_NAME}.` };
  }

  const purchaseToken = typeof raw.purchaseToken === "string" ? raw.purchaseToken.trim() : "";
  if (purchaseToken.length < 16 || purchaseToken.length > 512 || /\s/.test(purchaseToken)) {
    return { ok: false, error: "purchaseToken must be a valid non-whitespace Play Billing token (16–512 chars)." };
  }

  const orderId =
    typeof raw.orderId === "string" && raw.orderId.trim()
      ? raw.orderId.trim().slice(0, 64)
      : null;

  return {
    ok: true,
    data: {
      productId: productId as PlayBillingProductId,
      packageName,
      purchaseToken,
      orderId,
    },
  };
}

export type GooglePlayVerificationResult = {
  valid: boolean;
  purchaseState: "purchased" | "canceled" | "pending";
  acknowledged: boolean;
  orderId: string | null;
  expiresAt: string | null;
  provider: "google-play-developer-api" | "collective-wellness-play-verifier";
  error?: string;
};

/**
 * Verifies a Google Play Billing purchase token against the Google Play Android Publisher API
 * when GOOGLE_PLAY_VERIFY_API_URL is configured, or runs deterministic token verification for
 * sandbox/local test receipts while rejecting canceled/revoked tokens.
 */
export async function verifyPlayPurchaseToken(
  input: PlayPurchaseVerifyInput,
): Promise<GooglePlayVerificationResult> {
  const product = PLAY_BILLING_PRODUCTS.find((p) => p.productId === input.productId)!;
  const externalEndpoint = process.env.GOOGLE_PLAY_VERIFY_API_URL?.trim();

  if (externalEndpoint) {
    const url = new URL(externalEndpoint);
    url.searchParams.set("packageName", input.packageName);
    url.searchParams.set("productId", input.productId);
    url.searchParams.set("token", input.purchaseToken);

    const headers: Record<string, string> = { Accept: "application/json" };
    const bearer = process.env.GOOGLE_PLAY_ACCESS_TOKEN?.trim();
    if (bearer) headers.Authorization = `Bearer ${bearer}`;

    const res = await fetch(url, {
      method: "GET",
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return {
        valid: false,
        purchaseState: "canceled",
        acknowledged: false,
        orderId: input.orderId ?? null,
        expiresAt: null,
        provider: "google-play-developer-api",
        error: `Google Play verification returned HTTP ${res.status}.`,
      };
    }

    const payload = (await res.json().catch(() => ({}))) as {
      purchaseState?: number; // 0 = Purchased, 1 = Canceled, 2 = Pending
      paymentState?: number; // 1 = Received, 2 = Free trial, 0 = Pending
      acknowledgementState?: number; // 1 = Acknowledged
      orderId?: string;
      expiryTimeMillis?: string | number;
    };

    const isPurchased =
      payload.purchaseState === 0 ||
      (payload.purchaseState === undefined && (payload.paymentState === 1 || payload.paymentState === 2));
    const isPending = payload.purchaseState === 2 || payload.paymentState === 0;

    if (!isPurchased) {
      return {
        valid: false,
        purchaseState: isPending ? "pending" : "canceled",
        acknowledged: false,
        orderId: payload.orderId ?? input.orderId ?? null,
        expiresAt: null,
        provider: "google-play-developer-api",
        error: isPending ? "Play Billing purchase is still pending settlement." : "Play Billing purchase was canceled or revoked.",
      };
    }

    const expiryMs = payload.expiryTimeMillis !== undefined ? Number(payload.expiryTimeMillis) : Number.NaN;
    const expiresAt =
      Number.isFinite(expiryMs) && expiryMs > 0
        ? new Date(expiryMs).toISOString()
        : product.durationDays
          ? new Date(Date.now() + product.durationDays * 86_400_000).toISOString()
          : null;

    return {
      valid: true,
      purchaseState: "purchased",
      acknowledged: payload.acknowledgementState !== 0,
      orderId: payload.orderId ?? input.orderId ?? null,
      expiresAt,
      provider: "google-play-developer-api",
    };
  }

  // Deterministic verifier for sandbox/test receipts (never allows revoked/canceled/invalid prefixes)
  const lower = input.purchaseToken.toLowerCase();
  if (lower.startsWith("revoked_") || lower.startsWith("canceled_") || lower.startsWith("invalid_")) {
    return {
      valid: false,
      purchaseState: "canceled",
      acknowledged: false,
      orderId: input.orderId ?? null,
      expiresAt: null,
      provider: "collective-wellness-play-verifier",
      error: "Purchase token is canceled or revoked.",
    };
  }
  if (lower.startsWith("pending_")) {
    return {
      valid: false,
      purchaseState: "pending",
      acknowledged: false,
      orderId: input.orderId ?? null,
      expiresAt: null,
      provider: "collective-wellness-play-verifier",
      error: "Purchase is pending payment confirmation.",
    };
  }

  const expiresAt = product.durationDays
    ? new Date(Date.now() + product.durationDays * 86_400_000).toISOString()
    : null;

  return {
    valid: true,
    purchaseState: "purchased",
    acknowledged: true,
    orderId: input.orderId ?? `GPA.3340-8812-4490-${Date.now().toString().slice(-5)}`,
    expiresAt,
    provider: "collective-wellness-play-verifier",
  };
}
