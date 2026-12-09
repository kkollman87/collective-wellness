import { timingSafeEqual } from "node:crypto";
import { handleApiError, NO_STORE_HEADERS } from "../../../../../lib/api-error";
import {
  aggregateDailyBiometricSnapshots,
  getWearableProvider,
  normalizeWearableWebhookPayload,
} from "../../../../../lib/wearables";
import {
  loadUserWearableSnapshots,
  upsertWearableSnapshot,
} from "../../../../../lib/wearables-db";
import {
  extractSignatureHeader,
  extractTimestampHeader,
  resolveWebhookSecret,
  verifyWearableWebhookSignature,
} from "../../../../../lib/wearables-hmac";

const MAX_WEBHOOK_BYTES = 131_072; // 128 KiB

function verifyTokenMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Handles provider webhook verification challenges (Strava hub.challenge, Fitbit verify, health checks).
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  try {
    const { provider: rawProvider } = await context.params;
    const provider = getWearableProvider(rawProvider);
    if (!provider) {
      return Response.json(
        { error: "Unsupported wearable webhook provider." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    const url = new URL(request.url);
    const hubMode = url.searchParams.get("hub.mode");
    const hubChallenge = url.searchParams.get("hub.challenge");
    const hubVerifyToken = url.searchParams.get("hub.verify_token");
    const fitbitVerify = url.searchParams.get("verify");

    const configuredVerifyToken =
      process.env[`${provider.envSecretKey}_VERIFY_TOKEN`]?.trim() ||
      process.env.WEARABLE_WEBHOOK_VERIFY_TOKEN?.trim() ||
      resolveWebhookSecret(provider);

    if (hubMode === "subscribe" && hubChallenge) {
      if (!configuredVerifyToken || !hubVerifyToken || !verifyTokenMatches(hubVerifyToken, configuredVerifyToken)) {
        return Response.json(
          { error: "Invalid webhook subscription verification token." },
          { status: 403, headers: NO_STORE_HEADERS },
        );
      }
      return Response.json({ "hub.challenge": hubChallenge }, { status: 200, headers: NO_STORE_HEADERS });
    }

    if (fitbitVerify !== null) {
      if (!configuredVerifyToken || !verifyTokenMatches(fitbitVerify, configuredVerifyToken)) {
        return new Response(null, { status: 404, headers: NO_STORE_HEADERS });
      }
      return new Response(null, { status: 204, headers: NO_STORE_HEADERS });
    }

    return Response.json(
      {
        ok: true,
        provider: provider.id,
        name: provider.name,
        signatureHeaders: provider.signatureHeaders,
        hmacAlgorithm: "HMAC-SHA256",
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "wearables/webhook/GET", "Unable to process webhook verification.");
  }
}

/**
 * Verifies HMAC-SHA256 webhook signature over raw bytes, normalizes biometric metrics
 * across all 11 supported providers, and persists idempotently to Neon Postgres.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  try {
    const { provider: rawProvider } = await context.params;
    const provider = getWearableProvider(rawProvider);
    if (!provider) {
      return Response.json(
        { error: "Unsupported wearable webhook provider." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    const declaredLength = request.headers.get("content-length");
    if (declaredLength !== null) {
      const parsedLength = Number(declaredLength);
      if (Number.isFinite(parsedLength) && parsedLength > MAX_WEBHOOK_BYTES) {
        return Response.json(
          { error: "Webhook payload is too large." },
          { status: 413, headers: NO_STORE_HEADERS },
        );
      }
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BYTES) {
      return Response.json(
        { error: "Webhook payload is too large." },
        { status: 413, headers: NO_STORE_HEADERS },
      );
    }

    const signatureHeader = extractSignatureHeader(request.headers, provider);
    const timestampHeader = extractTimestampHeader(request.headers, provider);
    const secret = resolveWebhookSecret(provider);

    const verification = verifyWearableWebhookSignature({
      rawBody,
      signatureHeader,
      timestampHeader,
      secret,
    });
    if (!verification.ok) {
      return Response.json(
        { error: verification.error },
        { status: verification.status, headers: NO_STORE_HEADERS },
      );
    }

    let parsedBody: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return Response.json({ error: "Webhook body must be a JSON object." }, { status: 400, headers: NO_STORE_HEADERS });
      }
      parsedBody = parsed as Record<string, unknown>;
    } catch {
      return Response.json({ error: "Malformed JSON webhook payload." }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const normalized = normalizeWearableWebhookPayload(provider, parsedBody);
    if (!normalized.ok) {
      return Response.json({ error: normalized.error }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const targetUserId = normalized.userId || request.headers.get("x-cw-user-id")?.trim() || null;
    if (!targetUserId) {
      return Response.json(
        { error: "Webhook payload must specify userId or x-cw-user-id header." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const { snapshot, deduplicated } = await upsertWearableSnapshot({
      userId: targetUserId,
      snapshot: normalized.snapshot,
      signatureVerified: true,
    });

    const allSnapshots = await loadUserWearableSnapshots(targetUserId);
    const dailySummary = aggregateDailyBiometricSnapshots(allSnapshots, snapshot.localDate);

    return Response.json(
      {
        ok: true,
        verified: true,
        deduplicated,
        provider: provider.id,
        eventId: snapshot.eventId,
        snapshot,
        dailySummary,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "wearables/webhook/POST", "Unable to process wearable webhook right now.");
  }
}
