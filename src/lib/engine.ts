import { FASTING_WINDOWS, normalizeTargetZone } from "./onboarding-profile";

export type WorkoutSplitInput = { frequency: number; targetMuscles: string[]; experience: "Beginner" | "Intermediate" | "Advanced" };
export type WorkoutDay = { day: number; title: string; focusAreas: string[]; experience: WorkoutSplitInput["experience"] };

/** Make a frequency-sized plan while ensuring every requested focus appears at least once. */
export function generateWorkoutSplit(input: WorkoutSplitInput): { days: WorkoutDay[] } {
  const frequency = [2, 3, 4, 5].includes(input.frequency) ? input.frequency : 3;
  const targets = [...new Set(input.targetMuscles.map((muscle) => muscle.trim()).filter(Boolean))];
  const focusAreas = targets.length ? targets : ["Full-Body / Mobility"];
  const normalized = focusAreas.map(normalizeTargetZone);
  const days = Array.from({ length: frequency }, (_, index) => ({
    day: index + 1,
    title: `Workout ${index + 1}`,
    focusAreas: focusAreas.filter((_, targetIndex) => targetIndex % frequency === index),
    experience: input.experience,
  }));
  // With fewer workout days than targets, balance the remaining focus areas across days.
  focusAreas.forEach((area, index) => {
    const day = days[index % frequency];
    if (!day.focusAreas.includes(area)) day.focusAreas.push(area);
  });
  // Keep whole-body mobility visible as the canonical fallback for normalized equivalent labels.
  if (normalized.includes("Full-body mobility") && !focusAreas.includes("Full-Body / Mobility")) {
    days[0].focusAreas.push("Full-Body / Mobility");
  }
  return { days };
}

export type MealPlanInput = { fastingWindow: string; stores: string[] };
export function generateMealPlan(input: MealPlanInput): { schedule: Array<{ time: string; meal: string }>; groceryList: Array<{ ingredient: string; stores: string[] }> } {
  const window = FASTING_WINDOWS.includes(input.fastingWindow as (typeof FASTING_WINDOWS)[number]) ? input.fastingWindow : "Standard";
  const schedule = window === "OMAD"
    ? [{ time: "18:00", meal: "Balanced meal" }]
    : [{ time: "09:00", meal: "First meal" }, { time: "13:00", meal: "Balanced meal" }, { time: "18:00", meal: "Evening meal" }];
  const stores = [...new Set(input.stores.map((store) => store.trim()).filter(Boolean))];
  const ingredients = ["Oats", "Leafy greens", "Beans", "Seasonal fruit"];
  return { schedule, groceryList: ingredients.map((ingredient) => ({ ingredient, stores })) };
}
