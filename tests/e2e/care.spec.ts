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

test("/care page terminates cleanly at the bottom boundary of the footer with no blank scroll overflow, leaving sibling views unaffected", async ({
  page,
}) => {
  await page.route("**/api/**", (route) => route.fulfill({ json: {} }));

  // 1. Desktop (1440×900): document scrollHeight matches footer bottom boundary on /care and all sibling views.
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const route of ["/care", "/", "/fitness", "/mindfulness", "/community"]) {
    await page.goto(route);
    const footer = page.locator("footer.site-footer");
    await expect(footer).toBeVisible();

    const metrics = await page.evaluate(() => {
      const f = document.querySelector("footer.site-footer");
      const footerBottom = f ? Math.round(f.getBoundingClientRect().bottom + window.scrollY) : 0;
      return {
        scrollHeight: document.documentElement.scrollHeight,
        bodyScrollHeight: document.body.scrollHeight,
        footerBottom,
      };
    });

    expect(
      Math.abs(metrics.scrollHeight - metrics.footerBottom),
      `${route} desktop scrollHeight (${metrics.scrollHeight}) terminates cleanly at footer bottom (${metrics.footerBottom})`,
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(metrics.scrollHeight - metrics.bodyScrollHeight),
      `${route} desktop html/body scrollHeight match`,
    ).toBeLessThanOrEqual(2);
  }

  // 2. Mobile (375×812): /care has zero blank overflow beyond body/footer+bottom-nav padding (previously +6086px).
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/care");
  await expect(page.locator("footer.site-footer")).toBeVisible();

  const mobileMetrics = await page.evaluate(() => {
    const f = document.querySelector("footer.site-footer");
    const footerBottom = f ? Math.round(f.getBoundingClientRect().bottom + window.scrollY) : 0;
    const bodyPadBottom = parseFloat(getComputedStyle(document.body).paddingBottom) || 0;
    return {
      scrollHeight: document.documentElement.scrollHeight,
      bodyScrollHeight: document.body.scrollHeight,
      expectedMaxBottom: Math.round(footerBottom + bodyPadBottom),
      horizontalOverflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });

  expect(
    Math.abs(mobileMetrics.scrollHeight - mobileMetrics.expectedMaxBottom),
    `/care mobile scrollHeight (${mobileMetrics.scrollHeight}) terminates cleanly at footer+bottom-nav (${mobileMetrics.expectedMaxBottom})`,
  ).toBeLessThanOrEqual(2);
  expect(mobileMetrics.horizontalOverflow).toBeLessThanOrEqual(0);
});
