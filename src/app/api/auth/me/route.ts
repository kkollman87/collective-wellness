import { sql } from "../../../../lib/db";
import { SESSION_COOKIE, verifySessionToken } from "../../../../lib/session";
import { cookies } from "next/headers";


export async function GET() {
  const store = await cookies();
  const claims = verifySessionToken(store.get(SESSION_COOKIE)?.value);
  if (!claims) return Response.json({ user: null });
  const rows = await sql`SELECT id, email, display_name FROM users WHERE id = ${claims.sub} LIMIT 1`;
  const user = rows[0] as { id: string; email: string; display_name: string | null } | undefined;
  if (!user) return Response.json({ user: null });
  return Response.json({ user: { id: user.id, email: user.email, displayName: user.display_name ?? user.email } });
}
