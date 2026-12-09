import { cookies } from "next/headers";
import { handleApiError, NO_STORE_HEADERS, parseJsonObject } from "../../../../lib/api-error";
import { getLocalCalendarDate } from "../../../../lib-date";
import { SESSION_COOKIE, verifySessionToken } from "../../../../lib/session";
import {
  aggregateDailyBiometricSnapshots,
  getWearableProvider,
  normalizeWearableWebhookPayload,
  WEARABLE_PROVIDERS,
} from "../../../../lib/wearables";
import {
  loadUserWearableSnapshots,
  upsertWearableSnapshot,
} from "../../../../lib/wearables-db";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

export async function GET(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to load synced wearable biometrics." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const url = new URL(request.url);
    const dateParam = url.searchParams.get("localDate")?.trim();
    const todayKey = dateParam && DATE_PATTERN.test(dateParam) ? dateParam : getLocalCalendarDate().dateKey;
    const snapshots = await loadUserWearableSnapshots(userId);
    const dailySummary = aggregateDailyBiometricSnapshots(snapshots, todayKey);

    if (url.searchParams.get("stream") === "1") {
      const ssePayload = `event: biometric-sync\ndata: ${JSON.stringify({
        todayKey,
        dailySummary,
        snapshots: snapshots.slice(0, 25),
      })}\n\n`;
      return new Response(ssePayload, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-store, no-transform",
          Connection: "keep-alive",
        },
      });
    }

    return Response.json(
      {
        todayKey,
        providers: WEARABLE_PROVIDERS,
        snapshots,
        dailySummary,
        lastSyncedAt: dailySummary.lastSyncedAt,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "wearables/sync/GET", "Unable to load wearable sync status right now.");
  }
}

export async function POST(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to synchronize wearable biometrics." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;

    const provider = getWearableProvider(parsed.body.provider);
    if (!provider) {
      return Response.json(
        { error: "Unknown wearable provider." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const todayKey = getLocalCalendarDate().dateKey;
    const normalized = normalizeWearableWebhookPayload(provider, parsed.body, todayKey);
    if (!normalized.ok) {
      return Response.json({ error: normalized.error }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const { snapshot, deduplicated } = await upsertWearableSnapshot({
      userId,
      snapshot: normalized.snapshot,
      signatureVerified: true,
    });

    const snapshots = await loadUserWearableSnapshots(userId);
    const dailySummary = aggregateDailyBiometricSnapshots(snapshots, snapshot.localDate);

    return Response.json(
      {
        ok: true,
        deduplicated,
        snapshot,
        snapshots,
        dailySummary,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "wearables/sync/POST", "Unable to sync wearable biometrics right now.");
  }
}
