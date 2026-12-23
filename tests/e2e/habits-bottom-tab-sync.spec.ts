import { expect, test } from "@playwright/test";

test("Dedicated bottom nav Habits tab routes to /habits and syncs dynamic habit creation & removal two-way with Onboarding via /api/habits", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });

  type CustomHabit = { key: string; label: string };
  let serverCustomHabits: CustomHabit[] = [];
  let serverProfile: Record<string, unknown> = {
    workoutDays: 3,
    customHabits: [],
  };

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "habit-sync-user", email: "elena@example.test", displayName: "Elena Cruz" } } }),
  );
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: null } }));
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], snapshots: [], reminders: null } }),
  );
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events**", (route) =>
    route.fulfill({ json: { googleConnected: false, appointments: [] } }),
  );
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          notificationMethod: "in-app",
          cycleStartDate: "2026-12-01",
          profileVersion: 1,
          onboardingProfile: { ...serverProfile, customHabits: serverCustomHabits },
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as { onboardingProfile?: Record<string, unknown> };
    if (body?.onboardingProfile) {
      serverProfile = body.onboardingProfile;
      if (Array.isArray(body.onboardingProfile.customHabits)) {
        serverCustomHabits = body.onboardingProfile.customHabits as CustomHabit[];
      }
    }
    await route.fulfill({ json: { ok: true, profileVersion: 2, onboardingProfile: serverProfile } });
  });

  let postCreateCount = 0;
  let deleteRemoveCount = 0;

  await page.route("**/api/habits**", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      await route.fulfill({
        json: {
          timezone: "UTC",
          todayKey: "2026-12-22",
          logs: [],
          customHabits: serverCustomHabits,
        },
      });
      return;
    }
    if (method === "POST") {
      const body = route.request().postDataJSON() as { action?: string; habitKey?: string; label?: string };
      if (body.action === "create_habit" && body.label) {
        postCreateCount += 1;
        const key = body.habitKey || `custom-${body.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
        if (!serverCustomHabits.some((h) => h.key === key)) {
          serverCustomHabits = [...serverCustomHabits, { key, label: body.label }];
        }
        await route.fulfill({ status: 201, json: { ok: true, habit: { key, label: body.label }, customHabits: serverCustomHabits } });
        return;
      }
      await route.fulfill({ json: { ok: true, logs: [] } });
      return;
    }
    if (method === "DELETE") {
      deleteRemoveCount += 1;
      const url = new URL(route.request().url());
      const habitKey = url.searchParams.get("habitKey") || "";
      serverCustomHabits = serverCustomHabits.filter((h) => h.key !== habitKey);
      await route.fulfill({ json: { ok: true, removedKey: habitKey, customHabits: serverCustomHabits } });
      return;
    }
    await route.continue();
  });

  // 1. Start on Dashboard -> verify dedicated Habits tab in bottom navigation bar & route cleanly
  await page.goto("/");
  const bottomNav = page.getByTestId("bottom-navigation");
  await expect(bottomNav).toBeVisible();
  const habitTab = page.getByTestId("bottom-tab-habits");
  await expect(habitTab).toBeVisible();
  await expect(habitTab).toHaveText("Habits");

  await habitTab.click();
  await expect(page).toHaveURL(/\/habits$/);
  await expect(habitTab).toHaveAttribute("aria-current", "page");

  // Zero horizontal overflow with the added Habits bottom tab
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(mobileOverflow).toBeLessThanOrEqual(1);

  // 2. Onboarding -> create "Evening Foam Roll" -> persists via POST /api/habits
  await page.goto("/onboarding");
  await page.getByTestId("add-custom-habit-input").fill("Evening Foam Roll");
  await page.getByTestId("add-custom-habit-btn").click();
  await expect(page.getByTestId("onboarding-custom-habit-chip")).toContainText("Evening Foam Roll");
  await expect.poll(() => postCreateCount).toBe(1);

  // 3. Navigate via dedicated bottom nav Habits tab -> "Evening Foam Roll" appears immediately in Habits
  await page.getByTestId("bottom-tab-habits").click();
  await expect(page).toHaveURL(/\/habits$/);
  await expect(page.getByTestId("habits-custom-list")).toContainText("Evening Foam Roll");

  // 4. Inside Habits -> create "Cold Plunge" & remove "Evening Foam Roll" -> persists to /api/habits
  await page.getByTestId("habits-add-custom-input").fill("Cold Plunge");
  await page.getByTestId("habits-add-custom-btn").click();
  await expect(page.getByTestId("habits-custom-list")).toContainText("Cold Plunge");
  await expect.poll(() => postCreateCount).toBe(2);

  await page.getByRole("button", { name: "Remove custom habit Evening Foam Roll" }).click();
  await expect(page.getByTestId("habits-custom-list")).not.toContainText("Evening Foam Roll");
  await expect.poll(() => deleteRemoveCount).toBe(1);

  // 5. Return to /onboarding -> "Cold Plunge" is present and "Evening Foam Roll" is gone
  await page.goto("/onboarding");
  await expect(page.getByTestId("onboarding-custom-habit-chip")).toHaveCount(1);
  await expect(page.getByTestId("onboarding-custom-habit-chip")).toContainText("Cold Plunge");

  // 6. Remove "Cold Plunge" inside Onboarding -> verify removed in /habits via bottom nav tab
  await page.getByRole("button", { name: "Remove custom habit Cold Plunge" }).click();
  await expect(page.getByTestId("onboarding-custom-habit-chip")).toHaveCount(0);
  await expect.poll(() => deleteRemoveCount).toBe(2);

  await page.getByTestId("bottom-tab-habits").click();
  await expect(page).toHaveURL(/\/habits$/);
  await expect(page.getByTestId("habits-custom-list")).toHaveCount(0);
});
