import { expect, test } from "@playwright/test";

const EXPECTED_CATEGORY_IDS = [
  "walking",
  "running",
  "cycling",
  "strength-training",
  "swimming",
  "rollerblading",
  "skiing",
  "snowboarding",
  "surfing",
  "skateboarding",
  "flow-arts",
  "ecstatic-dancing",
] as const;

test("Activity & Workouts Hub logs 12 exercise categories with duration/distance and syncs wearable metrics to Today Hub", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-09T14:00:00.000Z") });

  const serverActivities: Array<Record<string, unknown>> = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "activity-user-1", email: "maya@example.test", displayName: "Maya Lin" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        profileVersion: 1,
        onboardingProfile: {
          workoutDays: 3,
          hardware: ["Garmin"],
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
  await page.route("**/api/workouts**", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      await route.fulfill({
        json: {
          frequency: 3,
          week: 2,
          experience: "Intermediate",
          activities: serverActivities,
        },
      });
      return;
    }
    if (method === "POST") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      if (body.kind === "activity") {
        const saved = {
          id: body.id ?? `act-${serverActivities.length + 1}`,
          category: body.category,
          label: String(body.category),
          localDate: body.localDate ?? "2026-12-09",
          durationMinutes: Number(body.durationMinutes ?? 30),
          distance: body.distance ?? null,
          distanceUnit: body.distanceUnit ?? "mi",
          steps: Number(body.steps ?? 0),
          activeCalories: Number(body.activeCalories ?? 0),
          wearableSource: body.wearableSource ?? "Garmin",
          loggedAtIso: "2026-12-09T14:05:00.000Z",
        };
        serverActivities.unshift(saved);
        await route.fulfill({ json: { activity: saved, log: { id: saved.id, completed: true } } });
        return;
      }
      await route.fulfill({ json: { ok: true } });
      return;
    }
    if (method === "DELETE") {
      await route.fulfill({ json: { ok: true } });
      return;
    }
    await route.continue();
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/fitness");

  // 1. All 12 Samsung Health-style activity icon buttons render with SVG artwork.
  await expect(page.getByTestId("activity-logger-hub")).toBeVisible();
  for (const id of EXPECTED_CATEGORY_IDS) {
    const btn = page.getByTestId(`activity-btn-${id}`);
    await expect(btn).toBeVisible();
    await expect(btn.locator("svg")).toBeVisible();
  }
  await expect(page.getByTestId("activity-wearable-pill")).toContainText("Garmin");

  // Preserve exact workout split <article> count on /fitness.
  await expect(page.getByRole("article")).toHaveCount(3);

  // 2. Log Running with duration & distance.
  await page.getByTestId("activity-btn-running").click();
  await expect(page.getByTestId("activity-selected-label")).toHaveText("Running");
  await page.getByTestId("activity-duration-input").fill("35");
  await page.getByTestId("activity-distance-input").fill("3.4");
  const runPost = page.waitForRequest((req) => req.url().includes("/api/workouts") && req.method() === "POST");
  await page.getByTestId("log-activity-submit").click();
  const runPayload = (await runPost).postDataJSON() as { kind: string; category: string; durationMinutes: number; distance: number };
  expect(runPayload.kind).toBe("activity");
  expect(runPayload.category).toBe("running");
  expect(runPayload.durationMinutes).toBe(35);
  expect(runPayload.distance).toBe(3.4);
  await expect(page.getByTestId("logged-activity-running")).toBeVisible();

  // 3. Log Flow Arts and Ecstatic Dancing.
  await page.getByTestId("activity-btn-flow-arts").click();
  await page.getByTestId("activity-duration-input").fill("25");
  await page.getByTestId("log-activity-submit").click();
  await expect(page.getByTestId("logged-activity-flow-arts")).toBeVisible();

  await page.getByTestId("activity-btn-ecstatic-dancing").click();
  await page.getByTestId("activity-duration-input").fill("40");
  await page.getByTestId("log-activity-submit").click();
  await expect(page.getByTestId("logged-activity-ecstatic-dancing")).toBeVisible();

  // 4. Navigate to Today Hub and verify wearable-tied steps, active minutes, and active calories.
  await page.goto("/");
  await expect(page.getByTestId("today-activity-metrics")).toBeVisible();
  await expect(page.getByTestId("today-wearable-badge")).toContainText("Garmin");
  await expect(page.getByTestId("today-metric-active-minutes")).toContainText("100");
  await expect(page.getByTestId("today-metric-steps")).toContainText("12,350");
  await expect(page.getByTestId("today-metric-active-calories")).toContainText("823");

  // 5. Today Hub still fits above the fold on 1440x900 and has zero vitals section.
  const hubBox = await page.getByTestId("today-workout-hub").boundingBox();
  expect(hubBox).not.toBeNull();
  expect((hubBox?.y ?? 0) + (hubBox?.height ?? 9999)).toBeLessThanOrEqual(900);
  expect((await page.locator("main").textContent()) ?? "").not.toMatch(/\bvitals\b/i);

  // 6. Zero horizontal overflow on mobile (375px) across both / and /fitness.
  await page.setViewportSize({ width: 375, height: 812 });
  const homeOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(homeOverflow).toBeLessThanOrEqual(0);

  await page.goto("/fitness");
  await expect(page.getByTestId("activity-logger-hub")).toBeVisible();
  const fitnessOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(fitnessOverflow).toBeLessThanOrEqual(0);
});
