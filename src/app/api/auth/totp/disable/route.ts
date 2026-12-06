import { cookies } from "next/headers";
import { handleApiError, isInvalidUuidError, NO_STORE_HEADERS, parseJsonObject } from "../../../../../lib/api-error";
import { sql } from "../../../../../lib/db";
import { SESSION_COOKIE, verifySessionToken } from "../../../../../lib/session";
import { decryptTotpSecret, verifyTotp } from "../../../../../lib/totp";

export async function POST(request: Request) {
  const parsed = await parseJsonObject(request, "Enter your authenticator code.");
  if (!parsed.ok) return parsed.response;
  const code = typeof parsed.body.code === "string" ? parsed.body.code : "";

  try {
    const store = await cookies();
    const claims = verifySessionToken(store.get(SESSION_COOKIE)?.value);
    if (!claims) {
      return Response.json({ error: "Sign in to manage authenticator settings." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const rows = await sql`SELECT totp_secret, totp_enabled FROM users WHERE id = ${claims.sub} LIMIT 1`;
    const user = rows[0] as { totp_secret: string | null; totp_enabled: boolean } | undefined;

    let validCode = false;
    if (user?.totp_enabled && user.totp_secret) {
      try {
        validCode = verifyTotp(decryptTotpSecret(user.totp_secret), code);
      } catch {
        validCode = false;
      }
    }
    if (!validCode) {
      return Response.json({ error: "That authenticator code is incorrect." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    await sql`UPDATE users
      SET totp_enabled = FALSE, totp_secret = NULL
      WHERE id = ${claims.sub} AND totp_enabled = TRUE
      RETURNING id`;
    return Response.json({ enabled: false }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (isInvalidUuidError(error)) {
      return Response.json({ error: "Sign in to manage authenticator settings." }, { status: 401, headers: NO_STORE_HEADERS });
    }
    return handleApiError(error, "auth/totp/disable", "Unable to disable authenticator verification right now.");
  }
}
