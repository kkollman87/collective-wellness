export type LoggedMealEntry = {
  id: string;
  recipeId?: string | null;
  name: string;
  slot: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  loggedAt: string; // HH:MM (24h local time)
};

export type DailyNutritionLog = {
  localDate: string; // YYYY-MM-DD
  waterOz: number;
  waterGoalOz: number;
  lastHydrationAt: string | null; // HH:MM (24h local time)
  meals: LoggedMealEntry[];
  updatedAt: string;
};

export type LoggedNutritionTotals = {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  mealCount: number;
  waterOz: number;
  waterGlasses: number;
  waterGoalOz: number;
  waterGoalGlasses: number;
  hydrationPercent: number;
};

export const NUTRITION_LOG_STORAGE_KEY = "collective-wellness:nutrition-log";
export const GLASS_OUNCES = 8;
export const DEFAULT_WATER_GOAL_OZ = 64; // 8 × 8oz glasses

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function getLocalDateKeyNow(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getLocalClockTimeNow(now: Date = new Date()): string {
  const h = String(now.getHours()).padStart(2, "0");
  const m = String(now.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

export function normalizeLoggedMealEntry(raw: unknown): LoggedMealEntry | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const name = typeof record.name === "string" ? record.name.trim().slice(0, 120) : "";
  if (!name) return null;
  const id =
    typeof record.id === "string" && record.id.trim()
      ? record.id.trim().slice(0, 80)
      : `meal-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}`;
  const slot = typeof record.slot === "string" && record.slot.trim() ? record.slot.trim().slice(0, 40) : "Logged meal";
  const clampNum = (val: unknown, min: number, max: number) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : 0;
  };
  const loggedAt =
    typeof record.loggedAt === "string" && CLOCK_PATTERN.test(record.loggedAt.trim())
      ? record.loggedAt.trim()
      : getLocalClockTimeNow();

  return {
    id,
    recipeId: typeof record.recipeId === "string" && record.recipeId.trim() ? record.recipeId.trim().slice(0, 80) : null,
    name,
    slot,
    calories: clampNum(record.calories, 0, 4000),
    proteinG: clampNum(record.proteinG, 0, 300),
    carbsG: clampNum(record.carbsG, 0, 500),
    fatG: clampNum(record.fatG, 0, 250),
    loggedAt,
  };
}

export function normalizeDailyNutritionLog(
  raw: Partial<DailyNutritionLog> | null | undefined,
  fallbackDateKey: string = getLocalDateKeyNow(),
): DailyNutritionLog {
  const localDate =
    typeof raw?.localDate === "string" && DATE_KEY_PATTERN.test(raw.localDate.trim())
      ? raw.localDate.trim()
      : fallbackDateKey;
  const waterOzRaw = Number(raw?.waterOz);
  const waterOz = Number.isFinite(waterOzRaw) ? Math.min(320, Math.max(0, Math.round(waterOzRaw))) : 0;
  const waterGoalRaw = Number(raw?.waterGoalOz);
  const waterGoalOz = Number.isFinite(waterGoalRaw)
    ? Math.min(256, Math.max(16, Math.round(waterGoalRaw)))
    : DEFAULT_WATER_GOAL_OZ;
  const lastHydrationAt =
    typeof raw?.lastHydrationAt === "string" && CLOCK_PATTERN.test(raw.lastHydrationAt.trim())
      ? raw.lastHydrationAt.trim()
      : null;

  const meals: LoggedMealEntry[] = [];
  const seenIds = new Set<string>();
  if (Array.isArray(raw?.meals)) {
    for (const entry of raw.meals.slice(0, 30)) {
      const normalized = normalizeLoggedMealEntry(entry);
      if (normalized && !seenIds.has(normalized.id)) {
        seenIds.add(normalized.id);
        meals.push(normalized);
      }
    }
  }

  const updatedAt =
    typeof raw?.updatedAt === "string" && !Number.isNaN(Date.parse(raw.updatedAt))
      ? new Date(raw.updatedAt).toISOString()
      : new Date().toISOString();

  return {
    localDate,
    waterOz,
    waterGoalOz,
    lastHydrationAt,
    meals,
    updatedAt,
  };
}

export function computeLoggedNutritionTotals(log: DailyNutritionLog): LoggedNutritionTotals {
  const calories = log.meals.reduce((sum, item) => sum + item.calories, 0);
  const proteinG = log.meals.reduce((sum, item) => sum + item.proteinG, 0);
  const carbsG = log.meals.reduce((sum, item) => sum + item.carbsG, 0);
  const fatG = log.meals.reduce((sum, item) => sum + item.fatG, 0);
  const waterGlasses = Math.round((log.waterOz / GLASS_OUNCES) * 10) / 10;
  const waterGoalGlasses = Math.max(1, Math.round(log.waterGoalOz / GLASS_OUNCES));
  const hydrationPercent = log.waterGoalOz > 0 ? Math.min(100, Math.round((log.waterOz / log.waterGoalOz) * 100)) : 0;

  return {
    calories,
    proteinG,
    carbsG,
    fatG,
    mealCount: log.meals.length,
    waterOz: log.waterOz,
    waterGlasses,
    waterGoalOz: log.waterGoalOz,
    waterGoalGlasses,
    hydrationPercent,
  };
}

export function nutritionLogStorageKey(dateKey: string, scope?: string | null): string {
  const trimmedScope = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  const safeDate = DATE_KEY_PATTERN.test(dateKey) ? dateKey : getLocalDateKeyNow();
  return trimmedScope
    ? `${NUTRITION_LOG_STORAGE_KEY}:${trimmedScope}:${safeDate}`
    : `${NUTRITION_LOG_STORAGE_KEY}:${safeDate}`;
}

type LogStorage = Pick<Storage, "getItem" | "setItem">;

export function loadLocalNutritionLog(
  storage: LogStorage,
  dateKey: string,
  scope?: string | null,
): DailyNutritionLog {
  try {
    const raw = storage.getItem(nutritionLogStorageKey(dateKey, scope));
    if (!raw) return normalizeDailyNutritionLog({ localDate: dateKey }, dateKey);
    return normalizeDailyNutritionLog(JSON.parse(raw) as Partial<DailyNutritionLog>, dateKey);
  } catch {
    return normalizeDailyNutritionLog({ localDate: dateKey }, dateKey);
  }
}

export function saveLocalNutritionLog(
  log: Partial<DailyNutritionLog>,
  storage: LogStorage,
  dateKey: string,
  scope?: string | null,
): DailyNutritionLog {
  const normalized = normalizeDailyNutritionLog({ ...log, localDate: dateKey }, dateKey);
  try {
    storage.setItem(nutritionLogStorageKey(dateKey, scope), JSON.stringify(normalized));
  } catch {
    /* ignore storage quota restrictions */
  }
  return normalized;
}
