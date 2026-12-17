import {
  resolveWearablePartnerApp,
  resolveWearableSyncMethod,
  type PartnerAppName,
  type WearableSyncMethod,
} from "./wearable-partners";

export const ONBOARDING_PROFILE_KEY = "collective-wellness:onboarding-profile";
export const FASTING_WINDOWS = ["Standard", "12:12", "14:10", "16:8", "18:6", "20:4", "21:3", "OMAD", "Custom"] as const;
export const WORKOUT_DAY_OPTIONS = [2, 3, 4, 5] as const;

export const FITNESS_MODALITIES = [
  "Strength & Hypertrophy",
  "Hybrid Strength & Conditioning",
  "Calisthenics & Bodyweight",
  "Endurance & Cardio",
  "Mobility & Core Flow",
] as const;
export type FitnessModality = (typeof FITNESS_MODALITIES)[number];

export const FITNESS_EQUIPMENT_OPTIONS = [
  "Dumbbells",
  "Adjustable Bench",
  "Barbell & Rack",
  "Bodyweight Only",
  "Kettlebells",
  "Resistance Bands",
  "Cardio Machine / Track",
] as const;
export type FitnessEquipment = (typeof FITNESS_EQUIPMENT_OPTIONS)[number];

export const WORKOUT_ROUTINE_PRESETS = [
  "Balanced Split",
  "Push / Pull / Legs",
  "Upper / Lower",
  "Full Body Circuit",
  "Athletic Conditioning",
] as const;
export type WorkoutRoutinePreset = (typeof WORKOUT_ROUTINE_PRESETS)[number];

export type FitnessGoalConfig = {
  primaryModality: FitnessModality;
  equipment: FitnessEquipment[];
  routinePreset: WorkoutRoutinePreset;
};

export const DEFAULT_FITNESS_GOALS: FitnessGoalConfig = {
  primaryModality: "Strength & Hypertrophy",
  equipment: ["Dumbbells", "Adjustable Bench"],
  routinePreset: "Balanced Split",
};

export const DIET_STYLES = [
  "Intermittent Fasting",
  "Mediterranean",
  "High-Protein",
  "Plant-Based",
  "Low-Carb / Keto",
  "Balanced Whole Foods",
  "Anti-Inflammatory",
] as const;
export type DietStyle = (typeof DIET_STYLES)[number];

export const WEEKDAY_KEYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

export type DietPlanConfig = {
  style: DietStyle;
  activeDaysPerWeek: number;
  activeDays: WeekdayKey[];
};

export const TARGET_ZONES = [
  "Upper arms", "Lower arms", "Chest", "Back", "Shoulders", "Core",
  "Waist", "Underarms", "Glutes", "Thighs", "Calves", "Full-body mobility",
] as const;

// Strava and Nothing X are included alongside all supported wearable/health-device integrations.
export const HARDWARE_OPTIONS = [
  "Garmin Connect", "Apple Health", "Renpho", "Fitbit", "Oura Ring", "WHOOP",
  "Google Fit", "Health Connect", "Samsung Health", "Nothing X", "Polar", "Withings", "Strava",
] as const;

export const GROCERY_BUDGETS = ["Budget", "Moderate", "Premium"] as const;
export type GroceryBudget = (typeof GROCERY_BUDGETS)[number];

export const GROCERY_STORE_OPTIONS = [
  "Trader Joe's", "Costco", "ALDI", "Walmart", "Whole Foods", "Local Co-op",
  "Sprouts", "Safeway", "Tesco", "Sainsbury's", "Target", "Kroger", "Publix",
] as const;

export const TIMEZONE_OPTIONS = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "UTC",
] as const;

export const HABIT_BASELINE_KEYS = ["meditation", "hydration", "sleep", "movement", "fasting"] as const;
export type HabitBaselineKey = (typeof HABIT_BASELINE_KEYS)[number];

export const HABIT_BASELINE_LABELS: Record<HabitBaselineKey, string> = {
  meditation: "Daily meditation",
  hydration: "Hydration baseline",
  sleep: "Sleep wind-down",
  movement: "Scheduled movement",
  fasting: "Intermittent fasting habit",
};

