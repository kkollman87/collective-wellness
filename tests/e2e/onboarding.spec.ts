import { expect, test } from "@playwright/test";

test("slow hydration does not overwrite onboarding edits made by the user", async ({ page }) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-1", email: "alex@example.test", displayName: "Alex Mercer" } } }),
  );
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() === "GET") {
      await new Promise((resolve) => setTimeout(resolve, 350));
      await route.fulfill({
        json: {
          notificationMethod: "in-app",
          cycleStartDate: null,
          profileVersion: 2,
          onboardingProfile: {
            workoutDays: 2,
            fastingWindow: "Standard",
            targetZones: ["Chest"],
            hardware: ["Fitbit"],
            groceryBudget: "Budget",
            groceryStores: ["ALDI"],
            habitBaselines: {
              meditationAlarm: "06:00",
              careerModule: false,
              timezone: "UTC",
              dailyHabits: ["meditation"],
            },
          },
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as { onboardingProfile: unknown; expectedVersion?: number };
    await route.fulfill({ json: { onboardingProfile: body.onboardingProfile, profileVersion: 3 } });
  });

  const slowHydrationResponse = page.waitForResponse(
    (res) => res.url().includes("/api/settings") && res.request().method() === "GET",
  );
  await page.goto("/onboarding");

  const workoutGroup = page.getByRole("group", { name: "Weekly workout days" });
  await workoutGroup.getByRole("button", { name: "5 days" }).click();
  await page.getByLabel("Fasting window").selectOption("20:4");
  await page.getByLabel("Meditation reminder").fill("21:00");

  // Deterministically wait for the delayed GET /api/settings response to finish hydrating.
  await slowHydrationResponse;

  await expect(workoutGroup.getByRole("button", { name: "5 days" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Fasting window")).toHaveValue("20:4");
  await expect(page.getByLabel("Meditation reminder")).toHaveValue("21:00");
});

test("rapid onboarding saves serialize without overlapping PATCH races and reconcile 409 conflicts", async ({ page }) => {
  let inFlightPatches = 0;
  let maxConcurrentPatches = 0;
  let patchCalls = 0;
  const payloads: Array<{ onboardingProfile: { workoutDays: number; fastingWindow: string; habitBaselines: { meditationAlarm: string } }; expectedVersion?: number }> = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-2", email: "brenda@example.test", displayName: "Brenda Vance" } } }),
  );
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { notificationMethod: "in-app", cycleStartDate: null, profileVersion: 0, onboardingProfile: null } });
      return;
    }
    inFlightPatches += 1;
    maxConcurrentPatches = Math.max(maxConcurrentPatches, inFlightPatches);
    patchCalls += 1;
    const callNumber = patchCalls;
    const body = route.request().postDataJSON() as {
      onboardingProfile: { workoutDays: number; fastingWindow: string; habitBaselines: { meditationAlarm: string } };
      expectedVersion?: number;
    };
    payloads.push(body);
    await new Promise((resolve) => setTimeout(resolve, 150));
    inFlightPatches -= 1;

    if (callNumber === 1) {
      await route.fulfill({
        status: 409,
        json: {
          error: "Settings conflict",
          conflict: true,
          current: { profileVersion: 1, onboardingProfile: null },
        },
      });
      return;
    }
    await route.fulfill({ json: { onboardingProfile: body.onboardingProfile, profileVersion: callNumber } });
  });

  const initialHydration = page.waitForResponse(
    (res) => res.url().includes("/api/settings") && res.request().method() === "GET",
  );
  await page.goto("/onboarding");
  await initialHydration;

  const workoutGroup = page.getByRole("group", { name: "Weekly workout days" });
  await workoutGroup.getByRole("button", { name: "4 days" }).click();
  await page.getByLabel("Fasting window").selectOption("16:8");
  await page.getByLabel("Grocery budget").selectOption("Premium");
  await page.getByLabel("Meditation reminder").fill("06:30");
  await page.getByLabel("Timezone").selectOption("America/Chicago");

  const saveButton = page.getByTestId("onboarding-save-button");
  await saveButton.click();
  // Mutate and click Save again while the first PATCH is in flight.
  await workoutGroup.getByRole("button", { name: "5 days" }).click();
  await saveButton.click();

  await expect(page.getByRole("status")).toHaveText("Your plan is saved.");
  expect(maxConcurrentPatches).toBe(1);
  expect(patchCalls).toBeGreaterThanOrEqual(2);
  expect(payloads[0].expectedVersion).toBe(0);
  expect(payloads[1].expectedVersion).toBe(1);
  expect(payloads[payloads.length - 1].onboardingProfile.workoutDays).toBe(5);
  expect(payloads[payloads.length - 1].onboardingProfile.fastingWindow).toBe("16:8");
  expect(payloads[payloads.length - 1].onboardingProfile.habitBaselines.meditationAlarm).toBe("06:30");
});

