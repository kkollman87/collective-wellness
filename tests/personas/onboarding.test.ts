import { describe, expect, test } from "vitest";
import personas from "../fixtures/personas.json";
import { generateMealPlan, generateWorkoutSplit } from "@/lib/engine";
import { HARDWARE_OPTIONS, normalizeHardware, personaToOnboardingProfile, TARGET_ZONES, type Persona } from "../../src/lib/onboarding-profile";

describe("parameterized persona onboarding", () => {
  test.each(personas as Persona[])("validates complete onboarding generation for $id ($name)", (persona) => {
    const profile = personaToOnboardingProfile(persona);
    const split = generateWorkoutSplit({ frequency: persona.workoutDays, targetMuscles: persona.targetBodyParts, experience: "Intermediate" });
    expect(split.days).toHaveLength(persona.workoutDays);
    const targetedInSplit = new Set(split.days.flatMap((day) => day.focusAreas));
    persona.targetBodyParts.forEach((muscle) => {
      expect(targetedInSplit.has(muscle) || targetedInSplit.has("Full-Body / Mobility")).toBe(true);
    });
    const meals = generateMealPlan({ fastingWindow: persona.fastingWindow, stores: persona.groceryStores });
    expect(meals.schedule.length).toBeGreaterThan(0);
    expect(meals.groceryList.length).toBeGreaterThan(0);
    expect(profile.fastingWindow).toBe(persona.fastingWindow);
    expect(profile.targetZones.every((zone) => (TARGET_ZONES as readonly string[]).includes(zone))).toBe(true);
    expect(HARDWARE_OPTIONS.includes(normalizeHardware(persona.wearable) as (typeof HARDWARE_OPTIONS)[number])).toBe(true);
    if (persona.id === "persona_40") {
      expect(personas).toHaveLength(40);
      expect(new Set(personas.flatMap((item) => personaToOnboardingProfile(item as Persona).targetZones))).toHaveLength(12);
      expect(new Set(personas.map((item) => normalizeHardware(item.wearable)))).toHaveLength(11);
      expect(new Set(personas.map((item) => item.workoutDays))).toEqual(new Set([2, 3, 4, 5]));
      expect(new Set(personas.map((item) => item.fastingWindow)).size).toBeGreaterThanOrEqual(7);
      expect(new Set(personas.map((item) => item.targetBodyParts.length))).toEqual(new Set([1, 2, 3, 4]));
    }
  });
});