export const DEFAULT_MEDITATION_ALARM = "07:00";
export const DEFAULT_TIMEZONE = "UTC";
export const DEFAULT_DAILY_HABITS: HabitBaselineKey[] = ["meditation", "hydration", "sleep"];

export type HabitBaselines = {
  meditationAlarm: string;
  careerModule: boolean;
  timezone: string;
  dailyHabits: HabitBaselineKey[];
};

export type CustomHabitItem = {
  key: string;
  label: string;
};

export type CustomWearableItem = {
  name: string;
  partnerApp: PartnerAppName;
  syncMethod: WearableSyncMethod;
};

export type CustomWearableInput = {
  name: string;
  partnerApp?: PartnerAppName | string;
  syncMethod?: WearableSyncMethod | string;
};

export type OnboardingProfile = {
  workoutDays: number;
  targetZones: string[];
  customTargetZones: string[];
  fitnessGoals: FitnessGoalConfig;
  customEquipment: string[];
  hardware: string[];
  customWearables: CustomWearableItem[];
  fastingWindow: string;
  dietPlan: DietPlanConfig;
  location: string;
  groceryBudget: GroceryBudget;
  groceryStores: string[];
  habitBaselines: HabitBaselines;
  customHabits: CustomHabitItem[];
};

export type OnboardingProfileInput = Partial<Omit<OnboardingProfile, "habitBaselines" | "dietPlan" | "fitnessGoals" | "customWearables">> & {
  fitnessGoals?: Partial<FitnessGoalConfig> | null;
  dietPlan?: Partial<DietPlanConfig> | null;
  habitBaselines?: Partial<HabitBaselines> | null;
  customWearables?: Array<CustomWearableInput | string> | null;
  meditationAlarm?: string;
  careerModule?: boolean;
  timezone?: string;
};

export type Persona = {
  id: string;
  name: string;
  fastingWindow: string;
  workoutDays: number;
  targetBodyParts: string[];
  wearable: string;
  meditationAlarm: string;
  careerModule: boolean;
  timezone: string;
  groceryBudget: string;
  groceryStores: string[];
};

const zoneAliases: Record<string, (typeof TARGET_ZONES)[number]> = {
  "upper arms": "Upper arms", "lower arms": "Lower arms", chest: "Chest", back: "Back",
  shoulders: "Shoulders", core: "Core", waist: "Waist", underarms: "Underarms",
  glutes: "Glutes", thighs: "Thighs", calves: "Calves", "full-body mobility": "Full-body mobility",
};

const hardwareAliases: Record<string, (typeof HARDWARE_OPTIONS)[number]> = {
  garmin: "Garmin Connect", "garmin connect": "Garmin Connect", aura: "Oura Ring", oura: "Oura Ring", "oura ring": "Oura Ring",
  whoop: "WHOOP", "apple health": "Apple Health", renpho: "Renpho", fitbit: "Fitbit",
  "google fit": "Google Fit", "health connect": "Health Connect", "samsung health": "Samsung Health",
  "nothing x": "Nothing X", polar: "Polar", "polar flow": "Polar", withings: "Withings", strava: "Strava",
};

const budgetAliases: Record<string, GroceryBudget> = {
  budget: "Budget",
  moderate: "Moderate",
  premium: "Premium",
};

const storeAliases: Record<string, (typeof GROCERY_STORE_OPTIONS)[number]> = Object.fromEntries(
  GROCERY_STORE_OPTIONS.map((store) => [store.toLowerCase(), store]),
);

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidMeditationAlarm(value: unknown): value is string {
  return typeof value === "string" && TIME_PATTERN.test(value.trim());
}

export function normalizeMeditationAlarm(value: unknown): string {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (TIME_PATTERN.test(trimmed)) return trimmed;
  }
  return DEFAULT_MEDITATION_ALARM;
}

export function isValidTimezone(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimezone(value: unknown): string {
  if (isValidTimezone(value)) return value.trim();
  return DEFAULT_TIMEZONE;
}

export function normalizeGroceryBudget(value: unknown): GroceryBudget {
  if (typeof value === "string") {
    const canonical = budgetAliases[value.trim().toLowerCase()];
    if (canonical) return canonical;
  }
  return "Moderate";
}

export function normalizeGroceryStores(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim().slice(0, 60);
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    result.push(storeAliases[lower] ?? trimmed);
    if (result.length >= 16) break;
  }
  return result;
}

