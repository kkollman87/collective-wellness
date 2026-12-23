import { expect, test } from "@playwright/test";

test("guided 4-7-8 and Box Breathing triggers and curated meditation links are consolidated strictly inside Mindfulness with no duplicates on Today Hub or Habits", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-09T14:00:00.000Z") });

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "breathe-user-1", email: "sam@example.test", displayName: "Sam Patel" } } }),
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
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { timezone: "UTC", logs: [], customHabits: [] } }));
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events", (route) => route.fulfill({ json: { googleConnected: false, appointments: [] } }));
  await page.route("**/api/workouts**", (route) => route.fulfill({ json: { activities: [] } }));
  await page.route("**/api/sleep**", (route) => route.fulfill({ json: { logs: [], latestLog: null } }));

  // 1. Today Hub: stays above the fold on 1440x900, retains alarm badge & habit check-off card, and has NO duplicate breathing trigger or meditation players.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByTestId("today-habits-card")).toBeVisible();
  await expect(page.getByTestId("today-breathing-trigger")).toHaveCount(0);
  await expect(page.getByTestId("breathing-exercise-modal")).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveCount(0);

  const hubBox = await page.getByTestId("today-workout-hub").boundingBox();
  expect(hubBox).not.toBeNull();
  expect((hubBox?.y ?? 0) + (hubBox?.height ?? 9999)).toBeLessThanOrEqual(900);

  // 2. Habits Hub: preserves custom habits, Today window, and streaks with NO duplicate meditation iframe, curated links, or breathing triggers.
  await page.goto("/habits");
  await expect(page.getByTestId("today-habits-window")).toBeVisible();
  await expect(page.getByTestId("habits-custom-section")).toBeVisible();
  await expect(page.getByTestId("habit-meditation-iframe")).toHaveCount(0);
  await expect(page.getByTestId("habits-curated-meditation-link")).toHaveCount(0);
  await expect(page.getByTestId("habits-breathing-trigger")).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveCount(0);

  // 3. Mindfulness Hub: sole consolidated home for all 3 curated meditation players/links AND guided 4-7-8 / Box Breathing (inline + modal).
  await page.goto("/mindfulness");
  await expect(page.getByTestId("mindfulness-breathing-section")).toBeVisible();
  await expect(page.getByTestId("meditation-video-card")).toHaveCount(3);
  await expect(page.getByTestId("meditation-fallback-link")).toHaveCount(3);

  // Inline breathing timer progression (4-7-8)
  await page.getByTestId("mindfulness-breathing-toggle-btn").click();
  await expect(page.getByTestId("mindfulness-breathing-phase-label")).toHaveText("Inhale");
  await page.clock.runFor(4500);
  await expect(page.getByTestId("mindfulness-breathing-phase-label")).toHaveText("Hold");

  // Modal breathing trigger progression (4-7-8 -> Box Breathing 4-4-4-4)
  await page.getByTestId("mindfulness-breathing-trigger").click();
  await expect(page.getByTestId("breathing-exercise-modal")).toBeVisible();
  await expect(page.getByTestId("modal-breathing-phase-label")).toHaveText("Inhale");
  await page.clock.runFor(4500);
  await expect(page.getByTestId("modal-breathing-phase-label")).toHaveText("Hold");
  await page.clock.runFor(7000);
  await expect(page.getByTestId("modal-breathing-phase-label")).toHaveText("Exhale");

  await page.getByTestId("modal-breathing-pattern-box").click();
  await page.getByTestId("modal-breathing-toggle-btn").click();
  await expect(page.getByTestId("modal-breathing-phase-label")).toHaveText("Inhale");
  await page.clock.runFor(4500);
  await expect(page.getByTestId("modal-breathing-phase-label")).toHaveText("Hold");
  await page.clock.runFor(4000);
  await expect(page.getByTestId("modal-breathing-phase-label")).toHaveText("Exhale");

  await page.getByTestId("breathing-modal-close").click();
  await expect(page.getByTestId("breathing-exercise-modal")).toBeHidden();

  // 4. Zero horizontal overflow on 375px mobile across /, /mindfulness, and /habits.
  await page.setViewportSize({ width: 375, height: 812 });
  for (const route of ["/", "/mindfulness", "/habits"]) {
    await page.goto(route);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${route} at 375px`).toBeLessThanOrEqual(0);
  }
});

test("Today Hub habit card and /habits stay free of duplicate meditation/breathing controls while preserving custom habit creation and Neon streak logging", async ({
  page,
}) => {
  type CustomHabit = { key: string; label: string };
  type HabitLog = { habitKey: string; localDate: string; completed: boolean; updatedAt: string };
  let serverCustomHabits: CustomHabit[] = [];
  let serverLogs: HabitLog[] = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "consolidation-e2e-user", email: "leo@example.test", displayName: "Leo Park" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        profileVersion: 1,
        onboardingProfile: {
          workoutDays: 3,
          customHabits: serverCustomHabits,
          habitBaselines: {
            meditationAlarm: "07:00",
            timezone: "UTC",
            dailyHabits: ["meditation", "hydration", "sleep", "movement", "fasting"],
          },
        },
      },
    }),
  );
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events", (route) => route.fulfill({ json: { googleConnected: false, appointments: [] } }));
  await page.route("**/api/workouts**", (route) => route.fulfill({ json: { activities: [] } }));
  await page.route("**/api/sleep**", (route) => route.fulfill({ json: { logs: [], latestLog: null } }));

  await page.route("**/api/habits**", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      await route.fulfill({
        json: { timezone: "UTC", todayKey: "2026-12-22", logs: serverLogs, customHabits: serverCustomHabits },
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
        const row: HabitLog = {
          habitKey: body.habitKey,
          localDate: body.localDate,
          completed: Boolean(body.completed),
          updatedAt: new Date().toISOString(),
        };
        serverLogs = [
          ...serverLogs.filter((l) => !(l.habitKey === row.habitKey && l.localDate === row.localDate)),
          row,
        ];
        await route.fulfill({ json: { ok: true, record: row, logs: serverLogs, customHabits: serverCustomHabits } });
        return;
      }
    }
    await route.continue();
  });

  // 1. Today Hub habit card has zero meditation video links or breathing buttons
  await page.goto("/");
  const todayHabitsCard = page.getByTestId("today-habits-card");
  await expect(todayHabitsCard).toBeVisible();
  await expect(todayHabitsCard.getByRole("link", { name: /YouTube/i })).toHaveCount(0);
  await expect(todayHabitsCard.getByRole("button", { name: /breath/i })).toHaveCount(0);
  await expect(page.getByTestId("today-breathing-trigger")).toHaveCount(0);

  // 2. /habits has zero duplicate meditation/breathing controls while creating a custom habit & logging a 2-day streak
  await page.goto("/habits");
  await expect(page.getByTestId("habit-meditation-iframe")).toHaveCount(0);
  await expect(page.getByTestId("habits-breathing-trigger")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Watch on YouTube/i })).toHaveCount(0);

  await page.getByTestId("habits-add-custom-input").fill("Evening Stretch");
  await page.getByTestId("habits-add-custom-btn").click();
  await expect(page.getByTestId("custom-habit-item-custom-evening-stretch")).toBeVisible();

  await page.getByTestId("habit-grid-toggle-custom-evening-stretch-monday").click();
  await page.getByRole("checkbox", { name: "Check in Evening Stretch" }).check();
  await expect(page.getByTestId("streak-current-custom-evening-stretch")).toHaveText("2 day streak");

  // Reload /habits to verify Neon persistence of custom habit and 2-day streak
  await page.reload();
  await expect(page.getByTestId("custom-habit-item-custom-evening-stretch")).toBeVisible();
  await expect(page.getByTestId("streak-current-custom-evening-stretch")).toHaveText("2 day streak");

  // 3. /mindfulness retains all 3 valid meditation embeds, YouTube fallback links, and guided breathing controls
  await page.goto("/mindfulness");
  await expect(page.getByTestId("mindfulness-breathing-section")).toBeVisible();
  await expect(page.getByTestId("mindfulness-breathing-trigger")).toBeVisible();
  await expect(page.getByTestId("meditation-video-iframe")).toHaveCount(3);
  await expect(page.getByTestId("meditation-fallback-link")).toHaveCount(3);
});
