import { expect, test } from "@playwright/test";

test("slow hydration does not overwrite onboarding edits made by the user", async ({ page }) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-1", email: "alex@example.test", displayName: "Alex Mercer" } } }),
  );
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() === "GET") {
      await new Promise((resolve) => setTimeout(resolve, 350));
      await route.fulfill({
        json: {
          notificationMethod: "in-app",
          cycleStartDate: null,
          profileVersion: 2,
          onboardingProfile: {
            workoutDays: 2,
            fastingWindow: "Standard",
            targetZones: ["Chest"],
            hardware: ["Fitbit"],
            groceryBudget: "Budget",
            groceryStores: ["ALDI"],
            habitBaselines: {
              meditationAlarm: "06:00",
              careerModule: false,
              timezone: "UTC",
              dailyHabits: ["meditation"],
            },
          },
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as { onboardingProfile: unknown; expectedVersion?: number };
    await route.fulfill({ json: { onboardingProfile: body.onboardingProfile, profileVersion: 3 } });
  });

  const slowHydrationResponse = page.waitForResponse(
    (res) => res.url().includes("/api/settings") && res.request().method() === "GET",
  );
  await page.goto("/onboarding");

  const workoutGroup = page.getByRole("group", { name: "Weekly workout days" });
  await workoutGroup.getByRole("button", { name: "5 days" }).click();
  await page.getByLabel("Fasting window").selectOption("20:4");
  await page.getByLabel("Meditation reminder").fill("21:00");

  // Deterministically wait for the delayed GET /api/settings response to finish hydrating.
  await slowHydrationResponse;

  await expect(workoutGroup.getByRole("button", { name: "5 days" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Fasting window")).toHaveValue("20:4");
  await expect(page.getByLabel("Meditation reminder")).toHaveValue("21:00");
});

test("rapid onboarding saves serialize without overlapping PATCH races and reconcile 409 conflicts", async ({ page }) => {
  let inFlightPatches = 0;
  let maxConcurrentPatches = 0;
  let patchCalls = 0;
  const payloads: Array<{ onboardingProfile: { workoutDays: number; fastingWindow: string; habitBaselines: { meditationAlarm: string } }; expectedVersion?: number }> = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-2", email: "brenda@example.test", displayName: "Brenda Vance" } } }),
  );
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { notificationMethod: "in-app", cycleStartDate: null, profileVersion: 0, onboardingProfile: null } });
      return;
    }
    inFlightPatches += 1;
    maxConcurrentPatches = Math.max(maxConcurrentPatches, inFlightPatches);
    patchCalls += 1;
    const callNumber = patchCalls;
    const body = route.request().postDataJSON() as {
      onboardingProfile: { workoutDays: number; fastingWindow: string; habitBaselines: { meditationAlarm: string } };
      expectedVersion?: number;
    };
    payloads.push(body);
    await new Promise((resolve) => setTimeout(resolve, 150));
    inFlightPatches -= 1;

    if (callNumber === 1) {
      await route.fulfill({
        status: 409,
        json: {
          error: "Settings conflict",
          conflict: true,
          current: { profileVersion: 1, onboardingProfile: null },
        },
      });
      return;
    }
    await route.fulfill({ json: { onboardingProfile: body.onboardingProfile, profileVersion: callNumber } });
  });

  const initialHydration = page.waitForResponse(
    (res) => res.url().includes("/api/settings") && res.request().method() === "GET",
  );
  await page.goto("/onboarding");
  await initialHydration;

  const workoutGroup = page.getByRole("group", { name: "Weekly workout days" });
  await workoutGroup.getByRole("button", { name: "4 days" }).click();
  await page.getByLabel("Fasting window").selectOption("16:8");
  await page.getByLabel("Grocery budget").selectOption("Premium");
  await page.getByLabel("Meditation reminder").fill("06:30");
  await page.getByLabel("Timezone").selectOption("America/Chicago");

  const saveButton = page.getByTestId("onboarding-save-button");
  await saveButton.click();
  // Mutate and click Save again while the first PATCH is in flight.
  await workoutGroup.getByRole("button", { name: "5 days" }).click();
  await saveButton.click();

  await expect(page.getByRole("status")).toHaveText("Your plan is saved.");
  expect(maxConcurrentPatches).toBe(1);
  expect(patchCalls).toBeGreaterThanOrEqual(2);
  expect(payloads[0].expectedVersion).toBe(0);
  expect(payloads[1].expectedVersion).toBe(1);
  expect(payloads[payloads.length - 1].onboardingProfile.workoutDays).toBe(5);
  expect(payloads[payloads.length - 1].onboardingProfile.fastingWindow).toBe("16:8");
  expect(payloads[payloads.length - 1].onboardingProfile.habitBaselines.meditationAlarm).toBe("06:30");
});