export function normalizeDailyHabits(value: unknown, fallback: HabitBaselineKey[] = DEFAULT_DAILY_HABITS): HabitBaselineKey[] {
  if (!Array.isArray(value)) return [...fallback];
  const allowed = new Set<string>(HABIT_BASELINE_KEYS);
  const seen = new Set<HabitBaselineKey>();
  for (const item of value) {
    const normalized = String(item).trim().toLowerCase();
    if (allowed.has(normalized)) seen.add(normalized as HabitBaselineKey);
  }
  return [...seen];
}

export function normalizeTargetZone(value: string): string | null {
  const normalized = value.toLowerCase().trim().replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ");
  const candidate = zoneAliases[normalized] || zoneAliases[normalized.replace(/\s*\/\s*abs\)?$/, "")];
  if (candidate) return candidate;
  if (/full.?body|mobility/.test(normalized)) return "Full-body mobility";
  if (/thigh|quads|hamstrings|legs/.test(normalized)) return "Thighs";
  if (/oblique|love handles/.test(normalized)) return "Waist";
  if (/biceps|triceps/.test(normalized)) return "Upper arms";
  if (/forearms|grip/.test(normalized)) return "Lower arms";
  if (/delts/.test(normalized)) return "Shoulders";
  if (/lats/.test(normalized)) return "Back";
  if (/\babs\b/.test(normalized)) return "Core";
  return null;
}

export function normalizeHardware(value: string): string | null {
  return hardwareAliases[value.trim().toLowerCase()] || null;
}

export function normalizeHabitBaselines(
  value: Partial<HabitBaselines> | null | undefined,
  legacy?: { meditationAlarm?: unknown; careerModule?: unknown; timezone?: unknown },
): HabitBaselines {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const meditationAlarm = normalizeMeditationAlarm(source.meditationAlarm ?? legacy?.meditationAlarm);
  const careerModule = typeof source.careerModule === "boolean"
    ? source.careerModule
    : typeof legacy?.careerModule === "boolean"
      ? legacy.careerModule
      : false;
  const timezone = normalizeTimezone(source.timezone ?? legacy?.timezone);
  const dailyHabits = normalizeDailyHabits(source.dailyHabits);
  return { meditationAlarm, careerModule, timezone, dailyHabits };
}

export function defaultActiveDietDays(count: number): WeekdayKey[] {
  const safeCount = Math.min(7, Math.max(1, Math.round(Number.isFinite(count) ? count : 5)));
  return WEEKDAY_KEYS.slice(0, safeCount);
}

const dietStyleAliases: Record<string, DietStyle> = Object.fromEntries(
  DIET_STYLES.map((style) => [style.toLowerCase(), style]),
);

const weekdayAliases: Record<string, WeekdayKey> = {
  mon: "Mon", monday: "Mon",
  tue: "Tue", tues: "Tue", tuesday: "Tue",
  wed: "Wed", wednesday: "Wed",
  thu: "Thu", thur: "Thu", thurs: "Thu", thursday: "Thu",
  fri: "Fri", friday: "Fri",
  sat: "Sat", saturday: "Sat",
  sun: "Sun", sunday: "Sun",
};

export function normalizeDietStyle(value: unknown, fastingWindow = "Standard"): DietStyle {
  if (typeof value === "string") {
    const match = dietStyleAliases[value.trim().toLowerCase()];
    if (match) return match;
  }
  return fastingWindow !== "Standard" ? "Intermittent Fasting" : "Balanced Whole Foods";
}

