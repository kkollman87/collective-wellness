import { expect, test } from "@playwright/test";

const COMPONENT_ROUTES = ["/fitness", "/sleep", "/profile", "/nutrition", "/habits", "/mindfulness", "/coach", "/community", "/care", "/onboarding", "/settings"] as const;
const VIEWPORTS = [
  { name: "mobile-375", width: 375, height: 812 },
  { name: "mobile-large-600", width: 600, height: 900 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "laptop-1024", width: 1024, height: 900 },
  { name: "desktop-1440", width: 1440, height: 900 },
] as const;

for (const viewport of VIEWPORTS) {
  test(`all component routes fit ${viewport.name} (${viewport.width}px) with zero horizontal overflow`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
    await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
    await page.route("**/api/mindfulness/prompts**", (route) =>
      route.fulfill({ status: 503, json: { error: "offline-fallback" } }),
    );
    await page.route("**/api/calendar/events**", (route) =>
      route.fulfill({ json: { googleConnected: false, appointments: [] } }),
    );
    await page.route("**/api/wearables**", (route) =>
      route.fulfill({ json: { connections: [], snapshots: [], reminders: null } }),
    );

    for (const route of COMPONENT_ROUTES) {
      await page.goto(route);
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(metrics.scrollWidth, `${route} at ${viewport.width}px`).toBeLessThanOrEqual(metrics.innerWidth);
    }
  });
}

test("keyboard focus rings, ARIA landmarks, and Collective Wellness brand tokens are active across components", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
  await page.route("**/api/events**", (route) => route.fulfill({ json: { rsvps: {} } }));
  await page.route("**/api/mindfulness/prompts**", (route) =>
    route.fulfill({ status: 503, json: { error: "offline-fallback" } }),
  );
  await page.route("**/api/calendar/events**", (route) =>
    route.fulfill({ json: { googleConnected: false, appointments: [] } }),
  );
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], snapshots: [], reminders: null } }),
  );

  // Check brand CSS tokens and focus-visible styling on /fitness.
  await page.goto("/fitness");
  const brandTokens = await page.evaluate(() => {
    const styles = getComputedStyle(document.documentElement);
    return {
      paper: styles.getPropertyValue("--paper").trim(),
      ink: styles.getPropertyValue("--ink").trim(),
      green: styles.getPropertyValue("--green").trim(),
      terracotta: styles.getPropertyValue("--terracotta").trim(),
    };
  });
  expect(brandTokens).toEqual({
    paper: "#fbf4e8",
    ink: "#302633",
    green: "#536a50",
    terracotta: "#a9473d",
  });

  // Tab to the 3-day split button and verify visible keyboard focus ring.
  const splitButton = page.getByRole("button", { name: "3 days" });
  await splitButton.focus();
  await page.keyboard.press("Tab");
  const focusedOutline = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return null;
    const style = getComputedStyle(el);
    return { tag: el.tagName, outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth };
  });
  expect(focusedOutline?.outlineStyle).not.toBe("none");
  expect(focusedOutline?.outlineWidth).not.toBe("0px");

  // Verify ARIA landmarks and live regions on /fitness (including Live Telemetry & Coaching Notifications), /nutrition, /habits, /mindfulness, /settings, and /community.
  await expect(page.getByRole("group", { name: "Workout split days" })).toBeVisible();
  await expect(page.getByTestId("live-telemetry-panel")).toBeVisible();
  await expect(page.getByTestId("coaching-notification-center")).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Filter coaching notifications" })).toBeVisible();
  await expect(page.locator("[aria-live='polite']").first()).toBeVisible();
  expect((await page.locator("main").textContent()) ?? "").not.toMatch(/\bvitals\b/i);

  await page.goto("/mindfulness");
  await expect(page.getByTestId("mindfulness-journal-section")).toBeVisible();
  await expect(page.getByTestId("ggia-prompts-section")).toBeVisible();
  await expect(page.getByTestId("calendar-sync-panel")).toBeVisible();

  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Time format" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Wearable connection reminders" })).toBeVisible();

  await page.goto("/nutrition");
  await expect(page.getByRole("group", { name: "Fasting timer controls" })).toBeVisible();
  await expect(page.getByRole("timer", { name: "Fasting countdown timer" })).toHaveAttribute("aria-live", "off");
  await expect(page.getByRole("region", { name: "Dial in your daily nutrition targets." })).toBeVisible();
  await expect(page.getByRole("group", { name: "Dietary exclusions" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Grocery list actions" })).toBeVisible();

  await page.goto("/habits");
  await expect(page.getByRole("region", { name: "Today's habits" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Last 7 days for Daily meditation" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Watch on YouTube/ })).toHaveCount(0);

  await page.goto("/mindfulness");
  await expect(page.getByRole("region", { name: "Instant guided breathing exercise" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Watch on YouTube \(opens in a new tab\)/ }).first()).toBeVisible();

  await page.goto("/community");
  await expect(page.getByRole("group", { name: "Date range presets" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Select community location" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Filter by neighborhood" })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Filter by category" })).toBeVisible();
  const firstEventCard = page.getByTestId("event-card-cw-evt-sunrise-river-yoga");
  await expect(firstEventCard.getByRole("group", { name: /RSVP options for/ })).toBeVisible();
  await firstEventCard.getByRole("button", { name: "Going", exact: true }).click();
  await expect(firstEventCard.getByRole("button", { name: "Going", exact: true })).toHaveAttribute("aria-pressed", "true");
});
