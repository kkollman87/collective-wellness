import type { UserWorkoutAnalytics } from "./exercise-guides";

export type ActivityCategoryId =
  | "walking"
  | "running"
  | "cycling"
  | "strength-training"
  | "swimming"
  | "rollerblading"
  | "skiing"
  | "snowboarding"
  | "surfing"
  | "skateboarding"
  | "flow-arts"
  | "ecstatic-dancing";

export type DistanceUnit = "mi" | "km";

export type ActivityCategoryDefinition = {
  id: ActivityCategoryId;
  label: string;
  shortLabel: string;
  supportsDistance: boolean;
  defaultDurationMin: number;
  defaultDistanceMi: number | null;
  stepsPerMinute: number;
  caloriesPerMinute: number;
  tone: "green" | "teal" | "honey" | "terracotta" | "plum" | "sage";
  tagline: string;
};

export type LoggedActivity = {
  id: string;
  category: ActivityCategoryId;
  label: string;
  localDate: string; // YYYY-MM-DD
  durationMinutes: number;
  distance: number | null;
  distanceUnit: DistanceUnit;
  steps: number;
  activeCalories: number;
  wearableSource: string;
  notes?: string;
  loggedAtIso: string;
};

export type DailyWearableActivityMetrics = {
  localDate: string;
  steps: number;
  stepsGoal: number;
  stepsPercent: number;
  activeMinutes: number;
  activeMinutesGoal: number;
  activeMinutesPercent: number;
  activeCalories: number;
  activeCaloriesGoal: number;
  activeCaloriesPercent: number;
  activityCount: number;
  connectedWearables: string[];
  primaryWearable: string;
};

export const ACTIVITY_LOGS_STORAGE_KEY = "collective-wellness:activity-logs";
export const ACTIVITY_LOGS_UPDATED_EVENT = "collective-wellness:activity-logs-updated";

export const DEFAULT_STEPS_GOAL = 8000;
export const DEFAULT_ACTIVE_MINUTES_GOAL = 45;
export const DEFAULT_ACTIVE_CALORIES_GOAL = 500;

