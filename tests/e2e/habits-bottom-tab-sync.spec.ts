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
    if (method === "PATCH") {
      const body = route.request().postDataJSON() as { action?: string; habitKey?: string; label?: string };
      if (body.action === "rename_habit" && body.habitKey && body.label) {
        serverCustomHabits = serverCustomHabits.map((h) =>
          h.key === body.habitKey ? { ...h, label: body.label! } : h,
        );
        await route.fulfill({
          json: { ok: true, habit: { key: body.habitKey, label: body.label }, customHabits: serverCustomHabits },
        });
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

test("Interactive custom habit quick-add, validation, 7-day Neon check-in streaks, Undo delete, and questionnaire sync", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });

  type CustomHabit = { key: string; label: string };
  type HabitLog = { habitKey: string; localDate: string; completed: boolean; updatedAt: string };
  let serverCustomHabits: CustomHabit[] = [];
  let serverLogs: HabitLog[] = [];
  let serverProfile: Record<string, unknown> = {
    workoutDays: 3,
    customHabits: [],
  };

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "habit-interactive-user", email: "maya@example.test", displayName: "Maya Lin" } } }),
  );
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: null } }));
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], snapshots: [], reminders: null } }),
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

  await page.route("**/api/habits**", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      await route.fulfill({
        json: {
          timezone: "UTC",
          todayKey: "2026-12-22",
          logs: serverLogs,
          customHabits: serverCustomHabits,
        },
      });
      return;
    }
    if (method === "POST") {
      const body = route.request().postDataJSON() as {
        action?: string;
        habitKey?: string;
        label?: string;
        localDate?: string;
        completed?: boolean;
      };
      if (body.action === "create_habit" && body.label) {
        const key = body.habitKey || `custom-${body.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
        if (!serverCustomHabits.some((h) => h.key === key)) {
          serverCustomHabits = [...serverCustomHabits, { key, label: body.label }];
        }
        await route.fulfill({
          status: 201,
          json: { ok: true, habit: { key, label: body.label }, customHabits: serverCustomHabits },
        });
        return;
      }
      if (body.habitKey && body.localDate) {
        const nextRow: HabitLog = {
          habitKey: body.habitKey,
          localDate: body.localDate,
          completed: Boolean(body.completed),
          updatedAt: new Date().toISOString(),
        };
        serverLogs = [
          ...serverLogs.filter((l) => !(l.habitKey === nextRow.habitKey && l.localDate === nextRow.localDate)),
          nextRow,
        ];
        await route.fulfill({
          json: { ok: true, record: nextRow, logs: serverLogs, customHabits: serverCustomHabits },
        });
        return;
      }
      await route.fulfill({ json: { ok: true, logs: serverLogs } });
      return;
    }
    if (method === "PATCH") {
      const body = route.request().postDataJSON() as { action?: string; habitKey?: string; label?: string };
      if (body.action === "rename_habit" && body.habitKey && body.label) {
        serverCustomHabits = serverCustomHabits.map((h) =>
          h.key === body.habitKey ? { ...h, label: body.label! } : h,
        );
        await route.fulfill({
          json: { ok: true, habit: { key: body.habitKey, label: body.label }, customHabits: serverCustomHabits },
        });
        return;
      }
      await route.fulfill({ json: { ok: true, logs: serverLogs } });
      return;
    }
    if (method === "DELETE") {
      const url = new URL(route.request().url());
      const habitKey = url.searchParams.get("habitKey") || "";
      serverCustomHabits = serverCustomHabits.filter((h) => h.key !== habitKey);
      serverLogs = serverLogs.filter((l) => l.habitKey !== habitKey);
      await route.fulfill({
        json: { ok: true, removedKey: habitKey, customHabits: serverCustomHabits, logs: serverLogs },
      });
      return;
    }
    await route.continue();
  });

  // 1. Open /habits and verify empty-submit validation alert
  await page.goto("/habits");
  await expect(page.getByTestId("habits-custom-count")).toHaveText("0 / 12");
  await page.getByTestId("habits-add-custom-btn").click();
  await expect(page.getByTestId("habits-custom-error")).toContainText("Enter a habit name");

  // 2. Quick-add "10-min Mobility" -> appears in Today list, 7-day grid, and Monthly tracker
  await page.getByTestId("habits-quick-add-custom-10-min-mobility").click();
  await expect(page.getByTestId("habits-custom-count")).toHaveText("1 / 12");
  await expect(page.getByTestId("custom-habit-item-custom-10-min-mobility")).toBeVisible();
  await expect(page.getByTestId("habit-grid-row-custom-10-min-mobility")).toBeVisible();
  await expect(page.getByTestId("monthly-habit-row-custom-10-min-mobility")).toBeVisible();

  // 3. Check off Monday (2026-12-21) in the 7-day grid AND Today (Tuesday 2026-12-22) -> live 2-day streak & monthly count
  await page.getByTestId("habit-grid-toggle-custom-10-min-mobility-monday").click();
  await page.getByRole("checkbox", { name: "Check in 10-min Mobility" }).check();
  await expect(page.getByTestId("streak-current-custom-10-min-mobility")).toHaveText("2 day streak");
  await expect(page.getByTestId("monthly-count-custom-10-min-mobility")).toHaveText("2 / 31 days");

  // 4. Inline rename custom habit inside /habits -> preserves streak & syncs new label to /onboarding!
  await page.getByTestId("habits-edit-custom-custom-10-min-mobility").click();
  await page.getByTestId("habits-rename-input-custom-10-min-mobility").fill("Morning Mobility Flow");
  await page.getByTestId("habits-rename-save-custom-10-min-mobility").click();
  await expect(page.getByTestId("custom-habit-item-custom-10-min-mobility")).toContainText("Morning Mobility Flow");
  await expect(page.getByTestId("streak-current-custom-10-min-mobility")).toHaveText("2 day streak");

  // 5. Delete from weekly grid -> Undo banner restores it seamlessly
  await page.getByTestId("habit-grid-delete-custom-10-min-mobility").click();
  await expect(page.getByTestId("habits-custom-list")).toHaveCount(0);
  await expect(page.getByTestId("habits-undo-banner")).toContainText("Morning Mobility Flow");

  await page.getByTestId("habits-undo-delete-btn").click();
  await expect(page.getByTestId("custom-habit-item-custom-10-min-mobility")).toBeVisible();
  await expect(page.getByTestId("habits-custom-count")).toHaveText("1 / 12");

  // 6. Verify synced in /onboarding questionnaire with renamed label
  await page.goto("/onboarding");
  await expect(page.getByTestId("onboarding-custom-habit-chip")).toContainText("Morning Mobility Flow");

  // 7. Return to /habits, delete permanently, verify zero overflow at 375px and zero orphaned rows across reload & /onboarding
  await page.goto("/habits");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  await page.getByTestId("habits-remove-custom-custom-10-min-mobility").click();
  await expect(page.getByTestId("habits-custom-list")).toHaveCount(0);
  await expect(page.getByTestId("habit-grid-row-custom-10-min-mobility")).toHaveCount(0);
  await expect(page.getByTestId("monthly-habit-row-custom-10-min-mobility")).toHaveCount(0);
  await expect(page.getByTestId("habits-custom-count")).toHaveText("0 / 12");

  // Reload /habits to verify permanent deletion (no orphaned custom habit or streak resurrected)
  await page.reload();
  await expect(page.getByTestId("habits-custom-list")).toHaveCount(0);
  await expect(page.getByTestId("habit-grid-row-custom-10-min-mobility")).toHaveCount(0);
  // Built-in baseline habits remain intact
  await expect(page.getByTestId("habit-card-meditation")).toBeVisible();
  await expect(page.getByTestId("habit-card-hydration")).toBeVisible();

  await page.goto("/onboarding");
  await expect(page.getByTestId("onboarding-custom-habit-chip")).toHaveCount(0);
  // Questionnaire built-in habit baselines remain intact without orphaned records
  await expect(page.getByRole("checkbox", { name: "Meditation" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Hydration" })).toBeVisible();
});
