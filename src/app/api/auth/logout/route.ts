import { handleApiError, NO_STORE_HEADERS } from "../../../../lib/api-error";
import { clearSessionCookie } from "../../../../lib/session";

export async function POST() {
  try {
    await clearSessionCookie();
    return Response.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleApiError(error, "auth/logout", "Unable to sign out right now.");
  }
}
