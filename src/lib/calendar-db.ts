import { createSchemaHealer } from "./api-error";
import { sql } from "./db";

export const withCalendarSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS user_calendar_sync (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    google_connected BOOLEAN NOT NULL DEFAULT FALSE,
    google_events JSONB NOT NULL DEFAULT '[]'::jsonb,
    ics_url TEXT,
    ics_calendar_name TEXT,
    ics_events JSONB NOT NULL DEFAULT '[]'::jsonb,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`ALTER TABLE user_calendar_sync ADD COLUMN IF NOT EXISTS google_connected BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE user_calendar_sync ADD COLUMN IF NOT EXISTS google_events JSONB NOT NULL DEFAULT '[]'::jsonb`;
  await sql`ALTER TABLE user_calendar_sync ADD COLUMN IF NOT EXISTS ics_url TEXT`;
  await sql`ALTER TABLE user_calendar_sync ADD COLUMN IF NOT EXISTS ics_calendar_name TEXT`;
  await sql`ALTER TABLE user_calendar_sync ADD COLUMN IF NOT EXISTS ics_events JSONB NOT NULL DEFAULT '[]'::jsonb`;
  await sql`ALTER TABLE user_calendar_sync ADD COLUMN IF NOT EXISTS synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`;
  await sql`ALTER TABLE user_calendar_sync ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`;
});

export function isHttpsRequest(request: Request, url: URL): boolean {
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwardedProto) return forwardedProto === "https";
  return url.protocol === "https:";
}
