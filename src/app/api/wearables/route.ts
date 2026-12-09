import { cookies } from "next/headers";
import { handleApiError, NO_STORE_HEADERS } from "../../../lib/api-error";
import { getLocalCalendarDate } from "../../../lib-date";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";
import { aggregateDailyBiometricSnapshots, WEARABLE_PROVIDERS } from "../../../lib/wearables";
import { loadUserWearableSnapshots } from "../../../lib/wearables-db";

export async function GET() {
  try {
    const store = await cookies();
    const userId = verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;

    if (!userId) {
      return Response.json(
        {
          authenticated: false,
          hmacAlgorithm: "HMAC-SHA256",
          providers: WEARABLE_PROVIDERS,
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    const todayKey = getLocalCalendarDate().dateKey;
    const snapshots = await loadUserWearableSnapshots(userId);
    const dailySummary = aggregateDailyBiometricSnapshots(snapshots, todayKey);

    return Response.json(
      {
        authenticated: true,
        hmacAlgorithm: "HMAC-SHA256",
        providers: WEARABLE_PROVIDERS,
        dailySummary,
        syncedCount: snapshots.length,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "wearables/GET", "Unable to load wearable integrations right now.");
  }
}
