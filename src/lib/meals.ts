import {
  compileGroceryList,
  type CompiledGroceryList,
  type RawGroceryIngredient,
} from "./grocery";
import {
  formatClockTime,
  type TimeFormat,
} from "./time-format";
import {
  FASTING_WINDOWS,
  normalizeGroceryStores,
  type GroceryBudget,
} from "./onboarding-profile";

export type FastingWindowOption = (typeof FASTING_WINDOWS)[number];

export const DIETARY_EXCLUSIONS = [
  "dairy-free",
  "gluten-free",
  "nut-free",
  "vegetarian",
  "vegan",
  "shellfish-free",
  "soy-free",
  "egg-free",
] as const;

export type DietaryExclusion = (typeof DIETARY_EXCLUSIONS)[number];

export const DIETARY_EXCLUSION_LABELS: Record<DietaryExclusion, string> = {
  "dairy-free": "Dairy-free",
  "gluten-free": "Gluten-free",
  "nut-free": "Nut-free",
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  "shellfish-free": "Shellfish-free",
  "soy-free": "Soy-free",
  "egg-free": "Egg-free",
};

export type MacroTargets = {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
};

export type FastingTimerState = {
  status: "fasting" | "eating" | "paused";
  startedAtIso: string | null;
  targetEndAtIso: string | null;
  targetDurationHours: number;
  pausedRemainingMs: number | null;
  updatedAtIso: string;
};

export type MealPlanConfig = {
  fastingWindow: FastingWindowOption;
  eatingStartTime: string;
  eatingEndTime: string;
  macroTargets: MacroTargets;
  dietaryExclusions: DietaryExclusion[];
  groceryStores: string[];
  fastingTimer: FastingTimerState;
};

export type MealPlanConfigInput = Partial<Omit<MealPlanConfig, "macroTargets" | "fastingTimer">> & {
  macroTargets?: Partial<MacroTargets> | null;
  fastingTimer?: Partial<FastingTimerState> | null;
};

export type RecipeIngredient = {
  name: string;
  quantity: number;
  unit: string;
};

export type MealRecipe = {
  id: string;
  name: string;
  slotType: "first" | "main" | "evening";
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  ingredients: string[];
  detailedIngredients: RecipeIngredient[];
  budgetTier: GroceryBudget;
  exclusionsViolated: DietaryExclusion[];
};

export type ScheduledMeal = {
  slot: string;
  time: string;
  recipeId: string;
  name: string;
  servings: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  ingredients: string[];
  detailedIngredients: RecipeIngredient[];
};

export type DailyMealPlan = {
  fastingWindow: FastingWindowOption;
  fastingHours: number;
  eatingHours: number;
  eatingStartTime: string;
  eatingEndTime: string;
  schedule: ScheduledMeal[];
  totals: MacroTargets;
  targets: MacroTargets;
  targetDelta: MacroTargets;
  dietaryExclusions: DietaryExclusion[];
  groceryList: Array<{ ingredient: string; stores: string[] }>;
};

export type FastingTimerComputed = {
  status: FastingTimerState["status"];
  targetDurationMs: number;
  elapsedMs: number;
  remainingMs: number;
  progressPercent: number;
  isComplete: boolean;
  formattedElapsed: string;
  formattedRemaining: string;
};

export const MEAL_PLAN_STORAGE_KEY = "collective-wellness:meal-plan";

export const DEFAULT_MACRO_TARGETS: MacroTargets = {
  calories: 2000,
  proteinG: 140,
  carbsG: 210,
  fatG: 65,
};

export const FASTING_WINDOW_DEFAULTS: Record<
  FastingWindowOption,
  { fastingHours: number; eatingHours: number; startTime: string; endTime: string; mealCount: number }
> = {
  Standard: { fastingHours: 12, eatingHours: 12, startTime: "08:00", endTime: "20:00", mealCount: 3 },
  "12:12": { fastingHours: 12, eatingHours: 12, startTime: "08:00", endTime: "20:00", mealCount: 3 },
  "14:10": { fastingHours: 14, eatingHours: 10, startTime: "10:00", endTime: "20:00", mealCount: 3 },
  "16:8": { fastingHours: 16, eatingHours: 8, startTime: "14:00", endTime: "22:00", mealCount: 3 },
  "18:6": { fastingHours: 18, eatingHours: 6, startTime: "13:00", endTime: "19:00", mealCount: 2 },
  "20:4": { fastingHours: 20, eatingHours: 4, startTime: "16:00", endTime: "20:00", mealCount: 2 },
  "21:3": { fastingHours: 21, eatingHours: 3, startTime: "18:00", endTime: "21:00", mealCount: 1 },
  OMAD: { fastingHours: 23, eatingHours: 1, startTime: "18:00", endTime: "19:00", mealCount: 1 },
  Custom: { fastingHours: 16, eatingHours: 8, startTime: "11:00", endTime: "19:00", mealCount: 2 },
};

