import { expect, test } from "@playwright/test";

test("habits tracker prevents duplicate daily check-ins, persists streaks across reload, and renders valid 10-min meditation links", async ({ page }) => {
  const stored = new Map<string, { habitKey: string; localDate: string; completed: boolean; updatedAt: string }>();
  let postCount = 0;

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-habits-1", email: "alex@example.test", displayName: "Alex Mercer" } } }),
  );
  await page.route("**/api/habits**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          timezone: "America/New_York",
          logs: [...stored.values()],
        },
      });
      return;
    }

    postCount += 1;
    const body = route.request().postDataJSON() as { habitKey: string; localDate: string; completed: boolean };
    const key = `${body.habitKey}:${body.localDate}`;
    const existing = stored.get(key);
    const deduplicated = Boolean(existing && existing.completed === body.completed);
    stored.set(key, {
      habitKey: body.habitKey,
      localDate: body.localDate,
      completed: body.completed,
      updatedAt: new Date().toISOString(),
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    await route.fulfill({
      json: {
        deduplicated,
        logs: [...stored.values()],
      },
    });
  });

  const initialHabits = page.waitForResponse((res) => res.url().includes("/api/habits") && res.request().method() === "GET");
  await page.goto("/habits");
  await initialHabits;

  // Verify embedded 10-minute meditation player and fallback YouTube link.
  const iframeSrc = await page.getByTestId("habit-meditation-iframe").getAttribute("src");
  expect(iframeSrc).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}\?rel=0&modestbranding=1$/);
  const watchHref = await page.getByRole("link", { name: /Watch on YouTube/ }).getAttribute("href");
  expect(watchHref).toMatch(/^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/);

  // Rapidly click "Mark 10-min meditation complete" twice -> in-flight lock prevents duplicate overlapping POSTs.
  const completeBtn = page.getByRole("button", { name: /Mark 10-min meditation complete/ });
  const checkInSaved = page.waitForResponse((res) => res.url().includes("/api/habits") && res.request().method() === "POST");
  await completeBtn.click();
  await completeBtn.click();
  await checkInSaved;

  await expect(page.getByTestId("streak-current-meditation")).toHaveText("1 day streak");
  expect(postCount).toBe(1);

  // Reload and confirm meditation remains checked in with a 1-day streak.
  const reloadHabits = page.waitForResponse((res) => res.url().includes("/api/habits") && res.request().method() === "GET");
  await page.reload();
  await reloadHabits;
  await expect(page.getByRole("checkbox", { name: "Check in Daily meditation" })).toBeChecked();
  await expect(page.getByTestId("streak-current-meditation")).toHaveText("1 day streak");
});

test("mindfulness page renders 3 daily 10-minute players with valid embed URLs and YouTube fallback links", async ({ page }) => {
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
  await page.goto("/mindfulness");

  await expect(page.getByTestId("meditation-video-card")).toHaveCount(3);
  const srcs = await page.getByTestId("meditation-video-iframe").evaluateAll((frames) =>
    frames.map((frame) => frame.getAttribute("src")),
  );
  for (const src of srcs) {
    expect(src).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}\?rel=0&modestbranding=1$/);
  }
  await expect(page.getByTestId("meditation-fallback-link")).toHaveCount(3);
});