export function normalizeDietPlan(
  value: Partial<DietPlanConfig> | null | undefined,
  fastingWindow = "Standard",
): DietPlanConfig {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const style = normalizeDietStyle(source.style, fastingWindow);

  const parsedDays: WeekdayKey[] = [];
  if (Array.isArray(source.activeDays)) {
    const seen = new Set<WeekdayKey>();
    for (const item of source.activeDays) {
      if (typeof item !== "string") continue;
      const canonical = weekdayAliases[item.trim().toLowerCase()];
      if (canonical && !seen.has(canonical)) {
        seen.add(canonical);
        parsedDays.push(canonical);
      }
    }
  }

  const orderedDays = WEEKDAY_KEYS.filter((day) => parsedDays.includes(day));
  const requestedCount = typeof source.activeDaysPerWeek === "number" && Number.isFinite(source.activeDaysPerWeek)
    ? Math.min(7, Math.max(1, Math.round(source.activeDaysPerWeek)))
    : null;

  if (orderedDays.length > 0) {
    return {
      style,
      activeDaysPerWeek: orderedDays.length,
      activeDays: orderedDays,
    };
  }

  const fallbackCount = requestedCount ?? 5;
  return {
    style,
    activeDaysPerWeek: fallbackCount,
    activeDays: defaultActiveDietDays(fallbackCount),
  };
}

const modalityAliases: Record<string, FitnessModality> = Object.fromEntries(
  FITNESS_MODALITIES.map((item) => [item.toLowerCase(), item]),
);

const equipmentAliases: Record<string, FitnessEquipment> = Object.fromEntries(
  FITNESS_EQUIPMENT_OPTIONS.map((item) => [item.toLowerCase(), item]),
);

const routinePresetAliases: Record<string, WorkoutRoutinePreset> = Object.fromEntries(
  WORKOUT_ROUTINE_PRESETS.map((item) => [item.toLowerCase(), item]),
);

export function normalizeFitnessGoals(value: Partial<FitnessGoalConfig> | null | undefined): FitnessGoalConfig {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const primaryModality: FitnessModality =
    typeof source.primaryModality === "string" && source.primaryModality.trim().toLowerCase() in modalityAliases
      ? modalityAliases[source.primaryModality.trim().toLowerCase()]
      : DEFAULT_FITNESS_GOALS.primaryModality;

  const routinePreset: WorkoutRoutinePreset =
    typeof source.routinePreset === "string" && source.routinePreset.trim().toLowerCase() in routinePresetAliases
      ? routinePresetAliases[source.routinePreset.trim().toLowerCase()]
      : DEFAULT_FITNESS_GOALS.routinePreset;

  const equipment: FitnessEquipment[] = [];
  if (Array.isArray(source.equipment)) {
    const seen = new Set<FitnessEquipment>();
    for (const rawItem of source.equipment) {
      if (typeof rawItem !== "string") continue;
      const canonical = equipmentAliases[rawItem.trim().toLowerCase()];
      if (canonical && !seen.has(canonical)) {
        seen.add(canonical);
        equipment.push(canonical);
      }
    }
  }

  return {
    primaryModality,
    equipment: equipment.length > 0 ? equipment : [...DEFAULT_FITNESS_GOALS.equipment],
    routinePreset,
  };
}

export function normalizeCustomStringList(value: unknown, maxItems = 12, maxLength = 48): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const clean = item.trim().replace(/\s+/g, " ").slice(0, maxLength);
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function slugifyCustomHabitKey(label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return `custom-${slug || "habit"}`;
}

export function normalizeCustomHabits(value: unknown): CustomHabitItem[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: CustomHabitItem[] = [];
  for (const raw of value) {
    let label = "";
    let key = "";
    if (typeof raw === "string") {
      label = raw.trim().replace(/\s+/g, " ").slice(0, 52);
      key = slugifyCustomHabitKey(label);
    } else if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const obj = raw as Record<string, unknown>;
      label = typeof obj.label === "string" ? obj.label.trim().replace(/\s+/g, " ").slice(0, 52) : "";
      key = typeof obj.key === "string" && obj.key.trim()
        ? obj.key.trim().toLowerCase().slice(0, 48)
        : slugifyCustomHabitKey(label);
    }
    if (!label || !key) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, label });
    if (out.length >= 12) break;
  }
  return out;
}

