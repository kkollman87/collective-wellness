import bcrypt from "bcryptjs";
import { sql } from "../../../../lib/db";
import { setSessionCookie } from "../../../../lib/session";


export async function POST(request: Request) {
  let body: { email?: unknown; password?: unknown; displayName?: unknown };
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid request body." }, { status: 400 }); }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || displayName.length < 1 || displayName.length > 100) {
    return Response.json({ error: "Enter a valid email, display name, and password of at least 8 characters." }, { status: 400 });
  }
  const passwordHash = await bcrypt.hash(password, 12);
  try {
    const rows = await sql`INSERT INTO users (email, display_name, password_hash) VALUES (${email}, ${displayName}, ${passwordHash}) RETURNING id, email, display_name`;
    const user = rows[0] as { id: string; email: string; display_name: string };
    await sql`INSERT INTO user_settings (user_id) VALUES (${user.id}) ON CONFLICT (user_id) DO NOTHING`;
    await setSessionCookie(user.id);
    return Response.json({ id: user.id, email: user.email, displayName: user.display_name }, { status: 201 });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
      return Response.json({ error: "An account with this email already exists. Sign in instead." }, { status: 409 });
    }
    console.error("Registration failed.");
    return Response.json({ error: "Unable to create the account right now." }, { status: 500 });
  }
}