test("mindfulness alarm schedules via browser Notification & Android AlarmManager and ICS feed populates Today Hub briefing", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-09T12:00:00.000Z") });

  await page.addInitScript(() => {
    const alarmCalls: Array<{ action: string; hour?: number; minute?: number }> = [];
    const notifications: Array<{ title: string; body?: string }> = [];

    (window as unknown as Record<string, unknown>).__alarmCalls = alarmCalls;
    (window as unknown as Record<string, unknown>).__notifications = notifications;
    (window as unknown as Record<string, unknown>).AndroidAlarmManager = {
      scheduleDailyAlarm: (hour: number, minute: number) => {
        alarmCalls.push({ action: "schedule", hour, minute });
      },
      cancelDailyAlarm: () => {
        alarmCalls.push({ action: "cancel" });
      },
    };
    class FakeNotification {
      static permission = "granted";
      static requestPermission = async () => "granted";
      constructor(title: string, options?: { body?: string }) {
        notifications.push({ title, body: options?.body });
      }
    }
    (window as unknown as Record<string, unknown>).Notification = FakeNotification;
  });

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-cal-1", email: "casey@example.test", displayName: "Casey River" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: { notificationMethod: "in-app", cycleStartDate: "2026-12-01", profileVersion: 1, onboardingProfile: { workoutDays: 3 } },
    }),
  );
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { timezone: "UTC", logs: [] } }));
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events", (route) =>
    route.fulfill({ json: { googleConnected: false, appointments: [] } }),
  );

  await page.goto("/mindfulness");

  // 1. Android AlarmManager & Browser Notification status badges active; setting time schedules alarm.
  await expect(page.getByTestId("android-alarm-status")).toContainText("Connected");
  await page.getByLabel("Reminder time").fill("06:40");
  await expect(page.getByTestId("meditation-alarm-notice")).toContainText("6:40 AM");

  const scheduled = await page.evaluate(
    () => (window as unknown as { __alarmCalls: Array<{ action: string; hour?: number; minute?: number }> }).__alarmCalls,
  );
  expect(scheduled.some((call) => call.action === "schedule" && call.hour === 6 && call.minute === 40)).toBe(true);

  // Trigger test browser notification alert.
  await page.getByTestId("test-meditation-alarm").click();
  const sentNotifs = await page.evaluate(
    () => (window as unknown as { __notifications: Array<{ title: string }> }).__notifications,
  );
  expect(sentNotifs.length).toBeGreaterThanOrEqual(1);

  // 2. Google Calendar OAuth connect link is wired properly.
  await expect(page.getByTestId("google-calendar-connect-link")).toHaveAttribute(
    "href",
    /^\/api\/calendar\/google\/start\?returnTo=/,
  );

  // 3. Parse & sync an ICS calendar feed via /api/calendar/ics -> populates Today Hub briefing list!
  const sampleIcs = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "X-WR-CALNAME:My Work Calendar",
    "BEGIN:VEVENT",
    "UID:ics-e2e-1",
    "SUMMARY:Sports Massage & Recovery",
    "LOCATION:Wellness Studio",
    "DTSTART:20261209T101500",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n");

  await page.getByTestId("ics-paste-toggle").click();
  await page.getByTestId("ics-paste-textarea").fill(sampleIcs);
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/calendar/ics") && res.status() === 200),
    page.getByTestId("parse-ics-text-button").click(),
  ]);
  await expect(page.getByTestId("calendar-synced-preview")).toContainText("Sports Massage & Recovery");

  // Navigate to Today Hub and confirm the synced ICS event and 6:40 AM alarm appear immediately!
  const settingsReady = page.waitForResponse((res) => res.url().includes("/api/settings"));
  await page.goto("/");
  await settingsReady;
  await expect(page.getByTestId("today-meditation-alarm-badge")).toContainText("6:40 AM");
  await expect(page.getByTestId("today-agenda-list")).toContainText("Sports Massage & Recovery");
});