export const ACTIVITY_CATEGORIES: readonly ActivityCategoryDefinition[] = [
  {
    id: "walking",
    label: "Walking",
    shortLabel: "Walk",
    supportsDistance: true,
    defaultDurationMin: 30,
    defaultDistanceMi: 1.8,
    stepsPerMinute: 105,
    caloriesPerMinute: 4.5,
    tone: "green",
    tagline: "Daily steps & Zone 1–2 recovery",
  },
  {
    id: "running",
    label: "Running",
    shortLabel: "Run",
    supportsDistance: true,
    defaultDurationMin: 30,
    defaultDistanceMi: 3.0,
    stepsPerMinute: 162,
    caloriesPerMinute: 11.2,
    tone: "terracotta",
    tagline: "Road, trail, or tempo miles",
  },
  {
    id: "cycling",
    label: "Cycling",
    shortLabel: "Cycle",
    supportsDistance: true,
    defaultDurationMin: 40,
    defaultDistanceMi: 8.5,
    stepsPerMinute: 0,
    caloriesPerMinute: 8.8,
    tone: "teal",
    tagline: "Outdoor rides & indoor spin",
  },
  {
    id: "strength-training",
    label: "Strength Training",
    shortLabel: "Strength",
    supportsDistance: false,
    defaultDurationMin: 45,
    defaultDistanceMi: null,
    stepsPerMinute: 25,
    caloriesPerMinute: 6.8,
    tone: "green",
    tagline: "Free weights, kettlebells & resistance",
  },
  {
    id: "swimming",
    label: "Swimming",
    shortLabel: "Swim",
    supportsDistance: true,
    defaultDurationMin: 30,
    defaultDistanceMi: 0.6,
    stepsPerMinute: 0,
    caloriesPerMinute: 9.5,
    tone: "teal",
    tagline: "Pool laps & open-water conditioning",
  },
  {
    id: "rollerblading",
    label: "Rollerblading",
    shortLabel: "Blade",
    supportsDistance: true,
    defaultDurationMin: 35,
    defaultDistanceMi: 4.5,
    stepsPerMinute: 85,
    caloriesPerMinute: 8.2,
    tone: "honey",
    tagline: "Inline skating & balance cardio",
  },
  {
    id: "skiing",
    label: "Skiing",
    shortLabel: "Ski",
    supportsDistance: true,
    defaultDurationMin: 60,
    defaultDistanceMi: 6.0,
    stepsPerMinute: 70,
    caloriesPerMinute: 8.5,
    tone: "teal",
    tagline: "Alpine runs & cross-country tracks",
  },
  {
    id: "snowboarding",
    label: "Snowboarding",
    shortLabel: "Board",
    supportsDistance: true,
    defaultDurationMin: 60,
    defaultDistanceMi: 5.0,
    stepsPerMinute: 65,
    caloriesPerMinute: 7.9,
    tone: "plum",
    tagline: "Mountain carving & lower-body control",
  },
  {
    id: "surfing",
    label: "Surfing",
    shortLabel: "Surf",
    supportsDistance: true,
    defaultDurationMin: 50,
    defaultDistanceMi: 1.2,
    stepsPerMinute: 20,
    caloriesPerMinute: 6.4,
    tone: "teal",
    tagline: "Paddling, pop-ups & ocean balance",
  },
  {
    id: "skateboarding",
    label: "Skateboarding",
    shortLabel: "Skate",
    supportsDistance: true,
    defaultDurationMin: 35,
    defaultDistanceMi: 2.5,
    stepsPerMinute: 90,
    caloriesPerMinute: 6.2,
    tone: "honey",
    tagline: "Cruising, park flow & agility",
  },
  {
    id: "flow-arts",
    label: "Flow Arts",
    shortLabel: "Flow Arts",
    supportsDistance: false,
    defaultDurationMin: 30,
    defaultDistanceMi: null,
    stepsPerMinute: 72,
    caloriesPerMinute: 5.4,
    tone: "plum",
    tagline: "Poi, hoop, staff & mindful prop flow",
  },
  {
    id: "ecstatic-dancing",
    label: "Ecstatic Dancing",
    shortLabel: "Dance",
    supportsDistance: false,
    defaultDurationMin: 45,
    defaultDistanceMi: null,
    stepsPerMinute: 122,
    caloriesPerMinute: 7.4,
    tone: "terracotta",
    tagline: "Freeform rhythmic movement & joy",
  },
] as const;

const CATEGORY_MAP = new Map<string, ActivityCategoryDefinition>(
  ACTIVITY_CATEGORIES.map((item) => [item.id, item]),
);

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function getActivityCategory(id: unknown): ActivityCategoryDefinition | null {
  if (typeof id !== "string") return null;
  return CATEGORY_MAP.get(id.trim().toLowerCase()) ?? null;
}

export function isValidActivityCategory(id: unknown): id is ActivityCategoryId {
  return getActivityCategory(id) !== null;
}

export function estimateActivityMetrics(input: {
  category: ActivityCategoryId;
  durationMinutes: number;
  distance?: number | null;
  distanceUnit?: DistanceUnit;
}): { steps: number; activeCalories: number } {
  const def = getActivityCategory(input.category) ?? ACTIVITY_CATEGORIES[0];
  const safeDuration = Math.min(600, Math.max(1, Math.round(Number(input.durationMinutes) || def.defaultDurationMin)));
  const rawDist = typeof input.distance === "number" && Number.isFinite(input.distance) && input.distance > 0
    ? input.distance
    : null;
  const distanceMiles = rawDist !== null
    ? input.distanceUnit === "km"
      ? rawDist * 0.621371
      : rawDist
    : null;

  let steps = Math.round(safeDuration * def.stepsPerMinute);
  if (distanceMiles !== null && (def.id === "walking" || def.id === "running")) {
    const strideSteps = Math.round(distanceMiles * (def.id === "running" ? 1650 : 2100));
    steps = Math.max(steps, strideSteps);
  }

  let activeCalories = Math.round(safeDuration * def.caloriesPerMinute);
  if (distanceMiles !== null && def.id === "running") {
    activeCalories = Math.max(activeCalories, Math.round(distanceMiles * 105));
  } else if (distanceMiles !== null && def.id === "cycling") {
    activeCalories = Math.max(activeCalories, Math.round(distanceMiles * 42));
  }

  return { steps, activeCalories };
}