export const MEAL_CATALOG: readonly MealRecipe[] = [
  {
    id: "greek-yogurt-berry-oats",
    name: "Greek Yogurt & Berry Protein Oats",
    slotType: "first",
    calories: 560,
    proteinG: 38,
    carbsG: 66,
    fatG: 16,
    ingredients: ["Rolled oats", "Greek yogurt", "Blueberries", "Almonds", "Chia seeds"],
    detailedIngredients: [
      { name: "Rolled oats", quantity: 0.75, unit: "cup" },
      { name: "Greek yogurt", quantity: 170, unit: "g" },
      { name: "Fresh blueberries", quantity: 0.5, unit: "cup" },
      { name: "Raw almonds", quantity: 1, unit: "oz" },
      { name: "Chia seeds", quantity: 1, unit: "tbsp" },
    ],
    budgetTier: "Budget",
    exclusionsViolated: ["dairy-free", "vegan", "nut-free"],
  },
  {
    id: "herbed-egg-spinach-bowl",
    name: "Herbed Egg, Spinach & Sweet Potato Hash",
    slotType: "first",
    calories: 590,
    proteinG: 36,
    carbsG: 54,
    fatG: 24,
    ingredients: ["Pasture eggs", "Baby spinach", "Sweet potato", "Olive oil", "Avocado"],
    detailedIngredients: [
      { name: "Pasture eggs", quantity: 3, unit: "count" },
      { name: "Baby spinach", quantity: 2, unit: "cups" },
      { name: "Sweet potato", quantity: 1, unit: "count" },
      { name: "Extra virgin olive oil", quantity: 1, unit: "tbsp" },
      { name: "Avocado", quantity: 0.5, unit: "count" },
    ],
    budgetTier: "Moderate",
    exclusionsViolated: ["egg-free", "vegan"],
  },
  {
    id: "quinoa-hemp-berry-bowl",
    name: "Warm Quinoa, Hemp Seed & Berry Bowl",
    slotType: "first",
    calories: 580,
    proteinG: 26,
    carbsG: 76,
    fatG: 19,
    ingredients: ["Quinoa", "Hemp hearts", "Raspberries", "Pumpkin seeds", "Cinnamon"],
    detailedIngredients: [
      { name: "Quinoa", quantity: 0.5, unit: "cup" },
      { name: "Hemp hearts", quantity: 3, unit: "tbsp" },
      { name: "Fresh raspberries", quantity: 0.75, unit: "cup" },
      { name: "Pumpkin seeds", quantity: 2, unit: "tbsp" },
      { name: "Cinnamon", quantity: 1, unit: "tsp" },
    ],
    budgetTier: "Moderate",
    exclusionsViolated: [],
  },
  {
    id: "grilled-chicken-farro-greens",
    name: "Lemon Herb Chicken, Farro & Greens",
    slotType: "main",
    calories: 690,
    proteinG: 54,
    carbsG: 64,
    fatG: 22,
    ingredients: ["Chicken breast", "Farro", "Leafy greens", "Cucumber", "Olive oil"],
    detailedIngredients: [
      { name: "Chicken breast", quantity: 6, unit: "oz" },
      { name: "Farro", quantity: 0.5, unit: "cup" },
      { name: "Leafy greens", quantity: 2, unit: "cups" },
      { name: "Cucumber", quantity: 0.5, unit: "count" },
      { name: "Olive oil", quantity: 1, unit: "tbsp" },
    ],
    budgetTier: "Moderate",
    exclusionsViolated: ["vegetarian", "vegan", "gluten-free"],
  },
  {
    id: "tofu-edamame-rice-bowl",
    name: "Seared Tofu, Edamame & Jasmine Rice Bowl",
    slotType: "main",
    calories: 650,
    proteinG: 42,
    carbsG: 72,
    fatG: 20,
    ingredients: ["Firm tofu", "Edamame", "Jasmine rice", "Broccoli", "Sesame oil"],
    detailedIngredients: [
      { name: "Firm tofu", quantity: 200, unit: "g" },
      { name: "Edamame", quantity: 0.5, unit: "cup" },
      { name: "Jasmine rice", quantity: 0.75, unit: "cup" },
      { name: "Broccoli", quantity: 1.5, unit: "cups" },
      { name: "Sesame oil", quantity: 1, unit: "tbsp" },
    ],
    budgetTier: "Budget",
    exclusionsViolated: ["soy-free"],
  },
  {
    id: "chickpea-lentil-harvest-plate",
    name: "Roasted Chickpea, Red Lentil & Kale Harvest Plate",
    slotType: "main",
    calories: 660,
    proteinG: 38,
    carbsG: 80,
    fatG: 20,
    ingredients: ["Chickpeas", "Red lentils", "Lacinato kale", "Roasted carrots", "Olive oil"],
    detailedIngredients: [
      { name: "Chickpeas", quantity: 120, unit: "g" },
      { name: "Red lentils", quantity: 80, unit: "g" },
      { name: "Lacinato kale", quantity: 2, unit: "cups" },
      { name: "Roasted carrots", quantity: 2, unit: "count" },
      { name: "Olive oil", quantity: 1, unit: "tbsp" },
    ],
    budgetTier: "Budget",
    exclusionsViolated: [],
  },
  {
    id: "garlic-shrimp-quinoa-skillet",
    name: "Garlic Shrimp, Quinoa & Asparagus Skillet",
    slotType: "evening",
    calories: 640,
    proteinG: 48,
    carbsG: 58,
    fatG: 22,
    ingredients: ["Wild shrimp", "Quinoa", "Asparagus", "Lemon", "Olive oil"],
    detailedIngredients: [
      { name: "Wild shrimp", quantity: 6, unit: "oz" },
      { name: "Quinoa", quantity: 0.5, unit: "cup" },
      { name: "Asparagus", quantity: 150, unit: "g" },
      { name: "Lemon", quantity: 0.5, unit: "count" },
      { name: "Olive oil", quantity: 1, unit: "tbsp" },
    ],
    budgetTier: "Premium",
    exclusionsViolated: ["vegetarian", "vegan", "shellfish-free"],
  },
  {
    id: "salmon-brown-rice-bowl",
    name: "Baked Salmon, Brown Rice & Roasted Broccoli",
    slotType: "evening",
    calories: 720,
    proteinG: 50,
    carbsG: 62,
    fatG: 28,
    ingredients: ["Atlantic salmon", "Brown rice", "Broccoli", "Lemon", "Olive oil"],
    detailedIngredients: [
      { name: "Atlantic salmon", quantity: 6, unit: "oz" },
      { name: "Brown rice", quantity: 0.75, unit: "cup" },
      { name: "Broccoli", quantity: 1.5, unit: "cups" },
      { name: "Lemon", quantity: 0.5, unit: "count" },
      { name: "Olive oil", quantity: 1, unit: "tbsp" },
    ],
    budgetTier: "Premium",
    exclusionsViolated: ["vegetarian", "vegan"],
  },
  {
    id: "black-bean-quinoa-avocado-skillet",
    name: "Black Bean, Quinoa & Avocado Power Skillet",
    slotType: "evening",
    calories: 680,
    proteinG: 34,
    carbsG: 82,
    fatG: 24,
    ingredients: ["Black beans", "Quinoa", "Avocado", "Bell peppers", "Pumpkin seeds"],
    detailedIngredients: [
      { name: "Black beans", quantity: 150, unit: "g" },
      { name: "Quinoa", quantity: 0.5, unit: "cup" },
      { name: "Avocado", quantity: 0.5, unit: "count" },
      { name: "Bell peppers", quantity: 1, unit: "count" },
      { name: "Pumpkin seeds", quantity: 2, unit: "tbsp" },
    ],
    budgetTier: "Budget",
    exclusionsViolated: [],
  },
];

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const EXCLUSION_SET = new Set<string>(DIETARY_EXCLUSIONS);

