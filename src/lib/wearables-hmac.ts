import { createHmac, timingSafeEqual } from "node:crypto";
import type { WearableProviderSpec } from "./wearables";

const MAX_TIMESTAMP_SKEW_SECONDS = 300; // 5-minute replay protection window

export function resolveWebhookSecret(provider: WearableProviderSpec): string | null {
  const providerSpecific = process.env[provider.envSecretKey]?.trim();
  if (providerSpecific) return providerSpecific;
  const shared = process.env.WEARABLE_WEBHOOK_SECRET?.trim();
  return shared || null;
}

export function extractSignatureHeader(
  headers: Pick<Headers, "get">,
  provider: WearableProviderSpec,
): string | null {
  for (const name of provider.signatureHeaders) {
    const value = headers.get(name)?.trim();
    if (value) return value;
  }
  return null;
}

export function extractTimestampHeader(
  headers: Pick<Headers, "get">,
  provider: WearableProviderSpec,
): string | null {
  for (const name of provider.timestampHeaders) {
    const value = headers.get(name)?.trim();
    if (value) return value;
  }
  return null;
}

export function computeWearableHmacSignature(
  rawBody: string,
  secret: string,
  options?: { timestamp?: string | null; encoding?: "hex" | "base64"; prefixSha256?: boolean },
): string {
  const encoding = options?.encoding ?? "hex";
  const signedInput = options?.timestamp ? `${options.timestamp}.${rawBody}` : rawBody;
  const digest = createHmac("sha256", secret).update(signedInput, "utf8").digest(encoding);
  return encoding === "hex" && options?.prefixSha256 !== false ? `sha256=${digest}` : digest;
}

function constantTimeCompareBytes(a: Buffer, b: Buffer): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Verifies HMAC-SHA256 webhook signatures using constant-time byte comparison
 * and optional timestamp replay protection (+/- 5 minutes).
 * Supports `sha256=<hex>`, raw `<hex>`, and `<base64>` signatures.
 */
export function verifyWearableWebhookSignature(input: {
  rawBody: string;
  signatureHeader: string | null;
  timestampHeader?: string | null;
  secret: string | null;
  nowMs?: number;
}): { ok: true } | { ok: false; status: 401 | 503; error: string } {
  if (!input.secret) {
    return {
      ok: false,
      status: 503,
      error: "Wearable webhook signing secret is not configured.",
    };
  }
  const sigRaw = input.signatureHeader?.trim();
  if (!sigRaw) {
    return {
      ok: false,
      status: 401,
      error: "Missing webhook HMAC signature header.",
    };
  }

  let validTimestamp: string | null = null;
  if (input.timestampHeader && input.timestampHeader.trim()) {
    const tsRaw = input.timestampHeader.trim();
    const numeric = Number(tsRaw);
    const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1000);
    let tsSec: number;
    if (Number.isFinite(numeric)) {
      tsSec = numeric > 1_000_000_000_000 ? Math.floor(numeric / 1000) : Math.floor(numeric);
    } else {
      const parsedMs = Date.parse(tsRaw);
      if (Number.isNaN(parsedMs)) {
        return { ok: false, status: 401, error: "Invalid webhook timestamp header." };
      }
      tsSec = Math.floor(parsedMs / 1000);
    }
    if (Math.abs(nowSec - tsSec) > MAX_TIMESTAMP_SKEW_SECONDS) {
      return { ok: false, status: 401, error: "Webhook timestamp outside allowed replay window." };
    }
    validTimestamp = tsRaw;
  }

  const candidateInputs = validTimestamp
    ? [`${validTimestamp}.${input.rawBody}`, `${validTimestamp}${input.rawBody}`, input.rawBody]
    : [input.rawBody];

  const strippedHex = sigRaw.toLowerCase().startsWith("sha256=")
    ? sigRaw.slice(7).trim()
    : sigRaw;

  const isHexLike = /^[0-9a-f]{64}$/i.test(strippedHex);
  const providedBytes = isHexLike
    ? Buffer.from(strippedHex, "hex")
    : Buffer.from(sigRaw, "base64");

  for (const payload of candidateInputs) {
    const expectedDigest = createHmac("sha256", input.secret).update(payload, "utf8").digest();
    if (constantTimeCompareBytes(expectedDigest, providedBytes)) {
      return { ok: true };
    }
  }

  return {
    ok: false,
    status: 401,
    error: "Invalid webhook HMAC signature.",
  };
}
