import { cookies } from "next/headers";
import {
  createSchemaHealer,
  handleApiError,
  isSchemaDriftError,
  NO_STORE_HEADERS,
  parseJsonObject,
} from "../../../lib/api-error";
import { sql } from "../../../lib/db";
import {
  buildDailyMealPlan,
  FASTING_WINDOW_DEFAULTS,
  normalizeMealPlanConfig,
  validateMealPlanConfigInput,
  type FastingWindowOption,
  type MealPlanConfig,
} from "../../../lib/meals";
import { normalizeOnboardingProfile } from "../../../lib/onboarding-profile";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";

type MealPlanRow = {
  fasting_window: string;
  eating_start_time: string;
  eating_end_time: string;
  calorie_target: number;
  protein_target_g: number;
  carbs_target_g: number;
  fat_target_g: number;
  dietary_exclusions: string[] | null;
  grocery_stores: string[] | null;
  fasting_timer: Record<string, unknown> | null;
  plan_version: number;
  updated_at: string | null;
};

const withMealSchemaHeal = createSchemaHealer(async () => {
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
});

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

function rowToConfig(row: MealPlanRow): MealPlanConfig {
  return normalizeMealPlanConfig({
    fastingWindow: row.fasting_window as FastingWindowOption,
    eatingStartTime: row.eating_start_time,
    eatingEndTime: row.eating_end_time,
    macroTargets: {
      calories: row.calorie_target,
      proteinG: row.protein_target_g,
      carbsG: row.carbs_target_g,
      fatG: row.fat_target_g,
    },
    dietaryExclusions: (row.dietary_exclusions ?? []) as MealPlanConfig["dietaryExclusions"],
    groceryStores: row.grocery_stores ?? [],
    fastingTimer: row.fasting_timer ?? undefined,
  });
}

async function selectMealPlanRow(userId: string): Promise<MealPlanRow | undefined> {
  const rows = await withMealSchemaHeal(
    () => sql`SELECT
        fasting_window,
        eating_start_time,
        eating_end_time,
        calorie_target,
        protein_target_g,
        carbs_target_g,
        fat_target_g,
        dietary_exclusions,
        grocery_stores,
        fasting_timer,
        plan_version,
        updated_at::text AS updated_at
      FROM user_meal_plans
      WHERE user_id = ${userId}
      LIMIT 1`,
  );
  return rows[0] as MealPlanRow | undefined;
}

export async function GET() {
  try {
    const userId = await sessionUserId();
    if (!userId) return Response.json({ error: "Sign in to load meal plan." }, { status: 401, headers: NO_STORE_HEADERS });

  const row = await selectMealPlanRow(userId);
  if (row) {
    const config = rowToConfig(row);
    return Response.json(
      {
        config,
        mealPlan: buildDailyMealPlan(config),
        planVersion: typeof row.plan_version === "number" ? row.plan_version : 0,
        updatedAt: row.updated_at ?? null,
      },
      { headers: NO_STORE_HEADERS },
    );
  }

  // Bootstrap defaults from user's onboarding profile if no meal plan row exists yet.
  let rawProfile: Record<string, unknown> | null | undefined;
  try {
    const settingsRows = await sql`SELECT onboarding_profile FROM user_settings WHERE user_id = ${userId} LIMIT 1`;
    rawProfile = (settingsRows[0] as { onboarding_profile?: Record<string, unknown> | null } | undefined)?.onboarding_profile;
  } catch (error) {
    if (!isSchemaDriftError(error)) throw error;
  }
  const profile = normalizeOnboardingProfile(rawProfile);
  const fw = profile.fastingWindow as FastingWindowOption;
  const defaults = FASTING_WINDOW_DEFAULTS[fw] ?? FASTING_WINDOW_DEFAULTS["16:8"];
  const config = normalizeMealPlanConfig({
    fastingWindow: fw,
    eatingStartTime: defaults.startTime,
    eatingEndTime: defaults.endTime,
    groceryStores: profile.groceryStores,
  });

  return Response.json(
    {
      config,
      mealPlan: buildDailyMealPlan(config),
      planVersion: 0,
      updatedAt: null,
    },
    { headers: NO_STORE_HEADERS },
  );
  } catch (error) {
    return handleApiError(error, "meals/GET", "Unable to load meal plan right now.");
  }
}

