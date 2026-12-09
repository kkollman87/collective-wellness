import { expect, test } from "@playwright/test";

test("Samsung Health-inspired Body Composition card persists weight/BF%/BMI via /api/workouts and dynamically tailors targeted body-part workouts", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-09T14:00:00.000Z") });

  let savedBodyComp: Record<string, unknown> | null = null;

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "comp-user-1", email: "devon@example.test", displayName: "Devon Cole" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        profileVersion: 1,
        onboardingProfile: {
          workoutDays: 3,
          targetZones: ["Chest", "Back", "Thighs", "Core"],
        },
      },
    }),
  );
  await page.route("**/api/profile", (route) =>
    route.fulfill({ json: { profile: { displayName: "Devon Cole", bio: "", avatar: { kind: "preset", presetId: "wolf-forest" }, updatedAt: null } } }),
  );
  await page.route("**/api/workouts**", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      await route.fulfill({
        json: {
          frequency: 3,
          week: 2,
          experience: "Intermediate",
          activities: [],
          bodyComposition: savedBodyComp,
          bodyCompositionHistory: savedBodyComp ? [savedBodyComp] : [],
        },
      });
      return;
    }
    if (method === "POST") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      if (body.kind === "body_composition") {
        const w = Number(body.weightLb);
        const h = Number(body.heightInches);
        const bf = Number(body.bodyFatPercent);
        const bmi = Math.round(((703 * w) / (h * h)) * 10) / 10;
        savedBodyComp = {
          localDate: body.localDate,
          weightLb: w,
          heightInches: h,
          bodyFatPercent: bf,
          bmi,
          bmiCategory: bmi < 18.5 ? "Underweight" : bmi < 25 ? "Healthy" : bmi < 30 ? "Overweight" : "Elevated",
          leanMassLb: Math.round(w * (1 - bf / 100) * 10) / 10,
          fatMassLb: Math.round(w * (bf / 100) * 10) / 10,
          skeletalMusclePercent: Math.round((100 - bf) * 0.54 * 10) / 10,
          updatedAt: "2026-12-09T14:10:00.000Z",
        };
        await route.fulfill({ json: { ok: true, bodyComposition: savedBodyComp } });
        return;
      }
      await route.fulfill({ json: { ok: true } });
      return;
    }
    await route.continue();
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/fitness");

  // 1. Body Composition card renders cleanly without altering workout split <article> count.
  await expect(page.getByTestId("body-composition-card")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(3);

  // 2. Log elevated BF% & BMI -> dynamically switches to Metabolic Conditioning & Core/Waist/Glutes focus.
  await page.getByTestId("body-comp-weight-input").fill("220");
  await page.getByTestId("body-comp-height-ft").fill("5");
  await page.getByTestId("body-comp-height-in").fill("9");
  await page.getByTestId("body-comp-bf-input").fill("31.5");
  await expect(page.getByTestId("body-comp-bmi-preview")).toContainText("32.5");

  const compPost = page.waitForRequest((req) => req.url().includes("/api/workouts") && req.method() === "POST");
  await page.getByTestId("body-comp-save-btn").click();
  const compPayload = (await compPost).postDataJSON() as { kind: string; weightLb: number; bodyFatPercent: number };
  expect(compPayload.kind).toBe("body_composition");
  expect(compPayload.weightLb).toBe(220);
  expect(compPayload.bodyFatPercent).toBe(31.5);

  await expect(page.getByTestId("body-comp-strategy-headline")).toContainText("Metabolic Conditioning");
  await expect(page.getByTestId("body-comp-target-zones")).toContainText("Core");
  await expect(page.getByTestId("body-comp-target-zones")).toContainText("Waist");
  await expect(page.getByTestId("body-comp-bmi-badge")).toHaveText("Elevated");

  // 3. Switch to Lean Hypertrophy composition -> dynamically updates strategy & prioritized zones.
  await page.getByTestId("body-comp-weight-input").fill("135");
  await page.getByTestId("body-comp-height-ft").fill("5");
  await page.getByTestId("body-comp-height-in").fill("11");
  await page.getByTestId("body-comp-bf-input").fill("11.5");
  await page.getByTestId("body-comp-save-btn").click();

  await expect(page.getByTestId("body-comp-strategy-headline")).toContainText("Lean Hypertrophy");
  await expect(page.getByTestId("body-comp-target-zones")).toContainText("Upper arms");
  await expect(page.getByTestId("body-comp-target-zones")).toContainText("Chest");

  // 4. Reload /fitness and confirm persisted body composition & tailoring survive reload cleanly.
  await page.reload();
  await expect(page.getByTestId("body-comp-weight-value")).toContainText("135 lb");
  await expect(page.getByTestId("body-comp-strategy-headline")).toContainText("Lean Hypertrophy");

  // 5. Zero horizontal overflow on 375px mobile.
  await page.setViewportSize({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
