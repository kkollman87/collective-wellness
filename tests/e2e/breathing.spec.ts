import { expect, test } from "@playwright/test";

test("guided 4-7-8 and Box Breathing triggers work from Today Hub, Mindfulness, and Habits while retaining curated meditation links", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-09T14:00:00.000Z") });

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "breathe-user-1", email: "sam@example.test", displayName: "Sam Patel" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        profileVersion: 1,
        onboardingProfile: {
          workoutDays: 3,
          habitBaselines: {
            meditationAlarm: "07:15",
            careerModule: false,
            timezone: "UTC",
            dailyHabits: ["meditation", "hydration", "sleep"],
          },
        },
      },
    }),
  );
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { timezone: "UTC", logs: [] } }));
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events", (route) => route.fulfill({ json: { googleConnected: false, appointments: [] } }));
  await page.route("**/api/workouts**", (route) => route.fulfill({ json: { activities: [] } }));
  await page.route("**/api/sleep**", (route) => route.fulfill({ json: { logs: [], latestLog: null } }));

  // 1. Today Hub: instant on-demand breathing trigger opens modal and paces 4-7-8 & Box Breathing.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByTestId("today-breathing-trigger")).toBeVisible();

  // Today Hub stays above the fold on 1440x900.
  const hubBox = await page.getByTestId("today-workout-hub").boundingBox();
  expect(hubBox).not.toBeNull();
  expect((hubBox?.y ?? 0) + (hubBox?.height ?? 9999)).toBeLessThanOrEqual(900);

  await page.getByTestId("today-breathing-trigger").click();
  await expect(page.getByTestId("breathing-exercise-modal")).toBeVisible();
  await expect(page.getByTestId("modal-breathing-phase-label")).toHaveText("Inhale");

  // Advance 4.5 seconds -> 4-7-8 transitions to Hold.
  await page.clock.runFor(4500);
  await expect(page.getByTestId("modal-breathing-phase-label")).toHaveText("Hold");

  // Advance another 7 seconds -> transitions to Exhale.
  await page.clock.runFor(7000);
  await expect(page.getByTestId("modal-breathing-phase-label")).toHaveText("Exhale");

  // Switch to Box Breathing (4-4-4-4), start, and verify visual phase progression.
  await page.getByTestId("modal-breathing-pattern-box").click();
  await page.getByTestId("modal-breathing-toggle-btn").click();
  await expect(page.getByTestId("modal-breathing-phase-label")).toHaveText("Inhale");
  await page.clock.runFor(4500);
  await expect(page.getByTestId("modal-breathing-phase-label")).toHaveText("Hold");
  await page.clock.runFor(4000);
  await expect(page.getByTestId("modal-breathing-phase-label")).toHaveText("Exhale");

  await page.getByTestId("breathing-modal-close").click();
  await expect(page.getByTestId("breathing-exercise-modal")).toBeHidden();

  // 2. Mindfulness Hub: retains 3 curated meditation recommendation cards AND provides inline + modal breathing.
  await page.goto("/mindfulness");
  await expect(page.getByTestId("mindfulness-breathing-section")).toBeVisible();
  await expect(page.getByTestId("meditation-video-card")).toHaveCount(3);
  await expect(page.getByTestId("meditation-fallback-link")).toHaveCount(3);

  await page.getByTestId("mindfulness-breathing-toggle-btn").click();
  await expect(page.getByTestId("mindfulness-breathing-phase-label")).toHaveText("Inhale");
  await page.clock.runFor(4500);
  await expect(page.getByTestId("mindfulness-breathing-phase-label")).toHaveText("Hold");

  await page.getByTestId("mindfulness-breathing-trigger").click();
  await expect(page.getByTestId("breathing-exercise-modal")).toBeVisible();
  await page.getByTestId("breathing-modal-close").click();

  // 3. Habits Hub: retains curated meditation links AND exposes instant breathing trigger.
  await page.goto("/habits");
  await expect(page.getByTestId("habit-meditation-iframe")).toBeVisible();
  await expect(page.getByTestId("habits-curated-meditation-link")).toHaveCount(2);
  await page.getByTestId("habits-breathing-trigger").click();
  await expect(page.getByTestId("breathing-exercise-modal")).toBeVisible();
  await page.getByTestId("breathing-modal-close").click();

  // 4. Zero horizontal overflow on 375px mobile across /, /mindfulness, and /habits.
  await page.setViewportSize({ width: 375, height: 812 });
  for (const route of ["/", "/mindfulness", "/habits"]) {
    await page.goto(route);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${route} at 375px`).toBeLessThanOrEqual(0);
  }
});
