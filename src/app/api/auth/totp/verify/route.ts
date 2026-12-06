import { cookies } from "next/headers";
import { handleApiError, isInvalidUuidError, NO_STORE_HEADERS, parseJsonObject } from "../../../../../lib/api-error";
import { sql } from "../../../../../lib/db";
import { SESSION_COOKIE, verifySessionToken } from "../../../../../lib/session";
import { decryptTotpSecret, verifyTotp } from "../../../../../lib/totp";

export async function POST(request: Request) {
  const parsed = await parseJsonObject(request, "Enter the six-digit code from your authenticator app.");
  if (!parsed.ok) return parsed.response;
  const code = typeof parsed.body.code === "string" ? parsed.body.code : "";

  try {
    const store = await cookies();
    const claims = verifySessionToken(store.get(SESSION_COOKIE)?.value);
    if (!claims) {
      return Response.json({ error: "Sign in to enable authenticator verification." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const rows = await sql`SELECT totp_secret, totp_enabled FROM users WHERE id = ${claims.sub} LIMIT 1`;
    const user = rows[0] as { totp_secret: string | null; totp_enabled: boolean } | undefined;
    if (!user?.totp_secret) {
      return Response.json({ error: "Start authenticator setup first." }, { status: 400, headers: NO_STORE_HEADERS });
    }
    if (user.totp_enabled) return Response.json({ enabled: true }, { headers: NO_STORE_HEADERS });

    let validCode = false;
    try {
      validCode = verifyTotp(decryptTotpSecret(user.totp_secret), code);
    } catch {
      validCode = false;
    }
    if (!validCode) {
      return Response.json(
        { error: "That code is incorrect. Check the time on your phone and try again." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const updated = await sql`UPDATE users
      SET totp_enabled = TRUE
      WHERE id = ${claims.sub} AND totp_secret = ${user.totp_secret}
      RETURNING id`;
    if (updated.length === 0) {
      return Response.json(
        { error: "Authenticator setup changed in another session. Please try again." },
        { status: 409, headers: NO_STORE_HEADERS },
      );
    }

    return Response.json({ enabled: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (isInvalidUuidError(error)) {
      return Response.json({ error: "Sign in to enable authenticator verification." }, { status: 401, headers: NO_STORE_HEADERS });
    }
    return handleApiError(error, "auth/totp/verify", "Unable to verify authenticator code right now.");
  }
}
