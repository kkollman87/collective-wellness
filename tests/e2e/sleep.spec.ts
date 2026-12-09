import { expect, test } from "@playwright/test";

test("dedicated /sleep tracker persists sleep score, bedtime/wake time, CPAP, and evening routine and syncs Today Hub sleep card", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-09T14:00:00.000Z") });

  const serverSleepLogs: Array<Record<string, unknown>> = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "sleep-user-1", email: "alex@example.test", displayName: "Alex Rivera" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        profileVersion: 1,
        onboardingProfile: {
          workoutDays: 3,
          hardware: ["Oura Ring"],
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
  await page.route("**/api/sleep**", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      await route.fulfill({
        json: {
          timezone: "UTC",
          todayKey: "2026-12-09",
          logs: serverSleepLogs,
          latestLog: serverSleepLogs[0] ?? null,
        },
      });
      return;
    }
    if (method === "POST") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      const saved = {
        id: `sleep-${body.localDate}`,
        localDate: body.localDate,
        bedtime: body.bedtime,
        wakeTime: body.wakeTime,
        durationMinutes: 495,
        sleepScore: 100,
        scoreBand: "Optimal",
        cpapEnabled: Boolean(body.cpapEnabled),
        cpapUsed: Boolean(body.cpapUsed),
        cpapHours: body.cpapHours ?? null,
        cpapMaskSeal: body.cpapMaskSeal ?? null,
        eveningRoutineCompleted: body.eveningRoutineCompleted ?? [],
        notes: body.notes,
        updatedAt: "2026-12-09T14:05:00.000Z",
      };
      const existingIdx = serverSleepLogs.findIndex((item) => item.localDate === saved.localDate);
      if (existingIdx >= 0) serverSleepLogs[existingIdx] = saved;
      else serverSleepLogs.unshift(saved);
      await route.fulfill({ json: { log: saved, logs: serverSleepLogs } });
      return;
    }
    await route.fulfill({ json: { ok: true } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/sleep");

  // 1. Sleep section renders hero score ring, bedtime/wake inputs, CPAP section, and evening routine.
  await expect(page.getByTestId("sleep-tracker-page")).toBeVisible();
  await expect(page.getByTestId("sleep-hero-ring")).toBeVisible();
  await expect(page.getByTestId("sleep-cpap-section")).toBeVisible();
  await expect(page.getByTestId("sleep-evening-routine")).toBeVisible();

  // 2. Configure bedtime, wake time, CPAP therapy, and evening routine steps and save.
  await page.getByTestId("sleep-bedtime-input").fill("22:30");
  await page.getByTestId("sleep-waketime-input").fill("06:45");
  await page.getByTestId("sleep-cpap-enabled").check();
  await page.getByTestId("sleep-cpap-hours").fill("7.8");
  await page.getByTestId("sleep-cpap-seal-great").click();
  await page.getByTestId("sleep-routine-cpap_mask_fit").check();
  await page.getByTestId("sleep-routine-evening_breathwork").check();

  const saveReq = page.waitForRequest((req) => req.url().includes("/api/sleep") && req.method() === "POST");
  await page.getByTestId("sleep-save-button").click();
  const payload = (await saveReq).postDataJSON() as {
    bedtime: string;
    wakeTime: string;
    cpapEnabled: boolean;
    cpapUsed: boolean;
    cpapHours: number;
    cpapMaskSeal: string;
    eveningRoutineCompleted: string[];
  };
  expect(payload.bedtime).toBe("22:30");
  expect(payload.wakeTime).toBe("06:45");
  expect(payload.cpapEnabled).toBe(true);
  expect(payload.cpapUsed).toBe(true);
  expect(payload.cpapHours).toBe(7.8);
  expect(payload.cpapMaskSeal).toBe("Great");
  expect(payload.eveningRoutineCompleted).toContain("cpap_mask_fit");

  await expect(page.getByTestId("sleep-save-status")).toContainText("8h 15m");
  await expect(page.getByTestId("sleep-log-2026-12-09")).toBeVisible();
  await expect(page.getByTestId("sleep-hero-band")).toHaveText("Optimal");

  // 3. Navigate to Today Hub and verify Today Hub Sleep Card shows score badge, bedtime/wake, duration, and CPAP info.
  await page.goto("/");
  await expect(page.getByTestId("today-sleep-card")).toBeVisible();
  await expect(page.getByTestId("today-sleep-score-badge")).toContainText("Score 100 · Optimal");
  await expect(page.getByTestId("today-sleep-duration")).toHaveText("8h 15m");
  await expect(page.getByTestId("today-sleep-window")).toContainText("10:30 PM → 6:45 AM");
  await expect(page.getByTestId("today-sleep-cpap-badge")).toContainText("CPAP 7.8h · Great seal");

  // 4. Today Hub remains above the fold on 1440x900 with zero vitals section and zero mobile overflow.
  const hubBox = await page.getByTestId("today-workout-hub").boundingBox();
  expect(hubBox).not.toBeNull();
  expect((hubBox?.y ?? 0) + (hubBox?.height ?? 9999)).toBeLessThanOrEqual(900);
  expect((await page.locator("main").textContent()) ?? "").not.toMatch(/\bvitals\b/i);

  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  await page.goto("/sleep");
  await expect(page.getByTestId("sleep-tracker-page")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