async function saveMealPlan(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return Response.json({ error: "Sign in to save meal plan." }, { status: 401, headers: NO_STORE_HEADERS });

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;

  let expectedVersion: number | null = null;
  if (body.expectedVersion !== undefined && body.expectedVersion !== null) {
    if (typeof body.expectedVersion !== "number" || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 0) {
      return Response.json({ error: "Invalid expectedVersion." }, { status: 400, headers: NO_STORE_HEADERS });
    }
    expectedVersion = body.expectedVersion;
  }

  const candidate = body.config && typeof body.config === "object" && !Array.isArray(body.config) ? body.config : body;
  const validated = validateMealPlanConfigInput(candidate);
  if (!validated.ok) {
    return Response.json({ error: validated.error }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const config = validated.config;
  const timerJson = JSON.stringify(config.fastingTimer);

  const rows = await withMealSchemaHeal(() => {
    if (expectedVersion !== null && expectedVersion > 0) {
      return sql`UPDATE user_meal_plans
        SET
          fasting_window = ${config.fastingWindow},
          eating_start_time = ${config.eatingStartTime},
          eating_end_time = ${config.eatingEndTime},
          calorie_target = ${config.macroTargets.calories},
          protein_target_g = ${config.macroTargets.proteinG},
          carbs_target_g = ${config.macroTargets.carbsG},
          fat_target_g = ${config.macroTargets.fatG},
          dietary_exclusions = ${config.dietaryExclusions}::text[],
          grocery_stores = ${config.groceryStores}::text[],
          fasting_timer = ${timerJson}::jsonb,
          plan_version = user_meal_plans.plan_version + 1,
          updated_at = NOW()
        WHERE user_id = ${userId} AND plan_version = ${expectedVersion}
        RETURNING
          fasting_window,
          eating_start_time,
          eating_end_time,
          calorie_target,
          protein_target_g,
          carbs_target_g,
          fat_target_g,
          dietary_exclusions,
          grocery_stores,
          fasting_timer,
          plan_version,
          updated_at::text AS updated_at`;
    }

    return sql`INSERT INTO user_meal_plans (
        user_id,
        fasting_window,
        eating_start_time,
        eating_end_time,
        calorie_target,
        protein_target_g,
        carbs_target_g,
        fat_target_g,
        dietary_exclusions,
        grocery_stores,
        fasting_timer,
        plan_version,
        updated_at
      )
      VALUES (
        ${userId},
        ${config.fastingWindow},
        ${config.eatingStartTime},
        ${config.eatingEndTime},
        ${config.macroTargets.calories},
        ${config.macroTargets.proteinG},
        ${config.macroTargets.carbsG},
        ${config.macroTargets.fatG},
        ${config.dietaryExclusions}::text[],
        ${config.groceryStores}::text[],
        ${timerJson}::jsonb,
        1,
        NOW()
      )
      ON CONFLICT (user_id) DO UPDATE SET
        fasting_window = EXCLUDED.fasting_window,
        eating_start_time = EXCLUDED.eating_start_time,
        eating_end_time = EXCLUDED.eating_end_time,
        calorie_target = EXCLUDED.calorie_target,
        protein_target_g = EXCLUDED.protein_target_g,
        carbs_target_g = EXCLUDED.carbs_target_g,
        fat_target_g = EXCLUDED.fat_target_g,
        dietary_exclusions = EXCLUDED.dietary_exclusions,
        grocery_stores = EXCLUDED.grocery_stores,
        fasting_timer = EXCLUDED.fasting_timer,
        plan_version = user_meal_plans.plan_version + 1,
        updated_at = NOW()
      WHERE (${expectedVersion}::integer IS NULL OR user_meal_plans.plan_version = ${expectedVersion}::integer)
      RETURNING
        fasting_window,
        eating_start_time,
        eating_end_time,
        calorie_target,
        protein_target_g,
        carbs_target_g,
        fat_target_g,
        dietary_exclusions,
        grocery_stores,
        fasting_timer,
        plan_version,
        updated_at::text AS updated_at`;
  });

  const persisted = rows[0] as MealPlanRow | undefined;
  if (!persisted) {
    const current = await selectMealPlanRow(userId);
    const currentConfig = current ? rowToConfig(current) : config;
    return Response.json(
      {
        error: "Meal plan was updated in another session.",
        conflict: true,
        current: {
          config: currentConfig,
          mealPlan: buildDailyMealPlan(currentConfig),
          planVersion: typeof current?.plan_version === "number" ? current.plan_version : 0,
        },
      },
      { status: 409, headers: NO_STORE_HEADERS },
    );
  }

  const persistedConfig = rowToConfig(persisted);
  return Response.json(
    {
      config: persistedConfig,
      mealPlan: buildDailyMealPlan(persistedConfig),
      planVersion: typeof persisted.plan_version === "number" ? persisted.plan_version : 1,
      updatedAt: persisted.updated_at ?? null,
    },
    { headers: NO_STORE_HEADERS },
  );
  } catch (error) {
    return handleApiError(error, "meals/save", "Unable to save meal plan right now.");
  }
}

export async function POST(request: Request) {
  return saveMealPlan(request);
}

export async function PATCH(request: Request) {
  return saveMealPlan(request);
}
