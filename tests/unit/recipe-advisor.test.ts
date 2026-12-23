import { describe, expect, it, vi } from "vitest";
import {
  assertRecipeRespectsExclusions,
  computeAdvisorSlotTimings,
  generateAdvisorRecipes,
  normalizeAdvisorInput,
  type AdvisorResponsePayload,
} from "../../src/lib/recipe-advisor";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
  }),
}));

vi.mock("../../src/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/db")>();
  return {
    ...actual,
    sql: async () => [],
  };
});

import { GET as getAdvisor, POST as postAdvisor } from "../../src/app/api/meals/advisor/route";

describe("Dynamic LLM Nutrition & Recipe Advisor Engine", () => {
  it("enforces strict dietary exclusions with zero allergen leakage across vegan, gluten-free, nut-free, and soy-free", async () => {
    const exclusions = ["vegan", "gluten-free", "nut-free", "soy-free"] as const;
    const res = await generateAdvisorRecipes({
      macroTargets: { calories: 2100, proteinG: 130, carbsG: 240, fatG: 65 },
      fastingWindow: "2:00 PM - 10:00 PM (2 to 10)",
      eatingStartTime: "14:00",
      eatingEndTime: "22:00",
      dietaryExclusions: [...exclusions],
      groceryStores: ["Costco", "Trader Joe's"],
      mealFocus: "full-window",
      maxPrepMinutes: 30,
    });

    expect(res.recipes).toHaveLength(3);
    for (const recipe of res.recipes) {
      expect(assertRecipeRespectsExclusions(recipe, exclusions)).toBe(true);
      const text = `${recipe.title} ${recipe.ingredients.map((i) => i.name).join(" ")}`.toLowerCase();
      expect(text).not.toMatch(/\b(chicken|salmon|turkey|egg|yogurt|tofu|almond|wheat)\b/);
    }
  });

  it("scales portions to calorie/macro targets, schedules inside the fasting eating window, and assigns preferred grocery stores", async () => {
    const timings = computeAdvisorSlotTimings("14:00", "22:00");
    expect(timings["Break-fast"]).toBe("14:00");
    expect(timings["Main meal"]).toBe("18:00");
    expect(timings["Evening close"]).toBe("21:15");

    const highCal = await generateAdvisorRecipes({
      macroTargets: { calories: 2800, proteinG: 200, carbsG: 300, fatG: 85 },
      fastingWindow: "2:00 PM - 10:00 PM (2 to 10)",
      eatingStartTime: "14:00",
      eatingEndTime: "22:00",
      dietaryExclusions: [],
      groceryStores: ["Whole Foods", "Green Valley Market"],
      cravingPrompt: "high-protein salmon and chicken bowl",
      mealFocus: "full-window",
    });

    expect(highCal.totals.calories).toBeGreaterThan(2200);
    expect(highCal.recipes.map((r) => r.preferredStore)).toContain("Whole Foods");
    expect(highCal.recipes.map((r) => r.preferredStore)).toContain("Green Valley Market");
    expect(highCal.recipes[0].recommendedTime).toBe("14:00");

    const singleMeal = await generateAdvisorRecipes({
      macroTargets: { calories: 1800, proteinG: 130, carbsG: 180, fatG: 60 },
      fastingWindow: "4:00 PM - 8:00 PM (4 to 8)",
      eatingStartTime: "16:00",
      eatingEndTime: "20:00",
      dietaryExclusions: ["dairy-free"],
      groceryStores: ["Sprouts"],
      mealFocus: "main-meal",
    });
    expect(singleMeal.recipes).toHaveLength(1);
    expect(singleMeal.recipes[0].preferredStore).toBe("Sprouts");
    expect(singleMeal.recipes[0].recommendedTime).toBe("18:00");
  });

  it("validates request input cleanly and serves GET/POST /api/meals/advisor with no-store headers", async () => {
    expect(normalizeAdvisorInput(null).ok).toBe(false);

    const badPost = await postAdvisor(
      new Request("http://localhost/api/meals/advisor", { method: "POST", body: "null" }),
    );
    expect(badPost.status).toBe(400);
    expect(badPost.headers.get("Cache-Control")).toBe("no-store");

    const getRes = await getAdvisor();
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("Cache-Control")).toBe("no-store");
    const getBody = (await getRes.json()) as AdvisorResponsePayload & { promptUsed: string };
    expect(getBody.recipes.length).toBeGreaterThanOrEqual(1);
    expect(getBody.promptUsed).toContain("Daily Targets:");

    const postRes = await postAdvisor(
      new Request("http://localhost/api/meals/advisor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          macroTargets: { calories: 2200, proteinG: 165, carbsG: 215, fatG: 70 },
          fastingWindow: "2:00 PM - 10:00 PM (2 to 10)",
          eatingStartTime: "14:00",
          eatingEndTime: "22:00",
          dietaryExclusions: ["dairy-free", "nut-free"],
          groceryStores: ["Costco", "Sprouts"],
          cravingPrompt: "quick 15-min bowl",
          mealFocus: "full-window",
          maxPrepMinutes: 25,
        }),
      }),
    );
    expect(postRes.status).toBe(200);
    const postBody = (await postRes.json()) as AdvisorResponsePayload & { promptUsed: string };
    expect(postBody.recipes).toHaveLength(3);
    expect(postBody.appliedConstraints.groceryStores).toEqual(["Costco", "Sprouts"]);
    expect(postBody.promptUsed).toContain("dairy-free, nut-free");
    expect(postBody.promptUsed).toContain("Costco, Sprouts");
  });
});
