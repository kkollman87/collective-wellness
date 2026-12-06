import { cookies } from "next/headers";
import { handleApiError, isInvalidUuidError, NO_STORE_HEADERS, parseJsonObject } from "../../../../../lib/api-error";
import { sql } from "../../../../../lib/db";
import { clearMfaChallengeCookie, setSessionCookie, verifySignedChallenge } from "../../../../../lib/session";
import { decryptTotpSecret, verifyTotp } from "../../../../../lib/totp";

export async function POST(request: Request) {
  const parsed = await parseJsonObject(request, "Enter your authenticator code.");
  if (!parsed.ok) return parsed.response;
  const code = typeof parsed.body.code === "string" ? parsed.body.code : "";

  try {
    const store = await cookies();
    const challenge = verifySignedChallenge(store.get("cw_mfa_challenge")?.value);
    if (!challenge) {
      return Response.json(
        { error: "Your sign-in verification expired. Please sign in again." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const rows = await sql`SELECT id, email, display_name, totp_secret, totp_enabled FROM users WHERE id = ${challenge.sub} LIMIT 1`;
    const user = rows[0] as { id: string; email: string; display_name: string | null; totp_secret: string | null; totp_enabled: boolean } | undefined;

    let validCode = false;
    if (user?.totp_enabled && user.totp_secret) {
      try {
        validCode = verifyTotp(decryptTotpSecret(user.totp_secret), code);
      } catch {
        validCode = false;
      }
    }
    if (!user || !validCode) {
      return Response.json({ error: "That authenticator code is incorrect." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    await setSessionCookie(user.id, challenge.rememberMe === true);
    await clearMfaChallengeCookie();
    return Response.json(
      { id: user.id, email: user.email, displayName: user.display_name ?? user.email },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (isInvalidUuidError(error)) {
      return Response.json(
        { error: "Your sign-in verification expired. Please sign in again." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }
    return handleApiError(error, "auth/login/totp", "Unable to verify your authenticator code right now.");
  }
}
