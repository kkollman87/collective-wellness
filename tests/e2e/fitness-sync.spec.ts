import { expect, test } from "@playwright/test";

test("two-way Fitness Goals sync connects Onboarding, /fitness routine customizer, /api/workouts, Today Hub, and editable Questionnaire", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-09T14:00:00.000Z") });

  let serverProfile: Record<string, unknown> = {
    workoutDays: 3,
    targetZones: ["Chest", "Back", "Thighs", "Core"],
    fitnessGoals: {
      primaryModality: "Strength & Hypertrophy",
      routinePreset: "Balanced Split",
      equipment: ["Dumbbells", "Adjustable Bench"],
    },
    hardware: ["Garmin Connect"],
    fastingWindow: "Standard",
    dietPlan: { style: "Balanced Whole Foods", activeDaysPerWeek: 5, activeDays: ["Mon", "Tue", "Wed", "Thu", "Fri"] },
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

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "sync-user-1", email: "morgan@example.test", displayName: "Morgan Lee" } } }),
  );
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          notificationMethod: "in-app",
          cycleStartDate: "2026-12-01",
          profileVersion: 1,
          onboardingProfile: serverProfile,
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as { onboardingProfile?: Record<string, unknown> };
    if (body.onboardingProfile) {
      serverProfile = { ...serverProfile, ...body.onboardingProfile };
    }
    await route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        profileVersion: 2,
        onboardingProfile: serverProfile,
      },
    });
  });
  await page.route("**/api/profile", (route) =>
    route.fulfill({ json: { profile: { displayName: "Morgan Lee", bio: "", avatar: { kind: "preset", presetId: "wolf-forest" }, updatedAt: null } } }),
  );
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { timezone: "UTC", logs: [] } }));
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events", (route) => route.fulfill({ json: { googleConnected: false, appointments: [] } }));
  await page.route("**/api/sleep**", (route) => route.fulfill({ json: { logs: [], latestLog: null } }));
  await page.route("**/api/wearables/sync**", (route) => route.fulfill({ json: { snapshots: [] } }));
  await page.route("**/api/workouts**", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      await route.fulfill({
        json: {
          frequency: serverProfile.workoutDays,
          week: 2,
          experience: "Intermediate",
          fitnessGoals: serverProfile.fitnessGoals,
          targetZones: serverProfile.targetZones,
          activities: [],
        },
      });
      return;
    }
    if (method === "POST") {
      const body = route.request().postDataJSON() as {
        kind?: string;
        workoutDays?: number;
        targetZones?: string[];
        fitnessGoals?: Record<string, unknown>;
      };
      if (body.kind === "fitness_preferences") {
        serverProfile = {
          ...serverProfile,
          workoutDays: body.workoutDays ?? serverProfile.workoutDays,
          targetZones: body.targetZones ?? serverProfile.targetZones,
          fitnessGoals: body.fitnessGoals ?? serverProfile.fitnessGoals,
        };
        await route.fulfill({
          json: {
            ok: true,
            onboardingProfile: serverProfile,
            fitnessGoals: serverProfile.fitnessGoals,
            frequency: serverProfile.workoutDays,
            targetZones: serverProfile.targetZones,
          },
        });
        return;
      }
      await route.fulfill({ json: { ok: true } });
      return;
    }
    await route.continue();
  });

  // 1. Onboarding: define primary modality, routine style, split frequency, target muscles, and equipment.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/onboarding");
  await expect(page.getByTestId("onboarding-fitness-goals")).toBeVisible();

  await page.getByRole("button", { name: "4 days" }).click();
  await page.getByTestId("onboarding-modality-hybrid-strength-conditioning").click();
  await page.getByTestId("onboarding-routine-upper-lower").click();
  await page.getByTestId("onboarding-equipment-kettlebells").check();

  const onboardingSave = page.waitForRequest((req) => req.url().includes("/api/settings") && req.method() === "PATCH");
  await page.getByRole("button", { name: /Save my plan/i }).click();
  await onboardingSave;

  // 2. Navigate to /fitness: verify onboarding goals hydrated & customize routine in-app with two-way sync.
  await page.goto("/fitness");
  await expect(page.getByTestId("fitness-routine-sync-panel")).toBeVisible();
  await expect(page.getByTestId("fitness-modality-select")).toHaveValue("Hybrid Strength & Conditioning");
  await expect(page.getByTestId("fitness-routine-select")).toHaveValue("Upper / Lower");
  await expect(page.getByRole("article")).toHaveCount(4);

  // Switch routine style to "Push / Pull / Legs" and modality to "Calisthenics & Bodyweight" in-app.
  const prefPost = page.waitForRequest(
    (req) => req.url().includes("/api/workouts") && req.method() === "POST" && req.postDataJSON().kind === "fitness_preferences",
  );
  await page.getByTestId("fitness-routine-select").selectOption("Push / Pull / Legs");
  await prefPost;

  const modPost = page.waitForRequest(
    (req) => req.url().includes("/api/workouts") && req.method() === "POST" && req.postDataJSON().kind === "fitness_preferences",
  );
  await page.getByTestId("fitness-modality-select").selectOption("Calisthenics & Bodyweight");
  await modPost;

  await expect(page.getByTestId("fitness-sync-status")).toContainText("Synced");

  // 3. Open editable Questionnaire drawer right from /fitness and confirm two-way sync updated it!
  await page.getByTestId("fitness-open-questionnaire-btn").click();
  await expect(page.getByTestId("questionnaire-drawer")).toBeVisible();
  await expect(page.getByTestId("onboarding-routine-push-pull-legs")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("onboarding-modality-calisthenics-bodyweight")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("questionnaire-close-button").click();

  // 4. Navigate to Today Hub (/) and confirm two-way sync updated Today Hub's split & modality badge above the fold!
  await page.goto("/");
  await expect(page.getByTestId("today-workout-card")).toContainText("4D SPLIT");
  await expect(page.getByTestId("today-fitness-modality-badge")).toContainText("Push / Pull / Legs · Calisthenics & Bodyweight");

  const hubBox = await page.getByTestId("today-workout-hub").boundingBox();
  expect(hubBox).not.toBeNull();
  expect((hubBox?.y ?? 0) + (hubBox?.height ?? 9999)).toBeLessThanOrEqual(900);

  // 5. Zero horizontal overflow on 375px mobile across /fitness and /onboarding.
  await page.setViewportSize({ width: 375, height: 812 });
  for (const route of ["/fitness", "/onboarding"]) {
    await page.goto(route);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${route} at 375px`).toBeLessThanOrEqual(0);
  }
});
