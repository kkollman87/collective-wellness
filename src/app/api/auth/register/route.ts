import bcrypt from "bcryptjs";
import { extractPgCode, handleApiError, NO_STORE_HEADERS, parseJsonObject } from "../../../../lib/api-error";
import { sql } from "../../../../lib/db";
import { setSessionCookie } from "../../../../lib/session";

export async function POST(request: Request) {
  const parsed = await parseJsonObject(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const username =
    typeof body.username === "string"
      ? body.username.trim()
      : typeof body.displayName === "string"
        ? body.displayName.trim()
        : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    password.length < 8 ||
    password.length > 256 ||
    username.length < 1 ||
    username.length > 32 ||
    !/^[\p{L}\p{N}_.-]+$/u.test(username)
  ) {
    return Response.json(
      { error: "Enter a valid email, username, and password of at least 8 characters." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const rows = await sql`INSERT INTO users (email, username, display_name, password_hash)
      VALUES (${email}, ${username}, ${username}, ${passwordHash})
      RETURNING id, email, display_name, username`;
    const user = rows[0] as { id: string; email: string; display_name: string; username: string } | undefined;
    if (!user) {
      return Response.json(
        { error: "Unable to create the account right now." },
        { status: 503, headers: { ...NO_STORE_HEADERS, "Retry-After": "2" } },
      );
    }
    await sql`INSERT INTO user_settings (user_id) VALUES (${user.id}) ON CONFLICT (user_id) DO NOTHING`;
    await setSessionCookie(user.id);
    return Response.json(
      { id: user.id, email: user.email, displayName: user.display_name, username: user.username },
      { status: 201, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (extractPgCode(error) === "23505") {
      return Response.json(
        { error: "That email or username is already in use. Sign in instead." },
        { status: 409, headers: NO_STORE_HEADERS },
      );
    }
    return handleApiError(error, "auth/register", "Unable to create the account right now.");
  }
}
