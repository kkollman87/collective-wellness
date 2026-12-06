import bcrypt from "bcryptjs";
import { handleApiError, NO_STORE_HEADERS, parseJsonObject } from "../../../../lib/api-error";
import { sql } from "../../../../lib/db";
import { setMfaChallengeCookie, setSessionCookie } from "../../../../lib/session";

export async function POST(request: Request) {
  const parsed = await parseJsonObject(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const identifier =
    typeof body.username === "string"
      ? body.username.trim().toLowerCase()
      : typeof body.email === "string"
        ? body.email.trim().toLowerCase()
        : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!identifier || !password || identifier.length > 320 || password.length > 256) {
    return Response.json({ error: "Enter your username or email and password." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  try {
    const rows = await sql`SELECT id, email, display_name, password_hash, totp_secret, totp_enabled FROM users WHERE LOWER(email) = ${identifier} OR LOWER(username) = ${identifier} LIMIT 1`;
    const user = rows[0] as { id: string; email: string; display_name: string | null; password_hash: string; totp_secret: string | null; totp_enabled: boolean } | undefined;
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return Response.json({ error: "Username/email or password is incorrect." }, { status: 401, headers: NO_STORE_HEADERS });
    }
    const rememberMe = body.rememberMe === true;
    if (user.totp_enabled && user.totp_secret) {
      await setMfaChallengeCookie(user.id, rememberMe);
      return Response.json({ requiresTotp: true }, { headers: NO_STORE_HEADERS });
    }
    await setSessionCookie(user.id, rememberMe);
    return Response.json(
      { id: user.id, email: user.email, displayName: user.display_name ?? user.email },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "auth/login", "Unable to sign in right now. Please try again.");
  }
}
