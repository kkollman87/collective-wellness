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
  const rows = await sql`SELECT notification_method, cycle_start_date::text AS cycle_start_date, onboarding_profile FROM user_settings WHERE user_id = ${userId} LIMIT 1`;
  return Response.json({ notificationMethod: rows[0]?.notification_method ?? "in-app", cycleStartDate: rows[0]?.cycle_start_date ?? null, onboardingProfile: rows[0]?.onboarding_profile ?? null });
}

export async function PATCH(request: Request) {
  const userId = await sessionUserId();
  if (!userId) return Response.json({ error: "Sign in to update settings." }, { status: 401 });
  let body: { notificationMethod?: unknown; cycleStartDate?: unknown; onboardingProfile?: unknown };
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid request body." }, { status: 400 }); }
  const notificationMethod = body.notificationMethod;
  const cycleStartDate = body.cycleStartDate;
  const hasMethod = notificationMethod !== undefined;
  const hasDate = cycleStartDate !== undefined;
  const hasProfile = body.onboardingProfile !== undefined;
  if (!hasMethod && !hasDate && !hasProfile) return Response.json({ error: "No settings supplied." }, { status: 400 });
  if (hasMethod && (typeof notificationMethod !== "string" || !methods.includes(notificationMethod as (typeof methods)[number]))) return Response.json({ error: "Invalid notification method." }, { status: 400 });
  if (hasDate && (typeof cycleStartDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(cycleStartDate) || Number.isNaN(Date.parse(`${cycleStartDate}T00:00:00Z`)))) return Response.json({ error: "Invalid cycle start date." }, { status: 400 });
  if (hasProfile && (typeof body.onboardingProfile !== "object" || body.onboardingProfile === null || Array.isArray(body.onboardingProfile))) return Response.json({ error: "Invalid onboarding profile." }, { status: 400 });
  const dateValue = hasDate ? cycleStartDate as string : null;
  const methodValue = hasMethod ? notificationMethod as string : null;
  const profileValue = hasProfile ? JSON.stringify(body.onboardingProfile) : null;
  await sql`INSERT INTO user_settings (user_id, notification_method, cycle_start_date, updated_at)
    VALUES (${userId}, COALESCE(${methodValue}, 'in-app'), ${dateValue}::date, NOW())
    ON CONFLICT (user_id) DO UPDATE SET
      notification_method = COALESCE(${methodValue}, user_settings.notification_method),
      cycle_start_date = COALESCE(${dateValue}::date, user_settings.cycle_start_date),
      updated_at = NOW()`;
  if (hasProfile) await sql`UPDATE user_settings SET onboarding_profile = ${profileValue}::jsonb, updated_at = NOW() WHERE user_id = ${userId}`;
  return Response.json({ ...(hasMethod ? { notificationMethod: methodValue } : {}), ...(hasDate ? { cycleStartDate: dateValue } : {}) });
}
