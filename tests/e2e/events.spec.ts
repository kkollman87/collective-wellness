import { expect, test } from "@playwright/test";

type StoredCommunity = {
  label: string;
  city: string;
  state: string;
  zip: string;
  latitude: number | null;
  longitude: number | null;
  source: "gps" | "manual";
  updatedAt: string;
};

function resolveMockCommunity(body: { query?: string; latitude?: number; longitude?: number }): StoredCommunity {
  const now = new Date().toISOString();
  if (typeof body.latitude === "number" && typeof body.longitude === "number") {
    if (Math.abs(body.latitude - 39.7392) < 1 && Math.abs(body.longitude - -104.9903) < 1) {
      return {
        label: "Denver, CO",
        city: "Denver",
        state: "CO",
        zip: "80202",
        latitude: body.latitude,
        longitude: body.longitude,
        source: "gps",
        updatedAt: now,
      };
    }
    return {
      label: `Near ${body.latitude.toFixed(2)}, ${body.longitude.toFixed(2)}`,
      city: "",
      state: "",
      zip: "",
      latitude: body.latitude,
      longitude: body.longitude,
      source: "gps",
      updatedAt: now,
    };
  }
  const q = (body.query ?? "").trim();
  if (q === "78701") {
    return {
      label: "Austin, TX 78701",
      city: "Austin",
      state: "TX",
      zip: "78701",
      latitude: 30.2672,
      longitude: -97.7431,
      source: "manual",
      updatedAt: now,
    };
  }
  return {
    label: q,
    city: q.split(",")[0]?.trim() ?? q,
    state: q.split(",")[1]?.trim() ?? "",
    zip: "",
    latitude: null,
    longitude: null,
    source: "manual",
    updatedAt: now,
  };
}

test("community event calendar replaces neighborhoods with manual community selector, applies across categories, and persists community and RSVPs across reload", async ({ page }) => {
  const storedRsvps: Record<string, "going" | "interested"> = {};
  let storedCommunity: StoredCommunity | null = null;

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-events-1", email: "carlos@example.test", displayName: "Carlos Ortiz" } } }),
  );
  await page.route("**/api/events**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          rsvps: { ...storedRsvps },
          communityLocation: storedCommunity,
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as {
      action?: "set_community" | "clear_community";
      query?: string;
      latitude?: number;
      longitude?: number;
      eventId?: string;
      status?: "going" | "interested" | "none";
    };
    if (body.action === "set_community") {
      storedCommunity = resolveMockCommunity(body);
      await route.fulfill({ json: { ok: true, communityLocation: storedCommunity } });
      return;
    }
    if (body.action === "clear_community") {
      storedCommunity = null;
      await route.fulfill({ json: { ok: true, communityLocation: null } });
      return;
    }
    if (body.eventId && body.status) {
      if (body.status === "none") delete storedRsvps[body.eventId];
      else storedRsvps[body.eventId] = body.status;
      await route.fulfill({ json: { eventId: body.eventId, status: body.status, rsvps: { ...storedRsvps } } });
      return;
    }
    await route.fulfill({ status: 400, json: { error: "Invalid request" } });
  });

  const initialEvents = page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "GET");
  await page.goto("/community");
  await initialEvents;

  // Neighborhoods filter is replaced by the Community selector.
  await expect(page.getByRole("group", { name: "Filter by neighborhood" })).toHaveCount(0);
  await expect(page.getByTestId("community-selector")).toBeVisible();
  await expect(page.getByTestId("active-community-badge")).toHaveText("Local Community (Default)");

  // Default 30-day window shows all 10 curated events.
  await expect(page.getByTestId("community-event-list").getByRole("article")).toHaveCount(10);

  // Filter by date preset "Today" -> narrows cleanly to today's event.
  await page.getByRole("group", { name: "Date range presets" }).getByRole("button", { name: "Today", exact: true }).click();
  await expect(page.getByTestId("community-event-list").getByRole("article")).toHaveCount(1);
  await expect(page.getByTestId("event-card-cw-evt-sunrise-river-yoga")).toBeVisible();

  // Widen back to "Next 30 days", enter a ZIP code ("78701"), and confirm resolved location applies across all categories.
  await page.getByRole("group", { name: "Date range presets" }).getByRole("button", { name: "Next 30 days" }).click();
  await page.getByTestId("community-location-input").fill("78701");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "POST"),
    page.getByTestId("community-apply-btn").click(),
  ]);
  await expect(page.getByTestId("active-community-badge")).toHaveText("Austin, TX 78701");
  await expect(page.getByTestId("event-results-summary")).toContainText("in Austin, TX 78701");

  // All 10 events across all categories reflect the resolved community.
  const communityTags = page.getByTestId("event-community-tag");
  await expect(communityTags).toHaveCount(10);
  for (let i = 0; i < 10; i++) {
    await expect(communityTags.nth(i)).toHaveText("Austin, TX 78701");
  }

  // Filter by category ("Free community classes") while keeping the active community.
  await page.getByRole("group", { name: "Filter by category" }).getByRole("button", { name: "Free community classes" }).click();
  await expect(page.getByTestId("community-event-list").getByRole("article")).toHaveCount(2);
  await expect(page.getByTestId("event-community-tag").first()).toHaveText("Austin, TX 78701");

  // RSVP "Going" to Sunrise Mobility & Flow and verify live count + pressed state.
  const yogaCard = page.getByTestId("event-card-cw-evt-sunrise-river-yoga");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "POST"),
    yogaCard.getByRole("button", { name: "Going", exact: true }).click(),
  ]);
  await expect(yogaCard.getByRole("button", { name: "Going", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("rsvp-count-cw-evt-sunrise-river-yoga")).toHaveText("19 going");

  // Reload the page and verify BOTH the persisted community and RSVP survive from Neon.
  const reloadEvents = page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "GET");
  await page.reload();
  await reloadEvents;
  await expect(page.getByTestId("active-community-badge")).toHaveText("Austin, TX 78701");
  await page.getByLabel("RSVP filter").selectOption("going");
  await expect(page.getByTestId("community-event-list").getByRole("article")).toHaveCount(1);
  await expect(page.getByTestId("event-card-cw-evt-sunrise-river-yoga")).toBeVisible();
  await expect(page.getByTestId("event-community-tag").first()).toHaveText("Austin, TX 78701");
  await expect(page.getByTestId("rsvp-count-cw-evt-sunrise-river-yoga")).toHaveText("19 going");
});