export function normalizeCustomWearables(value: unknown): CustomWearableItem[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: CustomWearableItem[] = [];
  for (const raw of value) {
    let name = "";
    let explicitPartner: string | null = null;
    let explicitSyncMethod: string | null = null;
    if (typeof raw === "string") {
      name = raw.trim().replace(/\s+/g, " ").slice(0, 52);
    } else if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const obj = raw as Record<string, unknown>;
      name = typeof obj.name === "string" ? obj.name.trim().replace(/\s+/g, " ").slice(0, 52) : "";
      explicitPartner = typeof obj.partnerApp === "string" ? obj.partnerApp : null;
      explicitSyncMethod = typeof obj.syncMethod === "string" ? obj.syncMethod : null;
    }
    if (!name) continue;
    const lower = name.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    const partner = resolveWearablePartnerApp(name, explicitPartner);
    const syncMethod = resolveWearableSyncMethod(name, partner.name, explicitSyncMethod);
    out.push({ name, partnerApp: partner.name, syncMethod });
    if (out.length >= 12) break;
  }
  return out;
}

export function normalizeOnboardingProfile(value: OnboardingProfileInput | null | undefined): OnboardingProfile {
  const workoutDays = WORKOUT_DAY_OPTIONS.includes(Number(value?.workoutDays) as (typeof WORKOUT_DAY_OPTIONS)[number])
    ? Number(value?.workoutDays)
    : 3;
  const targetZones = [...new Set((Array.isArray(value?.targetZones) ? value.targetZones : [])
    .map((zone) => normalizeTargetZone(String(zone)))
    .filter((zone): zone is string => Boolean(zone)))];
  const customTargetZones = normalizeCustomStringList(value?.customTargetZones, 12, 48);
  const fitnessGoals = normalizeFitnessGoals(value?.fitnessGoals);
  const customEquipment = normalizeCustomStringList(value?.customEquipment, 12, 48);
  const hardware = [...new Set((Array.isArray(value?.hardware) ? value.hardware : [])
    .map((device) => normalizeHardware(String(device)))
    .filter((device): device is string => Boolean(device)))];
  const customWearables = normalizeCustomWearables(value?.customWearables);
  const fastingWindow = FASTING_WINDOWS.includes(value?.fastingWindow as (typeof FASTING_WINDOWS)[number])
    ? value!.fastingWindow!
    : "Standard";
  const dietPlan = normalizeDietPlan(value?.dietPlan, fastingWindow);
  const location = typeof value?.location === "string" ? value.location.trim().slice(0, 120) : "";
  const groceryBudget = normalizeGroceryBudget(value?.groceryBudget);
  const groceryStores = normalizeGroceryStores(value?.groceryStores);
  const habitBaselines = normalizeHabitBaselines(value?.habitBaselines, {
    meditationAlarm: value?.meditationAlarm,
    careerModule: value?.careerModule,
    timezone: value?.timezone,
  });
  const customHabits = normalizeCustomHabits(value?.customHabits);
  return {
    workoutDays,
    targetZones,
    customTargetZones,
    fitnessGoals,
    customEquipment,
    hardware,
    customWearables,
    fastingWindow,
    dietPlan,
    location,
    groceryBudget,
    groceryStores,
    habitBaselines,
    customHabits,
  };
}

