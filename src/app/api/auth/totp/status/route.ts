import { cookies } from "next/headers";
import { handleApiError, isInvalidUuidError, NO_STORE_HEADERS } from "../../../../../lib/api-error";
import { sql } from "../../../../../lib/db";
import { SESSION_COOKIE, verifySessionToken } from "../../../../../lib/session";

export async function GET() {
  try {
    const store = await cookies();
    const claims = verifySessionToken(store.get(SESSION_COOKIE)?.value);
    if (!claims) {
      return Response.json({ error: "Sign in to manage authenticator settings." }, { status: 401, headers: NO_STORE_HEADERS });
    }
    const rows = await sql`SELECT totp_enabled FROM users WHERE id = ${claims.sub} LIMIT 1`;
    return Response.json(
      { enabled: Boolean((rows[0] as { totp_enabled?: boolean } | undefined)?.totp_enabled) },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (isInvalidUuidError(error)) {
      return Response.json({ error: "Sign in to manage authenticator settings." }, { status: 401, headers: NO_STORE_HEADERS });
    }
    return handleApiError(error, "auth/totp/status", "Unable to load authenticator status right now.");
  }
}