export function isValidClockTime(value: unknown): value is string {
  return typeof value === "string" && TIME_PATTERN.test(value.trim());
}

export function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return (hours % 24) * 60 + (minutes % 60);
}

export function minutesToTime(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function formatClockTime12h(time24: string): string {
  if (!isValidClockTime(time24)) return time24;
  const [rawHours, rawMinutes] = time24.trim().split(":").map(Number);
  const period = rawHours >= 12 ? "PM" : "AM";
  const hour12 = rawHours % 12 === 0 ? 12 : rawHours % 12;
  return `${hour12}:${String(rawMinutes).padStart(2, "0")} ${period}`;
}

export type FastingTimeBlockPreset = {
  id: string;
  label: string;
  windowLabel: string;
  fastingWindow: FastingWindowOption;
  eatingStartTime: string;
  eatingEndTime: string;
  eatingHours: number;
  fastingHours: number;
};

export const FASTING_TIME_BLOCK_PRESETS: readonly FastingTimeBlockPreset[] = [
  {
    id: "block-12pm-12am",
    label: "12:00 PM to 12:00 AM",
    windowLabel: "12:12 · 12h eat / 12h fast",
    fastingWindow: "12:12",
    eatingStartTime: "12:00",
    eatingEndTime: "00:00",
    eatingHours: 12,
    fastingHours: 12,
  },
  {
    id: "block-2pm-10pm",
    label: "2:00 PM to 10:00 PM",
    windowLabel: "16:8 · 8h eat / 16h fast",
    fastingWindow: "16:8",
    eatingStartTime: "14:00",
    eatingEndTime: "22:00",
    eatingHours: 8,
    fastingHours: 16,
  },
  {
    id: "block-4pm-8pm",
    label: "4:00 PM to 8:00 PM",
    windowLabel: "20:4 · 4h eat / 20h fast",
    fastingWindow: "20:4",
    eatingStartTime: "16:00",
    eatingEndTime: "20:00",
    eatingHours: 4,
    fastingHours: 20,
  },
  {
    id: "block-6pm-9pm",
    label: "6:00 PM to 9:00 PM",
    windowLabel: "21:3 (6 to 9) · 3h eat / 21h fast",
    fastingWindow: "21:3",
    eatingStartTime: "18:00",
    eatingEndTime: "21:00",
    eatingHours: 3,
    fastingHours: 21,
  },
  {
    id: "block-12pm-8pm",
    label: "12:00 PM to 8:00 PM",
    windowLabel: "16:8 Classic · 8h eat / 16h fast",
    fastingWindow: "16:8",
    eatingStartTime: "12:00",
    eatingEndTime: "20:00",
    eatingHours: 8,
    fastingHours: 16,
  },
  {
    id: "block-1pm-7pm",
    label: "1:00 PM to 7:00 PM",
    windowLabel: "18:6 · 6h eat / 18h fast",
    fastingWindow: "18:6",
    eatingStartTime: "13:00",
    eatingEndTime: "19:00",
    eatingHours: 6,
    fastingHours: 18,
  },
] as const;

export type LocalWindowPhase = {
  inEatingWindow: boolean;
  eatingRangeLabel: string;
  fastingRangeLabel: string;
  currentTimeLabel: string;
  nextTransitionLabel: string;
  minutesUntilTransition: number;
  nowPercent: number;
  eatingSegments: Array<{ startPercent: number; widthPercent: number }>;
};

export function formatMinutesAsHoursMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

/**
 * Evaluates a user's eating & fasting window time blocks against their local wall-clock time.
 * Supports normal daytime blocks (e.g. 2:00 PM to 10:00 PM) and midnight-spanning blocks (e.g. 12:00 PM to 12:00 AM).
 */
export function computeLocalWindowPhase(
  eatingStartTime: string,
  eatingEndTime: string,
  now: Date = new Date(),
  timeFormat: TimeFormat = "12h",
): LocalWindowPhase {
  const safeStart = isValidClockTime(eatingStartTime) ? eatingStartTime.trim() : "12:00";
  const safeEnd = isValidClockTime(eatingEndTime) ? eatingEndTime.trim() : "20:00";
  const startMin = timeToMinutes(safeStart);
  const endMin = timeToMinutes(safeEnd);
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const crossesMidnight = endMin <= startMin;
  const inEatingWindow = crossesMidnight
    ? nowMin >= startMin || nowMin < endMin
    : nowMin >= startMin && nowMin < endMin;

  let minutesUntilTransition: number;
  if (inEatingWindow) {
    minutesUntilTransition = endMin > nowMin ? endMin - nowMin : 1440 - nowMin + endMin;
  } else {
    minutesUntilTransition = startMin > nowMin ? startMin - nowMin : 1440 - nowMin + startMin;
  }

  const rangeSep = timeFormat === "24h" ? " - " : " to ";
  const eatingRangeLabel = `${formatClockTime(safeStart, timeFormat)}${rangeSep}${formatClockTime(safeEnd, timeFormat)}`;
  const fastingRangeLabel = `${formatClockTime(safeEnd, timeFormat)}${rangeSep}${formatClockTime(safeStart, timeFormat)}`;
  const currentTimeLabel = formatClockTime(minutesToTime(nowMin), timeFormat);
  const nextTransitionLabel = inEatingWindow
    ? `Eating window ends at ${formatClockTime(safeEnd, timeFormat)} (${formatMinutesAsHoursMinutes(minutesUntilTransition)})`
    : `Eating window opens at ${formatClockTime(safeStart, timeFormat)} (${formatMinutesAsHoursMinutes(minutesUntilTransition)})`;

  const eatingSegments: Array<{ startPercent: number; widthPercent: number }> = [];
  if (!crossesMidnight) {
    eatingSegments.push({
      startPercent: (startMin / 1440) * 100,
      widthPercent: ((endMin - startMin) / 1440) * 100,
    });
  } else {
    eatingSegments.push({
      startPercent: (startMin / 1440) * 100,
      widthPercent: ((1440 - startMin) / 1440) * 100,
    });
    if (endMin > 0) {
      eatingSegments.push({
        startPercent: 0,
        widthPercent: (endMin / 1440) * 100,
      });
    }
  }

  return {
    inEatingWindow,
    eatingRangeLabel,
    fastingRangeLabel,
    currentTimeLabel,
    nextTransitionLabel,
    minutesUntilTransition,
    nowPercent: (nowMin / 1440) * 100,
    eatingSegments,
  };
}

export function calculateWindowDurations(
  window: FastingWindowOption,
  startTime: string,
  endTime: string,
): { fastingHours: number; eatingHours: number } {
  if (window !== "Custom") {
    const preset = FASTING_WINDOW_DEFAULTS[window];
    return { fastingHours: preset.fastingHours, eatingHours: preset.eatingHours };
  }
  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);
  let eatingMinutes = endMin - startMin;
  if (eatingMinutes <= 0) eatingMinutes += 1440;
  // Clamp eating window between 1h and 23h so fasting duration is always meaningful.
  const clampedEatingHours = Math.min(23, Math.max(1, Math.round((eatingMinutes / 60) * 10) / 10));
  const fastingHours = Math.round((24 - clampedEatingHours) * 10) / 10;
  return { fastingHours, eatingHours: clampedEatingHours };
}

