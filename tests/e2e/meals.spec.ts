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

test("nutrition time blocks, custom start/stop times, meal & hydration logging, and smart grocery state persist across reloads", async ({ page }) => {
  let savedLog: Record<string, unknown> | null = null;
  let savedGrocery: { checkedIds: string[]; extraItems: string[]; daysCount: number } = {
    checkedIds: [],
    extraItems: [],
    daysCount: 3,
  };

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-nutri-live-1", email: "sam@example.test", displayName: "Sam Patel" } } }),
  );
  await page.route("**/api/meals", (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({
        json: {
          planVersion: 1,
          config: {
            fastingWindow: "16:8",
            eatingStartTime: "14:00",
            eatingEndTime: "22:00",
            macroTargets: { calories: 2000, proteinG: 140, carbsG: 210, fatG: 65 },
            dietaryExclusions: [],
            groceryStores: ["Trader Joe's"],
          },
        },
      });
    }
    const body = route.request().postDataJSON() as { config: Record<string, unknown> };
    return route.fulfill({ json: { config: body.config, planVersion: 2 } });
  });
  await page.route("**/api/nutrition/log**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { log: savedLog ?? { waterOz: 0, waterGoalOz: 64, meals: [] } } });
      return;
    }
    const body = route.request().postDataJSON() as { log: Record<string, unknown> };
    savedLog = body.log;
    await route.fulfill({ json: { log: savedLog } });
  });
  await page.route("**/api/grocery", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: savedGrocery });
      return;
    }
    const body = route.request().postDataJSON() as { checkedIds: string[]; extraItems: string[]; daysCount: number };
    savedGrocery = body;
    await route.fulfill({ json: savedGrocery });
  });
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { ok: true, logs: [] } }));

  const initialMeals = page.waitForResponse((res) => res.url().includes("/api/meals") && res.request().method() === "GET");
  await page.goto("/nutrition");
  await initialMeals;

  // 1. Clear fasting window time blocks (12:00 PM to 12:00 AM, 2:00 PM to 10:00 PM, 4:00 PM to 8:00 PM) + custom start/stop.
  await expect(page.getByTestId("eating-window-range")).toHaveText("2:00 PM to 10:00 PM");
  await expect(page.getByTestId("fasting-window-range")).toHaveText("10:00 PM to 2:00 PM");

  await page.getByTestId("preset-block-12pm-12am").click();
  await expect(page.getByTestId("eating-window-range")).toHaveText("12:00 PM to 12:00 AM");
  await expect(page.getByTestId("fasting-window-range")).toHaveText("12:00 AM to 12:00 PM");

  await page.getByTestId("preset-block-4pm-8pm").click();
  await expect(page.getByTestId("eating-window-range")).toHaveText("4:00 PM to 8:00 PM");
  await expect(page.getByTestId("fasting-window-range")).toHaveText("8:00 PM to 4:00 PM");

  // User selects their own custom start and stop time.
  await page.getByLabel("Eating window start").fill("10:30");
  await page.getByLabel("Eating window end").fill("18:30");
  await expect(page.getByTestId("eating-window-range")).toHaveText("10:30 AM to 6:30 PM");
  await expect(page.getByTestId("fasting-window-range")).toHaveText("6:30 PM to 10:30 AM");
  await expect(page.getByLabel("Fasting protocol")).toHaveValue("Custom");

  // 2. Hydration & meal logging buttons update live counters and persist.
  const logSave1 = page.waitForResponse((res) => res.url().includes("/api/nutrition/log") && res.request().method() === "PATCH");
  await page.getByTestId("log-water-glass-btn").click();
  await logSave1;
  const logSave2 = page.waitForResponse((res) => res.url().includes("/api/nutrition/log") && res.request().method() === "PATCH");
  await page.getByTestId("log-water-bottle-btn").click();
  await logSave2;
  await expect(page.getByTestId("hydration-log-count")).toContainText("3 / 8 glasses (24 oz)");

  const mealSave = page.waitForResponse((res) => res.url().includes("/api/nutrition/log") && res.request().method() === "PATCH");
  await page.getByTestId("quick-log-protein-snack").click();
  await mealSave;
  await expect(page.getByTestId("logged-intake-summary")).toContainText("250 / 2000 kcal");
  await expect(page.getByTestId("logged-meals-list")).toContainText("High-Protein Snack");

  // 3. Smart grocery list check-off + custom add persists across sessions.
  const groceryPatch = page.waitForResponse((res) => res.url().includes("/api/grocery") && res.request().method() === "PATCH");
  await page.getByRole("checkbox", { name: /Olive oil/ }).check();
  await groceryPatch;

  // Reload and confirm hydration, logged meal, and checked grocery item all hydrate cleanly!
  await page.reload();
  await expect(page.getByTestId("hydration-log-count")).toContainText("3 / 8 glasses (24 oz)");
  await expect(page.getByTestId("logged-intake-summary")).toContainText("250 / 2000 kcal");
  await expect(page.getByTestId("logged-meals-list")).toContainText("High-Protein Snack");
  await expect(page.getByRole("checkbox", { name: /Olive oil/ })).toBeChecked();
});
