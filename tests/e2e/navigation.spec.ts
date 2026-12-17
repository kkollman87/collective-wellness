import { expect, test } from "@playwright/test";

const AUTH_USER = { id: "nav-user-1", email: "alex@example.test", displayName: "Alex Mercer" };

const tabs = [
  ["Dashboard", "/"],
  ["Fitness", "/fitness"],
  ["Mind", "/mindfulness"],
  ["Habits", "/habits"],
  ["Nutrition", "/nutrition"],
  ["Community", "/community"],
  ["Care", "/care"],
] as const;

async function mockCoreRoutes(page: import("@playwright/test").Page, user: typeof AUTH_USER | null) {
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user } }));
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { notificationMethod: "in-app", cycleStartDate: null, profileVersion: 0, onboardingProfile: null } }),
  );
  await page.route("**/api/workouts**", (route) => route.fulfill({ status: 404, json: { error: "not found" } }));
  await page.route("**/api/meals", (route) => route.fulfill({ status: 404, json: { error: "not found" } }));
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { timezone: "UTC", logs: [] } }));
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
}

for (const [label, path] of tabs) {
  test(`top navigation routes ${label}`, async ({ page }) => {
    await mockCoreRoutes(page, AUTH_USER);
    const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
    await page.goto("/");
    await authReady;

    await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: label }).click();
    await expect(page).toHaveURL(new RegExp(`${path.replaceAll("/", "\\/")}$`));
  });
}

test("settings icon opens notification preferences directly", async ({ page }) => {
  await mockCoreRoutes(page, AUTH_USER);
  const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
  await page.goto("/");
  await authReady;

  await page.getByRole("button", { name: "Notifications and settings" }).click();
  await expect(page).toHaveURL(/\/settings#notifications$/);
  await expect(page.getByRole("heading", { name: "Notifications" })).toBeVisible();
});

test("settings notification options render as a selectable control", async ({ page }) => {
  await mockCoreRoutes(page, null);
  await page.goto("/settings");
  await expect(page.getByRole("radio", { name: "Push" })).toBeVisible();
});

test("desktop account button shows authenticated profile instead of sign-in link", async ({ page }) => {
  await mockCoreRoutes(page, AUTH_USER);
  const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
  await page.goto("/");
  await authReady;

  await page.getByRole("button", { name: /Alex Mercer/ }).click();
  await expect(page.getByRole("banner").getByText("alex@example.test")).toBeVisible();
});

test("profile menu offers password management", async ({ page }) => {
  await mockCoreRoutes(page, AUTH_USER);
  const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
  await page.goto("/");
  await authReady;

  await page.getByRole("button", { name: /Alex Mercer/ }).click();
  await expect(page.getByRole("link", { name: "Password management" })).toHaveAttribute("href", "/settings#security");
});

test("sign out clears the authenticated header state", async ({ page }) => {
  await mockCoreRoutes(page, AUTH_USER);
  await page.route("**/api/auth/logout", (route) => route.fulfill({ status: 200, json: { ok: true } }));
  const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
  await page.goto("/");
  await authReady;

  await page.getByRole("button", { name: /Alex Mercer/ }).click();
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/auth/logout") && res.request().method() === "POST"),
    page.getByRole("button", { name: "Sign out" }).click(),
  ]);
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
});

test("mobile menu exposes all seven app tabs including Care and sign in", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockCoreRoutes(page, null);
  await page.goto("/fitness");
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  const mobileNav = page.getByRole("navigation", { name: "Mobile navigation" });
  await expect(mobileNav.getByRole("button", { name: "Community" })).toBeVisible();
  await expect(mobileNav.getByRole("button", { name: "Care" })).toBeVisible();
  await expect(mobileNav.getByRole("link", { name: /Sign in/ })).toBeVisible();
});

test("mobile menu routes to Settings notifications", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockCoreRoutes(page, AUTH_USER);
  const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
  await page.goto("/");
  await authReady;

  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("button", { name: /Notifications & Settings/ }).click();
  await expect(page).toHaveURL(/\/settings#notifications$/);
  await expect(page.getByRole("heading", { name: "Notifications" })).toBeVisible();
});

test("bottom navigation routes to mindfulness", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockCoreRoutes(page, AUTH_USER);
  const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
  await page.goto("/");
  await authReady;

  await page.getByRole("navigation", { name: "Main tab navigation" }).getByRole("button", { name: "Mind" }).click();
  await expect(page).toHaveURL(/\/mindfulness$/);
});

test("mobile authenticated menu displays account details and sign out", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockCoreRoutes(page, AUTH_USER);
  const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
  await page.goto("/");
  await authReady;

  await page.getByRole("button", { name: "Open navigation menu" }).click();
  const mobileNav = page.getByRole("navigation", { name: "Mobile navigation" });
  await expect(mobileNav.getByText("Alex Mercer · alex@example.test")).toBeVisible();
  await expect(mobileNav.getByRole("button", { name: /Sign out/ })).toBeVisible();
});

test("top-nav profile icon navigates directly to /profile and Settings exposes Time Format & Wearable Reminders", async ({
  page,
}) => {
  await mockCoreRoutes(page, AUTH_USER);
  await page.route("**/api/profile", (route) =>
    route.fulfill({ json: { profile: { displayName: "Alex Mercer", bio: "", avatar: { kind: "preset", presetId: "wolf-forest" } } } }),
  );
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], snapshots: [], reminders: null } }),
  );

  const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
  await page.goto("/");
  await authReady;

  await page.getByTestId("top-nav-profile-link").click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Time format" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Wearable connection reminders" })).toBeVisible();
});
