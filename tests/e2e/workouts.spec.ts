import { expect, test } from "@playwright/test";

test("fitness planner switches 3-to-5-day splits, substitutes exercises, and updates volume accurately", async ({ page }) => {
  const savedPayloads: Array<{ dayKey: string; exercises: Array<{ id: string; substitutedFrom?: string; weightLb: number }> }> = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-workout-1", email: "alex@example.test", displayName: "Alex Mercer" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({ status: 401, json: { error: "Sign in to load settings." } }),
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

test("Today Hub dynamically selects today's local weekday split and persists Five-Week Tracker start date", async ({ page }) => {
  // 2026-12-09T12:00:00Z is Wednesday Dec 9, 2026 across all major timezones (UTC-11 through UTC+11).
  await page.clock.install({ time: new Date("2026-12-09T12:00:00.000Z") });

  let persistedCycleStartDate = "2026-12-01";
  const patchPayloads: Array<{ cycleStartDate?: string }> = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-today-1", email: "maya@example.test", displayName: "Maya Lin" } } }),
  );
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          notificationMethod: "in-app",
          cycleStartDate: persistedCycleStartDate,
          profileVersion: 1,
          onboardingProfile: { workoutDays: 3 },
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as { cycleStartDate?: string };
    patchPayloads.push(body);
    if (body.cycleStartDate) persistedCycleStartDate = body.cycleStartDate;
    await route.fulfill({ json: { cycleStartDate: persistedCycleStartDate, profileVersion: 1 } });
  });

  const initialSettings = page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "GET");
  await page.goto("/");
  await initialSettings;

  // Wednesday (not static Monday) is automatically selected as today's split (Day 2 in a 3-day split).
  await expect(page.getByTestId("today-split-card")).toContainText("WEDNESDAY · DAY 2 · TODAY’S SPLIT");
  await expect(page.getByTestId("today-week-day-wednesday")).toHaveAttribute("data-today", "true");
  await expect(page.getByTestId("today-week-day-monday")).toHaveAttribute("data-today", "false");

  // Dec 1 -> Dec 9 = elapsed 8 days -> Week 2 · Day 9 of 35.
  await expect(page.getByTestId("cycle-progress-summary")).toContainText("Week 2 · Day 9 of 35");
  await expect(page.getByTestId("cycle-milestone-week-1")).toHaveAttribute("data-status", "completed");
  await expect(page.getByTestId("cycle-milestone-week-2")).toHaveAttribute("data-status", "current");

  // Reconfigure Week 1 · Day 1 to 2026-11-25 (elapsed 14 days -> Week 3 · Day 15 of 35).
  const datePicker = page.getByLabel("Week 1 · Day 1");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "PATCH"),
    datePicker.fill("2026-11-25"),
  ]);

  expect(patchPayloads).toEqual([{ cycleStartDate: "2026-11-25" }]);
  await expect(page.getByTestId("cycle-progress-summary")).toContainText("Week 3 · Day 15 of 35");
  await expect(page.getByTestId("cycle-milestone-week-2")).toHaveAttribute("data-status", "completed");
  await expect(page.getByTestId("cycle-milestone-week-3")).toHaveAttribute("data-status", "current");
  await expect(page.getByTestId("cycle-milestone-week-3")).toContainText("Days 15–21");

  // Reload and confirm the configured Week 1 · Day 1 start date persisted in user profile state.
  const reloadSettings = page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "GET");
  await page.reload();
  await reloadSettings;
  await expect(page.getByLabel("Week 1 · Day 1")).toHaveValue("2026-11-25");
  await expect(page.getByTestId("cycle-progress-summary")).toContainText("Week 3 · Day 15 of 35");
});

test("Workout Planner auto-selects today's split day and syncs cycle week with Five-Week Tracker", async ({ page }) => {
  // Wednesday Dec 9, 2026 across UTC-11..UTC+11.
  await page.clock.install({ time: new Date("2026-12-09T12:00:00.000Z") });

  let persistedCycleStartDate = "2026-11-25"; // elapsed = 14 -> Week 3

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-workout-today", email: "devon@example.test", displayName: "Devon Cole" } } }),
  );
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          notificationMethod: "in-app",
          cycleStartDate: persistedCycleStartDate,
          profileVersion: 1,
          onboardingProfile: { workoutDays: 3 },
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as { cycleStartDate?: string };
    if (body.cycleStartDate) persistedCycleStartDate = body.cycleStartDate;
    await route.fulfill({ json: { cycleStartDate: persistedCycleStartDate, profileVersion: 1 } });
  });
  await page.route("**/api/workouts**", (route) => route.fulfill({ status: 404, json: { error: "not found" } }));

  const workoutsReady = page.waitForResponse((res) => res.url().includes("/api/workouts") && res.request().method() === "GET");
  await page.goto("/fitness");
  await workoutsReady;

  // Automatically resolves to Week 3 (not static Week 1) and highlights Wednesday (Day 2), not static Day 1.
  await expect(page.getByLabel("Cycle week")).toHaveValue("3");
  await expect(page.getByTestId("workout-today-banner")).toContainText("WEDNESDAY");
  await expect(page.getByTestId("workout-day-2")).toHaveAttribute("data-today-split", "true");
  await expect(page.getByTestId("workout-day-1")).toHaveAttribute("data-today-split", "false");
  await expect(page.getByTestId("workout-day-2").getByTestId("workout-today-badge")).toHaveText("TODAY’S SPLIT");

  // Changing Week 1 · Day 1 to 2026-11-18 (elapsed 21 days -> Week 4) updates cycle week and persists to /api/settings.
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "PATCH"),
    page.getByLabel("Week 1 · Day 1").fill("2026-11-18"),
  ]);
  await expect(page.getByLabel("Cycle week")).toHaveValue("4");
  await expect(page.getByTestId("cycle-progress-summary")).toContainText("Week 4 · Day 22 of 35");
  await expect(page.getByTestId("cycle-milestone-week-4")).toHaveAttribute("data-status", "current");
});