test("always-available questionnaire opens from Header, Today Hub, and Settings, updates diet/stores, and regenerates dashboard split live", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-09T12:00:00.000Z") }); // Wednesday

  let storedProfile: Record<string, unknown> | null = {
    workoutDays: 3,
    fastingWindow: "16:8",
    targetZones: ["Chest"],
    hardware: ["Garmin Connect"],
    groceryBudget: "Moderate",
    groceryStores: ["Trader Joe's"],
    habitBaselines: {
      meditationAlarm: "07:00",
      careerModule: false,
      timezone: "UTC",
      dailyHabits: ["meditation", "hydration", "sleep"],
    },
  };
  let version = 1;

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-quiz-1", email: "quinn@example.test", displayName: "Quinn Brooks" } } }),
  );
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          notificationMethod: "in-app",
          cycleStartDate: "2026-12-01",
          profileVersion: version,
          onboardingProfile: storedProfile,
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as { onboardingProfile?: Record<string, unknown> };
    if (body.onboardingProfile) {
      storedProfile = body.onboardingProfile;
      version += 1;
    }
    await route.fulfill({ json: { onboardingProfile: storedProfile, profileVersion: version } });
  });
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { timezone: "UTC", logs: [] } }));
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));

  const initialSettings = page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "GET");
  await page.goto("/");
  await initialSettings;

  // Initial 3-day split shows 3D SPLIT on Today Hub (Tuesday is REST).
  await expect(page.getByTestId("today-workout-card")).toContainText("3D SPLIT");
  await expect(page.getByTestId("today-week-day-tuesday")).toContainText("REST");

  // 1. Accessible from Header -> opens drawer cleanly and closes.
  await page.getByTestId("header-questionnaire-button").click();
  await expect(page.getByTestId("questionnaire-drawer")).toBeVisible();
  await page.getByTestId("questionnaire-close-button").click();
  await expect(page.getByTestId("questionnaire-drawer")).toHaveCount(0);

  // 2. Accessible from Today Hub -> modify workout split, zones, wearables, diet style/days, and discover nearby grocery stores.
  await page.getByTestId("today-hub-questionnaire-button").click();
  const drawer = page.getByTestId("questionnaire-drawer");
  await expect(drawer).toBeVisible();

  await drawer.getByRole("group", { name: "Weekly workout days" }).getByRole("button", { name: "5 days" }).click();
  await drawer.getByRole("group", { name: "Target muscle zones" }).getByRole("checkbox", { name: "Glutes", exact: true }).check();
  await drawer.getByRole("group", { name: "Hardware sync devices" }).getByRole("checkbox", { name: "Oura Ring", exact: true }).check();

  // Switch from Intermittent Fasting to Mediterranean, set 4 weekly active days, and toggle Saturday on.
  await drawer.getByLabel("Diet style").selectOption("Mediterranean");
  await drawer.getByLabel("Weekly active diet days").selectOption("4");
  await drawer.getByRole("checkbox", { name: "Diet day Sat" }).check();
  await expect(drawer.getByLabel("Weekly active diet days")).toHaveValue("5");

  // Discover nearby grocery stores for Atlanta and apply them.
  await drawer.getByLabel("Grocery location").fill("Atlanta");
  await drawer.getByTestId("discover-grocery-stores-button").click();
  await expect(drawer.getByTestId("discovered-grocery-stores")).toContainText("Publix");
  await drawer.getByTestId("apply-discovered-stores-button").click();
  await expect(drawer.getByRole("group", { name: "Preferred grocery stores" }).getByRole("checkbox", { name: "Publix", exact: true })).toBeChecked();

  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "PATCH"),
    drawer.getByTestId("onboarding-save-button").click(),
  ]);
  await expect(drawer.getByRole("status")).toHaveText("Your plan is saved.");
  await drawer.getByTestId("questionnaire-close-button").click();

  // Dashboard split regenerated and re-rendered dynamically WITHOUT page reload!
  await expect(page.getByTestId("today-workout-card")).toContainText("5D SPLIT");
  await expect(page.getByTestId("today-week-day-tuesday")).toContainText("DAY 2");
  await expect(page.getByTestId("today-split-card")).toContainText("WEDNESDAY · DAY 3 · TODAY’S SPLIT");
  await expect(page.getByTestId("today-diet-badge")).toContainText("Mediterranean · 5d/wk");

  // 3. Accessible from Settings as well.
  await page.goto("/settings");
  await page.getByTestId("settings-questionnaire-button").click();
  await expect(page.getByTestId("questionnaire-drawer")).toBeVisible();
});