test("community selector supports GPS reverse geocoding, permission-error fallback, and clearing location", async ({ page }) => {
  let storedCommunity: StoredCommunity | null = null;

  await page.addInitScript(() => {
    const win = window as unknown as {
      __cwGeoMode?: "deny" | "denver";
    };
    win.__cwGeoMode = "deny";
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition(
          success: (pos: { coords: { latitude: number; longitude: number; accuracy: number } }) => void,
          error?: (err: { code: number; message: string }) => void,
        ) {
          if (win.__cwGeoMode === "deny") {
            error?.({ code: 1, message: "User denied Geolocation" });
            return;
          }
          success({ coords: { latitude: 39.7392, longitude: -104.9903, accuracy: 25 } });
        },
      },
    });
  });

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-events-gps", email: "maya@example.test", displayName: "Maya Lin" } } }),
  );
  await page.route("**/api/events**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { rsvps: {}, communityLocation: storedCommunity } });
      return;
    }
    const body = route.request().postDataJSON() as {
      action?: "set_community" | "clear_community";
      query?: string;
      latitude?: number;
      longitude?: number;
    };
    if (body.action === "set_community") {
      storedCommunity = resolveMockCommunity(body);
      await route.fulfill({ json: { ok: true, communityLocation: storedCommunity } });
      return;
    }
    if (body.action === "clear_community") {
      storedCommunity = null;
      await route.fulfill({ json: { ok: true, communityLocation: null } });
      return;
    }
    await route.fulfill({ json: { ok: true } });
  });

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/community");
  await expect(page.getByTestId("community-selector")).toBeVisible();

  // 1. GPS permission denied triggers accessible alert and focuses manual input for fallback.
  await page.getByTestId("community-gps-btn").click();
  await expect(page.getByTestId("community-gps-error")).toContainText("Location permission was denied");
  await expect(page.getByTestId("community-location-input")).toBeFocused();

  // 2. Fallback to manual city/state entry clears the error and updates events across categories.
  await page.getByTestId("community-location-input").fill("Boulder, CO");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "POST"),
    page.getByTestId("community-apply-btn").click(),
  ]);
  await expect(page.getByTestId("community-gps-error")).toHaveCount(0);
  await expect(page.getByTestId("active-community-badge")).toHaveText("Boulder, CO");

  // 3. Grant GPS coordinates -> reverse geocodes to Denver, CO (GPS) across all event categories.
  await page.evaluate(() => {
    (window as unknown as { __cwGeoMode?: string }).__cwGeoMode = "denver";
  });
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "POST"),
    page.getByTestId("community-gps-btn").click(),
  ]);
  await expect(page.getByTestId("active-community-badge")).toHaveText("Denver, CO (GPS)");
  await expect(page.getByTestId("event-community-tag").first()).toHaveText("Denver, CO");

  // Verify category filtering preserves GPS-resolved community across another category.
  await page.getByRole("group", { name: "Filter by category" }).getByRole("button", { name: "Local activities" }).click();
  await expect(page.getByTestId("community-event-list").getByRole("article")).toHaveCount(2);
  await expect(page.getByTestId("event-community-tag").first()).toHaveText("Denver, CO");

  // 4. Clear community resets to default and persists clear to Neon.
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "POST"),
    page.getByTestId("community-clear-btn").click(),
  ]);
  await expect(page.getByTestId("active-community-badge")).toHaveText("Local Community (Default)");

  // 5. No horizontal overflow on 375px mobile viewport.
  const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(hasOverflow).toBe(false);
});
