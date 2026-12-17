import { expect, test } from "@playwright/test";

test("partner app wearable connections, separated Profile questionnaire sections, and custom Fitness/Habit options sync two-way", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-16T15:00:00.000Z") });

  let serverProfile: Record<string, unknown> = {
    workoutDays: 3,
    targetZones: ["Chest", "Back", "Core"],
    customTargetZones: [],
    customEquipment: [],
    customHabits: [],
    customWearables: [],
    fitnessGoals: {
      primaryModality: "Strength & Hypertrophy",
      routinePreset: "Balanced Split",
      equipment: ["Dumbbells"],
    },
    hardware: [],
    fastingWindow: "Standard",
    dietPlan: { style: "Balanced Whole Foods", activeDaysPerWeek: 5, activeDays: ["Mon", "Tue", "Wed", "Thu", "Fri"] },
    location: "Denver, CO",
    groceryBudget: "Moderate",
    groceryStores: ["Trader Joe's"],
    habitBaselines: {
      meditationAlarm: "07:15",
      careerModule: false,
      timezone: "UTC",
      dailyHabits: ["meditation", "hydration", "sleep"],
    },
  };

  type StoredConn = {
    deviceName: string;
    partnerApp: string;
    partnerUrl: string;
    status: "connected" | "not_connected";
    updatedAt: string | null;
  };
  const wearableStatusMap = new Map<string, StoredConn>();

  const PARTNER_URLS: Record<string, string> = {
    "Garmin Connect": "https://connect.garmin.com/modern/",
    "Apple Health": "https://www.apple.com/ios/health/",
    Fitbit: "https://www.fitbit.com/settings/applications",
    Oura: "https://cloud.ouraring.com/",
    WHOOP: "https://app.whoop.com/",
    "Samsung Health": "https://www.samsung.com/us/apps/samsung-health/",
    "Polar Flow": "https://flow.polar.com/",
    Withings: "https://account.withings.com/",
    Renpho: "https://renpho.com/pages/renpho-health-app",
    "Google Fit / Health Connect": "https://health.google/health-connect-android/",
    Strava: "https://www.strava.com/settings/apps",
  };

  function resolvePartner(deviceName: string, explicit?: string): string {
    if (explicit && PARTNER_URLS[explicit]) return explicit;
    const lower = deviceName.toLowerCase();
    if (lower.includes("oura")) return "Oura";
    if (lower.includes("garmin")) return "Garmin Connect";
    if (lower.includes("coros") || lower.includes("strava")) return "Strava";
    if (lower.includes("renpho")) return "Renpho";
    return "Google Fit / Health Connect";
  }

  function buildMergedConnections(): StoredConn[] {
    const hardware = (serverProfile.hardware as string[]) ?? [];
    const customWearables = (serverProfile.customWearables as Array<{ name: string; partnerApp: string }>) ?? [];
    const list: StoredConn[] = [];
    for (const dev of hardware) {
      const existing = wearableStatusMap.get(dev.toLowerCase());
      const partnerApp = existing?.partnerApp ?? resolvePartner(dev);
      list.push({
        deviceName: dev,
        partnerApp,
        partnerUrl: PARTNER_URLS[partnerApp] ?? PARTNER_URLS["Google Fit / Health Connect"],
        status: existing?.status ?? "not_connected",
        updatedAt: existing?.updatedAt ?? null,
      });
    }
    for (const cw of customWearables) {
      const existing = wearableStatusMap.get(cw.name.toLowerCase());
      const partnerApp = existing?.partnerApp ?? resolvePartner(cw.name, cw.partnerApp);
      list.push({
        deviceName: cw.name,
        partnerApp,
        partnerUrl: PARTNER_URLS[partnerApp] ?? PARTNER_URLS["Google Fit / Health Connect"],
        status: existing?.status ?? "not_connected",
        updatedAt: existing?.updatedAt ?? null,
      });
    }
    return list;
  }

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "partner-user-1", email: "casey@example.test", displayName: "Casey Rivers" } } }),
  );
  await page.route("**/api/profile", (route) =>
    route.fulfill({
      json: {
        profile: {
          displayName: "Casey Rivers",
          bio: "Trail runner & mindful lifter",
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
  await page.route("**/api/wearables", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          authenticated: true,
          connections: buildMergedConnections(),
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as {
      deviceName: string;
      partnerApp?: string;
      status: "connected" | "not_connected";
    };
    const partnerApp = resolvePartner(body.deviceName, body.partnerApp);
    const saved: StoredConn = {
      deviceName: body.deviceName,
      partnerApp,
      partnerUrl: PARTNER_URLS[partnerApp] ?? PARTNER_URLS["Google Fit / Health Connect"],
      status: body.status,
      updatedAt: "2026-12-16T15:05:00.000Z",
    };
    wearableStatusMap.set(body.deviceName.toLowerCase(), saved);
    await route.fulfill({
      json: {
        ok: true,
        connection: saved,
        connections: buildMergedConnections(),
      },
    });
  });
  await page.route("**/api/wearables/sync**", (route) => route.fulfill({ json: { snapshots: [] } }));
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { timezone: "UTC", logs: [] } }));
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events", (route) => route.fulfill({ json: { googleConnected: false, appointments: [] } }));
  await page.route("**/api/sleep**", (route) => route.fulfill({ json: { logs: [], latestLog: null } }));
  await page.route("**/api/workouts**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          frequency: serverProfile.workoutDays,
          week: 2,
          experience: "Intermediate",
          fitnessGoals: serverProfile.fitnessGoals,
          targetZones: serverProfile.targetZones,
          customTargetZones: serverProfile.customTargetZones,
          customEquipment: serverProfile.customEquipment,
          activities: [],
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as {
      kind?: string;
      workoutDays?: number;
      targetZones?: string[];
      customTargetZones?: string[];
      customEquipment?: string[];
      fitnessGoals?: Record<string, unknown>;
    };
    if (body.kind === "fitness_preferences") {
      serverProfile = {
        ...serverProfile,
        workoutDays: body.workoutDays ?? serverProfile.workoutDays,
        targetZones: body.targetZones ?? serverProfile.targetZones,
        customTargetZones: body.customTargetZones ?? serverProfile.customTargetZones,
        customEquipment: body.customEquipment ?? serverProfile.customEquipment,
        fitnessGoals: body.fitnessGoals ?? serverProfile.fitnessGoals,
      };
      await route.fulfill({
        json: {
          ok: true,
          onboardingProfile: serverProfile,
        },
      });
      return;
    }
    await route.fulfill({ json: { ok: true } });
  });

  // 1. Onboarding: add custom Fitness equipment, custom Focus area, custom Habit, preset + custom Wearables.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/onboarding");

  await page.getByTestId("add-custom-equipment-input").fill("Pull-up Bar");
  await page.getByTestId("add-custom-equipment-btn").click();
  await expect(page.getByTestId("onboarding-custom-equipment-chip")).toContainText("Pull-up Bar");

  await page.getByTestId("add-custom-zone-input").fill("Hip Flexors");
  await page.getByTestId("add-custom-zone-btn").click();
  await expect(page.getByTestId("onboarding-custom-zone-chip")).toContainText("Hip Flexors");

  await page.getByTestId("add-custom-habit-input").fill("Cold plunge");
  await page.getByTestId("add-custom-habit-btn").click();
  await expect(page.getByTestId("onboarding-custom-habit-chip")).toContainText("Cold plunge");

  const hardwareGroup = page.getByRole("group", { name: "Hardware sync devices" });
  await hardwareGroup.getByRole("checkbox", { name: "Oura Ring", exact: true }).check();
  await hardwareGroup.getByRole("checkbox", { name: "Garmin Connect", exact: true }).check();

  await page.getByTestId("add-custom-wearable-input").fill("Coros Pace 3");
  await expect(page.getByTestId("add-custom-wearable-partner")).toHaveValue("Strava");
  await page.getByTestId("add-custom-wearable-btn").click();
  await expect(page.getByTestId("onboarding-custom-wearable-chip")).toContainText("Coros Pace 3");

  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "PATCH"),
    page.getByTestId("onboarding-save-button").click(),
  ]);
  await expect(page.getByRole("status")).toHaveText("Your plan is saved.");

  // 2. User Profile: verify 4 separated sections, per-section Edit links, partner apps, and active wearable connection persistence.
  await page.goto("/profile");
  await expect(page.getByTestId("profile-section-fitness")).toBeVisible();
  await expect(page.getByTestId("profile-section-nutrition")).toBeVisible();
  await expect(page.getByTestId("profile-section-habits")).toBeVisible();
  await expect(page.getByTestId("profile-section-wearables")).toBeVisible();

  await expect(page.getByTestId("profile-edit-fitness")).toHaveAttribute("href", "/onboarding#section-fitness");
  await expect(page.getByTestId("profile-edit-nutrition")).toHaveAttribute("href", "/onboarding#section-nutrition");
  await expect(page.getByTestId("profile-edit-habits")).toHaveAttribute("href", "/onboarding#section-habits");
  await expect(page.getByTestId("profile-edit-wearables")).toHaveAttribute("href", "/onboarding#section-wearables");

  await expect(page.getByTestId("profile-section-fitness")).toContainText("Pull-up Bar");
  await expect(page.getByTestId("profile-section-fitness")).toContainText("Hip Flexors");
  await expect(page.getByTestId("profile-custom-habit-custom-cold-plunge")).toHaveText("Cold plunge");

  await expect(page.getByTestId("profile-wearable-partner-oura-ring")).toContainText("Partner app: Oura");
  await expect(page.getByTestId("profile-wearable-partner-garmin-connect")).toContainText("Partner app: Garmin Connect");
  await expect(page.getByTestId("profile-wearable-partner-coros-pace-3")).toContainText("Partner app: Strava");
  await expect(page.getByTestId("profile-wearable-status-oura-ring")).toHaveText("Not Connected");

  // Click active connection button for Oura Ring -> updates Postgres & persists across reload.
  await Promise.all([
    page.waitForResponse((res) => res.url().endsWith("/api/wearables") && res.request().method() === "POST"),
    page.getByTestId("profile-wearable-connect-oura-ring").click(),
  ]);
  await expect(page.getByTestId("profile-wearable-status-oura-ring")).toHaveText("Connected");

  await page.reload();
  await expect(page.getByTestId("profile-wearable-status-oura-ring")).toHaveText("Connected");
  await expect(page.getByTestId("profile-wearable-status-coros-pace-3")).toHaveText("Not Connected");

  // 3. Fitness two-way sync: see custom options from questionnaire, add a new custom focus in /fitness, confirm sync back.
  await page.goto("/fitness");
  await expect(page.getByTestId("fitness-routine-sync-panel")).toContainText("Pull-up Bar");
  await expect(page.getByTestId("fitness-routine-sync-panel")).toContainText("Hip Flexors");

  await page.getByTestId("fitness-add-custom-zone-input").fill("Rotator Cuff");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/workouts") && res.request().method() === "POST"),
    page.getByTestId("fitness-add-custom-zone-btn").click(),
  ]);
  await expect(page.getByTestId("fitness-routine-sync-panel")).toContainText("Rotator Cuff");

  // 4. Habits & Today Hub two-way sync: verify Cold plunge appears, add custom habit in /habits, verify it shows on / and /profile.
  await page.goto("/habits");
  await expect(page.getByTestId("custom-habit-item-custom-cold-plunge")).toContainText("Cold plunge");

  await page.getByTestId("habits-add-custom-input").fill("Read 20 pages");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "PATCH"),
    page.getByTestId("habits-add-custom-btn").click(),
  ]);
  await expect(page.getByTestId("custom-habit-item-custom-read-20-pages")).toContainText("Read 20 pages");

  await page.goto("/");
  await expect(page.getByTestId("today-custom-habit-custom-cold-plunge")).toContainText("Cold plunge");
  await expect(page.getByTestId("today-custom-habit-custom-read-20-pages")).toContainText("Read 20 pages");

  // 5. Confirm synced custom fitness & habit additions appear on /profile without horizontal overflow at 375px.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/profile");
  await expect(page.getByTestId("profile-section-fitness")).toContainText("Rotator Cuff");
  await expect(page.getByTestId("profile-custom-habit-custom-read-20-pages")).toHaveText("Read 20 pages");

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
