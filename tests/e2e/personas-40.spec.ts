import { expect, test } from "@playwright/test";
import personas from "../fixtures/personas.json";
import {
  personaToOnboardingProfile,
  type OnboardingProfile,
  type Persona,
} from "../../src/lib/onboarding-profile";

const allPersonas = personas as Persona[];

test.describe("40-persona end-to-end onboarding persistence", () => {
  for (const persona of allPersonas) {
    test(`${persona.id} (${persona.name}) saves and hydrates onboarding profile cleanly`, async ({ page }) => {
      const expected = personaToOnboardingProfile(persona);
      const email = `${persona.id}@example.test`;
      const state: { profile: OnboardingProfile | null; version: number } = {
        profile: null,
        version: 0,
      };

      await page.route("**/api/auth/me", (route) =>
        route.fulfill({
          json: {
            user: { id: persona.id, email, displayName: persona.name },
          },
        }),
      );

      await page.route("**/api/settings", async (route) => {
        if (route.request().method() === "GET") {
          await route.fulfill({
            json: {
              notificationMethod: "in-app",
              cycleStartDate: null,
              profileVersion: state.version,
              onboardingProfile: state.profile,
            },
          });
          return;
        }
        const body = route.request().postDataJSON() as { onboardingProfile: OnboardingProfile };
        state.profile = body.onboardingProfile;
        state.version += 1;
        await route.fulfill({
          json: {
            onboardingProfile: state.profile,
            profileVersion: state.version,
          },
        });
      });

      const initialHydration = page.waitForResponse(
        (res) => res.url().includes("/api/settings") && res.request().method() === "GET",
      );
      await page.goto("/onboarding");
      await initialHydration;

      const workoutGroup = page.getByRole("group", { name: "Weekly workout days" });
      await workoutGroup.getByRole("button", { name: `${expected.workoutDays} days` }).click();
      await page.getByLabel("Fasting window").selectOption(expected.fastingWindow);
      await page.getByLabel("Grocery budget").selectOption(expected.groceryBudget);

      const storesGroup = page.getByRole("group", { name: "Preferred grocery stores" });
      for (const store of expected.groceryStores) {
        await storesGroup.getByRole("checkbox", { name: store, exact: true }).check();
      }

      const zonesGroup = page.getByRole("group", { name: "Target muscle zones" });
      for (const zone of expected.targetZones) {
        await zonesGroup.getByRole("checkbox", { name: zone, exact: true }).check();
      }

      await page.getByLabel("Meditation reminder").fill(expected.habitBaselines.meditationAlarm);
      await page.getByLabel("Timezone").selectOption(expected.habitBaselines.timezone);

      const careerCheckbox = page.getByRole("checkbox", { name: "Career focus module" });
      if (expected.habitBaselines.careerModule) {
        await careerCheckbox.check();
      } else {
        await careerCheckbox.uncheck();
      }

      const hardwareGroup = page.getByRole("group", { name: "Hardware sync devices" });
      for (const device of expected.hardware) {
        await hardwareGroup.getByRole("checkbox", { name: device, exact: true }).check();
      }

      await Promise.all([
        page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "PATCH"),
        page.getByTestId("onboarding-save-button").click(),
      ]);

      await expect(page.getByRole("status")).toHaveText("Your plan is saved.");
      expect(state.profile).not.toBeNull();
      expect(state.profile?.workoutDays).toBe(expected.workoutDays);
      expect(state.profile?.fastingWindow).toBe(expected.fastingWindow);
      expect(state.profile?.groceryBudget).toBe(expected.groceryBudget);
      expect(state.profile?.groceryStores).toEqual(expected.groceryStores);
      expect(state.profile?.targetZones).toEqual(expected.targetZones);
      expect(state.profile?.hardware).toEqual(expected.hardware);
      expect(state.profile?.habitBaselines.meditationAlarm).toBe(expected.habitBaselines.meditationAlarm);
      expect(state.profile?.habitBaselines.timezone).toBe(expected.habitBaselines.timezone);
      expect(state.profile?.habitBaselines.careerModule).toBe(expected.habitBaselines.careerModule);

      // Reload and confirm hydrated controls match the persisted persona state.
      const reloadHydration = page.waitForResponse(
        (res) => res.url().includes("/api/settings") && res.request().method() === "GET",
      );
      await page.reload();
      await reloadHydration;

      await expect(workoutGroup.getByRole("button", { name: `${expected.workoutDays} days` })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(page.getByLabel("Fasting window")).toHaveValue(expected.fastingWindow);
      await expect(page.getByLabel("Grocery budget")).toHaveValue(expected.groceryBudget);
      await expect(page.getByLabel("Meditation reminder")).toHaveValue(expected.habitBaselines.meditationAlarm);
      await expect(page.getByLabel("Timezone")).toHaveValue(expected.habitBaselines.timezone);
      for (const device of expected.hardware) {
        await expect(hardwareGroup.getByRole("checkbox", { name: device, exact: true })).toBeChecked();
      }
      if (expected.habitBaselines.careerModule) {
        await expect(careerCheckbox).toBeChecked();
      } else {
        await expect(careerCheckbox).not.toBeChecked();
      }
    });
  }
});
