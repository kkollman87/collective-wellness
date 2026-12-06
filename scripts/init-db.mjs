import { neon } from "@neondatabase/serverless";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required. Run with --env-file=.env.local.");
const sql = neon(connectionString);

await sql`CREATE EXTENSION IF NOT EXISTS pgcrypto`;
await sql`CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  display_name TEXT,
  username TEXT,
  google_sub TEXT,
  password_hash TEXT NOT NULL,
  totp_secret TEXT,
  totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
)`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret TEXT`;
await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE`;
await sql`CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_unique ON users (LOWER(username)) WHERE username IS NOT NULL`;
await sql`CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_unique ON users (google_sub) WHERE google_sub IS NOT NULL`;

await sql`CREATE TABLE IF NOT EXISTS user_settings (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  notification_method TEXT NOT NULL DEFAULT 'in-app',
  cycle_start_date DATE,
  onboarding_profile JSONB,
  workout_days SMALLINT,
  fasting_window TEXT,
  target_zones TEXT[] NOT NULL DEFAULT '{}',
  hardware_sync TEXT[] NOT NULL DEFAULT '{}',
  grocery_budget TEXT,
  grocery_stores TEXT[] NOT NULL DEFAULT '{}',
  habit_baselines JSONB NOT NULL DEFAULT '{}'::jsonb,
  profile_version INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`;
await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS cycle_start_date DATE`;
await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS onboarding_profile JSONB`;
await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS workout_days SMALLINT`;
await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS fasting_window TEXT`;
await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS target_zones TEXT[] NOT NULL DEFAULT '{}'`;
await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS hardware_sync TEXT[] NOT NULL DEFAULT '{}'`;
await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS grocery_budget TEXT`;
await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS grocery_stores TEXT[] NOT NULL DEFAULT '{}'`;
await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS habit_baselines JSONB NOT NULL DEFAULT '{}'::jsonb`;
await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS profile_version INTEGER NOT NULL DEFAULT 0`;
await sql`UPDATE user_settings SET notification_method = 'in-app' WHERE notification_method IS NULL`;
await sql`ALTER TABLE user_settings ALTER COLUMN notification_method SET DEFAULT 'in-app'`;
await sql`ALTER TABLE user_settings ALTER COLUMN notification_method SET NOT NULL`;
await sql`ALTER TABLE user_settings ALTER COLUMN updated_at SET DEFAULT NOW()`;

await sql`DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_settings_notification_method_check') THEN
    ALTER TABLE user_settings ADD CONSTRAINT user_settings_notification_method_check
      CHECK (notification_method IN ('push', 'in-app', 'email', 'muted'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_settings_onboarding_profile_object_check') THEN
    ALTER TABLE user_settings ADD CONSTRAINT user_settings_onboarding_profile_object_check
      CHECK (onboarding_profile IS NULL OR jsonb_typeof(onboarding_profile) = 'object');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_settings_workout_days_check') THEN
    ALTER TABLE user_settings ADD CONSTRAINT user_settings_workout_days_check
      CHECK (workout_days IS NULL OR workout_days BETWEEN 2 AND 5);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_settings_fasting_window_check') THEN
    ALTER TABLE user_settings ADD CONSTRAINT user_settings_fasting_window_check
      CHECK (fasting_window IS NULL OR fasting_window IN ('Standard', '12:12', '14:10', '16:8', '18:6', '20:4', 'OMAD', 'Custom'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_settings_grocery_budget_check') THEN
    ALTER TABLE user_settings ADD CONSTRAINT user_settings_grocery_budget_check
      CHECK (grocery_budget IS NULL OR grocery_budget IN ('Budget', 'Moderate', 'Premium'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_settings_habit_baselines_object_check') THEN
    ALTER TABLE user_settings ADD CONSTRAINT user_settings_habit_baselines_object_check
      CHECK (jsonb_typeof(habit_baselines) = 'object');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_settings_profile_version_check') THEN
    ALTER TABLE user_settings ADD CONSTRAINT user_settings_profile_version_check
      CHECK (profile_version >= 0);
  END IF;
END $$`;

await sql`CREATE TABLE IF NOT EXISTS user_habit_baselines (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  habit_key TEXT NOT NULL,
  reminder_time TEXT,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, habit_key),
  CHECK (habit_key IN ('meditation', 'hydration', 'sleep', 'movement', 'fasting')),
  CHECK (reminder_time IS NULL OR reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
)`;
await sql`CREATE INDEX IF NOT EXISTS user_habit_baselines_user_idx ON user_habit_baselines (user_id)`;

await sql`CREATE TABLE IF NOT EXISTS habit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  habit_key TEXT NOT NULL,
  local_date DATE NOT NULL,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, habit_key, local_date)
)`;
await sql`ALTER TABLE habit_logs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`;
await sql`CREATE INDEX IF NOT EXISTS habit_logs_user_date_idx ON habit_logs (user_id, local_date DESC)`;

await sql`CREATE TABLE IF NOT EXISTS workout_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day_key TEXT NOT NULL,
  local_date DATE NOT NULL,
  notes JSONB,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`;
await sql`ALTER TABLE workout_logs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`;
await sql`CREATE UNIQUE INDEX IF NOT EXISTS workout_logs_user_day_date_unique ON workout_logs (user_id, day_key, local_date)`;
await sql`CREATE INDEX IF NOT EXISTS workout_logs_user_date_idx ON workout_logs (user_id, local_date DESC, day_key)`;

await sql`CREATE TABLE IF NOT EXISTS user_meal_plans (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  fasting_window TEXT NOT NULL DEFAULT '16:8',
  eating_start_time TEXT NOT NULL DEFAULT '12:00',
  eating_end_time TEXT NOT NULL DEFAULT '20:00',
  calorie_target INTEGER NOT NULL DEFAULT 2000,
  protein_target_g INTEGER NOT NULL DEFAULT 140,
  carbs_target_g INTEGER NOT NULL DEFAULT 210,
  fat_target_g INTEGER NOT NULL DEFAULT 65,
  dietary_exclusions TEXT[] NOT NULL DEFAULT '{}',
  grocery_stores TEXT[] NOT NULL DEFAULT '{}',
  fasting_timer JSONB NOT NULL DEFAULT '{}'::jsonb,
  plan_version INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (fasting_window IN ('Standard', '12:12', '14:10', '16:8', '18:6', '20:4', 'OMAD', 'Custom')),
  CHECK (eating_start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  CHECK (eating_end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  CHECK (calorie_target BETWEEN 1200 AND 4500),
  CHECK (protein_target_g BETWEEN 20 AND 400),
  CHECK (carbs_target_g BETWEEN 0 AND 700),
  CHECK (fat_target_g BETWEEN 15 AND 250),
  CHECK (jsonb_typeof(fasting_timer) = 'object'),
  CHECK (plan_version >= 0)
)`;

await sql`CREATE TABLE IF NOT EXISTS event_rsvps (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'going',
  event_title TEXT,
  event_date DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, event_id),
  CHECK (status IN ('going', 'interested', 'none'))
)`;
await sql`CREATE INDEX IF NOT EXISTS event_rsvps_user_status_idx ON event_rsvps (user_id, status)`;

console.log("Neon schema initialized (users, user_settings, user_habit_baselines, habit_logs, workout_logs, user_meal_plans, event_rsvps).");
