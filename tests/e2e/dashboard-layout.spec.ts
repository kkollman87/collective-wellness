import { expect, test } from "@playwright/test";

test("modular Samsung Health-inspired Today Hub, Top Menu, and Dashboard Cards render rings, bars, badges, and mini-icons cleanly across 375px-1440px with no vitals section", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-09T14:00:00.000Z") });

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "layout-user-1", email: "riley@example.test", displayName: "Riley Brooks" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        profileVersion: 1,
        onboardingProfile: {
          workoutDays: 3,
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
  await page.route("**/api/habits**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { timezone: "UTC", logs: [] } });
      return;
    }
    const body = route.request().postDataJSON() as { habitKey: string; localDate: string; completed: boolean };
    await route.fulfill({
      json: {
        logs: [{ habitKey: body.habitKey, localDate: body.localDate, completed: body.completed, updatedAt: new Date().toISOString() }],
      },
    });
  });
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events", (route) => route.fulfill({ json: { googleConnected: false, appointments: [] } }));

  await page.setViewportSize({ width: 1440, height: 900 });
  const settingsReady = page.waitForResponse((res) => res.url().includes("/api/settings"));
  await page.goto("/");
  await settingsReady;

  // 1. Top Menu displays illustrated mini-icon buttons for quick-access items.
  const topHeader = page.getByTestId("top-menu-header");
  await expect(topHeader.locator(".nav-pill-icon svg").first()).toBeVisible();

  // 2. Today Hub displays visual progress rings, horizontal bars, and fits above the fold on 1440x900.
  await expect(page.getByTestId("today-workout-ring")).toBeVisible();
  await expect(page.getByTestId("today-workout-hbar")).toBeVisible();
  await expect(page.getByTestId("today-habits-ring")).toHaveAttribute("aria-valuenow", "0");
  await expect(page.getByTestId("today-habits-hbar")).toHaveAttribute("aria-valuenow", "0");

  const hubBox = await page.getByTestId("today-workout-hub").boundingBox();
  expect(hubBox).not.toBeNull();
  expect((hubBox?.y ?? 0) + (hubBox?.height ?? 9999)).toBeLessThanOrEqual(900);

  // 3. Checking a habit reactively updates progress rings and horizontal bars in Today Hub and Dashboard Cards.
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/habits") && res.request().method() === "POST"),
    page.getByRole("checkbox", { name: "Check off Daily meditation" }).check(),
  ]);
  await expect(page.getByTestId("today-habits-ring")).toHaveAttribute("aria-valuenow", "33");
  await expect(page.getByTestId("today-habits-hbar")).toHaveAttribute("aria-valuenow", "33");
  await expect(page.getByTestId("dashboard-ring-habits")).toHaveAttribute("aria-valuenow", "33");

  // 4. Quick-access mini-icon bar and all 6 pillar cards render cleanly with zero vitals section.
  await expect(page.getByTestId("dashboard-quick-access")).toBeVisible();
  for (const id of ["fitness", "habits", "nutrition", "mind", "community", "care"]) {
    await expect(page.getByTestId(`dashboard-card-${id}`)).toBeVisible();
  }
  const pageText = (await page.locator("main").textContent()) ?? "";
  expect(pageText).not.toMatch(/\bvitals\b/i);

  // 5. Collective Wellness brand tokens preserved & zero horizontal overflow across 375px, 768px, 1024px, 1440px.
  const brandTokens = await page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return {
      paper: s.getPropertyValue("--paper").trim(),
      green: s.getPropertyValue("--green").trim(),
      terracotta: s.getPropertyValue("--terracotta").trim(),
    };
  });
  expect(brandTokens).toEqual({ paper: "#fbf4e8", green: "#536a50", terracotta: "#a9473d" });

  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth, `Dashboard at ${width}px`).toBeLessThanOrEqual(overflow.innerWidth);
  }
});
