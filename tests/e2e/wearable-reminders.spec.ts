import { expect, test } from "@playwright/test";

test("wearable connection reminder triggers on first dashboard entry, re-prompts every 5 openings, supports Don't remind me again + Settings re-enable, and stops when all connected", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-16T15:00:00.000Z") });

  const serverState = {
    appOpenCount: 0,
    wearablePromptShownFirst: false,
    wearableRemindersDisabled: false,
    lastPromptOpenCount: 0,
    updatedAt: null as string | null,
  };

  const serverConnections = [
    {
      deviceName: "Garmin Connect",
      partnerApp: "Garmin Connect",
      partnerUrl: "https://connect.garmin.com/modern/",
      syncMethod: "OAuth/API",
      status: "not_connected" as "connected" | "not_connected",
      supported: true,
      unsupportedAlert: null,
      updatedAt: null as string | null,
    },
    {
      deviceName: "Oura Ring",
      partnerApp: "Oura",
      partnerUrl: "https://cloud.ouraring.com/",
      syncMethod: "OAuth/API",
      status: "not_connected" as "connected" | "not_connected",
      supported: true,
      unsupportedAlert: null,
      updatedAt: null as string | null,
    },
  ];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "rem-user-1", email: "alex@example.test", displayName: "Alex Rivera" } } }),
  );
  await page.route("**/api/profile", (route) =>
    route.fulfill({
      json: {
        profile: {
          displayName: "Alex Rivera",
          bio: "",
          avatar: { kind: "preset", presetId: "wolf-forest" },
          updatedAt: null,
        },
      },
    }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        timeFormat: "12h",
        profileVersion: 1,
        onboardingProfile: {
          workoutDays: 3,
          targetZones: ["Chest", "Back"],
          hardware: ["Garmin Connect", "Oura Ring"],
          fastingWindow: "Standard",
          groceryBudget: "Moderate",
          groceryStores: ["Trader Joe's"],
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
  await page.route("**/api/wearables/reminders", async (route) => {
    const method = route.request().method();
    const unconnected = serverConnections.filter((c) => c.status !== "connected");
    if (method === "GET") {
      await route.fulfill({
        json: {
          authenticated: true,
          state: { ...serverState },
          connections: serverConnections,
          unconnectedWearables: unconnected,
          shouldPrompt: false,
        },
      });
      return;
    }

    const body = route.request().postDataJSON() as {
      action?: string;
      wearableRemindersDisabled?: boolean;
    };

    if (body.action === "app_open") {
      serverState.appOpenCount += 1;
      let shouldPrompt = false;
      if (unconnected.length > 0 && !serverState.wearableRemindersDisabled) {
        if (!serverState.wearablePromptShownFirst) {
          shouldPrompt = true;
          serverState.wearablePromptShownFirst = true;
          serverState.lastPromptOpenCount = serverState.appOpenCount;
        } else if (serverState.appOpenCount - serverState.lastPromptOpenCount >= 5) {
          shouldPrompt = true;
          serverState.lastPromptOpenCount = serverState.appOpenCount;
        }
      }
      serverState.updatedAt = "2026-12-16T15:00:00.000Z";
      await route.fulfill({
        json: {
          ok: true,
          state: { ...serverState },
          shouldPrompt,
          connections: serverConnections,
          unconnectedWearables: unconnected,
        },
      });
      return;
    }

    if (typeof body.wearableRemindersDisabled === "boolean") {
      serverState.wearableRemindersDisabled = body.wearableRemindersDisabled;
    } else if (body.action === "disable") {
      serverState.wearableRemindersDisabled = true;
    } else if (body.action === "enable") {
      serverState.wearableRemindersDisabled = false;
    }
    serverState.updatedAt = "2026-12-16T15:05:00.000Z";
    await route.fulfill({
      json: {
        ok: true,
        state: { ...serverState },
        shouldPrompt: false,
        connections: serverConnections,
        unconnectedWearables: unconnected,
      },
    });
  });
  await page.route("**/api/wearables", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          authenticated: true,
          connections: serverConnections,
          storedConnections: serverConnections,
          reminderState: { ...serverState },
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as { deviceName: string; status: "connected" | "not_connected" };
    const found = serverConnections.find((c) => c.deviceName.toLowerCase() === body.deviceName.toLowerCase());
    if (found) {
      found.status = body.status;
      found.updatedAt = "2026-12-16T15:10:00.000Z";
    }
    await route.fulfill({
      json: {
        ok: true,
        connection: found,
        connections: serverConnections,
        storedConnections: serverConnections,
      },
    });
  });
  await page.route("**/api/wearables/sync**", (route) => route.fulfill({ json: { snapshots: [] } }));
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { timezone: "UTC", logs: [] } }));
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events", (route) => route.fulfill({ json: { googleConnected: false, appointments: [] } }));
  await page.route("**/api/sleep**", (route) => route.fulfill({ json: { logs: [], latestLog: null } }));
  await page.route("**/api/workouts**", (route) =>
    route.fulfill({ json: { frequency: 3, week: 1, experience: "Intermediate", activities: [] } }),
  );

  // 1. First dashboard entry (open #1): prompt appears with device name, partner app, and direct connect buttons!
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const prompt = page.getByTestId("wearable-reminder-prompt");
  await expect(prompt).toBeVisible();
  await expect(page.getByTestId("reminder-device-garmin-connect")).toContainText("Garmin Connect");
  await expect(page.getByTestId("reminder-device-oura-ring")).toContainText("Partner app: Oura");
  await expect(page.getByTestId("reminder-connect-garmin-connect")).toBeVisible();
  await expect(page.getByTestId("reminder-portal-oura-ring")).toHaveAttribute("href", "https://cloud.ouraring.com/");

  // Connect Garmin Connect directly from the reminder prompt; Oura Ring remains unconnected.
  await Promise.all([
    page.waitForResponse((res) => res.url().endsWith("/api/wearables") && res.request().method() === "POST"),
    page.getByTestId("reminder-connect-garmin-connect").click(),
  ]);
  await expect(page.getByTestId("reminder-device-garmin-connect")).toHaveCount(0);
  await expect(page.getByTestId("reminder-device-oura-ring")).toBeVisible();
  await page.getByTestId("wearable-reminder-dismiss").click();
  await expect(prompt).toHaveCount(0);

  // 2. Opens #2, #3, #4, #5: must NOT re-prompt yet.
  for (let open = 2; open <= 5; open++) {
    const req = page.waitForResponse(
      (res) => res.url().includes("/api/wearables/reminders") && res.request().method() === "POST",
    );
    await page.reload();
    await req;
    expect(serverState.appOpenCount).toBe(open);
    await expect(prompt).toHaveCount(0);
  }

  // 3. Open #6 (5 openings after open #1): MUST re-prompt for remaining unconnected Oura Ring!
  const open6Res = page.waitForResponse(
    (res) => res.url().includes("/api/wearables/reminders") && res.request().method() === "POST",
  );
  await page.reload();
  await open6Res;
  expect(serverState.appOpenCount).toBe(6);
  await expect(prompt).toBeVisible();
  await expect(page.getByTestId("reminder-device-oura-ring")).toBeVisible();

  // 4. Click "Don't remind me again" -> persists wearable_reminders_disabled = true and suppresses even after 5+ openings.
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/wearables/reminders") && res.request().method() === "POST"),
    page.getByTestId("wearable-reminder-opt-out").click(),
  ]);
  expect(serverState.wearableRemindersDisabled).toBe(true);
  await expect(prompt).toHaveCount(0);

  // Simulate 5 more openings (7..11) -> stays suppressed!
  serverState.appOpenCount = 10;
  const open11Res = page.waitForResponse(
    (res) => res.url().includes("/api/wearables/reminders") && res.request().method() === "POST",
  );
  await page.reload();
  await open11Res;
  await expect(prompt).toHaveCount(0);

  // 5. Settings toggle: verify Reminders disabled, re-enable it, and confirm dashboard prompts again on next open!
  await page.goto("/settings");
  await expect(page.getByTestId("wearable-reminders-status-label")).toHaveText("Reminders disabled");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/wearables/reminders") && res.request().method() === "PATCH"),
    page.getByTestId("wearable-reminders-toggle").check(),
  ]);
  expect(serverState.wearableRemindersDisabled).toBe(false);
  await expect(page.getByTestId("wearable-reminders-status-label")).toHaveText("Reminders enabled");

  // Return to dashboard -> prompt appears again because >= 5 openings elapsed since lastPromptOpenCount (6)
  await page.goto("/");
  await expect(prompt).toBeVisible();

  // 6. Connect the last remaining wearable (Oura Ring) -> prompt auto-closes & all-connected stop condition blocks future prompts!
  await Promise.all([
    page.waitForResponse((res) => res.url().endsWith("/api/wearables") && res.request().method() === "POST"),
    page.getByTestId("reminder-connect-oura-ring").click(),
  ]);
  await expect(prompt).toHaveCount(0);

  // Advance 5 more openings -> stays closed because ALL chosen wearables are Connected!
  serverState.appOpenCount += 5;
  const afterAllConnected = page.waitForResponse(
    (res) => res.url().includes("/api/wearables/reminders") && res.request().method() === "POST",
  );
  await page.reload();
  await afterAllConnected;
  await expect(prompt).toHaveCount(0);
});