export function validateOnboardingProfileInput(
  value: unknown,
): { ok: true; profile: OnboardingProfile } | { ok: false; error: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, error: "Invalid onboarding profile." };
  }
  const raw = value as Record<string, unknown>;

  if (raw.workoutDays !== undefined) {
    const parsedDays = Number(raw.workoutDays);
    if (!Number.isInteger(parsedDays) || !WORKOUT_DAY_OPTIONS.includes(parsedDays as (typeof WORKOUT_DAY_OPTIONS)[number])) {
      return { ok: false, error: "Workout days must be 2, 3, 4, or 5." };
    }
  }
  if (raw.fastingWindow !== undefined) {
    if (typeof raw.fastingWindow !== "string" || !FASTING_WINDOWS.includes(raw.fastingWindow as (typeof FASTING_WINDOWS)[number])) {
      return { ok: false, error: "Invalid fasting window." };
    }
  }
  if (raw.dietPlan !== undefined && raw.dietPlan !== null) {
    if (typeof raw.dietPlan !== "object" || Array.isArray(raw.dietPlan)) {
      return { ok: false, error: "Invalid diet plan." };
    }
    const diet = raw.dietPlan as Record<string, unknown>;
    if (diet.style !== undefined && (typeof diet.style !== "string" || !(diet.style.trim().toLowerCase() in dietStyleAliases))) {
      return { ok: false, error: "Invalid diet style." };
    }
    if (diet.activeDaysPerWeek !== undefined) {
      const count = Number(diet.activeDaysPerWeek);
      if (!Number.isInteger(count) || count < 1 || count > 7) {
        return { ok: false, error: "Active diet days per week must be between 1 and 7." };
      }
    }
    if (diet.activeDays !== undefined) {
      if (
        !Array.isArray(diet.activeDays) ||
        diet.activeDays.length === 0 ||
        diet.activeDays.length > 7 ||
        diet.activeDays.some((item) => typeof item !== "string" || !(item.trim().toLowerCase() in weekdayAliases))
      ) {
        return { ok: false, error: "Invalid active diet days." };
      }
    }
  }
  if (raw.location !== undefined && raw.location !== null) {
    if (typeof raw.location !== "string" || raw.location.length > 120) {
      return { ok: false, error: "Invalid location." };
    }
  }
  if (raw.targetZones !== undefined) {
    if (!Array.isArray(raw.targetZones) || raw.targetZones.length > 24 || raw.targetZones.some((item) => typeof item !== "string")) {
      return { ok: false, error: "Invalid target zones." };
    }
  }
  if (raw.fitnessGoals !== undefined && raw.fitnessGoals !== null) {
    if (typeof raw.fitnessGoals !== "object" || Array.isArray(raw.fitnessGoals)) {
      return { ok: false, error: "Invalid fitness goals." };
    }
    const fg = raw.fitnessGoals as Record<string, unknown>;
    if (fg.primaryModality !== undefined && (typeof fg.primaryModality !== "string" || !(fg.primaryModality.trim().toLowerCase() in modalityAliases))) {
      return { ok: false, error: "Invalid primary fitness modality." };
    }
    if (fg.routinePreset !== undefined && (typeof fg.routinePreset !== "string" || !(fg.routinePreset.trim().toLowerCase() in routinePresetAliases))) {
      return { ok: false, error: "Invalid workout routine preset." };
    }
    if (fg.equipment !== undefined) {
      if (
        !Array.isArray(fg.equipment) ||
        fg.equipment.length > FITNESS_EQUIPMENT_OPTIONS.length ||
        fg.equipment.some((item) => typeof item !== "string" || !(item.trim().toLowerCase() in equipmentAliases))
      ) {
        return { ok: false, error: "Invalid fitness equipment selection." };
      }
    }
  }
  if (raw.hardware !== undefined) {
    if (!Array.isArray(raw.hardware) || raw.hardware.length > 24 || raw.hardware.some((item) => typeof item !== "string")) {
      return { ok: false, error: "Invalid hardware selections." };
    }
  }
  if (raw.customTargetZones !== undefined) {
    if (!Array.isArray(raw.customTargetZones) || raw.customTargetZones.length > 16 || raw.customTargetZones.some((item) => typeof item !== "string")) {
      return { ok: false, error: "Invalid custom target zones." };
    }
  }
  if (raw.customEquipment !== undefined) {
    if (!Array.isArray(raw.customEquipment) || raw.customEquipment.length > 16 || raw.customEquipment.some((item) => typeof item !== "string")) {
      return { ok: false, error: "Invalid custom equipment." };
    }
  }
  if (raw.customHabits !== undefined) {
    if (!Array.isArray(raw.customHabits) || raw.customHabits.length > 16) {
      return { ok: false, error: "Invalid custom habits." };
    }
  }
  if (raw.customWearables !== undefined) {
    if (!Array.isArray(raw.customWearables) || raw.customWearables.length > 16) {
      return { ok: false, error: "Invalid custom wearables." };
    }
  }
  if (raw.groceryBudget !== undefined) {
    if (typeof raw.groceryBudget !== "string" || !(raw.groceryBudget.trim().toLowerCase() in budgetAliases)) {
      return { ok: false, error: "Invalid grocery budget." };
    }
  }
  if (raw.groceryStores !== undefined) {
    if (!Array.isArray(raw.groceryStores) || raw.groceryStores.length > 16 || raw.groceryStores.some((item) => typeof item !== "string")) {
      return { ok: false, error: "Invalid grocery stores." };
    }
  }
  if (raw.habitBaselines !== undefined && raw.habitBaselines !== null) {
    if (typeof raw.habitBaselines !== "object" || Array.isArray(raw.habitBaselines)) {
      return { ok: false, error: "Invalid habit baselines." };
    }
    const habits = raw.habitBaselines as Record<string, unknown>;
    if (habits.meditationAlarm !== undefined && !isValidMeditationAlarm(habits.meditationAlarm)) {
      return { ok: false, error: "Invalid meditation reminder time." };
    }
    if (habits.timezone !== undefined && !isValidTimezone(habits.timezone)) {
      return { ok: false, error: "Invalid timezone." };
    }
    if (habits.careerModule !== undefined && typeof habits.careerModule !== "boolean") {
      return { ok: false, error: "Invalid career module flag." };
    }
    if (habits.dailyHabits !== undefined) {
      if (!Array.isArray(habits.dailyHabits) || habits.dailyHabits.length > HABIT_BASELINE_KEYS.length || habits.dailyHabits.some((item) => typeof item !== "string")) {
        return { ok: false, error: "Invalid daily habits." };
      }
    }
  }
  if (raw.meditationAlarm !== undefined && !isValidMeditationAlarm(raw.meditationAlarm)) {
    return { ok: false, error: "Invalid meditation reminder time." };
  }
  if (raw.timezone !== undefined && !isValidTimezone(raw.timezone)) {
    return { ok: false, error: "Invalid timezone." };
  }
  if (raw.careerModule !== undefined && typeof raw.careerModule !== "boolean") {
    return { ok: false, error: "Invalid career module flag." };
  }

  return { ok: true, profile: normalizeOnboardingProfile(raw as OnboardingProfileInput) };
}