export function calculateMacroCalories(macros: Pick<MacroTargets, "proteinG" | "carbsG" | "fatG">): number {
  return Math.round(macros.proteinG * 4 + macros.carbsG * 4 + macros.fatG * 9);
}

export function normalizeMacroTargets(value: Partial<MacroTargets> | null | undefined): MacroTargets {
  const clampInt = (raw: unknown, fallback: number, min: number, max: number): number => {
    const num = Number(raw);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.round(num)));
  };
  return {
    calories: clampInt(value?.calories, DEFAULT_MACRO_TARGETS.calories, 1200, 4500),
    proteinG: clampInt(value?.proteinG, DEFAULT_MACRO_TARGETS.proteinG, 20, 400),
    carbsG: clampInt(value?.carbsG, DEFAULT_MACRO_TARGETS.carbsG, 0, 700),
    fatG: clampInt(value?.fatG, DEFAULT_MACRO_TARGETS.fatG, 15, 250),
  };
}

export function normalizeDietaryExclusions(value: unknown): DietaryExclusion[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<DietaryExclusion>();
  for (const item of value) {
    const cleaned = String(item).trim().toLowerCase();
    if (EXCLUSION_SET.has(cleaned)) seen.add(cleaned as DietaryExclusion);
  }
  return [...seen];
}

