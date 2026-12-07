import { cookies } from "next/headers";
import {
  createSchemaHealer,
  handleApiError,
  NO_STORE_HEADERS,
  parseJsonObject,
} from "../../../../lib/api-error";
import { sql } from "../../../../lib/db";
import {
  computeLoggedNutritionTotals,
  getLocalDateKeyNow,
  normalizeDailyNutritionLog,
  type DailyNutritionLog,
} from "../../../../lib/nutrition-log";
import { SESSION_COOKIE, verifySessionToken } from "../../../../lib/session";

type NutritionLogRow = {
  local_date: string;
  water_oz: number;
  water_goal_oz: number;
  last_hydration_at: string | null;
  meals_json: unknown;
  updated_at: string | null;
};

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const withNutritionLogSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS user_nutrition_logs (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    local_date DATE NOT NULL,
    water_oz INTEGER NOT NULL DEFAULT 0,
    water_goal_oz INTEGER NOT NULL DEFAULT 64,
    last_hydration_at TEXT,
    meals_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, local_date)
  )`;
});

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

function rowToLog(row: NutritionLogRow, fallbackDate: string): DailyNutritionLog {
  const meals = Array.isArray(row.meals_json) ? row.meals_json : [];
  return normalizeDailyNutritionLog(
    {
      localDate: row.local_date,
      waterOz: row.water_oz,
      waterGoalOz: row.water_goal_oz,
      lastHydrationAt: row.last_hydration_at,
      meals,
      updatedAt: row.updated_at ?? undefined,
    },
    fallbackDate,
  );
}

export async function GET(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json({ error: "Sign in to load nutrition logs." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const url = new URL(request.url);
    const requestedDate = url.searchParams.get("date");
    const localDate = requestedDate && DATE_KEY_PATTERN.test(requestedDate) ? requestedDate : getLocalDateKeyNow();

    const rows = await withNutritionLogSchemaHeal(
      () => sql`SELECT
          local_date::text AS local_date,
          water_oz,
          water_goal_oz,
          last_hydration_at,
          meals_json,
          updated_at::text AS updated_at
        FROM user_nutrition_logs
        WHERE user_id = ${userId} AND local_date = ${localDate}::date
        LIMIT 1`,
    ) as NutritionLogRow[];

    const log = rows[0] ? rowToLog(rows[0], localDate) : normalizeDailyNutritionLog({ localDate }, localDate);
    return Response.json(
      {
        log,
        totals: computeLoggedNutritionTotals(log),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "nutrition-log/GET", "Unable to load nutrition log right now.");
  }
}

async function saveNutritionLog(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json({ error: "Sign in to save nutrition logs." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
    const rawLog = body.log && typeof body.log === "object" && !Array.isArray(body.log)
      ? (body.log as Partial<DailyNutritionLog>)
      : (body as Partial<DailyNutritionLog>);

    const fallbackDate =
      typeof rawLog.localDate === "string" && DATE_KEY_PATTERN.test(rawLog.localDate)
        ? rawLog.localDate
        : getLocalDateKeyNow();
    const normalized = normalizeDailyNutritionLog(rawLog, fallbackDate);
    const mealsJson = JSON.stringify(normalized.meals);

    const rows = await withNutritionLogSchemaHeal(
      () => sql`INSERT INTO user_nutrition_logs (
          user_id,
          local_date,
          water_oz,
          water_goal_oz,
          last_hydration_at,
          meals_json,
          updated_at
        )
        VALUES (
          ${userId},
          ${normalized.localDate}::date,
          ${normalized.waterOz},
          ${normalized.waterGoalOz},
          ${normalized.lastHydrationAt},
          ${mealsJson}::jsonb,
          NOW()
        )
        ON CONFLICT (user_id, local_date) DO UPDATE SET
          water_oz = EXCLUDED.water_oz,
          water_goal_oz = EXCLUDED.water_goal_oz,
          last_hydration_at = EXCLUDED.last_hydration_at,
          meals_json = EXCLUDED.meals_json,
          updated_at = NOW()
        RETURNING
          local_date::text AS local_date,
          water_oz,
          water_goal_oz,
          last_hydration_at,
          meals_json,
          updated_at::text AS updated_at`,
    ) as NutritionLogRow[];

    const persisted = rows[0] ? rowToLog(rows[0], normalized.localDate) : normalized;
    return Response.json(
      {
        log: persisted,
        totals: computeLoggedNutritionTotals(persisted),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "nutrition-log/save", "Unable to save nutrition log right now.");
  }
}

export async function POST(request: Request) {
  return saveNutritionLog(request);
}

export async function PATCH(request: Request) {
  return saveNutritionLog(request);
}
