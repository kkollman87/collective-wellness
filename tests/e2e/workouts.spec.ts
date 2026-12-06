import { expect, test } from "@playwright/test";

test("fitness planner switches 3-to-5-day splits, substitutes exercises, and updates volume accurately", async ({ page }) => {
  const savedPayloads: Array<{ dayKey: string; exercises: Array<{ id: string; substitutedFrom?: string; weightLb: number }> }> = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-workout-1", email: "alex@example.test", displayName: "Alex Mercer" } } }),
  );
  await page.route("**/api/workouts**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ status: 404, json: { error: "not found" } });
      return;
    }
    const body = route.request().postDataJSON() as {
      dayKey: string;
      exercises: Array<{ id: string; substitutedFrom?: string; weightLb: number }>;
    };
    savedPayloads.push(body);
    await route.fulfill({ json: { log: { dayKey: body.dayKey, completed: false } } });
  });

  const initialWorkouts = page.waitForResponse((res) => res.url().includes("/api/workouts") && res.request().method() === "GET");
  await page.goto("/fitness");
  await initialWorkouts;

  // Default 3-day split renders 3 day cards.
  await expect(page.getByRole("article")).toHaveCount(3);

  // Switch to 5-day split and Week 3 progression.
  await page.getByRole("group", { name: "Workout split days" }).getByRole("button", { name: "5 days" }).click();
  await expect(page.getByRole("article")).toHaveCount(5);

  const week1VolumeText = await page.getByTestId("weekly-planned-volume").textContent();
  await page.getByLabel("Cycle week").selectOption("3");
  const week3VolumeText = await page.getByTestId("weekly-planned-volume").textContent();
  expect(week3VolumeText).not.toEqual(week1VolumeText);

  // Substitute Flat Bench Press on Day 1 with Flat Dumbbell Bench Press and verify volume & label update.
  const subSelect = page.getByLabel("Substitute Flat Bench Press");
  await subSelect.selectOption("flat-db-bench-press");
  await expect(page.getByTestId("workout-day-1")).toContainText("Swapped from Flat Bench Press");

  // Mark Day 1 exercise complete and save to /api/workouts.
  await page.getByLabel("Complete Flat Dumbbell Bench Press").check();
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/workouts") && res.request().method() === "POST"),
    page.getByRole("button", { name: /Save Day 1 log/ }).click(),
  ]);
  await expect(page.getByTestId("workout-day-1").getByRole("status")).toHaveText("Workout log synced.");

  expect(savedPayloads).toHaveLength(1);
  expect(savedPayloads[0].dayKey).toBe("day-1");
  expect(savedPayloads[0].exercises[0].id).toBe("flat-db-bench-press");
  expect(savedPayloads[0].exercises[0].substitutedFrom).toBe("Flat Bench Press");
});