test("interactive Mon-Sun 7-day habits grid displays Today window above, highlights local today column, tracks monthly counts, computes streaks, and persists to localStorage and DB", async ({ page }) => {
  // Wednesday, Dec 9, 2026 UTC -> week is Mon Dec 7 .. Sun Dec 13.
  await page.clock.install({ time: new Date("2026-12-09T14:00:00.000Z") });

  const dbStored = new Map<string, { habitKey: string; localDate: string; completed: boolean; updatedAt: string }>();
  const postedPayloads: Array<{ habitKey: string; localDate: string; completed: boolean }> = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-grid-1", email: "morgan@example.test", displayName: "Morgan Lee" } } }),
  );
  await page.route("**/api/habits**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          timezone: "UTC",
          todayKey: "2026-12-09",
          logs: [...dbStored.values()],
        },
      });
      return;
    }

    const body = route.request().postDataJSON() as { habitKey: string; localDate: string; completed: boolean };
    postedPayloads.push(body);
    const key = `${body.habitKey}:${body.localDate}`;
    dbStored.set(key, {
      habitKey: body.habitKey,
      localDate: body.localDate,
      completed: body.completed,
      updatedAt: new Date().toISOString(),
    });
    await route.fulfill({
      json: {
        deduplicated: false,
        timezone: "UTC",
        todayKey: "2026-12-09",
        logs: [...dbStored.values()],
      },
    });
  });

  const initialGet = page.waitForResponse((res) => res.url().includes("/api/habits") && res.request().method() === "GET");
  await page.goto("/habits");
  await initialGet;

  // 1. Dedicated Today's Habits window appears prominently above the separate 7-day weekly grid window.
  const todayWindow = page.getByTestId("today-habits-window");
  const weeklyWindow = page.getByTestId("habit-weekly-grid-window");
  const monthlyTracker = page.getByTestId("habit-monthly-tracker");
  await expect(todayWindow).toBeVisible();
  await expect(weeklyWindow).toBeVisible();
  await expect(monthlyTracker).toBeVisible();

  const todayBox = await todayWindow.boundingBox();
  const weeklyBox = await weeklyWindow.boundingBox();
  expect(todayBox).not.toBeNull();
  expect(weeklyBox).not.toBeNull();
  expect(todayBox!.y).toBeLessThan(weeklyBox!.y);

  // 2. Weekly grid covers Monday through Sunday with prominent highlight on today's local column (Wednesday).
  const expectedDays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
  for (const dayName of expectedDays) {
    const col = page.getByTestId(`habit-grid-col-${dayName}`);
    await expect(col).toBeVisible();
    await expect(col).toHaveAttribute("data-today", dayName === "wednesday" ? "true" : "false");
  }
  await expect(page.getByTestId("habit-grid-col-wednesday")).toContainText("Today");

  // 3. Toggle Monday, Tuesday, and Wednesday for Hydration baseline -> streak computes 3 days, monthly count updates, Today window syncs.
  for (const dayName of ["monday", "tuesday", "wednesday"] as const) {
    const saved = page.waitForResponse((res) => res.url().includes("/api/habits") && res.request().method() === "POST");
    await page.getByTestId(`habit-grid-toggle-hydration-${dayName}`).click();
    await saved;
  }

  await expect(page.getByTestId("streak-current-hydration")).toHaveText("3 day streak");
  await expect(page.getByTestId("streak-best-hydration")).toContainText("Best: 3");
  await expect(page.getByRole("checkbox", { name: "Check in Hydration baseline" })).toBeChecked();
  await expect(page.getByTestId("today-window-count")).toHaveText("1 / 5 done today");
  await expect(page.getByTestId("monthly-count-hydration")).toHaveText("3 / 31 days");
  await expect(page.getByTestId("monthly-total-count")).toHaveText("3");

  // Confirm DB API payloads and localStorage both persisted all 3 check-ins.
  expect(postedPayloads.map((p) => `${p.habitKey}:${p.localDate}:${p.completed}`)).toEqual([
    "hydration:2026-12-07:true",
    "hydration:2026-12-08:true",
    "hydration:2026-12-09:true",
  ]);
  const storedLocal = await page.evaluate(() => localStorage.getItem("collective-wellness:habit-logs:user-grid-1"));
  expect(storedLocal).toContain("2026-12-07");
  expect(storedLocal).toContain("2026-12-08");
  expect(storedLocal).toContain("2026-12-09");

  // 4. Reload and confirm grid toggles, streak, Today window, and monthly count all hydrate cleanly.
  const reloadGet = page.waitForResponse((res) => res.url().includes("/api/habits") && res.request().method() === "GET");
  await page.reload();
  await reloadGet;
  await expect(page.getByTestId("habit-grid-toggle-hydration-monday")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("habit-grid-toggle-hydration-tuesday")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("habit-grid-toggle-hydration-wednesday")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("streak-current-hydration")).toHaveText("3 day streak");
  await expect(page.getByTestId("monthly-count-hydration")).toHaveText("3 / 31 days");
});
