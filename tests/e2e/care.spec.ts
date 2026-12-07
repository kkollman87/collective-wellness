import { expect, test } from "@playwright/test";

test("Care is an independent top-level section at /care with SAMHSA, AA, NA cards and location-tailored FindHelp.org & 211.org links", async ({ page }) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "care-user-1", email: "jordan@example.test", displayName: "Jordan Rivera" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { notificationMethod: "in-app", cycleStartDate: null, profileVersion: 0, onboardingProfile: null } }),
  );
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { timezone: "UTC", logs: [] } }));
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/calendar/events", (route) => route.fulfill({ json: { googleConnected: false, appointments: [] } }));

  const authReady = page.waitForResponse((res) => res.url().includes("/api/auth/me"));
  await page.goto("/");
  await authReady;

  // 1. Care is separated from Mind and Community into its own top-level navigation item.
  const mainNav = page.getByRole("navigation", { name: "Main navigation" });
  await expect(mainNav.getByRole("button", { name: "Mind", exact: true })).toBeVisible();
  await expect(mainNav.getByRole("button", { name: "Community", exact: true })).toBeVisible();
  await expect(mainNav.getByRole("button", { name: "Care", exact: true })).toBeVisible();

  await mainNav.getByRole("button", { name: "Care", exact: true }).click();
  await expect(page).toHaveURL(/\/care$/);

  // 2. Recovery Support resource cards link to SAMHSA Helpline, Alcoholics Anonymous (AA), and Narcotics Anonymous (NA).
  await expect(page.getByTestId("care-card-samhsa")).toBeVisible();
  await expect(page.getByTestId("care-phone-samhsa")).toHaveAttribute("href", "tel:18006624357");
  await expect(page.getByTestId("care-link-samhsa")).toHaveAttribute("href", /samhsa\.gov/);

  await expect(page.getByTestId("care-card-aa")).toBeVisible();
  await expect(page.getByTestId("care-link-aa")).toHaveAttribute("href", /aa\.org/);

  await expect(page.getByTestId("care-card-na")).toBeVisible();
  await expect(page.getByTestId("care-link-na")).toHaveAttribute("href", /na\.org/);

  // 3. National Social Services links default cleanly to FindHelp.org and 211.org.
  await expect(page.getByTestId("care-link-findhelp")).toHaveAttribute("href", "https://www.findhelp.org/");
  await expect(page.getByTestId("care-link-211")).toHaveAttribute("href", "https://www.211.org/");

  // 4. Entering a geographic ZIP (78701) tailors FindHelp.org, category links, 211.org, and state 211 portal to Texas.
  await page.getByTestId("care-location-input").fill("78701");
  await page.getByTestId("care-apply-location-btn").click();
  await expect(page.getByTestId("care-active-location")).toContainText("Texas");
  await expect(page.getByTestId("care-link-findhelp")).toHaveAttribute("href", "https://www.findhelp.org/search_results/78701");
  await expect(page.getByTestId("findhelp-need-food")).toHaveAttribute(
    "href",
    "https://www.findhelp.org/search/text?term=food&postal=78701",
  );
  await expect(page.getByTestId("care-link-211")).toHaveAttribute(
    "href",
    "https://www.211.org/about-us/your-local-211?state=TX",
  );
  await expect(page.getByTestId("care-state-211-portal")).toHaveAttribute("href", "https://www.211texas.org/");

  // 5. State-by-state selector switches to California and persists across reload.
  await page.getByTestId("care-state-select").selectOption("CA");
  await expect(page.getByTestId("care-link-findhelp")).toHaveAttribute("href", "https://www.findhelp.org/search_results/94102");
  await expect(page.getByTestId("care-link-211")).toHaveAttribute(
    "href",
    "https://www.211.org/about-us/your-local-211?state=CA",
  );
  await expect(page.getByTestId("care-state-211-portal")).toHaveAttribute("href", "https://www.211ca.org/");

  await page.reload();
  await expect(page.getByTestId("care-link-findhelp")).toHaveAttribute("href", "https://www.findhelp.org/search_results/94102");
  await expect(page.getByTestId("care-link-211")).toHaveAttribute(
    "href",
    "https://www.211.org/about-us/your-local-211?state=CA",
  );
});