export function validateActivityLogInput(
  raw: unknown,
): { ok: true; data: LoggedActivity } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "Invalid activity log payload." };
  }
  const obj = raw as Record<string, unknown>;
  const categoryDef = getActivityCategory(obj.category);
  if (!categoryDef) {
    return { ok: false, error: "Invalid activity category." };
  }

  const localDate = typeof obj.localDate === "string" ? obj.localDate.trim() : "";
  if (!DATE_PATTERN.test(localDate)) {
    return { ok: false, error: "localDate must be a valid YYYY-MM-DD date." };
  }
  const parsedDate = new Date(`${localDate}T00:00:00Z`);
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== localDate) {
    return { ok: false, error: "localDate must be a valid calendar date." };
  }

  const durationRaw = Number(obj.durationMinutes);
  if (!Number.isFinite(durationRaw) || durationRaw < 1 || durationRaw > 600) {
    return { ok: false, error: "durationMinutes must be between 1 and 600." };
  }
  const durationMinutes = Math.round(durationRaw);

  let distance: number | null = null;
  if (obj.distance !== undefined && obj.distance !== null && obj.distance !== "") {
    const distNum = Number(obj.distance);
    if (!Number.isFinite(distNum) || distNum < 0 || distNum > 300) {
      return { ok: false, error: "distance must be between 0 and 300." };
    }
    distance = distNum > 0 ? Math.round(distNum * 100) / 100 : null;
  }

  const distanceUnit: DistanceUnit = obj.distanceUnit === "km" ? "km" : "mi";
  const estimated = estimateActivityMetrics({
    category: categoryDef.id,
    durationMinutes,
    distance,
    distanceUnit,
  });

  const stepsRaw = obj.steps !== undefined && obj.steps !== null ? Number(obj.steps) : estimated.steps;
  const caloriesRaw =
    obj.activeCalories !== undefined && obj.activeCalories !== null
      ? Number(obj.activeCalories)
      : estimated.activeCalories;
  const steps = Number.isFinite(stepsRaw) && stepsRaw >= 0 && stepsRaw <= 150_000
    ? Math.round(stepsRaw)
    : estimated.steps;
  const activeCalories = Number.isFinite(caloriesRaw) && caloriesRaw >= 0 && caloriesRaw <= 10_000
    ? Math.round(caloriesRaw)
    : estimated.activeCalories;

  const wearableSource =
    typeof obj.wearableSource === "string" && obj.wearableSource.trim()
      ? obj.wearableSource.trim().slice(0, 60)
      : "Device Sync";
  const notes = typeof obj.notes === "string" && obj.notes.trim() ? obj.notes.trim().slice(0, 200) : undefined;
  const id =
    typeof obj.id === "string" && /^[a-zA-Z0-9:_-]{4,80}$/.test(obj.id.trim())
      ? obj.id.trim()
      : `act-${categoryDef.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const loggedAtIso =
    typeof obj.loggedAtIso === "string" && !Number.isNaN(Date.parse(obj.loggedAtIso))
      ? new Date(obj.loggedAtIso).toISOString()
      : new Date().toISOString();

  return {
    ok: true,
    data: {
      id,
      category: categoryDef.id,
      label: categoryDef.label,
      localDate,
      durationMinutes,
      distance,
      distanceUnit,
      steps,
      activeCalories,
      wearableSource,
      ...(notes ? { notes } : {}),
      loggedAtIso,
    },
  };
}

export function normalizeLoggedActivity(raw: unknown): LoggedActivity | null {
  const result = validateActivityLogInput(raw);
  return result.ok ? result.data : null;
}

export function deduplicateActivities(items: readonly LoggedActivity[]): LoggedActivity[] {
  const byId = new Map<string, LoggedActivity>();
  for (const item of items) {
    const normalized = normalizeLoggedActivity(item);
    if (!normalized) continue;
    byId.set(normalized.id, normalized);
  }
  return [...byId.values()].sort((a, b) => Date.parse(b.loggedAtIso) - Date.parse(a.loggedAtIso));
}

export function computeDailyWearableActivityMetrics(input: {
  activities: readonly LoggedActivity[];
  workoutAnalytics?: UserWorkoutAnalytics | null;
  todayDateKey: string;
  connectedWearables?: readonly string[];
  stepsGoal?: number;
  activeMinutesGoal?: number;
  activeCaloriesGoal?: number;
}): DailyWearableActivityMetrics {
  const todayActivities = deduplicateActivities(input.activities).filter(
    (item) => item.localDate === input.todayDateKey,
  );
  const todayWorkoutSessions = (input.workoutAnalytics?.sessions ?? []).filter(
    (session) => session.localDate === input.todayDateKey,
  );

  let steps = 0;
  let activeMinutes = 0;
  let activeCalories = 0;

  for (const activity of todayActivities) {
    steps += Math.max(0, activity.steps);
    activeMinutes += Math.max(0, activity.durationMinutes);
    activeCalories += Math.max(0, activity.activeCalories);
  }

  for (const session of todayWorkoutSessions) {
    const sets = Number.isFinite(session.completedSets) ? Math.max(0, session.completedSets) : 0;
    const cardioMin = Number.isFinite(session.completedCardioMinutes) ? Math.max(0, session.completedCardioMinutes) : 0;
    const estimatedSessionMin = Math.max(
      10,
      Math.round(cardioMin + sets * 2.5),
    );
    activeMinutes += estimatedSessionMin;
    steps += Math.round(sets * 35 + cardioMin * 90);
    activeCalories += Math.round(estimatedSessionMin * 6.5);
  }

  const stepsGoal = Math.max(1000, Math.round(input.stepsGoal ?? DEFAULT_STEPS_GOAL));
  const activeMinutesGoal = Math.max(10, Math.round(input.activeMinutesGoal ?? DEFAULT_ACTIVE_MINUTES_GOAL));
  const activeCaloriesGoal = Math.max(100, Math.round(input.activeCaloriesGoal ?? DEFAULT_ACTIVE_CALORIES_GOAL));

  const connectedWearables = (input.connectedWearables ?? []).filter((w) => typeof w === "string" && w.trim().length > 0);
  const primaryWearable = connectedWearables[0] ?? "Wearable Ready";

  return {
    localDate: input.todayDateKey,
    steps,
    stepsGoal,
    stepsPercent: Math.min(100, Math.round((steps / stepsGoal) * 100)),
    activeMinutes,
    activeMinutesGoal,
    activeMinutesPercent: Math.min(100, Math.round((activeMinutes / activeMinutesGoal) * 100)),
    activeCalories,
    activeCaloriesGoal,
    activeCaloriesPercent: Math.min(100, Math.round((activeCalories / activeCaloriesGoal) * 100)),
    activityCount: todayActivities.length + todayWorkoutSessions.length,
    connectedWearables,
    primaryWearable,
  };
}

export function activityLogsStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${ACTIVITY_LOGS_STORAGE_KEY}:${trimmed}` : ACTIVITY_LOGS_STORAGE_KEY;
}

type ActivityStorage = Pick<Storage, "getItem" | "setItem">;

export function loadLocalActivityLogs(storage: ActivityStorage, scope?: string | null): LoggedActivity[] {
  try {
    const raw = storage.getItem(activityLogsStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? deduplicateActivities(parsed as LoggedActivity[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalActivityLogs(
  logs: readonly LoggedActivity[],
  storage: ActivityStorage,
  scope?: string | null,
): LoggedActivity[] {
  const deduped = deduplicateActivities(logs).slice(0, 120);
  try {
    storage.setItem(activityLogsStorageKey(scope), JSON.stringify(deduped));
  } catch {
    /* ignore storage quota failures */
  }
  return deduped;
}

export function dispatchActivityLogsUpdated(logs: readonly LoggedActivity[]): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent<LoggedActivity[]>(ACTIVITY_LOGS_UPDATED_EVENT, { detail: [...logs] }));
  } catch {
    /* ignore non-browser event errors */
  }
}
