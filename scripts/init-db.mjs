import { neon } from "@neondatabase/serverless";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required. Run with --env-file=.env.local.");
const sql = neon(connectionString);

await sql`CREATE EXTENSION IF NOT EXISTS pgcrypto`;
await sql`CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  display_name TEXT,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
)`;
await sql`CREATE TABLE IF NOT EXISTS user_settings (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  notification_method TEXT DEFAULT 'in-app',
  cycle_start_date DATE,
  onboarding_profile JSONB,
  updated_at TIMESTAMPTZ DEFAULT NOW()
)`;
await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS cycle_start_date DATE`;
await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS onboarding_profile JSONB`;
await sql`CREATE TABLE IF NOT EXISTS habit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  habit_key TEXT NOT NULL,
  local_date DATE NOT NULL,
  completed BOOLEAN DEFAULT FALSE,
  UNIQUE (user_id, habit_key, local_date)
)`;
await sql`CREATE TABLE IF NOT EXISTS workout_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  day_key TEXT NOT NULL,
  local_date DATE NOT NULL,
  notes JSONB,
  completed BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
)`;
console.log("Neon schema initialized (users, user_settings, habit_logs, workout_logs).");
