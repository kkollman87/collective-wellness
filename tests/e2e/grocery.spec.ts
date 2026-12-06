import { expect, test } from "@playwright/test";

test("multi-day grocery list deduplicates, normalizes added units, groups by aisle, and preserves checkmarks across reload", async ({ page }) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-grocery-1", email: "evan@example.test", displayName: "Evan Wright" } } }),
  );
  await page.route("**/api/meals", (route) =>
    route.fulfill({
      json: {
        planVersion: 1,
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
    }),
  );

  const initialMeals = page.waitForResponse((res) => res.url().includes("/api/meals") && res.request().method() === "GET");
  await page.goto("/nutrition");
  await initialMeals;

  // Default 3-day plan compiles deduplicated aisle-grouped categories.
  await expect(page.getByTestId("grocery-summary-stats")).toContainText("duplicates merged");
  await expect(page.getByTestId("grocery-category-produce")).toBeVisible();
  await expect(page.getByTestId("grocery-category-nuts-seeds-pantry")).toBeVisible();

  // Switch to 7-day plan and verify Olive oil quantity increases and stays deduplicated into one row.
  const oliveQty = page.getByTestId("grocery-qty-olive-oil");
  const qty3Day = await oliveQty.textContent();
  await page.getByRole("group", { name: "Grocery plan length" }).getByRole("button", { name: "7 days" }).click();
  const qty7Day = await oliveQty.textContent();
  expect(qty7Day).not.toEqual(qty3Day);
  await expect(oliveQty).toHaveCount(1);

  // Add "3 tsp extra virgin olive oil" (= 1 tbsp) and confirm it merges into the single Olive oil row.
  await page.getByLabel("Add ingredient").fill("3 tsp extra virgin olive oil");
  await page.getByRole("button", { name: /Add & merge/ }).click();
  await expect(oliveQty).toHaveCount(1);
  const qtyAfterAdd = await oliveQty.textContent();
  expect(qtyAfterAdd).not.toEqual(qty7Day);

  // Check off Olive oil, reload the page, and confirm the checkbox remains checked.
  const oliveCheckbox = page.getByRole("checkbox", { name: /Olive oil/ });
  await oliveCheckbox.check();
  await expect(oliveCheckbox).toBeChecked();

  const reloadMeals = page.waitForResponse((res) => res.url().includes("/api/meals") && res.request().method() === "GET");
  await page.reload();
  await reloadMeals;
  await expect(page.getByRole("checkbox", { name: /Olive oil/ })).toBeChecked();
});
