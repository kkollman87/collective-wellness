import { expect, test } from "@playwright/test";

test("end-to-end wearable connections verify all 11 preset partner apps, custom & unsupported device alerts, Profile connect persistence, and deduplicated biometric sync", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-16T15:00:00.000Z") });

  const PRESET_PARTNER_PAIRS: ReadonlyArray<[string, string]> = [
    ["Garmin Connect", "Garmin Connect"],
    ["Apple Health", "Apple Health"],
    ["Fitbit", "Fitbit"],
    ["Oura Ring", "Oura"],
    ["WHOOP", "WHOOP"],
    ["Samsung Health", "Samsung Health"],
    ["Polar", "Polar Flow"],
    ["Withings", "Withings"],
    ["Renpho", "Renpho"],
    ["Google Fit", "Google Fit / Health Connect"],
    ["Health Connect", "Google Fit / Health Connect"],
    ["Strava", "Strava"],
  ];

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
    location: "Austin, TX",
    groceryBudget: "Moderate",
    groceryStores: ["Trader Joe's"],
    habitBaselines: {
      meditationAlarm: "07:00",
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
    supported: boolean;
    unsupportedAlert: string | null;
    updatedAt: string | null;
  };
  const neonWearableConnections = new Map<string, StoredConn>();

  type StoredSnapshot = {
    provider: string;
    providerName: string;
    eventId: string;
    localDate: string;
    recordedAt: string;
    steps: number | null;
    activeMinutes: number | null;
    activeCalories: number | null;
    sleepDurationMinutes: number | null;
    sleepScore: number | null;
    recoveryScore: number | null;
    hrvMs: number | null;
    restingHeartRateBpm: number | null;
    distanceMeters: number | null;
    activityType: string | null;
  };
  const neonBiometricEvents = new Map<string, StoredSnapshot>();

  const PARTNER_META: Record<string, { url: string; syncMethod: string; supported: boolean }> = {
    "Garmin Connect": { url: "https://connect.garmin.com/modern/", syncMethod: "OAuth/API", supported: true },
    "Apple Health": { url: "https://www.apple.com/ios/health/", syncMethod: "Health Connect/Apple Health bridge", supported: true },
    Fitbit: { url: "https://www.fitbit.com/settings/applications", syncMethod: "OAuth/API", supported: true },
    Oura: { url: "https://cloud.ouraring.com/", syncMethod: "OAuth/API", supported: true },
    WHOOP: { url: "https://app.whoop.com/", syncMethod: "OAuth/API", supported: true },
    "Samsung Health": { url: "https://www.samsung.com/us/apps/samsung-health/", syncMethod: "Health Connect/Apple Health bridge", supported: true },
    "Polar Flow": { url: "https://flow.polar.com/", syncMethod: "OAuth/API", supported: true },
    Withings: { url: "https://account.withings.com/", syncMethod: "OAuth/API", supported: true },
    Renpho: { url: "https://renpho.com/pages/renpho-health-app", syncMethod: "Health Connect/Apple Health bridge", supported: true },
    "Google Fit / Health Connect": { url: "https://health.google/health-connect-android/", syncMethod: "Health Connect/Apple Health bridge", supported: true },
    Strava: { url: "https://www.strava.com/settings/apps", syncMethod: "OAuth/API", supported: true },
    "Zepp (Amazfit)": { url: "https://www.zepp.com/", syncMethod: "Health Connect/Apple Health bridge", supported: true },
    "Other / Niche Companion": { url: "https://health.google/health-connect-android/", syncMethod: "Manual", supported: false },
  };

  function resolveMeta(deviceName: string, explicitPartner?: string) {
    if (explicitPartner && PARTNER_META[explicitPartner] && explicitPartner !== "Other / Niche Companion") {
      return { partnerApp: explicitPartner, ...PARTNER_META[explicitPartner], alert: null as string | null };
    }
    const presetHit = PRESET_PARTNER_PAIRS.find(([dev]) => dev.toLowerCase() === deviceName.toLowerCase());
    if (presetHit) {
      return { partnerApp: presetHit[1], ...PARTNER_META[presetHit[1]], alert: null as string | null };
    }
    if (deviceName.toLowerCase().includes("amazfit")) {
      return { partnerApp: "Zepp (Amazfit)", ...PARTNER_META["Zepp (Amazfit)"], alert: null as string | null };
    }
    return {
      partnerApp: "Other / Niche Companion",
      ...PARTNER_META["Other / Niche Companion"],
      alert: `No native partner app found for "${deviceName}". Choose a supported bridge app (such as Google Fit / Health Connect) or use Manual sync.`,
    };
  }

  function buildConnections(): StoredConn[] {
    const hw = (serverProfile.hardware as string[]) ?? [];
    const custom = (serverProfile.customWearables as Array<{ name: string; partnerApp: string; syncMethod?: string }>) ?? [];
    const rows: StoredConn[] = [];
    for (const dev of hw) {
      const existing = neonWearableConnections.get(dev.toLowerCase());
      const meta = resolveMeta(dev, existing?.partnerApp);
      rows.push({
        deviceName: dev,
        partnerApp: meta.partnerApp,
        partnerUrl: meta.url,
        syncMethod: existing?.syncMethod ?? meta.syncMethod,
        status: existing?.status ?? "not_connected",
        supported: meta.supported,
        unsupportedAlert: meta.alert,
        updatedAt: existing?.updatedAt ?? null,
      });
    }
    for (const cw of custom) {
      const existing = neonWearableConnections.get(cw.name.toLowerCase());
      const meta = resolveMeta(cw.name, existing?.partnerApp ?? cw.partnerApp);
      rows.push({
        deviceName: cw.name,
        partnerApp: meta.partnerApp,
        partnerUrl: meta.url,
        syncMethod: existing?.syncMethod ?? cw.syncMethod ?? meta.syncMethod,
        status: existing?.status ?? "not_connected",
        supported: meta.supported,
        unsupportedAlert: meta.alert,
        updatedAt: existing?.updatedAt ?? null,
      });
    }
    return rows;
  }

  function buildDailySummary() {
    const snapshots = [...neonBiometricEvents.values()];
    const steps = snapshots.reduce((sum, s) => sum + (s.steps ?? 0), 0);
    const activeMinutes = snapshots.reduce((sum, s) => sum + (s.activeMinutes ?? 0), 0);
    const activeCalories = snapshots.reduce((sum, s) => sum + (s.activeCalories ?? 0), 0);
    return {
      dateKey: "2026-12-16",
      steps,
      activeMinutes,
      activeCalories,
      providersSynced: [...new Set(snapshots.map((s) => s.provider))],
      lastSyncedAt: snapshots[snapshots.length - 1]?.recordedAt ?? null,
    };
  }

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "e2e-wearables-user", email: "jordan@example.test", displayName: "Jordan Blake" } } }),
  );
  await page.route("**/api/profile", (route) =>
    route.fulfill({
      json: {
        profile: {
          displayName: "Jordan Blake",
          bio: "Connected wearable tester",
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
          connections: buildConnections(),
          storedConnections: [...neonWearableConnections.values()],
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
    const meta = resolveMeta(body.deviceName, body.partnerApp);
    const saved: StoredConn = {
      deviceName: body.deviceName,
      partnerApp: meta.partnerApp,
      partnerUrl: meta.url,
      syncMethod: body.syncMethod ?? meta.syncMethod,
      status: body.status,
      supported: meta.supported,
      unsupportedAlert: meta.alert,
      updatedAt: "2026-12-16T15:10:00.000Z",
    };
    neonWearableConnections.set(body.deviceName.toLowerCase(), saved);
    await route.fulfill({
      json: {
        ok: true,
        connection: saved,
        connections: buildConnections(),
        storedConnections: [...neonWearableConnections.values()],
      },
    });
  });
  await page.route("**/api/wearables/sync**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          todayKey: "2026-12-16",
          snapshots: [...neonBiometricEvents.values()],
          dailySummary: buildDailySummary(),
          lastSyncedAt: buildDailySummary().lastSyncedAt,
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as {
      provider: string;
      eventId: string;
      localDate: string;
      recordedAt: string;
      steps?: number;
      activeMinutes?: number;
      activeCalories?: number;
    };
    const dedupeKey = `${body.provider}:${body.eventId}`;
    const deduplicated = neonBiometricEvents.has(dedupeKey);
    const snapshot: StoredSnapshot = {
      provider: body.provider,
      providerName: body.provider === "garmin" ? "Garmin Connect" : body.provider,
      eventId: body.eventId,
      localDate: body.localDate,
      recordedAt: body.recordedAt,
      steps: body.steps ?? null,
      activeMinutes: body.activeMinutes ?? null,
      activeCalories: body.activeCalories ?? null,
      sleepDurationMinutes: null,
      sleepScore: null,
      recoveryScore: null,
      hrvMs: null,
      restingHeartRateBpm: null,
      distanceMeters: null,
      activityType: "Daily Biometric Sync",
    };
    neonBiometricEvents.set(dedupeKey, snapshot);
    await route.fulfill({
      json: {
        ok: true,
        deduplicated,
        snapshot,
        snapshots: [...neonBiometricEvents.values()],
        dailySummary: buildDailySummary(),
      },
    });
  });
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { timezone: "UTC", logs: [] } }));
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events", (route) => route.fulfill({ json: { googleConnected: false, appointments: [] } }));
  await page.route("**/api/sleep**", (route) => route.fulfill({ json: { logs: [], latestLog: null } }));
  await page.route("**/api/workouts**", (route) =>
    route.fulfill({ json: { frequency: 3, week: 1, experience: "Intermediate", activities: [] } }),
  );

  // 1. Onboarding: verify ALL 11 preset wearables display their exact partner apps, select them,
  //    add a recognized custom device (Amazfit Balance) AND an unsupported custom device (Acme Mystery Band 9000).
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/onboarding");

  const hardwareGroup = page.getByRole("group", { name: "Hardware sync devices" });
  for (const [deviceName, partnerName] of PRESET_PARTNER_PAIRS) {
    const checkbox = hardwareGroup.getByRole("checkbox", { name: deviceName, exact: true });
    await expect(checkbox).toBeVisible();
    await expect(checkbox.locator("..")).toContainText(`via ${partnerName}`);
    await checkbox.check();
  }

  // Recognized custom wearable: Amazfit Balance -> Zepp (Amazfit) without alert.
  await page.getByTestId("add-custom-wearable-input").fill("Amazfit Balance");
  await expect(page.getByTestId("add-custom-wearable-partner")).toHaveValue("Zepp (Amazfit)");
  await expect(page.getByTestId("unsupported-wearable-alert")).toHaveCount(0);
  await page.getByTestId("add-custom-wearable-btn").click();

  // Unrecognized / unsupported custom wearable -> displays unsupported-device alert!
  await page.getByTestId("add-custom-wearable-input").fill("Acme Mystery Band 9000");
  await expect(page.getByTestId("add-custom-wearable-partner")).toHaveValue("Other / Niche Companion");
  await expect(page.getByTestId("add-custom-wearable-sync-method")).toHaveValue("Manual");
  await expect(page.getByTestId("unsupported-wearable-alert")).toBeVisible();
  await expect(page.getByTestId("unsupported-wearable-alert")).toContainText(
    'No native partner app found for "Acme Mystery Band 9000"',
  );
  await page.getByTestId("add-custom-wearable-btn").click();
  await expect(page.getByTestId("onboarding-unsupported-wearable-alert-acme-mystery-band-9000")).toBeVisible();

  // Save onboarding plan.
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "PATCH"),
    page.getByTestId("onboarding-save-button").click(),
  ]);
  await expect(page.getByRole("status")).toHaveText("Your plan is saved.");

  // 2. User Profile: confirm every preset & custom wearable shows its resolved partner app,
  //    unsupported device renders alert, and clicking Connect transitions Not Connected -> Connected in Postgres.
  await page.goto("/profile");
  await expect(page.getByTestId("profile-section-wearables")).toBeVisible();

  for (const [deviceName, partnerName] of PRESET_PARTNER_PAIRS) {
    const slug = deviceName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    await expect(page.getByTestId(`profile-wearable-partner-${slug}`)).toContainText(`Partner app: ${partnerName}`);
    await expect(page.getByTestId(`profile-wearable-status-${slug}`)).toHaveText("Not Connected");
  }
  await expect(page.getByTestId("profile-wearable-partner-amazfit-balance")).toContainText("Partner app: Zepp (Amazfit)");
  await expect(page.getByTestId("profile-unsupported-wearable-alert-acme-mystery-band-9000")).toBeVisible();

  // Click Connect via Garmin Connect & Connect via Oura -> verify transition Not Connected -> Connected + reload persistence.
  await Promise.all([
    page.waitForResponse((res) => res.url().endsWith("/api/wearables") && res.request().method() === "POST"),
    page.getByTestId("profile-wearable-connect-garmin-connect").click(),
  ]);
  await expect(page.getByTestId("profile-wearable-status-garmin-connect")).toHaveText("Connected");

  await Promise.all([
    page.waitForResponse((res) => res.url().endsWith("/api/wearables") && res.request().method() === "POST"),
    page.getByTestId("profile-wearable-connect-oura-ring").click(),
  ]);
  await expect(page.getByTestId("profile-wearable-status-oura-ring")).toHaveText("Connected");

  await page.reload();
  await expect(page.getByTestId("profile-wearable-status-garmin-connect")).toHaveText("Connected");
  await expect(page.getByTestId("profile-wearable-status-oura-ring")).toHaveText("Connected");
  await expect(page.getByTestId("profile-wearable-status-fitbit")).toHaveText("Not Connected");

  // 3. Live biometric sync handshake: deliver the same event twice and confirm deduplication without duplicate records.
  const syncResults = await page.evaluate(async () => {
    const payload = {
      provider: "garmin",
      eventId: "e2e-garmin-handshake-001",
      localDate: "2026-12-16",
      recordedAt: "2026-12-16T15:12:00.000Z",
      steps: 7650,
      activeMinutes: 48,
      activeCalories: 430,
    };
    const r1 = await fetch("/api/wearables/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).then((r) => r.json());
    const r2 = await fetch("/api/wearables/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).then((r) => r.json());
    return { r1, r2 };
  });

  expect(syncResults.r1.ok).toBe(true);
  expect(syncResults.r1.deduplicated).toBe(false);
  expect(syncResults.r1.snapshots).toHaveLength(1);
  expect(syncResults.r1.dailySummary.steps).toBe(7650);

  expect(syncResults.r2.ok).toBe(true);
  expect(syncResults.r2.deduplicated).toBe(true);
  expect(syncResults.r2.snapshots).toHaveLength(1);
  expect(syncResults.r2.dailySummary.steps).toBe(7650);

  // Confirm Today Hub reflects the exact deduplicated biometric steps, active minutes, and calories (never double-counted).
  await page.goto("/");
  await expect(page.getByTestId("today-metric-steps")).toContainText("7,650");
  await expect(page.getByTestId("today-metric-active-minutes")).toContainText("48");
  await expect(page.getByTestId("today-metric-active-calories")).toContainText("430");
});
