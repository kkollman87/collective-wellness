import { cookies } from "next/headers";
import { handleApiError, isInvalidUuidError, NO_STORE_HEADERS } from "../../../../lib/api-error";
import { sql } from "../../../../lib/db";
import { SESSION_COOKIE, verifySessionToken } from "../../../../lib/session";

export async function GET() {
  try {
    const store = await cookies();
    const claims = verifySessionToken(store.get(SESSION_COOKIE)?.value);
    if (!claims) return Response.json({ user: null }, { headers: NO_STORE_HEADERS });

    const rows = await sql`SELECT id, email, display_name, username FROM users WHERE id = ${claims.sub} LIMIT 1`;
    const user = rows[0] as { id: string; email: string; display_name: string | null; username: string | null } | undefined;
    if (!user) return Response.json({ user: null }, { headers: NO_STORE_HEADERS });

    return Response.json(
      {
        user: {
          id: user.id,
          email: user.email,
          displayName: user.display_name ?? user.email,
          username: user.username ?? undefined,
        },
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    // Malformed UUID in session cookie should resolve as unauthenticated instead of failing.
    if (isInvalidUuidError(error)) {
      return Response.json({ user: null }, { headers: NO_STORE_HEADERS });
    }
    return handleApiError(error, "auth/me", "Unable to verify session right now.");
  }
}
