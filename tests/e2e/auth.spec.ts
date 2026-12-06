import { expect, test } from "@playwright/test";

for (let i = 1; i <= 5; i++) {
  test(`sign-in fields start empty and remembered device is unchecked (${i})`, async ({ page }) => {
    await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
    const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me") && res.status() === 200);
    await page.goto("/sign-in");
    await authReady;

    await expect(page.getByLabel("Username or email")).toHaveValue("");
    await expect(page.getByLabel("Password")).toHaveValue("");
    await expect(page.getByRole("checkbox", { name: "Remember me on this device" })).not.toBeChecked();
  });
}

for (let i = 1; i <= 5; i++) {
  test(`create-account fields are blank with safe autocomplete (${i})`, async ({ page }) => {
    await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
    const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me") && res.status() === 200);
    await page.goto("/sign-in");
    await authReady;

    await page.getByRole("tab", { name: "Create account" }).click();
    const usernameInput = page.getByLabel("Username");
    const emailInput = page.getByLabel("Email address");
    const passwordInput = page.getByLabel("Password");

    await expect(usernameInput).toHaveValue("");
    await expect(usernameInput).toHaveAttribute("autocomplete", "off");
    await expect(emailInput).toHaveValue("");
    await expect(emailInput).toHaveAttribute("autocomplete", "off");
    await expect(passwordInput).toHaveValue("");
    await expect(passwordInput).toHaveAttribute("autocomplete", "new-password");
  });
}

for (let i = 1; i <= 5; i++) {
  test(`create-account request signs in persona ${i}`, async ({ page }) => {
    const email = `regression-${i}@example.test`;
    await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
    await page.route("**/api/auth/register", (route) =>
      route.fulfill({
        headers: { "set-cookie": `cw_session=test-${i}; HttpOnly; Path=/; SameSite=Lax` },
        json: { id: `user-${i}`, email, displayName: `Test User ${i}` },
      }),
    );
    await page.route("**/api/settings", (route) =>
      route.fulfill({ json: { notificationMethod: "in-app", cycleStartDate: null, profileVersion: 0, onboardingProfile: null } }),
    );

    const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
    await page.goto("/sign-in");
    await authReady;

    await page.getByRole("tab", { name: "Create account" }).click();
    await page.getByLabel("Username").fill(`test-user-${i}`);
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill("StrongPass123!");

    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/auth/register") && res.request().method() === "POST"),
      page.getByRole("button", { name: /Create account/ }).click(),
    ]);
    await expect(page).toHaveURL(/\/onboarding$/);

    const cookie = (await page.context().cookies()).find(({ name }) => name === "cw_session");
    expect({ url: new URL(page.url()).pathname, cookieHttpOnly: cookie?.httpOnly }).toEqual({
      url: "/onboarding",
      cookieHttpOnly: true,
    });
  });
}

for (let i = 1; i <= 5; i++) {
  test(`wrong password response is shown inline for attempt ${i}`, async ({ page }) => {
    await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
    await page.route("**/api/auth/login", (route) =>
      route.fulfill({ status: 401, json: { error: "Username/email or password is incorrect." } }),
    );
    const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
    await page.goto("/sign-in");
    await authReady;

    await page.getByLabel("Username or email").fill(`user-${i}@example.test`);
    await page.getByLabel("Password").fill("incorrect");
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/auth/login") && res.status() === 401),
      page.getByRole("button", { name: /^Sign in/ }).click(),
    ]);
    await expect(page.getByRole("main").getByRole("alert")).toHaveText("Username/email or password is incorrect.");
  });
}
