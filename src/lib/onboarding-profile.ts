export const ONBOARDING_PROFILE_KEY = "collective-wellness:onboarding-profile";
export const FASTING_WINDOWS = ["Standard", "12:12", "14:10", "16:8", "18:6", "20:4", "OMAD", "Custom"] as const;

export const TARGET_ZONES = [
  "Upper arms", "Lower arms", "Chest", "Back", "Shoulders", "Core",
  "Waist", "Underarms", "Glutes", "Thighs", "Calves", "Full-body mobility",
] as const;

// Strava is kept as a sync platform alongside the eleven wearable/health-device selections.
export const HARDWARE_OPTIONS = [
  "Garmin Connect", "Apple Health", "Renpho", "Fitbit", "Oura Ring", "WHOOP",
  "Google Fit", "Health Connect", "Samsung Health", "Polar", "Withings", "Strava",
] as const;

export type OnboardingProfile = { workoutDays: number; targetZones: string[]; hardware: string[]; fastingWindow: string };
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
  garmin: "Garmin Connect", "garmin connect": "Garmin Connect", aura: "Oura Ring", "oura ring": "Oura Ring",
  whoop: "WHOOP", "apple health": "Apple Health", renpho: "Renpho", fitbit: "Fitbit",
  "google fit": "Google Fit", "health connect": "Health Connect", "samsung health": "Samsung Health",
  polar: "Polar", withings: "Withings", strava: "Strava",
};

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

export function normalizeOnboardingProfile(value: Partial<OnboardingProfile> | null | undefined): OnboardingProfile {
  const workoutDays = [2, 3, 4, 5].includes(Number(value?.workoutDays)) ? Number(value?.workoutDays) : 3;
  const targetZones = [...new Set((Array.isArray(value?.targetZones) ? value.targetZones : [])
    .map((zone) => normalizeTargetZone(String(zone))).filter((zone): zone is string => Boolean(zone)))];
  const hardware = [...new Set((Array.isArray(value?.hardware) ? value.hardware : [])
    .map((device) => normalizeHardware(String(device))).filter((device): device is string => Boolean(device)))];
  const fastingWindow = FASTING_WINDOWS.includes(value?.fastingWindow as (typeof FASTING_WINDOWS)[number]) ? value!.fastingWindow! : "Standard";
  return { workoutDays, targetZones, hardware, fastingWindow };
}

export function personaToOnboardingProfile(persona: Persona): OnboardingProfile {
  return normalizeOnboardingProfile({
    workoutDays: persona.workoutDays,
    targetZones: persona.targetBodyParts,
    hardware: [persona.wearable],
    fastingWindow: persona.fastingWindow,
  });
}

export function workoutIndicesFor(days: number): number[] {
  const count = [2, 3, 4, 5].includes(days) ? days : 3;
  return Array.from({ length: count }, (_, index) => Math.round(index * 4 / Math.max(1, count - 1)));
}

type ProfileStorage = Pick<Storage, "getItem" | "setItem">;
export function loadOnboardingProfile(storage: ProfileStorage): OnboardingProfile {
  try {
    const value = storage.getItem(ONBOARDING_PROFILE_KEY);
    return normalizeOnboardingProfile(value ? JSON.parse(value) as Partial<OnboardingProfile> : undefined);
  } catch {
    return normalizeOnboardingProfile(undefined);
  }
}

export function saveOnboardingProfile(profile: OnboardingProfile, storage: ProfileStorage): OnboardingProfile {
  const normalized = normalizeOnboardingProfile(profile);
  storage.setItem(ONBOARDING_PROFILE_KEY, JSON.stringify(normalized));
  return normalized;
}
