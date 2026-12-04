import { cookies } from "next/headers";
import { sql } from "../../../lib/db";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";

const methods = ["push", "in-app", "email", "muted"] as const;

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

export async function GET() {
  const userId = await sessionUserId();
  if (!userId) return Response.json({ error: "Sign in to load settings." }, { status: 401 });
  const rows = await sql`SELECT notification_method FROM user_settings WHERE user_id = ${userId} LIMIT 1`;
  return Response.json({ notificationMethod: rows[0]?.notification_method ?? "in-app" });
}

export async function PATCH(request: Request) {
  const userId = await sessionUserId();
  if (!userId) return Response.json({ error: "Sign in to update settings." }, { status: 401 });
  let body: { notificationMethod?: unknown };
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid request body." }, { status: 400 }); }
  if (typeof body.notificationMethod !== "string" || !methods.includes(body.notificationMethod as (typeof methods)[number])) {
    return Response.json({ error: "Invalid notification method." }, { status: 400 });
  }
  await sql`INSERT INTO user_settings (user_id, notification_method, updated_at)
    VALUES (${userId}, ${body.notificationMethod}, NOW())
    ON CONFLICT (user_id) DO UPDATE SET notification_method = EXCLUDED.notification_method, updated_at = NOW()`;
  return Response.json({ notificationMethod: body.notificationMethod });
}