export function normalizeFastingTimer(
  value: Partial<FastingTimerState> | null | undefined,
  defaultFastingHours = 16,
  nowIso = new Date().toISOString(),
): FastingTimerState {
  const status = value?.status === "fasting" || value?.status === "paused" || value?.status === "eating"
    ? value.status
    : "eating";
  const hoursRaw = Number(value?.targetDurationHours);
  const targetDurationHours = Number.isFinite(hoursRaw) && hoursRaw >= 1 && hoursRaw <= 36
    ? Math.round(hoursRaw * 10) / 10
    : defaultFastingHours;

  const isValidIso = (iso: unknown): iso is string =>
    typeof iso === "string" && !Number.isNaN(Date.parse(iso));

  const startedAtIso = isValidIso(value?.startedAtIso) ? new Date(value.startedAtIso).toISOString() : null;
  let targetEndAtIso = isValidIso(value?.targetEndAtIso) ? new Date(value.targetEndAtIso).toISOString() : null;
  if (status === "fasting" && startedAtIso) {
    const startMs = Date.parse(startedAtIso);
    const endMs = targetEndAtIso ? Date.parse(targetEndAtIso) : NaN;
    if (!Number.isFinite(endMs) || endMs <= startMs) {
      targetEndAtIso = new Date(startMs + targetDurationHours * 3_600_000).toISOString();
    }
  }

  const pausedRemainingMs =
    status === "paused" && typeof value?.pausedRemainingMs === "number" && Number.isFinite(value.pausedRemainingMs)
      ? Math.max(0, Math.round(value.pausedRemainingMs))
      : null;

  const updatedAtIso = isValidIso(value?.updatedAtIso) ? new Date(value.updatedAtIso).toISOString() : nowIso;

  return {
    status: status === "fasting" && !startedAtIso ? "eating" : status,
    startedAtIso: status === "eating" ? null : startedAtIso,
    targetEndAtIso: status === "eating" ? null : targetEndAtIso,
    targetDurationHours,
    pausedRemainingMs,
    updatedAtIso,
  };
}

export function normalizeMealPlanConfig(
  value: MealPlanConfigInput | null | undefined,
  nowIso = new Date().toISOString(),
): MealPlanConfig {
  const fastingWindow: FastingWindowOption =
    typeof value?.fastingWindow === "string" && FASTING_WINDOWS.includes(value.fastingWindow as FastingWindowOption)
      ? (value.fastingWindow as FastingWindowOption)
      : "16:8";
  const preset = FASTING_WINDOW_DEFAULTS[fastingWindow];
  const eatingStartTime = isValidClockTime(value?.eatingStartTime) ? value.eatingStartTime.trim() : preset.startTime;
  const eatingEndTime = isValidClockTime(value?.eatingEndTime) ? value.eatingEndTime.trim() : preset.endTime;
  const { fastingHours } = calculateWindowDurations(fastingWindow, eatingStartTime, eatingEndTime);
  const macroTargets = normalizeMacroTargets(value?.macroTargets);
  const dietaryExclusions = normalizeDietaryExclusions(value?.dietaryExclusions);
  const groceryStores = normalizeGroceryStores(value?.groceryStores);
  const fastingTimer = normalizeFastingTimer(value?.fastingTimer, fastingHours, nowIso);

  return {
    fastingWindow,
    eatingStartTime,
    eatingEndTime,
    macroTargets,
    dietaryExclusions,
    groceryStores,
    fastingTimer,
  };
}

