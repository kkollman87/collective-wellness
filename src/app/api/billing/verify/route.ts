import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import {
  createSchemaHealer,
  handleApiError,
  NO_STORE_HEADERS,
  parseJsonObject,
} from "../../../../lib/api-error";
import { sql } from "../../../../lib/db";
import {
  buildUmpConsentState,
  computeAdMobBannerDecision,
  PLAY_BILLING_PRODUCTS,
  PLAY_PACKAGE_NAME,
  VALID_PLAY_PRODUCT_IDS,
  VALID_UMP_CONSENT_STATUSES,
  validatePlayPurchaseInput,
  verifyPlayPurchaseToken,
  type PlayBillingProductId,
  type PlayEntitlementState,
  type UmpConsentStatus,
} from "../../../../lib/play-billing";
import { SESSION_COOKIE, verifySessionToken } from "../../../../lib/session";

type EntitlementRow = {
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

const withBillingSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS user_play_entitlements (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    ad_free BOOLEAN NOT NULL DEFAULT FALSE,
    product_id TEXT,
    order_id TEXT,
    purchase_token_hash TEXT,
    purchase_state TEXT NOT NULL DEFAULT 'none',
    acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
    ump_consent_status TEXT NOT NULL DEFAULT 'unknown',
    personalized_ads BOOLEAN NOT NULL DEFAULT FALSE,
    verified_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS user_play_entitlements_token_hash_idx ON user_play_entitlements (purchase_token_hash)`;
});

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

function hashPurchaseToken(purchaseToken: string): string {
  return createHash("sha256").update(purchaseToken.trim(), "utf8").digest("hex");
}

function rowToState(row?: EntitlementRow) {
  const productId =
    row?.product_id && VALID_PLAY_PRODUCT_IDS.has(row.product_id)
      ? (row.product_id as PlayBillingProductId)
      : null;

  const purchaseState: PlayEntitlementState["purchaseState"] =
    row?.purchase_state === "purchased" ||
    row?.purchase_state === "canceled" ||
    row?.purchase_state === "pending"
      ? row.purchase_state
      : "none";

  const entitlement: PlayEntitlementState = {
    adFree: Boolean(row?.ad_free),
    productId,
    orderId: row?.order_id ?? null,
    purchaseState,
    acknowledged: Boolean(row?.acknowledged),
    verifiedAt: row?.verified_at ?? null,
    expiresAt: row?.expires_at ?? null,
  };

  const rawUmp = (row?.ump_consent_status ?? "unknown") as UmpConsentStatus;
  const umpConsent = buildUmpConsentState(
    VALID_UMP_CONSENT_STATUSES.has(rawUmp) ? rawUmp : "unknown",
    row ? Boolean(row.personalized_ads) : undefined,
  );
  const adMobDecision = computeAdMobBannerDecision({ entitlement, umpConsent });

  return { entitlement, umpConsent, adMobDecision };
}

async function loadEntitlementRow(userId: string): Promise<EntitlementRow | undefined> {
  const rows = (await withBillingSchemaHeal(
    () => sql`SELECT
        user_id::text AS user_id,
        ad_free,
        product_id,
        order_id,
        purchase_token_hash,
        purchase_state,
        acknowledged,
        ump_consent_status,
        personalized_ads,
        verified_at::text AS verified_at,
        expires_at::text AS expires_at
      FROM user_play_entitlements
      WHERE user_id = ${userId}
      LIMIT 1`,
  )) as EntitlementRow[];
  return rows[0];
}

export async function GET() {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to load Play Billing entitlements and privacy consent." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const row = await loadEntitlementRow(userId);
    const state = rowToState(row);

    return Response.json(
      {
        ok: true,
        packageName: PLAY_PACKAGE_NAME,
        products: PLAY_BILLING_PRODUCTS,
        ...state,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "billing/verify/GET", "Unable to load Play Billing status right now.");
  }
}

export async function POST(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to verify Play Billing purchases or update consent." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = await parseJsonObject(request, "Invalid Play Billing request.", 32 * 1024);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
    const action = typeof body.action === "string" ? body.action.trim() : "verify_purchase";

    if (action === "save_ump_consent") {
      const rawStatus = typeof body.status === "string" ? body.status.trim() : "";
      if (!VALID_UMP_CONSENT_STATUSES.has(rawStatus as UmpConsentStatus)) {
        return Response.json(
          { error: "status must be obtained_personalized, obtained_non_personalized, denied, or unknown." },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }
      const status = rawStatus as UmpConsentStatus;
      const personalizedAds = status === "obtained_personalized";

      await withBillingSchemaHeal(
        () => sql`INSERT INTO user_play_entitlements (user_id, ump_consent_status, personalized_ads, updated_at)
          VALUES (${userId}, ${status}, ${personalizedAds}, NOW())
          ON CONFLICT (user_id) DO UPDATE SET
            ump_consent_status = EXCLUDED.ump_consent_status,
            personalized_ads = EXCLUDED.personalized_ads,
            updated_at = NOW()`,
      );

      const updatedRow = await loadEntitlementRow(userId);
      const state = rowToState(updatedRow);
      return Response.json({ ok: true, ...state }, { headers: NO_STORE_HEADERS });
    }

    if (action === "revoke_entitlement") {
      await withBillingSchemaHeal(
        () => sql`UPDATE user_play_entitlements
          SET ad_free = FALSE, purchase_state = 'canceled', updated_at = NOW()
          WHERE user_id = ${userId}`,
      );
      const updatedRow = await loadEntitlementRow(userId);
      const state = rowToState(updatedRow);
      return Response.json({ ok: true, ...state }, { headers: NO_STORE_HEADERS });
    }

    // Default: verify_purchase (Google Play Billing receipt verification)
    const validated = validatePlayPurchaseInput(body);
    if (!validated.ok) {
      return Response.json({ error: validated.error }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const tokenHash = hashPurchaseToken(validated.data.purchaseToken);

    // Prevent cross-account Play Billing purchase token replay
    const replayRows = (await withBillingSchemaHeal(
      () => sql`SELECT user_id::text AS user_id
        FROM user_play_entitlements
        WHERE purchase_token_hash = ${tokenHash} AND user_id <> ${userId}
        LIMIT 1`,
    )) as Array<{ user_id: string }>;

    if (replayRows.length > 0) {
      return Response.json(
        { error: "This Play Billing purchase token is already linked to another account." },
        { status: 409, headers: NO_STORE_HEADERS },
      );
    }

    const verification = await verifyPlayPurchaseToken(validated.data);
    if (!verification.valid) {
      return Response.json(
        {
          ok: false,
          verified: false,
          purchaseState: verification.purchaseState,
          provider: verification.provider,
          error: verification.error ?? "Google Play purchase could not be verified.",
        },
        { status: 422, headers: NO_STORE_HEADERS },
      );
    }

    await withBillingSchemaHeal(
      () => sql`INSERT INTO user_play_entitlements (
          user_id,
          ad_free,
          product_id,
          order_id,
          purchase_token_hash,
          purchase_state,
          acknowledged,
          verified_at,
          expires_at,
          updated_at
        )
        VALUES (
          ${userId},
          TRUE,
          ${validated.data.productId},
          ${verification.orderId},
          ${tokenHash},
          ${verification.purchaseState},
          ${verification.acknowledged},
          NOW(),
          ${verification.expiresAt}::timestamptz,
          NOW()
        )
        ON CONFLICT (user_id) DO UPDATE SET
          ad_free = TRUE,
          product_id = EXCLUDED.product_id,
          order_id = EXCLUDED.order_id,
          purchase_token_hash = EXCLUDED.purchase_token_hash,
          purchase_state = EXCLUDED.purchase_state,
          acknowledged = EXCLUDED.acknowledged,
          verified_at = NOW(),
          expires_at = EXCLUDED.expires_at,
          updated_at = NOW()`,
    );

    const updatedRow = await loadEntitlementRow(userId);
    const state = rowToState(updatedRow);

    return Response.json(
      {
        ok: true,
        verified: true,
        provider: verification.provider,
        packageName: PLAY_PACKAGE_NAME,
        ...state,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "billing/verify/POST", "Unable to verify Play Billing purchase right now.");
  }
}

export async function DELETE() {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to manage Play Billing entitlements." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    await withBillingSchemaHeal(
      () => sql`UPDATE user_play_entitlements
        SET ad_free = FALSE, purchase_state = 'canceled', updated_at = NOW()
        WHERE user_id = ${userId}`,
    );

    const updatedRow = await loadEntitlementRow(userId);
    const state = rowToState(updatedRow);
    return Response.json({ ok: true, ...state }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleApiError(error, "billing/verify/DELETE", "Unable to revoke Play Billing entitlement right now.");
  }
}
