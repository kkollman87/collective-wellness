import { expect, test } from "@playwright/test";

test("Dynamic LLM Recipe Advisor generates macro-matched, exclusion-safe, store-mapped recipes and pushes ingredients to the Smart Grocery List", async ({
  page,
}) => {
  const capturedGroceryPatches: Array<{ extraItems?: string[] }> = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "advisor-user-1", email: "priya@example.test", displayName: "Priya Nair" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { settings: { timeFormat: "12h" } } }),
  );
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: null } }));
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], snapshots: [], reminders: null } }),
  );
  await page.route("**/api/meals", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          planVersion: 1,
          config: {
            fastingWindow: "2:00 PM - 10:00 PM (2 to 10)",
            eatingStartTime: "14:00",
            eatingEndTime: "22:00",
            macroTargets: { calories: 2300, proteinG: 165, carbsG: 230, fatG: 72 },
            dietaryExclusions: [],
            groceryStores: ["Costco", "Sprouts"],
            fastingTimer: {
              status: "eating",
              startedAtIso: null,
              targetEndAtIso: null,
              targetDurationHours: 16,
              pausedRemainingMs: null,
              updatedAtIso: new Date().toISOString(),
            },
          },
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as { config: Record<string, unknown> };
    await route.fulfill({ json: { config: body.config, planVersion: 2 } });
  });
  await page.route("**/api/nutrition/log**", (route) =>
    route.fulfill({ json: { log: { waterGlasses: 0, waterGoalGlasses: 8, meals: [] } } }),
  );
  await page.route("**/api/grocery**", async (route) => {
    if (route.request().method() === "PATCH") {
      capturedGroceryPatches.push(route.request().postDataJSON() as { extraItems?: string[] });
      await route.fulfill({ json: { ok: true } });
      return;
    }
    await route.fulfill({ json: { checkedIds: [], extraItems: [], daysCount: 3 } });
  });

  await page.goto("/nutrition");

  const panel = page.getByTestId("recipe-advisor-panel");
  await expect(panel).toBeVisible();
  await expect(page.getByTestId("recipe-advisor-macro-pill")).toContainText("2300 kcal");
  await expect(page.getByTestId("recipe-advisor-constraints")).toContainText("Costco, Sprouts");

  // Select Vegan & Gluten-free exclusions -> Recipe Advisor reflects live constraints
  await page.getByRole("checkbox", { name: "Vegan" }).check();
  await page.getByRole("checkbox", { name: "Gluten-free" }).check();
  await expect(page.getByTestId("recipe-advisor-constraints")).toContainText("Vegan");
  await expect(page.getByTestId("recipe-advisor-constraints")).toContainText("Gluten-free");

  // Generate recipes via live POST /api/meals/advisor
  await page.getByTestId("recipe-advisor-craving-input").fill("warm lentil and quinoa bowl");
  await page.getByTestId("recipe-advisor-focus-select").selectOption("full-window");
  await page.getByTestId("recipe-advisor-prep-select").selectOption("30");

  const advisorResponsePromise = page.waitForResponse(
    (res) => res.url().includes("/api/meals/advisor") && res.request().method() === "POST" && res.status() === 200,
  );
  await page.getByTestId("recipe-advisor-generate-btn").click();
  await advisorResponsePromise;

  const cards = page.getByTestId("advisor-recipe-card");
  await expect(cards).toHaveCount(3);

  const resultsText = (await page.getByTestId("recipe-advisor-results").textContent()) ?? "";
  expect(resultsText).toContain("Shop at Costco");
  expect(resultsText).toContain("Shop at Sprouts");
  expect(resultsText.toLowerCase()).not.toMatch(/\b(chicken|salmon|turkey|yogurt)\b/);

  // Push first recipe's ingredients to the Smart Grocery List
  const firstAddBtn = cards.first().getByRole("button", { name: /Send ingredients to grocery list/ });
  await firstAddBtn.click();
  await expect(cards.first().getByRole("button", { name: /Queued for grocery list/ })).toBeVisible();
  await expect.poll(() => capturedGroceryPatches.length).toBeGreaterThanOrEqual(1);
  expect((capturedGroceryPatches[0].extraItems ?? []).length).toBeGreaterThan(0);

  // Zero horizontal overflow on 375px mobile viewport
  await page.setViewportSize({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
