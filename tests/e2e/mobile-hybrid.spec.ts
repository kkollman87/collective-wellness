import { expect, test } from "@playwright/test";

const sizes = [[320, 740], [360, 800], [390, 844], [412, 915], [480, 900]] as const;
for (const [width, height] of sizes) {
  test(`web app fits ${width}×${height} mobile viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
    const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
    await page.goto("/");
    await authReady;
    await expect(page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).resolves.toBe(true);
  });
}

test("mobile web shell renders the Collective Wellness logo", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
  const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
  await page.goto("/");
  await authReady;
  await expect(page.getByRole("banner").getByRole("img", { name: "Collective Wellness" })).toBeVisible();
});

test("mobile dashboard renders the five-week cycle date picker", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "mobile-user-1", email: "alex@example.test", displayName: "Alex Mercer" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { notificationMethod: "in-app", cycleStartDate: "2026-12-01", profileVersion: 1, onboardingProfile: null } }),
  );
  const settingsReady = page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "GET");
  await page.goto("/");
  await settingsReady;
  const datePicker = page.getByLabel("Week 1 · Day 1");
  await expect(datePicker).toBeVisible();
  await expect(datePicker).toBeEnabled();
});

test("mobile mindfulness view provides a local alarm picker", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
  await page.goto("/mindfulness");
  await expect(page.getByLabel("Reminder time")).toBeVisible();
});

test("mobile mindfulness view renders exactly three daily video picks", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
  await page.goto("/mindfulness");
  await expect(page.getByTestId("meditation-video-card")).toHaveCount(3);
});

test("mobile notification delivery selection can be saved locally", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
  await page.route("**/api/settings", (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ status: 401, json: { error: "Sign in to load settings." } });
    }
    return route.fulfill({ status: 401, json: { error: "Sign in to update settings." } });
  });
  const settingsChecked = page.waitForResponse((res) => res.url().includes("/api/settings") && res.request().method() === "GET");
  await page.goto("/settings");
  await settingsChecked;

  const emailRadio = page.getByRole("radio", { name: "Email" });
  await expect(emailRadio).toBeEnabled();
  await page.getByText("Email", { exact: true }).click();
  await expect(emailRadio).toBeChecked();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("collective-wellness:notification-delivery")))
    .toBe("email");
});

test("mobile fitness view renders Live Telemetry & Real-Time Coaching Notification Center with zero overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
  await page.goto("/fitness");
  await expect(page.getByTestId("live-telemetry-panel")).toBeVisible();
  await expect(page.getByTestId("coaching-notification-center")).toBeVisible();
  await expect(page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).resolves.toBe(true);
});

test("mobile mindfulness view renders 3 GGIA daily journal prompts and entry form with zero overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
  await page.route("**/api/mindfulness/prompts**", (route) =>
    route.fulfill({ status: 503, json: { error: "offline-fallback" } }),
  );
  await page.route("**/api/calendar/events**", (route) =>
    route.fulfill({ json: { googleConnected: false, appointments: [] } }),
  );
  await page.goto("/mindfulness");
  await expect(page.getByTestId("mindfulness-journal-section")).toBeVisible();
  await expect(page.getByTestId("ggia-prompt-card-0")).toBeVisible();
  await expect(page.getByTestId("ggia-prompt-card-2")).toBeVisible();
  await expect(page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).resolves.toBe(true);
});

test("mobile care view terminates cleanly at footer boundary with zero horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
  await page.goto("/care");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const layout = await page.evaluate(() => {
    const footer = document.querySelector("footer.site-footer");
    const footerBottom = footer ? Math.round(footer.getBoundingClientRect().bottom + window.scrollY) : 0;
    const bodyPadBottom = parseFloat(getComputedStyle(document.body).paddingBottom) || 0;
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      trailingBlankY: Math.abs(document.documentElement.scrollHeight - Math.round(footerBottom + bodyPadBottom)),
    };
  });
  expect(layout.overflowX).toBeLessThanOrEqual(1);
  expect(layout.trailingBlankY).toBeLessThanOrEqual(2);
});
