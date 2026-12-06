import { cookies } from "next/headers";
import { handleApiError, isInvalidUuidError, NO_STORE_HEADERS } from "../../../../../lib/api-error";
import { sql } from "../../../../../lib/db";
import { SESSION_COOKIE, verifySessionToken } from "../../../../../lib/session";
import { createTotpSecret, createTotpUri, encryptTotpSecret } from "../../../../../lib/totp";

export async function POST() {
  try {
    const store = await cookies();
    const claims = verifySessionToken(store.get(SESSION_COOKIE)?.value);
    if (!claims) {
      return Response.json({ error: "Sign in to set up an authenticator app." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const rows = await sql`SELECT email, totp_enabled FROM users WHERE id = ${claims.sub} LIMIT 1`;
    const user = rows[0] as { email: string; totp_enabled: boolean } | undefined;
    if (!user) return Response.json({ error: "Account not found." }, { status: 404, headers: NO_STORE_HEADERS });
    if (user.totp_enabled) {
      return Response.json({ error: "Authenticator verification is already enabled." }, { status: 409, headers: NO_STORE_HEADERS });
    }

    const secret = createTotpSecret();
    const updated = await sql`UPDATE users
      SET totp_secret = ${encryptTotpSecret(secret)}, totp_enabled = FALSE
      WHERE id = ${claims.sub} AND totp_enabled = FALSE
      RETURNING id`;
    if (updated.length === 0) {
      return Response.json({ error: "Authenticator verification is already enabled." }, { status: 409, headers: NO_STORE_HEADERS });
    }

    return Response.json({ secret, uri: createTotpUri(secret, user.email) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (isInvalidUuidError(error)) {
      return Response.json({ error: "Sign in to set up an authenticator app." }, { status: 401, headers: NO_STORE_HEADERS });
    }
    return handleApiError(error, "auth/totp/setup", "Unable to start authenticator setup right now.");
  }
}
