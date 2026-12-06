import { expect, test } from "@playwright/test";

test("community event calendar filters by date range, neighborhood, and category and persists RSVPs across reload", async ({ page }) => {
  const storedRsvps: Record<string, "going" | "interested"> = {};

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-events-1", email: "carlos@example.test", displayName: "Carlos Ortiz" } } }),
  );
  await page.route("**/api/events**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          rsvps: { ...storedRsvps },
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as { eventId: string; status: "going" | "interested" | "none" };
    if (body.status === "none") delete storedRsvps[body.eventId];
    else storedRsvps[body.eventId] = body.status;
    await route.fulfill({ json: { eventId: body.eventId, status: body.status, rsvps: { ...storedRsvps } } });
  });

  const initialEvents = page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "GET");
  await page.goto("/community");
  await initialEvents;

  // Default 30-day window shows all 10 curated events.
  await expect(page.getByTestId("community-event-list").getByRole("article")).toHaveCount(10);

  // Filter by date preset "Today" -> narrows cleanly to today's event.
  await page.getByRole("group", { name: "Date range presets" }).getByRole("button", { name: "Today", exact: true }).click();
  await expect(page.getByTestId("community-event-list").getByRole("article")).toHaveCount(1);
  await expect(page.getByTestId("event-card-cw-evt-sunrise-river-yoga")).toBeVisible();

  // Widen back to "Next 30 days", then combine Neighborhood ("Riverfront") + Category ("Free community classes").
  await page.getByRole("group", { name: "Date range presets" }).getByRole("button", { name: "Next 30 days" }).click();
  await page.getByRole("group", { name: "Filter by neighborhood" }).getByRole("button", { name: "Riverfront" }).click();
  await page.getByRole("group", { name: "Filter by category" }).getByRole("button", { name: "Free community classes" }).click();
  await expect(page.getByTestId("community-event-list").getByRole("article")).toHaveCount(2);

  // RSVP "Going" to Sunrise Mobility & Flow and verify live count + pressed state.
  const yogaCard = page.getByTestId("event-card-cw-evt-sunrise-river-yoga");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "POST"),
    yogaCard.getByRole("button", { name: "Going", exact: true }).click(),
  ]);
  await expect(yogaCard.getByRole("button", { name: "Going", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("rsvp-count-cw-evt-sunrise-river-yoga")).toHaveText("19 going");

  // Reload the page, filter by RSVP = Going, and verify the RSVP persisted cleanly.
  const reloadEvents = page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "GET");
  await page.reload();
  await reloadEvents;
  await page.getByLabel("RSVP filter").selectOption("going");
  await expect(page.getByTestId("community-event-list").getByRole("article")).toHaveCount(1);
  await expect(page.getByTestId("event-card-cw-evt-sunrise-river-yoga")).toBeVisible();
  await expect(page.getByTestId("rsvp-count-cw-evt-sunrise-river-yoga")).toHaveText("19 going");
});
