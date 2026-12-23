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

const ALL_CATEGORIES = [
  "Free community classes",
  "Street fairs",
  "Live music gatherings",
  "Local activities",
  "Live music",
  "Cultural events",
] as const;

function resolveMockNeonLocation(body: { query?: string; latitude?: number; longitude?: number }): StoredCommunity {
  const now = new Date().toISOString();
  if (typeof body.latitude === "number" && typeof body.longitude === "number") {
    if (Math.abs(body.latitude - 37.7749) < 0.5 && Math.abs(body.longitude - -122.4194) < 0.5) {
      return {
        label: "San Francisco, CA",
        city: "San Francisco",
        state: "CA",
        zip: "94102",
        latitude: body.latitude,
        longitude: body.longitude,
        source: "gps",
        updatedAt: now,
      };
    }
    return {
      label: `Near ${body.latitude.toFixed(3)}, ${body.longitude.toFixed(3)}`,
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
  if (q === "98101") {
    return {
      label: "Seattle, WA 98101",
      city: "Seattle",
      state: "WA",
      zip: "98101",
      latitude: 47.6062,
      longitude: -122.3321,
      source: "manual",
      updatedAt: now,
    };
  }
  if (q.toUpperCase() === "CO") {
    return {
      label: "CO",
      city: "",
      state: "CO",
      zip: "",
      latitude: null,
      longitude: null,
      source: "manual",
      updatedAt: now,
    };
  }
  const parts = q.split(",");
  return {
    label: q,
    city: parts[0]?.trim() ?? q,
    state: parts[1]?.trim().toUpperCase() ?? "",
    zip: "",
    latitude: null,
    longitude: null,
    source: "manual",
    updatedAt: now,
  };
}

test("CW-1123: browser GPS geolocation handles permission-denied and unavailable fallbacks, reverse-geocodes coordinates, and persists across reload", async ({ page }) => {
  let storedCommunity: StoredCommunity | null = null;
  const savedPayloads: Array<Record<string, unknown>> = [];

  await page.addInitScript(() => {
    const win = window as unknown as {
      __cw1123GeoMode?: "denied" | "unavailable" | "sf";
    };
    win.__cw1123GeoMode = "denied";
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition(
          success: (pos: { coords: { latitude: number; longitude: number; accuracy: number } }) => void,
          error?: (err: { code: number; message: string }) => void,
        ) {
          if (win.__cw1123GeoMode === "denied") {
            error?.({ code: 1, message: "Permission denied" });
            return;
          }
          if (win.__cw1123GeoMode === "unavailable") {
            error?.({ code: 2, message: "Position unavailable" });
            return;
          }
          success({ coords: { latitude: 37.7749, longitude: -122.4194, accuracy: 20 } });
        },
      },
    });
  });

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-cw1123-gps", email: "cw1123-gps@example.test", displayName: "CW1123 GPS" } } }),
  );
  await page.route("**/api/events**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { rsvps: {}, communityLocation: storedCommunity } });
      return;
    }
    const body = route.request().postDataJSON() as Record<string, unknown>;
    savedPayloads.push(body);
    if (body.action === "set_community") {
      storedCommunity = resolveMockNeonLocation(body as { query?: string; latitude?: number; longitude?: number });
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

  await page.goto("/community");
  await expect(page.getByRole("group", { name: "Filter by neighborhood" })).toHaveCount(0);
  await expect(page.getByTestId("community-selector")).toBeVisible();

  // 1. Permission-denied fallback displays clear alert and moves focus to manual input.
  await page.getByTestId("community-gps-btn").click();
  await expect(page.getByTestId("community-gps-error")).toContainText("Location permission was denied");
  await expect(page.getByTestId("community-location-input")).toBeFocused();

  // 2. Position-unavailable fallback displays non-permission error message and keeps manual fallback ready.
  await page.evaluate(() => {
    (window as unknown as { __cw1123GeoMode?: string }).__cw1123GeoMode = "unavailable";
  });
  await page.getByTestId("community-gps-btn").click();
  await expect(page.getByTestId("community-gps-error")).toContainText("Unable to read your current GPS location");
  await expect(page.getByTestId("community-location-input")).toBeFocused();

  // 3. Valid GPS coordinates reverse-geocode to "San Francisco, CA (GPS)", persist to Neon, and apply across all categories.
  await page.evaluate(() => {
    (window as unknown as { __cw1123GeoMode?: string }).__cw1123GeoMode = "sf";
  });
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "POST"),
    page.getByTestId("community-gps-btn").click(),
  ]);

  await expect(page.getByTestId("community-gps-error")).toHaveCount(0);
  await expect(page.getByTestId("active-community-badge")).toHaveText("San Francisco, CA (GPS)");
  expect(savedPayloads.at(-1)).toMatchObject({
    action: "set_community",
    latitude: 37.7749,
    longitude: -122.4194,
  });

  const tags = page.getByTestId("event-community-tag");
  await expect(tags).toHaveCount(10);
  for (let i = 0; i < 10; i++) {
    await expect(tags.nth(i)).toHaveText("San Francisco, CA");
  }

  // 4. Reload persists the GPS-resolved community cleanly from Neon without losing "(GPS)" badge.
  const reloadHydrate = page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "GET");
  await page.reload();
  await reloadHydrate;
  await expect(page.getByTestId("active-community-badge")).toHaveText("San Francisco, CA (GPS)");
  await expect(page.getByTestId("event-community-tag").first()).toHaveText("San Francisco, CA");
});

