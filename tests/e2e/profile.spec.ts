import { expect, test } from "@playwright/test";

// Valid 1x1 teal PNG buffer for testing the custom photo upload & interactive circular cropper.
const SAMPLE_PNG_BUFFER = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR42mNk+M9Qz8DAwMAAIgAAgAEBAZ6n5b0AAAAASUVORK5CYII=",
  "base64",
);

test("top-nav profile icon links to /profile, supports dancing wolf selection in onboarding & profile, and circular photo upload/cropper persistence", async ({ page }) => {
  let savedProfile: Record<string, unknown> = {
    displayName: "Jordan Sky",
    bio: "",
    avatar: { kind: "preset", presetId: "wolf-forest" },
    updatedAt: null,
  };

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "profile-user-1", email: "jordan@example.test", displayName: "Jordan Sky" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        profileVersion: 1,
        onboardingProfile: { workoutDays: 3 },
      },
    }),
  );
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { timezone: "UTC", logs: [] } }));
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events", (route) => route.fulfill({ json: { googleConnected: false, appointments: [] } }));
  await page.route("**/api/workouts**", (route) => route.fulfill({ json: { activities: [] } }));
  await page.route("**/api/sleep**", (route) => route.fulfill({ json: { logs: [], latestLog: null } }));
  await page.route("**/api/wearables/sync**", (route) => route.fulfill({ json: { snapshots: [] } }));
  await page.route("**/api/profile", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      await route.fulfill({ json: { profile: savedProfile } });
      return;
    }
    if (method === "PUT" || method === "PATCH" || method === "POST") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      savedProfile = {
        ...savedProfile,
        ...body,
        updatedAt: "2026-12-09T14:15:00.000Z",
      };
      await route.fulfill({ json: { ok: true, profile: savedProfile } });
      return;
    }
    await route.continue();
  });

  // 1. Mobile (375px): verify top-nav profile icon sits directly next to the dropdown menu lines (.menu-toggle).
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const profileLink = page.getByTestId("top-nav-profile-link");
  const menuToggle = page.getByRole("button", { name: "Open navigation menu" });
  await expect(profileLink).toBeVisible();
  await expect(menuToggle).toBeVisible();

  const profileBox = await profileLink.boundingBox();
  const menuBox = await menuToggle.boundingBox();
  expect(profileBox).not.toBeNull();
  expect(menuBox).not.toBeNull();
  // Profile icon is immediately to the left of the hamburger dropdown lines on the same row.
  expect(Math.abs((profileBox!.y + profileBox!.height / 2) - (menuBox!.y + menuBox!.height / 2))).toBeLessThan(12);
  expect(menuBox!.x - (profileBox!.x + profileBox!.width)).toBeLessThan(24);

  // 2. Onboarding: pick a single-color dancing wolf preset and confirm live top-nav avatar update.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/onboarding");
  await expect(page.getByTestId("onboarding-wolf-picker")).toBeVisible();
  const onboardingPut = page.waitForRequest((req) => req.url().includes("/api/profile") && req.method() === "PUT");
  await page.getByTestId("onboarding-wolf-wolf-terracotta").click();
  await onboardingPut;
  await expect(page.getByTestId("top-nav-profile-link")).toHaveAttribute("data-avatar-preset", "wolf-terracotta");

  // 3. Click the top-nav profile icon to navigate to /profile.
  await page.getByTestId("top-nav-profile-link").click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByTestId("user-profile-page")).toBeVisible();
  await expect(page.getByTestId("dancing-wolf-grid").locator("button")).toHaveCount(8);

  // 4. Choose Cosmic Indigo Wolf, update bio, save to Neon Postgres mock, and verify reload persistence.
  await page.getByTestId("wolf-preset-wolf-indigo").click();
  await page.getByTestId("profile-bio-input").fill("Dancing wolves & sunrise workouts");
  const wolfSave = page.waitForRequest((req) => req.url().includes("/api/profile") && req.method() === "PUT");
  await page.getByTestId("save-profile-button").click();
  await wolfSave;
  await expect(page.getByTestId("top-nav-profile-link")).toHaveAttribute("data-avatar-preset", "wolf-indigo");
  await expect(page.getByTestId("profile-save-status")).toContainText("saved");

  await page.reload();
  await expect(page.getByTestId("top-nav-profile-link")).toHaveAttribute("data-avatar-preset", "wolf-indigo");
  await expect(page.getByTestId("profile-avatar-label")).toHaveText("Cosmic Indigo Wolf");

  // 5. Switch to Upload & Crop Photo, upload PNG, zoom & pan inside circular mask, apply crop, and save.
  await page.getByTestId("profile-tab-upload").click();
  await page.getByTestId("avatar-file-input").setInputFiles({
    name: "avatar-test.png",
    mimeType: "image/png",
    buffer: SAMPLE_PNG_BUFFER,
  });
  await expect(page.getByTestId("avatar-crop-stage")).toBeVisible();
  await page.getByTestId("avatar-crop-zoom").fill("1.75");
  await page.getByTestId("avatar-pan-right").click();
  await page.getByTestId("avatar-crop-apply").click();
  await expect(page.getByTestId("profile-avatar-label")).toHaveText("Custom cropped photo");

  const customSave = page.waitForRequest((req) => req.url().includes("/api/profile") && req.method() === "PUT");
  await page.getByTestId("save-profile-button").click();
  const customPayload = (await customSave).postDataJSON() as {
    avatar: { kind: string; imageDataUrl?: string };
  };
  expect(customPayload.avatar.kind).toBe("custom");
  expect(customPayload.avatar.imageDataUrl).toMatch(/^data:image\/(jpeg|png|webp);base64,/);

  // Top-nav avatar immediately displays the custom cropped photo.
  await expect(page.getByTestId("top-nav-profile-link")).toHaveAttribute("data-avatar-kind", "custom");
  await expect(page.getByTestId("top-nav-profile-link").locator("img")).toBeVisible();

  // 6. Zero horizontal overflow on 375px mobile across /profile and /.
  await page.setViewportSize({ width: 375, height: 812 });
  for (const route of ["/profile", "/"]) {
    await page.goto(route);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${route} at 375px`).toBeLessThanOrEqual(0);
  }
});
