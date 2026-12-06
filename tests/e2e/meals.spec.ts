import { expect, test } from "@playwright/test";

test("calorie/macro targets, dietary exclusions, and active fasting timer sync across page reloads", async ({ page }) => {
  let storedConfig: Record<string, unknown> | null = null;
  let storedVersion = 0;

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-meals-1", email: "dana@example.test", displayName: "Dana Kowalski" } } }),
  );
  await page.route("**/api/meals", async (route) => {
    if (route.request().method() === "GET") {
      if (storedConfig) {
        await route.fulfill({ json: { config: storedConfig, planVersion: storedVersion } });
      } else {
        await route.fulfill({
          json: {
            planVersion: 0,
            config: {
              fastingWindow: "16:8",
              eatingStartTime: "12:00",
              eatingEndTime: "20:00",
              macroTargets: { calories: 2000, proteinG: 140, carbsG: 210, fatG: 65 },
              dietaryExclusions: [],
              groceryStores: ["Trader Joe's"],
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
      }
      return;
    }

    const body = route.request().postDataJSON() as { config: Record<string, unknown>; expectedVersion?: number };
    storedConfig = body.config;
    storedVersion += 1;
    await route.fulfill({ json: { config: storedConfig, planVersion: storedVersion } });
  });

  const initialMeals = page.waitForResponse((res) => res.url().includes("/api/meals") && res.request().method() === "GET");
  await page.goto("/nutrition");
  await initialMeals;

  // Update protocol, macro targets, and dietary exclusions.
  await page.getByLabel("Fasting protocol").selectOption("18:6");
  await page.getByLabel("Calorie target").fill("2400");
  await page.getByLabel("Protein target").fill("175");
  await page.getByRole("checkbox", { name: "Vegan" }).check();
  await page.getByRole("checkbox", { name: "Nut-free" }).check();

  // Start the fasting timer (immediately syncs to /api/meals and localStorage).
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/meals") && res.request().method() === "PATCH"),
    page.getByRole("button", { name: /Start 18h fast/ }).click(),
  ]);
  await expect(page.getByTestId("fasting-timer-status")).toHaveText("Fasting in progress");
  await expect(page.getByRole("status")).toHaveText("Meal plan & timer synced.");

  // Verify non-vegan recipes are excluded from the schedule.
  const scheduleTextBefore = await page.getByTestId("meal-schedule-list").textContent();
  expect(scheduleTextBefore).not.toContain("Chicken");
  expect(scheduleTextBefore).not.toContain("Salmon");
  expect(scheduleTextBefore).not.toContain("Greek Yogurt");

  // Reload the page completely and verify everything syncs back cleanly.
  const reloadMeals = page.waitForResponse((res) => res.url().includes("/api/meals") && res.request().method() === "GET");
  await page.reload();
  await reloadMeals;

  await expect(page.getByTestId("fasting-timer-status")).toHaveText("Fasting in progress");
  await expect(page.getByLabel("Fasting protocol")).toHaveValue("18:6");
  await expect(page.getByLabel("Calorie target")).toHaveValue("2400");
  await expect(page.getByLabel("Protein target")).toHaveValue("175");
  await expect(page.getByRole("checkbox", { name: "Vegan" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Nut-free" })).toBeChecked();

  const scheduleTextAfter = await page.getByTestId("meal-schedule-list").textContent();
  expect(scheduleTextAfter).not.toContain("Chicken");
  expect(scheduleTextAfter).not.toContain("Salmon");
});