test("CW-1123: manual city, state, and ZIP inputs resolve active locations, filter all 6 event categories, sync discovery panel, and persist in Neon", async ({ page }) => {
  let storedCommunity: StoredCommunity | null = null;

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-cw1123-manual", email: "cw1123-manual@example.test", displayName: "CW1123 Manual" } } }),
  );
  await page.route("**/api/events**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { rsvps: {}, communityLocation: storedCommunity } });
      return;
    }
    const body = route.request().postDataJSON() as { action?: string; query?: string; latitude?: number; longitude?: number };
    if (body.action === "set_community") {
      storedCommunity = resolveMockNeonLocation(body);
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

  await page.goto("/community");

  // 1. Empty manual submit surfaces inline validation error.
  await page.getByTestId("community-apply-btn").click();
  await expect(page.getByTestId("community-gps-error")).toContainText("Enter a city, state, or ZIP code");

  // 2. ZIP code input ("98101") resolves to "Seattle, WA 98101".
  await page.getByTestId("community-location-input").fill("98101");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "POST"),
    page.getByTestId("community-apply-btn").click(),
  ]);
  await expect(page.getByTestId("active-community-badge")).toHaveText("Seattle, WA 98101");
  await expect(page.getByTestId("community-gps-error")).toHaveCount(0);

  // 3. State code input ("CO") resolves cleanly.
  await page.getByTestId("community-location-input").fill("CO");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "POST"),
    page.getByTestId("community-apply-btn").click(),
  ]);
  await expect(page.getByTestId("active-community-badge")).toHaveText("CO");

  // 4. City + state input ("Asheville, NC") resolves, syncs to CommunityDiscovery below, and applies across ALL 6 categories.
  await page.getByTestId("community-location-input").fill("Asheville, NC");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "POST"),
    page.getByTestId("community-apply-btn").click(),
  ]);
  await expect(page.getByTestId("active-community-badge")).toHaveText("Asheville, NC");
  await expect(page.locator("#community-location")).toHaveValue("Asheville, NC");
  await expect(page.getByRole("heading", { name: "Gatherings near Asheville, NC" })).toBeVisible();

  const categoryGroup = page.getByRole("group", { name: "Filter by category" });
  for (const cat of ALL_CATEGORIES) {
    await categoryGroup.getByRole("button", { name: cat, exact: true }).click();
    const cards = page.getByTestId("community-event-list").getByRole("article");
    const count = await cards.count();
    expect(count).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < count; i++) {
      await expect(cards.nth(i).getByTestId("event-community-tag")).toHaveText("Asheville, NC");
    }
  }

  // 5. Reload confirms Neon persistence of "Asheville, NC".
  const reloadAfterSet = page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "GET");
  await page.reload();
  await reloadAfterSet;
  await expect(page.getByTestId("active-community-badge")).toHaveText("Asheville, NC");

  // 6. Clear resets community in Neon and stays cleared after another reload.
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "POST"),
    page.getByTestId("community-clear-btn").click(),
  ]);
  await expect(page.getByTestId("active-community-badge")).toHaveText("Local Community (Default)");

  const reloadAfterClear = page.waitForResponse((res) => res.url().includes("/api/events") && res.request().method() === "GET");
  await page.reload();
  await reloadAfterClear;
  await expect(page.getByTestId("active-community-badge")).toHaveText("Local Community (Default)");
});

test("CW-1123: live /api/events route reverse-geocodes GPS coordinates, resolves manual ZIP across categories, and rejects invalid coordinates", async ({ request }) => {
  // 1. Live GPS reverse geocoding on /api/events
  const gpsRes = await request.get("/api/events?lat=39.7392&lng=-104.9903&timezone=UTC");
  expect(gpsRes.status()).toBe(200);
  const gpsBody = (await gpsRes.json()) as {
    communityLocation: StoredCommunity | null;
    events: Array<{ category: string; community: string; location: string }>;
  };
  expect(gpsBody.communityLocation).toMatchObject({
    label: "Denver, CO",
    city: "Denver",
    state: "CO",
    source: "gps",
  });
  expect(gpsBody.events).toHaveLength(10);
  expect(new Set(gpsBody.events.map((e) => e.category))).toEqual(new Set(ALL_CATEGORIES));
  expect(gpsBody.events.every((e) => e.community === "Denver, CO")).toBe(true);

  // 2. Live manual ZIP code + category filtering
  const zipRes = await request.get("/api/events?community=78701&category=Street%20fairs&timezone=UTC");
  expect(zipRes.status()).toBe(200);
  const zipBody = (await zipRes.json()) as {
    communityLocation: StoredCommunity | null;
    events: Array<{ category: string; community: string; location: string }>;
  };
  expect(zipBody.communityLocation?.label).toBe("Austin, TX 78701");
  expect(zipBody.events.length).toBeGreaterThanOrEqual(1);
  expect(zipBody.events.every((e) => e.category === "Street fairs" && e.community === "Austin, TX 78701")).toBe(true);

  // 3. Invalid GPS coordinates return 400
  const invalidRes = await request.get("/api/events?lat=999&lng=-104");
  expect(invalidRes.status()).toBe(400);
});
