import { expect, test } from "@playwright/test";

test("real-time interaction analytics panel updates workout volume, habit streaks, weekly consistency, and progress bars instantaneously", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-09T14:00:00.000Z") }); // Wednesday

  const storedHabits = new Map<string, { habitKey: string; localDate: string; completed: boolean; updatedAt: string }>();

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "analytics-user-1", email: "taylor@example.test", displayName: "Taylor Kim" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        profileVersion: 1,
        onboardingProfile: {
          workoutDays: 3,
          targetZones: ["Chest", "Back", "Thighs", "Core"],
          habitBaselines: {
            meditationAlarm: "07:00",
            careerModule: false,
            timezone: "UTC",
            dailyHabits: ["meditation", "hydration", "sleep"],
          },
        },
      },
    }),
  );
  await page.route("**/api/habits**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { timezone: "UTC", todayKey: "2026-12-09", logs: [...storedHabits.values()] } });
      return;
    }
    const body = route.request().postDataJSON() as { habitKey: string; localDate: string; completed: boolean };
    storedHabits.set(`${body.habitKey}:${body.localDate}`, {
      habitKey: body.habitKey,
      localDate: body.localDate,
      completed: body.completed,
      updatedAt: new Date().toISOString(),
    });
    await route.fulfill({ json: { timezone: "UTC", todayKey: "2026-12-09", logs: [...storedHabits.values()] } });
  });
  await page.route("**/api/workouts**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ status: 404, json: { error: "not found" } });
      return;
    }
    const body = route.request().postDataJSON() as { dayKey: string; completed: boolean };
    await route.fulfill({ json: { log: { dayKey: body.dayKey, completed: body.completed } } });
  });
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events", (route) => route.fulfill({ json: { googleConnected: false, appointments: [] } }));

  // 1. Dashboard: checking off a habit in Today Hub immediately updates the Real-Time Analytics Panel!
  const settingsReady = page.waitForResponse((res) => res.url().includes("/api/settings"));
  await page.goto("/");
  await settingsReady;

  const panel = page.getByTestId("realtime-analytics-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("metric-habit-streak-value")).toHaveText("0 days active");
  await expect(panel.getByTestId("metric-weekly-consistency-value")).toHaveText("0%");

  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/habits") && res.request().method() === "POST"),
    page.getByRole("checkbox", { name: "Check off Daily meditation" }).check(),
  ]);

  await expect(panel.getByTestId("metric-habit-streak-value")).toHaveText("1 day active");
  await expect(panel.getByTestId("progress-habit-streaks")).toHaveAttribute("aria-valuenow", "33");
  await expect(panel.getByTestId("metric-weekly-consistency-value")).not.toHaveText("0%");

  // 2. Fitness: checking off a workout set and completing Today's workout instantaneously updates volume & weekly consistency!
  const workoutsReady = page.waitForResponse((res) => res.url().includes("/api/workouts") && res.request().method() === "GET");
  await page.goto("/fitness");
  await workoutsReady;

  const fitnessPanel = page.getByTestId("realtime-analytics-panel");
  await expect(fitnessPanel.getByTestId("metric-workout-volume-value")).toHaveText("0 lb");

  const day2Card = page.getByTestId("workout-day-2");
  const setCheckboxes = day2Card.locator(".set-tracker-boxes input[type='checkbox']");
  await setCheckboxes.first().check();

  // Even a single checked set immediately updates total workout volume and progress bar!
  await expect(fitnessPanel.getByTestId("metric-workout-volume-value")).not.toHaveText("0 lb");
  const volAfterFirstSet = Number(await fitnessPanel.getByTestId("progress-workout-volume").getAttribute("aria-valuenow"));
  expect(volAfterFirstSet).toBeGreaterThan(0);

  // Check remaining sets to log full workout session -> weekly workouts progress bar jumps to 33% (1/3).
  const totalSets = await setCheckboxes.count();
  const autoSave = page.waitForResponse((res) => res.url().includes("/api/workouts") && res.request().method() === "POST");
  for (let i = 1; i < totalSets; i += 1) {
    await setCheckboxes.nth(i).check();
  }
  await autoSave;

  await expect(fitnessPanel.getByTestId("progress-weekly-workouts")).toHaveAttribute("aria-valuenow", "33");
  const consistencyAfterWorkout = Number(
    await fitnessPanel.getByTestId("progress-weekly-consistency").getAttribute("aria-valuenow"),
  );
  expect(consistencyAfterWorkout).toBeGreaterThan(15);

  // 3. Habits page: toggling Mon & Tue alongside Wed creates a 3-day active streak reflected immediately in the analytics panel!
  const habitsReady = page.waitForResponse((res) => res.url().includes("/api/habits") && res.request().method() === "GET");
  await page.goto("/habits");
  await habitsReady;

  const habitsPanel = page.getByTestId("realtime-analytics-panel");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/habits") && res.request().method() === "POST"),
    page.getByTestId("habit-grid-toggle-meditation-monday").click(),
  ]);
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/habits") && res.request().method() === "POST"),
    page.getByTestId("habit-grid-toggle-meditation-tuesday").click(),
  ]);

  await expect(habitsPanel.getByTestId("metric-habit-streak-value")).toHaveText("3 days active");
  await expect(habitsPanel.getByTestId("metric-workout-volume-value")).not.toHaveText("0 lb");
});