export function validateMealPlanConfigInput(
  value: unknown,
): { ok: true; config: MealPlanConfig } | { ok: false; error: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, error: "Invalid meal plan payload." };
  }
  const raw = value as Record<string, unknown>;

  if (raw.fastingWindow !== undefined) {
    if (typeof raw.fastingWindow !== "string" || !FASTING_WINDOWS.includes(raw.fastingWindow as FastingWindowOption)) {
      return { ok: false, error: "Invalid fasting window." };
    }
  }
  if (raw.eatingStartTime !== undefined && !isValidClockTime(raw.eatingStartTime)) {
    return { ok: false, error: "eatingStartTime must be HH:MM (24-hour)." };
  }
  if (raw.eatingEndTime !== undefined && !isValidClockTime(raw.eatingEndTime)) {
    return { ok: false, error: "eatingEndTime must be HH:MM (24-hour)." };
  }
  if (raw.macroTargets !== undefined && raw.macroTargets !== null) {
    if (typeof raw.macroTargets !== "object" || Array.isArray(raw.macroTargets)) {
      return { ok: false, error: "Invalid macroTargets." };
    }
    const targets = raw.macroTargets as Record<string, unknown>;
    const checks: Array<[string, number, number]> = [
      ["calories", 1200, 4500],
      ["proteinG", 20, 400],
      ["carbsG", 0, 700],
      ["fatG", 15, 250],
    ];
    for (const [key, min, max] of checks) {
      if (targets[key] !== undefined) {
        const num = Number(targets[key]);
        if (!Number.isFinite(num) || num < min || num > max) {
          return { ok: false, error: `${key} must be between ${min} and ${max}.` };
        }
      }
    }
  }
  if (raw.dietaryExclusions !== undefined) {
    if (
      !Array.isArray(raw.dietaryExclusions) ||
      raw.dietaryExclusions.length > DIETARY_EXCLUSIONS.length ||
      raw.dietaryExclusions.some((item) => typeof item !== "string" || !EXCLUSION_SET.has(item.trim().toLowerCase()))
    ) {
      return { ok: false, error: "Invalid dietary exclusions." };
    }
  }
  if (raw.groceryStores !== undefined) {
    if (!Array.isArray(raw.groceryStores) || raw.groceryStores.length > 16 || raw.groceryStores.some((item) => typeof item !== "string")) {
      return { ok: false, error: "Invalid grocery stores." };
    }
  }
  if (raw.fastingTimer !== undefined && raw.fastingTimer !== null) {
    if (typeof raw.fastingTimer !== "object" || Array.isArray(raw.fastingTimer)) {
      return { ok: false, error: "Invalid fasting timer state." };
    }
    const timer = raw.fastingTimer as Record<string, unknown>;
    if (timer.status !== undefined && !["fasting", "eating", "paused"].includes(String(timer.status))) {
      return { ok: false, error: "Invalid fasting timer status." };
    }
    if (timer.startedAtIso !== undefined && timer.startedAtIso !== null && (typeof timer.startedAtIso !== "string" || Number.isNaN(Date.parse(timer.startedAtIso)))) {
      return { ok: false, error: "Invalid fasting timer start timestamp." };
    }
    if (timer.targetEndAtIso !== undefined && timer.targetEndAtIso !== null && (typeof timer.targetEndAtIso !== "string" || Number.isNaN(Date.parse(timer.targetEndAtIso)))) {
      return { ok: false, error: "Invalid fasting timer end timestamp." };
    }
  }

  return { ok: true, config: normalizeMealPlanConfig(raw as MealPlanConfigInput) };
}

export function startFastingTimer(fastingHours: number, nowMs = Date.now()): FastingTimerState {
  const safeHours = Number.isFinite(fastingHours) && fastingHours >= 1 ? fastingHours : 16;
  const startedAtIso = new Date(nowMs).toISOString();
  const targetEndAtIso = new Date(nowMs + safeHours * 3_600_000).toISOString();
  return {
    status: "fasting",
    startedAtIso,
    targetEndAtIso,
    targetDurationHours: safeHours,
    pausedRemainingMs: null,
    updatedAtIso: startedAtIso,
  };
}

export function pauseFastingTimer(timer: FastingTimerState, nowMs = Date.now()): FastingTimerState {
  if (timer.status !== "fasting") return timer;
  const computed = computeFastingTimerStatus(timer, nowMs);
  return {
    ...timer,
    status: "paused",
    pausedRemainingMs: computed.remainingMs,
    updatedAtIso: new Date(nowMs).toISOString(),
  };
}

export function resumeFastingTimer(timer: FastingTimerState, nowMs = Date.now()): FastingTimerState {
  if (timer.status !== "paused") return timer;
  const durationMs = timer.targetDurationHours * 3_600_000;
  const remainingMs = timer.pausedRemainingMs ?? durationMs;
  const elapsedMs = Math.max(0, durationMs - remainingMs);
  return {
    status: "fasting",
    startedAtIso: new Date(nowMs - elapsedMs).toISOString(),
    targetEndAtIso: new Date(nowMs + remainingMs).toISOString(),
    targetDurationHours: timer.targetDurationHours,
    pausedRemainingMs: null,
    updatedAtIso: new Date(nowMs).toISOString(),
  };
}

