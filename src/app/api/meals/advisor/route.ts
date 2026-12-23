import { cookies } from "next/headers";
import { handleApiError, NO_STORE_HEADERS, parseJsonObject } from "../../../../lib/api-error";
import { sql } from "../../../../lib/db";
import {
  buildAdvisorLlmPrompt,
  generateAdvisorRecipes,
  normalizeAdvisorInput,
  type AdvisorRequestInput,
} from "../../../../lib/recipe-advisor";
import { SESSION_COOKIE, verifySessionToken } from "../../../../lib/session";

const MAX_ADVISOR_BODY_BYTES = 32 * 1024;

type StoredMealPlanRow = {
  fasting_window: string | null;
  eating_start_time: string | null;
  eating_end_time: string | null;
  calorie_target: number | null;
  protein_target_g: number | null;
  carbs_target_g: number | null;
  fat_target_g: number | null;
  dietary_exclusions: string[] | null;
  grocery_stores: string[] | null;
};

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

async function loadSavedMealDefaults(userId: string): Promise<Partial<AdvisorRequestInput>> {
  try {
    const rows = (await sql`
      SELECT
        fasting_window,
        eating_start_time,
        eating_end_time,
        calorie_target,
        protein_target_g,
        carbs_target_g,
        fat_target_g,
        dietary_exclusions,
        grocery_stores
      FROM user_meal_plans
      WHERE user_id = ${userId}
      LIMIT 1
    `) as StoredMealPlanRow[];
    const row = rows[0];
    if (!row) return {};
    return {
      fastingWindow: row.fasting_window ?? undefined,
      eatingStartTime: row.eating_start_time ?? undefined,
      eatingEndTime: row.eating_end_time ?? undefined,
      macroTargets: {
        calories: row.calorie_target ?? 2000,
        proteinG: row.protein_target_g ?? 140,
        carbsG: row.carbs_target_g ?? 210,
        fatG: row.fat_target_g ?? 65,
      },
      dietaryExclusions: Array.isArray(row.dietary_exclusions)
        ? (row.dietary_exclusions as AdvisorRequestInput["dietaryExclusions"])
        : undefined,
      groceryStores: Array.isArray(row.grocery_stores) ? row.grocery_stores : undefined,
    };
  } catch {
    return {};
  }
}

export async function GET() {
  try {
    const userId = await sessionUserId();
    const saved = userId ? await loadSavedMealDefaults(userId) : {};
    const normalized = normalizeAdvisorInput(saved);
    const input = normalized.ok
      ? normalized.data
      : {
          macroTargets: { calories: 2000, proteinG: 140, carbsG: 210, fatG: 65 },
          fastingWindow: "2:00 PM - 10:00 PM (2 to 10)",
          eatingStartTime: "14:00",
          eatingEndTime: "22:00",
          dietaryExclusions: [],
          groceryStores: ["Trader Joe's"],
          mealFocus: "full-window" as const,
          maxPrepMinutes: 30,
        };

    const result = await generateAdvisorRecipes(input);
    return Response.json(
      {
        ...result,
        promptUsed: buildAdvisorLlmPrompt(input),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "meals/advisor/GET", "Unable to load recipe recommendations.");
  }
}

export async function POST(request: Request) {
  try {
    const parsed = await parseJsonObject(request, "Invalid recipe advisor request.", MAX_ADVISOR_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const userId = await sessionUserId();
    const savedDefaults = userId ? await loadSavedMealDefaults(userId) : {};

    const mergedBody = {
      ...savedDefaults,
      ...parsed.body,
      macroTargets: {
        ...(savedDefaults.macroTargets ?? {}),
        ...(parsed.body.macroTargets && typeof parsed.body.macroTargets === "object"
          ? (parsed.body.macroTargets as Record<string, unknown>)
          : {}),
      },
    };

    const normalized = normalizeAdvisorInput(mergedBody);
    if (!normalized.ok) {
      return Response.json({ error: normalized.error }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const result = await generateAdvisorRecipes(normalized.data);
    return Response.json(
      {
        ...result,
        promptUsed: buildAdvisorLlmPrompt(normalized.data),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "meals/advisor/POST", "Unable to generate recipe recommendations.");
  }
}
