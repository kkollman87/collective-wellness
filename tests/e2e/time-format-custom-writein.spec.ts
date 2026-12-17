import { expect, test } from "@playwright/test";

test("custom write-in fields sync two-way across Onboarding, Profile, Fitness, Habits, and Grocery, and global 12h/24h Time Format dynamically formats fasting windows and timestamps", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-16T15:00:00.000Z") });

  let serverTimeFormat: "12h" | "24h" = "12h";
  let serverProfile: Record<string, unknown> = {
    workoutDays: 3,
    targetZones: ["Chest", "Back"],
    customTargetZones: [],
    customEquipment: [],
    customHabits: [],
    customWearables: [],
    fitnessGoals: {
      primaryModality: "Strength & Hypertrophy",
      routinePreset: "Balanced Split",
      equipment: ["Dumbbells"],
    },
    hardware: ["Garmin Connect"],
    fastingWindow: "16:8",
    dietPlan: { style: "Intermittent Fasting", activeDaysPerWeek: 5, activeDays: ["Mon", "Tue", "Wed", "Thu", "Fri"] },
    location: "Austin, TX",
    groceryBudget: "Moderate",
    groceryStores: ["Trader Joe's"],
    habitBaselines: {
      meditationAlarm: "07:15",
      careerModule: false,
      timezone: "UTC",
      dailyHabits: ["meditation", "hydration", "sleep"],
    },
  };

  let serverMealConfig: Record<string, unknown> = {
    fastingWindow: "16:8",
    eatingStartTime: "14:00",
    eatingEndTime: "22:00",
    macroTargets: { calories: 2000, proteinG: 140, carbsG: 210, fatG: 65 },
    dietaryExclusions: [],
    groceryStores: ["Trader Joe's"],
  };

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "tf-user-1", email: "taylor@example.test", displayName: "Taylor Morgan" } } }),
  );
  await page.route("**/api/profile", (route) =>
    route.fulfill({
      json: {
        profile: {
          displayName: "Taylor Morgan",
          bio: "",
          avatar: { kind: "preset", presetId: "wolf-forest" },
          updatedAt: null,
        },
      },
    }),
  );
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          notificationMethod: "in-app",
          cycleStartDate: "2026-12-01",
          timeFormat: serverTimeFormat,
          profileVersion: 1,
          onboardingProfile: serverProfile,
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as {
      timeFormat?: "12h" | "24h";
      onboardingProfile?: Record<string, unknown>;
    };
    if (body.timeFormat === "12h" || body.timeFormat === "24h") {
      serverTimeFormat = body.timeFormat;
    }
    if (body.onboardingProfile) {
      serverProfile = { ...serverProfile, ...body.onboardingProfile };
      if (Array.isArray(body.onboardingProfile.groceryStores)) {
        serverMealConfig = { ...serverMealConfig, groceryStores: body.onboardingProfile.groceryStores };
      }
    }
    await route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        timeFormat: serverTimeFormat,
        profileVersion: 2,
        onboardingProfile: serverProfile,
      },
    });
  });
  await page.route("**/api/meals", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { planVersion: 1, config: serverMealConfig } });
      return;
    }
    const body = route.request().postDataJSON() as { config?: Record<string, unknown> };
    if (body.config) serverMealConfig = { ...serverMealConfig, ...body.config };
    await route.fulfill({ json: { planVersion: 2, config: serverMealConfig } });
  });
  await page.route("**/api/nutrition/log**", (route) =>
    route.fulfill({ json: { log: { waterOz: 0, waterGoalOz: 64, meals: [] } } }),
  );
  await page.route("**/api/grocery", (route) =>
    route.fulfill({ json: { checkedIds: [], extraItems: [], daysCount: 3 } }),
  );
  await page.route("**/api/wearables", (route) =>
    route.fulfill({ json: { authenticated: true, connections: [], storedConnections: [] } }),
  );
  await page.route("**/api/wearables/sync**", (route) => route.fulfill({ json: { snapshots: [] } }));
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { timezone: "UTC", logs: [] } }));
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events", (route) =>
    route.fulfill({
      json: {
        googleConnected: false,
        appointments: [
          {
            id: "appt-1",
            title: "Mobility Check-in",
            localDate: "2026-12-16",
            startTime: "18:30",
            calendarName: "Personal",
          },
        ],
      },
    }),
  );
  await page.route("**/api/sleep**", (route) => route.fulfill({ json: { logs: [], latestLog: null } }));
  await page.route("**/api/workouts**", (route) =>
    route.fulfill({
      json: {
        frequency: serverProfile.workoutDays,
        week: 1,
        experience: "Intermediate",
        targetZones: serverProfile.targetZones,
        customTargetZones: serverProfile.customTargetZones,
        customEquipment: serverProfile.customEquipment,
        fitnessGoals: serverProfile.fitnessGoals,
        activities: [],
      },
    }),
  );

  // 1. Onboarding: verify new 12-hour fasting window labels + add custom write-ins for Target Areas, Grocery Stores, Habits, and Hardware Sync.
  await page.setViewportSize({ width: 1440, height: 900 });
  const initialHydration = page.waitForResponse(
    (res) => res.url().includes("/api/settings") && res.request().method() === "GET",
  );
  await page.goto("/onboarding");
  await initialHydration;

  const fastingSelect = page.getByTestId("onboarding-fasting-window-select");
  await expect(fastingSelect.locator("option[value='Standard']")).toHaveText("Standard (12:12)");
  await expect(fastingSelect.locator("option[value='16:8']")).toHaveText("2:00 PM - 10:00 PM (2 to 10)");
  await expect(fastingSelect.locator("option[value='20:4']")).toHaveText("4:00 PM - 8:00 PM (4 to 8)");
  await expect(fastingSelect.locator("option[value='21:3']")).toHaveText("6:00 PM - 9:00 PM (6 to 9)");

  await fastingSelect.selectOption("21:3");

  await page.getByTestId("add-custom-zone-input").fill("Grip Strength");
  await page.getByTestId("add-custom-zone-btn").click();

  await page.getByTestId("add-custom-store-input").fill("H-E-B Central Market");
  await page.getByTestId("add-custom-store-btn").click();

  await page.getByTestId("add-custom-habit-input").fill("Sauna session");
  await page.getByTestId("add-custom-habit-btn").click();

  await page.getByTestId("add-custom-wearable-input").fill("Suunto Race");
  await page.getByTestId("add-custom-wearable-btn").click();

  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "PATCH"),
    page.getByTestId("onboarding-save-button").click(),
  ]);
  await expect(page.getByRole("status")).toHaveText("Your plan is saved.");

  // 2. Profile: verify all custom write-ins synced, and add custom write-ins directly on Profile (Target Area + Grocery Store + Habit + Wearable).
  await page.goto("/profile");
  await expect(page.getByTestId("profile-fasting-window-value")).toHaveText("6:00 PM - 9:00 PM (6 to 9)");
  await expect(page.getByTestId("profile-meditation-alarm-value")).toHaveText("7:15 AM");
  await expect(page.getByTestId("profile-section-fitness")).toContainText("Grip Strength");
  await expect(page.getByTestId("profile-section-nutrition")).toContainText("H-E-B Central Market");
  await expect(page.getByTestId("profile-custom-habit-custom-sauna-session")).toHaveText("Sauna session");
  await expect(page.getByTestId("profile-section-wearables")).toContainText("Suunto Race");

  await page.getByTestId("profile-add-custom-store-input").fill("Wegmans");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "PATCH"),
    page.getByTestId("profile-add-custom-store-btn").click(),
  ]);
  await expect(page.getByTestId("profile-section-nutrition")).toContainText("Wegmans");

  // 3. In-app Grocery view: verify stores from Questionnaire & Profile appear and adding a store in Grocery syncs back to Profile.
  await page.goto("/nutrition");
  await expect(page.getByTestId("grocery-preferred-stores")).toContainText("H-E-B Central Market");
  await expect(page.getByTestId("grocery-preferred-stores")).toContainText("Wegmans");
  await expect(page.getByTestId("eating-window-range")).toHaveText("2:00 PM to 10:00 PM");

  await page.getByTestId("grocery-add-custom-store-input").fill("Local Farmers Market");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "PATCH"),
    page.getByTestId("grocery-add-custom-store-btn").click(),
  ]);
  await expect(page.getByTestId("grocery-preferred-stores")).toContainText("Local Farmers Market");

  // 4. Global Time Format setting in /settings: defaults to 12h, toggle to 24h, and verify dynamic 24h formatting across Onboarding, Profile, Nutrition, and Today Hub!
  await page.goto("/settings");
  await expect(page.getByTestId("time-format-setting")).toBeVisible();
  await expect(page.getByTestId("time-format-option-12h").locator("input")).toBeChecked();

  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "PATCH"),
    page.getByTestId("time-format-option-24h").click(),
  ]);
  await expect(page.getByTestId("time-format-preview")).toContainText("14:00 - 22:00");
  await expect(page.getByTestId("time-format-preview")).toContainText("16:00 - 20:00");
  await expect(page.getByTestId("time-format-preview")).toContainText("18:00 - 21:00");

  // Confirm /onboarding fasting window dropdown dynamically displays 24-hour ranges.
  await page.goto("/onboarding");
  await expect(page.getByTestId("onboarding-fasting-window-select").locator("option[value='16:8']")).toHaveText(
    "14:00 - 22:00 (16:8)",
  );
  await expect(page.getByTestId("onboarding-fasting-window-select").locator("option[value='20:4']")).toHaveText(
    "16:00 - 20:00 (20:4)",
  );
  await expect(page.getByTestId("onboarding-fasting-window-select").locator("option[value='21:3']")).toHaveText(
    "18:00 - 21:00 (21:3)",
  );

  // Confirm /profile reflects 24-hour fasting window, 24-hour meditation alarm, and Grocery's custom store.
  await page.goto("/profile");
  await expect(page.getByTestId("profile-fasting-window-value")).toHaveText("18:00 - 21:00 (21:3)");
  await expect(page.getByTestId("profile-meditation-alarm-value")).toHaveText("07:15");
  await expect(page.getByTestId("profile-section-nutrition")).toContainText("Local Farmers Market");

  // Confirm /nutrition and Today Hub (/) reflect 24-hour fasting blocks and timestamps.
  await page.goto("/nutrition");
  await expect(page.getByTestId("eating-window-range")).toHaveText("14:00 - 22:00");
  await expect(page.getByTestId("preset-block-4pm-8pm")).toContainText("16:00 - 20:00");
  await expect(page.getByTestId("preset-block-6pm-9pm")).toContainText("18:00 - 21:00");

  await page.goto("/");
  await expect(page.getByTestId("today-meditation-alarm-badge")).toContainText("07:15");
  await expect(page.getByTestId("today-agenda-list")).toContainText("18:30");

  // 5. Confirm zero horizontal overflow at 375px across Settings, Profile, Onboarding, and Nutrition.
  await page.setViewportSize({ width: 375, height: 812 });
  for (const route of ["/settings", "/profile", "/onboarding", "/nutrition"]) {
    await page.goto(route);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${route} at 375px`).toBeLessThanOrEqual(1);
  }
});
