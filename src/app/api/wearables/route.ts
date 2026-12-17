import { cookies } from "next/headers";
import {
  handleApiError,
  isSchemaDriftError,
  NO_STORE_HEADERS,
  parseJsonObject,
} from "../../../lib/api-error";
import { getLocalCalendarDate } from "../../../lib-date";
import { sql } from "../../../lib/db";
import { normalizeOnboardingProfile } from "../../../lib/onboarding-profile";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";
import {
  mergeWearablesWithConnections,
  PARTNER_APPS,
  type WearableConnectionStatus,
} from "../../../lib/wearable-partners";
import { aggregateDailyBiometricSnapshots, WEARABLE_PROVIDERS } from "../../../lib/wearables";
import {
  loadUserWearableConnections,
  loadUserWearableSnapshots,
  upsertWearableConnection,
} from "../../../lib/wearables-db";

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

async function loadProfileHardwareForUser(userId: string) {
  try {
    const rows = await sql`SELECT onboarding_profile FROM user_settings WHERE user_id = ${userId} LIMIT 1`;
    const raw = (rows[0] as { onboarding_profile?: Record<string, unknown> | null } | undefined)?.onboarding_profile;
    return normalizeOnboardingProfile(raw);
  } catch (error) {
    if (isSchemaDriftError(error)) return normalizeOnboardingProfile(undefined);
    throw error;
  }
}

export async function GET() {
  try {
    const userId = await sessionUserId();

    if (!userId) {
      return Response.json(
        {
          authenticated: false,
          hmacAlgorithm: "HMAC-SHA256",
          providers: WEARABLE_PROVIDERS,
          partnerApps: PARTNER_APPS,
          connections: [],
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    const todayKey = getLocalCalendarDate().dateKey;
    const [snapshots, storedConnections, profile] = await Promise.all([
      loadUserWearableSnapshots(userId),
      loadUserWearableConnections(userId),
      loadProfileHardwareForUser(userId),
    ]);
    const dailySummary = aggregateDailyBiometricSnapshots(snapshots, todayKey);
    const connections = mergeWearablesWithConnections({
      presetHardware: profile.hardware,
      customWearables: profile.customWearables,
      storedConnections,
    });

    return Response.json(
      {
        authenticated: true,
        hmacAlgorithm: "HMAC-SHA256",
        providers: WEARABLE_PROVIDERS,
        partnerApps: PARTNER_APPS,
        connections,
        dailySummary,
        syncedCount: snapshots.length,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "wearables/GET", "Unable to load wearable integrations right now.");
  }
}

async function updateWearableConnection(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to update wearable connection status." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;

    const deviceName = typeof parsed.body.deviceName === "string" ? parsed.body.deviceName.trim() : "";
    if (!deviceName || deviceName.length > 60) {
      return Response.json(
        { error: "deviceName is required and must be 1–60 characters." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const rawStatus = typeof parsed.body.status === "string" ? parsed.body.status.trim().toLowerCase() : "";
    const rawAction = typeof parsed.body.action === "string" ? parsed.body.action.trim().toLowerCase() : "";
    let status: WearableConnectionStatus | null = null;
    if (rawStatus === "connected" || rawAction === "connect") status = "connected";
    else if (rawStatus === "not_connected" || rawStatus === "disconnected" || rawAction === "disconnect") {
      status = "not_connected";
    }
    if (!status) {
      return Response.json(
        { error: "status must be 'connected' or 'not_connected'." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const partnerApp = typeof parsed.body.partnerApp === "string" ? parsed.body.partnerApp : null;
    const connection = await upsertWearableConnection({
      userId,
      deviceName,
      partnerApp,
      status,
    });

    const [storedConnections, profile] = await Promise.all([
      loadUserWearableConnections(userId),
      loadProfileHardwareForUser(userId),
    ]);
    const connections = mergeWearablesWithConnections({
      presetHardware: profile.hardware,
      customWearables: profile.customWearables,
      storedConnections,
    });

    return Response.json(
      {
        ok: true,
        connection,
        connections,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "wearables/connection", "Unable to update wearable connection status right now.");
  }
}

export async function POST(request: Request) {
  return updateWearableConnection(request);
}

export async function PATCH(request: Request) {
  return updateWearableConnection(request);
}
