import { expect, test } from "@playwright/test";

test("Offline-first SQLite sync queues workout logs and telemetry updates while disconnected and auto-flushes on reconnect", async ({
  context,
  page,
}) => {
  const syncedWorkouts: Array<Record<string, unknown>> = [];
  const syncedTelemetry: Array<{ body: Record<string, unknown>; idempotencyKey: string | null }> = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "offline-user-1", email: "dana@example.test", displayName: "Dana Park" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { settings: { timeFormat: "12h" } } }),
  );
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: null } }));
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { habits: [], logs: [] } }));
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], metrics: null, reminders: null } }),
  );
  await page.route("**/api/workouts**", async (route) => {
    if (route.request().method() === "POST") {
      syncedWorkouts.push(route.request().postDataJSON() as Record<string, unknown>);
      await route.fulfill({ json: { ok: true } });
      return;
    }
    await route.fulfill({
      json: { workoutLogs: [], activities: [], bodyComposition: null, bodyCompositionHistory: [] },
    });
  });
  await page.route("**/api/telemetry**", async (route) => {
    if (route.request().method() === "POST") {
      syncedTelemetry.push({
        body: route.request().postDataJSON() as Record<string, unknown>,
        idempotencyKey: route.request().headers()["x-idempotency-key"] ?? null,
      });
      await route.fulfill({ json: { ok: true, frames: [] } });
      return;
    }
    await route.fulfill({ status: 200, contentType: "text/event-stream", body: ": heartbeat\n\n" });
  });

  await page.goto("/fitness");
  await expect(page.getByTestId("live-telemetry-panel")).toBeVisible();

  // 1. Disconnect network interfaces
  await context.setOffline(true);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("offline"));
  });

  // 2. Start telemetry and stream heart-rate samples while completely offline
  await page.getByTestId("telemetry-start-btn").click();
  await expect(page.getByTestId("telemetry-transport-badge")).toContainText("Local Stream");

  await page.getByTestId("telemetry-sample-128").click();
  await expect(page.getByTestId("telemetry-current-bpm")).toHaveText("128 bpm");
  await page.getByTestId("telemetry-sample-164").click();
  await expect(page.getByTestId("telemetry-current-bpm")).toHaveText("164 bpm");

  // 3. Save a workout day log while offline -> queued in SQLite
  const saveDayBtn = page.getByRole("button", { name: /^Save Day \d+ log/ }).first();
  await saveDayBtn.click();
  await expect(page.getByText(/queued in SQLite sync store/i)).toBeVisible();

  // Verify SQLite offline queue badge reflects queued workout + telemetry updates
  await expect(page.getByTestId("offline-sync-badge")).toBeVisible();
  await expect(page.getByTestId("offline-sync-badge")).toContainText("Offline · SQLite Queue:");
  await expect(page.getByTestId("offline-sync-badge")).toContainText("4 pending");

  // Nothing hit the network while disconnected
  expect(syncedWorkouts).toHaveLength(0);
  expect(syncedTelemetry).toHaveLength(0);

  // 4. Reconnect network interfaces -> OfflineSyncEngine auto-flushes queued SQLite items
  await context.setOffline(false);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
  });

  await expect.poll(() => syncedWorkouts.length).toBeGreaterThanOrEqual(1);
  await expect.poll(() => syncedTelemetry.length).toBeGreaterThanOrEqual(3);

  // Verify queue drains cleanly to 0 pending and badge hides
  await expect(page.getByTestId("offline-sync-badge")).toHaveCount(0);

  // Verify idempotency headers and payload fidelity
  expect(syncedTelemetry.every((item) => Boolean(item.idempotencyKey))).toBe(true);
  const bpms = syncedTelemetry
    .filter((item) => item.body.type === "metric:sample")
    .map((item) => item.body.bpm);
  expect(bpms).toEqual([128, 164]);
});