export function stopFastingTimer(fastingHours: number, nowMs = Date.now()): FastingTimerState {
  return {
    status: "eating",
    startedAtIso: null,
    targetEndAtIso: null,
    targetDurationHours: Number.isFinite(fastingHours) && fastingHours >= 1 ? fastingHours : 16,
    pausedRemainingMs: null,
    updatedAtIso: new Date(nowMs).toISOString(),
  };
}

export function formatDurationHms(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function computeFastingTimerStatus(timer: FastingTimerState, nowMs = Date.now()): FastingTimerComputed {
  const targetDurationMs = Math.max(3_600_000, Math.round(timer.targetDurationHours * 3_600_000));

  if (timer.status === "eating" || (!timer.startedAtIso && timer.status === "fasting")) {
    return {
      status: "eating",
      targetDurationMs,
      elapsedMs: 0,
      remainingMs: targetDurationMs,
      progressPercent: 0,
      isComplete: false,
      formattedElapsed: formatDurationHms(0),
      formattedRemaining: formatDurationHms(targetDurationMs),
    };
  }

  if (timer.status === "paused") {
    const remainingMs = Math.min(targetDurationMs, Math.max(0, timer.pausedRemainingMs ?? targetDurationMs));
    const elapsedMs = Math.max(0, targetDurationMs - remainingMs);
    const progressPercent = Math.min(100, Math.round((elapsedMs / targetDurationMs) * 100));
    return {
      status: "paused",
      targetDurationMs,
      elapsedMs,
      remainingMs,
      progressPercent,
      isComplete: remainingMs === 0,
      formattedElapsed: formatDurationHms(elapsedMs),
      formattedRemaining: formatDurationHms(remainingMs),
    };
  }

  const startMs = Date.parse(timer.startedAtIso!);
  if (!Number.isFinite(startMs)) {
    return {
      status: "eating",
      targetDurationMs,
      elapsedMs: 0,
      remainingMs: targetDurationMs,
      progressPercent: 0,
      isComplete: false,
      formattedElapsed: formatDurationHms(0),
      formattedRemaining: formatDurationHms(targetDurationMs),
    };
  }
  const parsedEndMs = timer.targetEndAtIso ? Date.parse(timer.targetEndAtIso) : NaN;
  const endMs = Number.isFinite(parsedEndMs) && parsedEndMs > startMs ? parsedEndMs : startMs + targetDurationMs;
  const effectiveDurationMs = Math.max(1, endMs - startMs);
  const elapsedMs = Math.max(0, nowMs - startMs);
  const remainingMs = Math.max(0, endMs - nowMs);
  const progressPercent = Math.min(100, Math.round((elapsedMs / effectiveDurationMs) * 100));
  return {
    status: "fasting",
    targetDurationMs: effectiveDurationMs,
    elapsedMs,
    remainingMs,
    progressPercent,
    isComplete: remainingMs === 0,
    formattedElapsed: formatDurationHms(elapsedMs),
    formattedRemaining: formatDurationHms(remainingMs),
  };
}

export function filterCompliantRecipes(exclusions: readonly DietaryExclusion[]): MealRecipe[] {
  const blocked = new Set<DietaryExclusion>(exclusions);
  return MEAL_CATALOG.filter((recipe) => recipe.exclusionsViolated.every((flag) => !blocked.has(flag)));
}

function buildMealTimes(startTime: string, endTime: string, mealCount: number): Array<{ slot: string; time: string; slotType: MealRecipe["slotType"] }> {
  const startMin = timeToMinutes(startTime);
  let spanMin = timeToMinutes(endTime) - startMin;
  if (spanMin <= 0) spanMin += 1440;

  if (mealCount <= 1) {
    return [{ slot: "One meal (OMAD)", time: minutesToTime(startMin), slotType: "main" }];
  }
  if (mealCount === 2) {
    return [
      { slot: "Opening meal", time: minutesToTime(startMin), slotType: "first" },
      { slot: "Closing meal", time: minutesToTime(startMin + Math.max(60, spanMin - 30)), slotType: "evening" },
    ];
  }
  return [
    { slot: "Opening meal", time: minutesToTime(startMin), slotType: "first" },
    { slot: "Midday meal", time: minutesToTime(startMin + Math.round(spanMin * 0.45)), slotType: "main" },
    { slot: "Closing meal", time: minutesToTime(startMin + Math.max(90, spanMin - 30)), slotType: "evening" },
  ];
}

export function buildDailyMealPlan(configInput: MealPlanConfigInput, dayOffset = 0): DailyMealPlan {
  const config = normalizeMealPlanConfig(configInput);
  const preset = FASTING_WINDOW_DEFAULTS[config.fastingWindow];
  const { fastingHours, eatingHours } = calculateWindowDurations(
    config.fastingWindow,
    config.eatingStartTime,
    config.eatingEndTime,
  );
  const mealCount = config.fastingWindow === "Custom"
    ? (eatingHours <= 2 ? 1 : eatingHours <= 6 ? 2 : 3)
    : preset.mealCount;

  const slots = buildMealTimes(config.eatingStartTime, config.eatingEndTime, mealCount);
  const compliant = filterCompliantRecipes(config.dietaryExclusions);
  const pool = compliant.length > 0 ? compliant : MEAL_CATALOG.filter((recipe) => recipe.exclusionsViolated.length === 0);

  const chosenRecipes: MealRecipe[] = slots.map((slot, index) => {
    const slotMatches = pool.filter((recipe) => recipe.slotType === slot.slotType);
    const candidates = slotMatches.length > 0 ? slotMatches : pool;
    return candidates[(index + Math.max(0, Math.floor(dayOffset))) % candidates.length] ?? candidates[0];
  });

  const rawCalories = chosenRecipes.reduce((sum, recipe) => sum + recipe.calories, 0);
  const targetRatio = rawCalories > 0 ? config.macroTargets.calories / rawCalories : 1;
  const baseScale = Math.min(2.5, Math.max(0.5, Math.round(targetRatio * 4) / 4));

  const schedule: ScheduledMeal[] = slots.map((slot, index) => {
    const recipe = chosenRecipes[index];
    const servings = baseScale;
    return {
      slot: slot.slot,
      time: slot.time,
      recipeId: recipe.id,
      name: recipe.name,
      servings,
      calories: Math.round(recipe.calories * servings),
      proteinG: Math.round(recipe.proteinG * servings),
      carbsG: Math.round(recipe.carbsG * servings),
      fatG: Math.round(recipe.fatG * servings),
      ingredients: recipe.ingredients,
      detailedIngredients: recipe.detailedIngredients.map((item) => ({
        ...item,
        quantity: Math.round(item.quantity * servings * 100) / 100,
      })),
    };
  });

  const totals: MacroTargets = {
    calories: schedule.reduce((sum, meal) => sum + meal.calories, 0),
    proteinG: schedule.reduce((sum, meal) => sum + meal.proteinG, 0),
    carbsG: schedule.reduce((sum, meal) => sum + meal.carbsG, 0),
    fatG: schedule.reduce((sum, meal) => sum + meal.fatG, 0),
  };

  const targetDelta: MacroTargets = {
    calories: totals.calories - config.macroTargets.calories,
    proteinG: totals.proteinG - config.macroTargets.proteinG,
    carbsG: totals.carbsG - config.macroTargets.carbsG,
    fatG: totals.fatG - config.macroTargets.fatG,
  };

  const uniqueIngredients = [...new Set(schedule.flatMap((meal) => meal.ingredients))];
  const groceryList = uniqueIngredients.map((ingredient) => ({
    ingredient,
    stores: config.groceryStores,
  }));

  return {
    fastingWindow: config.fastingWindow,
    fastingHours,
    eatingHours,
    eatingStartTime: config.eatingStartTime,
    eatingEndTime: config.eatingEndTime,
    schedule,
    totals,
    targets: config.macroTargets,
    targetDelta,
    dietaryExclusions: config.dietaryExclusions,
    groceryList,
  };
}

export function buildMultiDayMealPlan(
  configInput: MealPlanConfigInput,
  daysCount = 3,
): { days: DailyMealPlan[]; compiledGrocery: CompiledGroceryList } {
  const safeDays = Math.min(7, Math.max(1, Math.round(Number.isFinite(daysCount) ? daysCount : 3)));
  const config = normalizeMealPlanConfig(configInput);
  const days = Array.from({ length: safeDays }, (_, dayIndex) => buildDailyMealPlan(config, dayIndex));
  const rawIngredients: RawGroceryIngredient[] = days.flatMap((day) =>
    day.schedule.flatMap((meal) => meal.detailedIngredients),
  );
  const compiledGrocery = compileGroceryList(rawIngredients, config.groceryStores);
  return { days, compiledGrocery };
}

export function mealPlanStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${MEAL_PLAN_STORAGE_KEY}:${trimmed}` : MEAL_PLAN_STORAGE_KEY;
}

type PlanStorage = Pick<Storage, "getItem" | "setItem">;

export function loadMealPlanConfig(storage: PlanStorage, scope?: string | null): MealPlanConfig | null {
  try {
    const raw = storage.getItem(mealPlanStorageKey(scope));
    if (!raw) return null;
    return normalizeMealPlanConfig(JSON.parse(raw) as MealPlanConfigInput);
  } catch {
    return null;
  }
}

export function saveMealPlanConfig(config: MealPlanConfigInput, storage: PlanStorage, scope?: string | null): MealPlanConfig {
  const normalized = normalizeMealPlanConfig(config);
  try {
    storage.setItem(mealPlanStorageKey(scope), JSON.stringify(normalized));
  } catch {
    /* ignore storage quota errors */
  }
  return normalized;
}