export function personaToOnboardingProfile(persona: Persona): OnboardingProfile {
  const dailyHabits: HabitBaselineKey[] = ["meditation", "hydration", "sleep", "movement"];
  if (persona.fastingWindow !== "Standard") dailyHabits.push("fasting");
  return normalizeOnboardingProfile({
    workoutDays: persona.workoutDays,
    targetZones: persona.targetBodyParts,
    hardware: [persona.wearable],
    fastingWindow: persona.fastingWindow,
    groceryBudget: normalizeGroceryBudget(persona.groceryBudget),
    groceryStores: persona.groceryStores,
    habitBaselines: {
      meditationAlarm: persona.meditationAlarm,
      careerModule: persona.careerModule,
      timezone: persona.timezone,
      dailyHabits,
    },
  });
}

export function workoutIndicesFor(days: number): number[] {
  const count = WORKOUT_DAY_OPTIONS.includes(days as (typeof WORKOUT_DAY_OPTIONS)[number]) ? days : 3;
  return Array.from({ length: count }, (_, index) => Math.round(index * 4 / Math.max(1, count - 1)));
}

export function onboardingProfileStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${ONBOARDING_PROFILE_KEY}:${trimmed}` : ONBOARDING_PROFILE_KEY;
}

type ProfileStorage = Pick<Storage, "getItem" | "setItem">;
export function loadOnboardingProfile(storage: ProfileStorage, scope?: string | null): OnboardingProfile {
  try {
    const value = storage.getItem(onboardingProfileStorageKey(scope));
    return normalizeOnboardingProfile(value ? JSON.parse(value) as OnboardingProfileInput : undefined);
  } catch {
    return normalizeOnboardingProfile(undefined);
  }
}

export function saveOnboardingProfile(profile: OnboardingProfileInput, storage: ProfileStorage, scope?: string | null): OnboardingProfile {
  const normalized = normalizeOnboardingProfile(profile);
  try {
    storage.setItem(onboardingProfileStorageKey(scope), JSON.stringify(normalized));
  } catch {
    /* ignore storage quota or privacy-mode restrictions */
  }
  return normalized;
}
