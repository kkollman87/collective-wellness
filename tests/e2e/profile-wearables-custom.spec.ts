import { expect, test } from "@playwright/test";

test("unlisted wearables, sync methods, direct pairing in Onboarding & Profile, separated Profile sections, and custom Fitness/Habit options sync two-way", async ({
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
    syncMethod: string;
    status: "connected" | "not_connected";
    updatedAt: string | null;
  };
  const wearableStatusMap = new Map<string, StoredConn>();

  const PARTNER_DEFAULTS: Record<string, { url: string; syncMethod: string }> = {
    "Garmin Connect": { url: "https://connect.garmin.com/modern/", syncMethod: "OAuth/API" },
    "Apple Health": { url: "https://www.apple.com/ios/health/", syncMethod: "Health Connect/Apple Health bridge" },
    Fitbit: { url: "https://www.fitbit.com/settings/applications", syncMethod: "OAuth/API" },
    Oura: { url: "https://cloud.ouraring.com/", syncMethod: "OAuth/API" },
    WHOOP: { url: "https://app.whoop.com/", syncMethod: "OAuth/API" },
    "Samsung Health": { url: "https://www.samsung.com/us/apps/samsung-health/", syncMethod: "Health Connect/Apple Health bridge" },
    "Polar Flow": { url: "https://flow.polar.com/", syncMethod: "OAuth/API" },
    Withings: { url: "https://account.withings.com/", syncMethod: "OAuth/API" },
    Renpho: { url: "https://renpho.com/pages/renpho-health-app", syncMethod: "Health Connect/Apple Health bridge" },
    "Google Fit / Health Connect": { url: "https://health.google/health-connect-android/", syncMethod: "Health Connect/Apple Health bridge" },
    Strava: { url: "https://www.strava.com/settings/apps", syncMethod: "OAuth/API" },
    "Zepp (Amazfit)": { url: "https://www.zepp.com/", syncMethod: "Health Connect/Apple Health bridge" },
    COROS: { url: "https://training.coros.com/", syncMethod: "OAuth/API" },
    Suunto: { url: "https://www.suunto.com/suunto-app/", syncMethod: "OAuth/API" },
    Ultrahuman: { url: "https://www.ultrahuman.com/", syncMethod: "Webhook" },
    "Other / Niche Companion": { url: "https://health.google/health-connect-android/", syncMethod: "Manual" },
  };

  function resolvePartner(deviceName: string, explicit?: string): string {
    if (explicit && PARTNER_DEFAULTS[explicit]) return explicit;
    const lower = deviceName.toLowerCase();
    if (lower.includes("oura")) return "Oura";
    if (lower.includes("garmin")) return "Garmin Connect";
    if (lower.includes("amazfit") || lower.includes("zepp")) return "Zepp (Amazfit)";
    if (lower.includes("coros")) return "COROS";
    if (lower.includes("suunto")) return "Suunto";
    if (lower.includes("ultrahuman")) return "Ultrahuman";
    if (lower.includes("renpho")) return "Renpho";
    return "Google Fit / Health Connect";
  }

  function buildMergedConnections(): StoredConn[] {
    const hardware = (serverProfile.hardware as string[]) ?? [];
    const customWearables =
      (serverProfile.customWearables as Array<{ name: string; partnerApp: string; syncMethod?: string }>) ?? [];
    const list: StoredConn[] = [];
    for (const dev of hardware) {
      const existing = wearableStatusMap.get(dev.toLowerCase());
      const partnerApp = existing?.partnerApp ?? resolvePartner(dev);
      const defaults = PARTNER_DEFAULTS[partnerApp] ?? PARTNER_DEFAULTS["Google Fit / Health Connect"];
      list.push({
        deviceName: dev,
        partnerApp,
        partnerUrl: defaults.url,
        syncMethod: existing?.syncMethod ?? defaults.syncMethod,
        status: existing?.status ?? "not_connected",
        updatedAt: existing?.updatedAt ?? null,
      });
    }
    for (const cw of customWearables) {
      const existing = wearableStatusMap.get(cw.name.toLowerCase());
      const partnerApp = existing?.partnerApp ?? resolvePartner(cw.name, cw.partnerApp);
      const defaults = PARTNER_DEFAULTS[partnerApp] ?? PARTNER_DEFAULTS["Google Fit / Health Connect"];
      list.push({
        deviceName: cw.name,
        partnerApp,
        partnerUrl: defaults.url,
        syncMethod: existing?.syncMethod ?? cw.syncMethod ?? defaults.syncMethod,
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
          storedConnections: [...wearableStatusMap.values()],
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as {
      deviceName: string;
      partnerApp?: string;
      syncMethod?: string;
      status: "connected" | "not_connected";
    };
    const partnerApp = resolvePartner(body.deviceName, body.partnerApp);
    const defaults = PARTNER_DEFAULTS[partnerApp] ?? PARTNER_DEFAULTS["Google Fit / Health Connect"];
    const saved: StoredConn = {
      deviceName: body.deviceName,
      partnerApp,
      partnerUrl: defaults.url,
      syncMethod: body.syncMethod ?? defaults.syncMethod,
      status: body.status,
      updatedAt: "2026-12-16T15:05:00.000Z",
    };
    wearableStatusMap.set(body.deviceName.toLowerCase(), saved);
    await route.fulfill({
      json: {
        ok: true,
        connection: saved,
        connections: buildMergedConnections(),
        storedConnections: [...wearableStatusMap.values()],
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

  // 1. Onboarding: add custom Fitness equipment, custom Focus area, custom Habit, preset + unlisted Wearables with sync methods.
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

  // Add unlisted Amazfit via quick-fill suggestion -> auto-resolves Zepp (Amazfit) + Health Connect/Apple Health bridge.
  await page.getByTestId("suggest-wearable-amazfit-balance").click();
  await expect(page.getByTestId("add-custom-wearable-partner")).toHaveValue("Zepp (Amazfit)");
  await expect(page.getByTestId("add-custom-wearable-sync-method")).toHaveValue("Health Connect/Apple Health bridge");
  await page.getByTestId("add-custom-wearable-btn").click();

  // Add unlisted Ultrahuman Ring AIR via typing -> auto-resolves Ultrahuman + Webhook.
  await page.getByTestId("add-custom-wearable-input").fill("Ultrahuman Ring AIR");
  await expect(page.getByTestId("add-custom-wearable-partner")).toHaveValue("Ultrahuman");
  await expect(page.getByTestId("add-custom-wearable-sync-method")).toHaveValue("Webhook");
  await page.getByTestId("add-custom-wearable-btn").click();

  // Add unlisted Coros Pace 3 -> auto-resolves COROS + OAuth/API.
  await page.getByTestId("add-custom-wearable-input").fill("Coros Pace 3");
  await expect(page.getByTestId("add-custom-wearable-partner")).toHaveValue("COROS");
  await expect(page.getByTestId("add-custom-wearable-sync-method")).toHaveValue("OAuth/API");
  await page.getByTestId("add-custom-wearable-btn").click();

  // Initiate direct pairing right from the Onboarding Hardware Sync pairing list for Ultrahuman Ring AIR!
  await expect(page.getByTestId("onboarding-wearable-pairing-list")).toBeVisible();
  await expect(page.getByTestId("onboarding-wearable-status-ultrahuman-ring-air")).toHaveText("Not Connected");
  await Promise.all([
    page.waitForResponse((res) => res.url().endsWith("/api/wearables") && res.request().method() === "POST"),
    page.getByTestId("onboarding-wearable-connect-ultrahuman-ring-air").click(),
  ]);
  await expect(page.getByTestId("onboarding-wearable-status-ultrahuman-ring-air")).toHaveText("Connected");
  await expect(page.getByTestId("onboarding-wearable-method-ultrahuman-ring-air")).toHaveText("Webhook");

  // Save questionnaire plan.
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "PATCH"),
    page.getByTestId("onboarding-save-button").click(),
  ]);
  await expect(page.getByRole("status")).toHaveText("Your plan is saved.");

  // 2. User Profile: verify 4 separated sections, per-section Edit links, partner apps, sync methods, and live Connected status from onboarding!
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
  await expect(page.getByTestId("profile-wearable-partner-amazfit-balance")).toContainText("Partner app: Zepp (Amazfit)");
  await expect(page.getByTestId("profile-wearable-partner-coros-pace-3")).toContainText("Partner app: COROS");
  await expect(page.getByTestId("profile-wearable-partner-ultrahuman-ring-air")).toContainText("Partner app: Ultrahuman");
  await expect(page.getByTestId("profile-wearable-method-ultrahuman-ring-air")).toHaveText("Webhook");
  // Already Connected from direct pairing in Onboarding!
  await expect(page.getByTestId("profile-wearable-status-ultrahuman-ring-air")).toHaveText("Connected");
  await expect(page.getByTestId("profile-wearable-status-oura-ring")).toHaveText("Not Connected");

  // Connect Oura Ring from Profile & switch Amazfit Balance sync method to Manual -> persists across reload.
  await Promise.all([
    page.waitForResponse((res) => res.url().endsWith("/api/wearables") && res.request().method() === "POST"),
    page.getByTestId("profile-wearable-connect-oura-ring").click(),
  ]);
  await expect(page.getByTestId("profile-wearable-status-oura-ring")).toHaveText("Connected");

  await Promise.all([
    page.waitForResponse((res) => res.url().endsWith("/api/wearables") && res.request().method() === "POST"),
    page.getByTestId("profile-wearable-method-select-amazfit-balance").selectOption("Manual"),
  ]);
  await expect(page.getByTestId("profile-wearable-method-amazfit-balance")).toHaveText("Manual");

  await page.reload();
  await expect(page.getByTestId("profile-wearable-status-oura-ring")).toHaveText("Connected");
  await expect(page.getByTestId("profile-wearable-status-ultrahuman-ring-air")).toHaveText("Connected");
  await expect(page.getByTestId("profile-wearable-method-amazfit-balance")).toHaveText("Manual");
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

  // 5. Confirm synced custom additions + mobile layout (zero horizontal overflow at 375px) on /profile & /onboarding.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/profile");
  await expect(page.getByTestId("profile-section-fitness")).toContainText("Rotator Cuff");
  await expect(page.getByTestId("profile-custom-habit-custom-read-20-pages")).toHaveText("Read 20 pages");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  await page.goto("/onboarding");
  await expect(page.getByTestId("onboarding-wearable-status-oura-ring")).toHaveText("Connected");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});
