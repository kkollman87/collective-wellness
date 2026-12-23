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

test("batch-adds comma-separated ingredients, groups compound pantry items accurately, filters by aisle, and checks entire aisles cleanly on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });

  let savedGrocery = { checkedIds: [] as string[], extraItems: [] as string[], daysCount: 3 };
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-grocery-2", email: "nina@example.test", displayName: "Nina Patel" } } }),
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
  await page.route("**/api/grocery", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: savedGrocery });
      return;
    }
    savedGrocery = route.request().postDataJSON() as typeof savedGrocery;
    await route.fulfill({ json: savedGrocery });
  });

  await page.goto("/nutrition");
  await expect(page.getByTestId("grocery-aisle-filters")).toBeVisible();

  // Batch-add comma-separated items including compound pantry ("almond butter"), container unit ("2 cloves garlic"), and "of" phrasing.
  await page
    .getByLabel("Add ingredient")
    .fill("2 tbsp of extra virgin olive oil, 2 cloves garlic, 1 jar almond butter");
  await page.getByRole("button", { name: /Add & merge/ }).click();

  await expect(page.getByTestId("grocery-extra-chip")).toHaveCount(3);
  await expect(page.getByTestId("grocery-qty-garlic")).toHaveText("2 cloves");
  // Almond butter must be grouped under Nuts, Seeds & Pantry (never Dairy & Alternatives).
  await expect(page.getByTestId("grocery-category-nuts-seeds-pantry")).toContainText("Almond butter");
  await expect(page.getByTestId("grocery-qty-almond-butter")).toHaveText("1 jar");
  // Multi-day duplicate badge renders for merged Olive oil.
  await expect(page.getByTestId("grocery-merged-olive-oil")).toBeVisible();

  // Filter strictly to Produce aisle and check off the entire aisle in one tap.
  await page.getByTestId("grocery-filter-produce").click();
  await expect(page.getByTestId("grocery-category-produce")).toBeVisible();
  await expect(page.getByTestId("grocery-category-nuts-seeds-pantry")).toHaveCount(0);

  await page.getByTestId("grocery-toggle-aisle-produce").click();
  await expect(page.getByTestId("grocery-toggle-aisle-produce")).toHaveText("Uncheck aisle");

  // Restore all aisles & remove one added extra chip cleanly.
  await page.getByTestId("grocery-filter-all").click();
  await expect(page.getByTestId("grocery-category-nuts-seeds-pantry")).toBeVisible();
  await page.getByRole("button", { name: "Remove added ingredient 1 jar almond butter" }).click();
  await expect(page.getByTestId("grocery-extra-chip")).toHaveCount(2);
  await expect(page.getByTestId("grocery-category-nuts-seeds-pantry")).not.toContainText("Almond butter");

  // Zero horizontal overflow at 375px mobile width.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
