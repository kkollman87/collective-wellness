import bcrypt from "bcryptjs";
import { sql } from "../../../../lib/db";
import { setSessionCookie } from "../../../../lib/session";


export async function POST(request: Request) {
  let body: { email?: unknown; password?: unknown };
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid request body." }, { status: 400 }); }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) return Response.json({ error: "Enter your email and password." }, { status: 400 });
  const rows = await sql`SELECT id, email, display_name, password_hash FROM users WHERE email = ${email} LIMIT 1`;
  const user = rows[0] as { id: string; email: string; display_name: string | null; password_hash: string } | undefined;
  if (!user || !(await bcrypt.compare(password, user.password_hash))) return Response.json({ error: "Email or password is incorrect." }, { status: 401 });
  await setSessionCookie(user.id);
  return Response.json({ id: user.id, email: user.email, displayName: user.display_name ?? user.email });
}
