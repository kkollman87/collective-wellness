import { expect, test } from "@playwright/test";

for (let i = 1; i <= 5; i++) {
  test(`sign-in fields start empty and remembered device is unchecked (${i})`, async ({ page }) => {
    await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
    await page.goto("/sign-in");
    const initialState = await page.locator(".sign-in-form input").evaluateAll((inputs) => inputs.every((input) => {
      const element = input as HTMLInputElement;
      return element.type === "checkbox" ? !element.checked : element.value === "";
    }));
    expect(initialState).toBe(true);
  });
}

for (let i = 1; i <= 5; i++) {
  test(`create-account fields are blank with safe autocomplete (${i})`, async ({ page }) => {
    await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
    await page.goto("/sign-in");
    await page.getByRole("tab", { name: "Create account" }).click();
    expect(await page.evaluate(() => ({
      username: [(document.querySelector("#username") as HTMLInputElement).value, (document.querySelector("#username") as HTMLInputElement).autocomplete],
      email: [(document.querySelector("#create-email") as HTMLInputElement).value, (document.querySelector("#create-email") as HTMLInputElement).autocomplete],
      password: [(document.querySelector("#create-password") as HTMLInputElement).value, (document.querySelector("#create-password") as HTMLInputElement).autocomplete],
    }))).toEqual({ username: ["", "off"], email: ["", "off"], password: ["", "new-password"] });
  });
}

for (let i = 1; i <= 5; i++) {
  test(`create-account request signs in persona ${i}`, async ({ page }) => {
    const email = `regression-${i}@example.test`;
    await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
    await page.route("**/api/auth/register", (route) => route.fulfill({ headers: { "set-cookie": `cw_session=test-${i}; HttpOnly; Path=/; SameSite=Lax` }, json: { id: `user-${i}`, email, displayName: `Test User ${i}` } }));
    await page.goto("/sign-in");
    await page.getByRole("tab", { name: "Create account" }).click();
    await page.locator("#username").fill(`test-user-${i}`);
    await page.locator("#create-email").fill(email);
    await page.locator("#create-password").fill("StrongPass123!");
    await page.getByRole("button", { name: /Create account/ }).click();
    await page.waitForURL("**/onboarding");
    const cookie = (await page.context().cookies()).find(({ name }) => name === "cw_session");
    expect({ url: new URL(page.url()).pathname, cookieHttpOnly: cookie?.httpOnly }).toEqual({ url: "/onboarding", cookieHttpOnly: true });
  });
}

for (let i = 1; i <= 5; i++) {
  test(`wrong password response is shown inline for attempt ${i}`, async ({ page }) => {
    await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
    await page.route("**/api/auth/login", (route) => route.fulfill({ status: 401, json: { error: "Email or password is incorrect." } }));
    await page.goto("/sign-in");
    await page.locator("#sign-in-email").fill(`user-${i}@example.test`);
    await page.locator("#sign-in-password").fill("incorrect");
    await page.getByRole("button", { name: /Continue/ }).click();
    await expect(page.locator(".auth-error")).toHaveText("Email or password is incorrect.");
  });
}
