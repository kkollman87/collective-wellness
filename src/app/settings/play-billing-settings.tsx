"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import {
  buildUmpConsentState,
  computeAdMobBannerDecision,
  PLAY_BILLING_PRODUCTS,
  PLAY_PACKAGE_NAME,
  type AdMobBannerDecision,
  type PlayBillingProductId,
  type PlayEntitlementState,
  type UmpConsentState,
  type UmpConsentStatus,
} from "../../lib/play-billing";

type BillingVerifyResponse = {
  ok?: boolean;
  verified?: boolean;
  error?: string;
  entitlement?: PlayEntitlementState;
  umpConsent?: UmpConsentState;
  adMobDecision?: AdMobBannerDecision;
};

const DEFAULT_ENTITLEMENT: PlayEntitlementState = {
  adFree: false,
  productId: null,
  orderId: null,
  purchaseState: "none",
  acknowledged: false,
  verifiedAt: null,
  expiresAt: null,
};

function umpBadgeLabel(status: UmpConsentStatus): string {
  if (status === "obtained_personalized") return "Personalized Ads";
  if (status === "obtained_non_personalized") return "Non-personalized";
  if (status === "denied") return "Consent declined";
  return "Consent required";
}

export default function PlayBillingSettings() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? null;

  const [entitlement, setEntitlement] = useState<PlayEntitlementState>(DEFAULT_ENTITLEMENT);
  const [umpConsent, setUmpConsent] = useState<UmpConsentState>(() => buildUmpConsentState("unknown"));
  const [selectedProduct, setSelectedProduct] = useState<PlayBillingProductId>("cw_ad_free_annual");
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [statusWarning, setStatusWarning] = useState(false);

  const adMobDecision = computeAdMobBannerDecision({ entitlement, umpConsent });

  const syncNativeAdMobAndUmp = useCallback(
    (nextUmp: UmpConsentState, nextEntitlement: PlayEntitlementState) => {
      if (typeof window === "undefined" || !window.AndroidNativeBridge) return;
      try {
        window.AndroidNativeBridge.setUmpConsentStatus?.(nextUmp.status, nextUmp.personalizedAds);
        const decision = computeAdMobBannerDecision({ entitlement: nextEntitlement, umpConsent: nextUmp });
        window.AndroidNativeBridge.setAdMobBannerVisible?.(decision.showBanner, nextEntitlement.adFree);
      } catch {
        /* ignore native bridge errors */
      }
    },
    [],
  );

  const hydrateFromServer = useCallback(async () => {
    if (!userScope) return;
    try {
      const res = await fetch("/api/billing/verify", {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as BillingVerifyResponse;
      const nextEnt = data.entitlement ?? DEFAULT_ENTITLEMENT;
      const nextUmp = data.umpConsent ?? buildUmpConsentState("unknown");
      setEntitlement(nextEnt);
      setUmpConsent(nextUmp);
      syncNativeAdMobAndUmp(nextUmp, nextEnt);
    } catch {
      /* offline or unauthenticated */
    }
  }, [syncNativeAdMobAndUmp, userScope]);

  useEffect(() => {
    if (!ready || !userScope) return;
    const controller = new AbortController();
    let active = true;
    async function hydrate() {
      try {
        const res = await fetch("/api/billing/verify", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok || !active) return;
        const data = (await res.json()) as BillingVerifyResponse;
        if (!active) return;
        const nextEnt = data.entitlement ?? DEFAULT_ENTITLEMENT;
        const nextUmp = data.umpConsent ?? buildUmpConsentState("unknown");
        setEntitlement(nextEnt);
        setUmpConsent(nextUmp);
        syncNativeAdMobAndUmp(nextUmp, nextEnt);
      } catch {
        /* offline or aborted */
      }
    }
    void hydrate();
    return () => {
      active = false;
      controller.abort();
    };
  }, [ready, syncNativeAdMobAndUmp, userScope]);

  async function updateUmpConsent(status: UmpConsentStatus) {
    setBusy(true);
    setStatusWarning(false);
    const optimisticUmp = buildUmpConsentState(status);
    setUmpConsent(optimisticUmp);
    syncNativeAdMobAndUmp(optimisticUmp, entitlement);

    try {
      if (userScope) {
        const res = await fetch("/api/billing/verify", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "save_ump_consent", status }),
        });
        const data = (await res.json().catch(() => ({}))) as BillingVerifyResponse;
        if (res.ok && data.umpConsent) {
          const nextEnt = data.entitlement ?? entitlement;
          setUmpConsent(data.umpConsent);
          setEntitlement(nextEnt);
          syncNativeAdMobAndUmp(data.umpConsent, nextEnt);
        }
      }
      setStatusMessage(`Google UMP privacy consent updated (${umpBadgeLabel(status)}).`);
    } catch {
      setStatusWarning(true);
      setStatusMessage("Updated UMP consent on this device. Cloud sync unavailable.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePurchaseAdFree() {
    setBusy(true);
    setStatusWarning(false);
    setStatusMessage("Verifying Play Billing purchase...");

    try {
      let purchaseToken = `cw_play_token_${selectedProduct}_${Date.now()}`;
      let orderId = `GPA.3340-8812-4490-${String(Date.now()).slice(-5)}`;
      let packageName = PLAY_PACKAGE_NAME;

      if (typeof window !== "undefined" && typeof window.AndroidNativeBridge?.launchPlayBillingPurchase === "function") {
        const rawReceipt = window.AndroidNativeBridge.launchPlayBillingPurchase(selectedProduct);
        const parsedReceipt = JSON.parse(rawReceipt) as {
          ok?: boolean;
          purchaseToken?: string;
          orderId?: string;
          packageName?: string;
          error?: string;
        };
        if (!parsedReceipt.ok || !parsedReceipt.purchaseToken) {
          setStatusWarning(true);
          setStatusMessage(parsedReceipt.error || "Google Play purchase was canceled.");
          return;
        }
        purchaseToken = parsedReceipt.purchaseToken;
        if (parsedReceipt.orderId) orderId = parsedReceipt.orderId;
        if (parsedReceipt.packageName) packageName = parsedReceipt.packageName;
      }

      const res = await fetch("/api/billing/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify_purchase",
          productId: selectedProduct,
          packageName,
          purchaseToken,
          orderId,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as BillingVerifyResponse;
      if (!res.ok || !data.verified || !data.entitlement) {
        setStatusWarning(true);
        setStatusMessage(data.error || "Unable to verify Play Billing purchase.");
        return;
      }

      const nextUmp = data.umpConsent ?? umpConsent;
      setEntitlement(data.entitlement);
      setUmpConsent(nextUmp);
      syncNativeAdMobAndUmp(nextUmp, data.entitlement);
      setStatusMessage("Play Billing purchase verified in Neon PostgreSQL. AdMob banners are now suppressed.");
    } catch {
      setStatusWarning(true);
      setStatusMessage("Network error verifying Play Billing purchase.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="security-options" data-testid="play-store-monetization-panel">
      <div className="calendar-sync-provider-row">
        <div>
          <span className="module-tag">GOOGLE UMP CONSENT &amp; ADMOB PRIVACY</span>
          <p className="group-hint">
            Manage Google User Messaging Platform (UMP) ad privacy consent. Verified Ad-Free members never see AdMob banners.
          </p>
        </div>
        <div className="calendar-sync-actions">
          <span
            className={umpConsent.canRequestAds ? "today-progress-pill" : "agenda-source-pill calendar"}
            data-testid="ump-consent-status"
          >
            {umpBadgeLabel(umpConsent.status)}
          </span>
          <span
            className={entitlement.adFree ? "today-progress-pill" : "agenda-source-pill event"}
            data-testid="admob-banner-status"
          >
            {entitlement.adFree
              ? "Ad-Free Active (Banner Suppressed)"
              : adMobDecision.showBanner
                ? adMobDecision.personalized
                  ? "Banner Active (Personalized)"
                  : "Banner Active (Non-Personalized)"
                : "Banner Hidden (Awaiting UMP Consent)"}
          </span>
        </div>
      </div>

      <div className="alarm-action-buttons" role="group" aria-label="Google UMP consent options">
        <button
          type="button"
          className="secondary-button"
          data-testid="ump-accept-personalized-btn"
          disabled={busy}
          onClick={() => void updateUmpConsent("obtained_personalized")}
        >
          Accept personalized ads
        </button>
        <button
          type="button"
          className="secondary-button"
          data-testid="ump-non-personalized-btn"
          disabled={busy}
          onClick={() => void updateUmpConsent("obtained_non_personalized")}
        >
          Non-personalized only
        </button>
        <button
          type="button"
          className="secondary-button"
          data-testid="ump-decline-btn"
          disabled={busy}
          onClick={() => void updateUmpConsent("denied")}
        >
          Decline ads
        </button>
      </div>

      {adMobDecision.showBanner && (
        <aside
          className="sh-card"
          aria-label="AdMob native banner placement"
          data-testid="admob-native-banner"
          data-personalized={adMobDecision.personalized ? "true" : "false"}
        >
          <p className="eyebrow">ADMOB NATIVE BANNER · FREE TIER</p>
          <p className="group-hint">
            Sponsored wellness placement ({adMobDecision.personalized ? "personalized" : "non-personalized"} per Google UMP). Upgrade below to remove banners across web &amp; Android.
          </p>
        </aside>
      )}

      <div className="calendar-sync-provider-row">
        <div>
          <span className="module-tag">GOOGLE PLAY BILLING · AD-FREE ENTITLEMENT</span>
          <p className="group-hint">
            Package <code>{PLAY_PACKAGE_NAME}</code> · Server-verified receipts persisted in Neon PostgreSQL.
          </p>
        </div>
        <span
          className={entitlement.adFree ? "today-progress-pill" : "agenda-source-pill calendar"}
          data-testid="ad-free-entitlement-badge"
        >
          {entitlement.adFree ? "Ad-Free Active ✓" : "Free Tier"}
        </span>
      </div>

      <div className="alarm-action-buttons">
        <label className="fasting-picker">
          Ad-Free Plan
          <select
            aria-label="Play Billing Ad-Free plan"
            data-testid="play-billing-sku-select"
            value={selectedProduct}
            disabled={busy}
            onChange={(e) => setSelectedProduct(e.target.value as PlayBillingProductId)}
          >
            {PLAY_BILLING_PRODUCTS.map((sku) => (
              <option key={sku.productId} value={sku.productId}>
                {sku.title} — {sku.priceLabel}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="primary-link"
          data-testid="play-billing-purchase-btn"
          disabled={busy || entitlement.adFree}
          onClick={() => void handlePurchaseAdFree()}
        >
          {entitlement.adFree ? "Ad-Free Unlocked ✓" : busy ? "Verifying..." : "Upgrade Ad-Free via Play Billing ↗"}
        </button>
        <button
          type="button"
          className="secondary-button"
          data-testid="play-billing-restore-btn"
          disabled={busy}
          onClick={() => void hydrateFromServer()}
        >
          Restore purchase
        </button>
      </div>

      {statusMessage && (
        <p
          role="status"
          className={statusWarning ? "save-warning" : "save-confirmation"}
          data-testid="play-billing-status"
        >
          {statusMessage}
        </p>
      )}
    </div>
  );
}
