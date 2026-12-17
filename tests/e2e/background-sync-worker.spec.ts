import { expect, test } from "@playwright/test";

test("Background Web Worker flushes queued SQLite workout logs and telemetry mutations in a batch to Neon PostgreSQL (/api/sync) upon connection recovery", async ({
  context,
  page,
}) => {
  const receivedBatches: Array<{
    workerHeader: string | null;
    mutations: Array<{ id: string; entityType: string; idempotencyKey: string; payloadJson: string }>;
  }> = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "bgw-user-1", email: "kai@example.test", displayName: "Kai Patel" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { settings: { timeFormat: "12h" } } }),
  );
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: null } }));
  await page.route("**/api/habits**", (route) => route.fulfill({ json: { habits: [], logs: [] } }));
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], metrics: null, reminders: null } }),
  );
  await page.route("**/api/workouts**", (route) =>
    route.fulfill({
      json: { workoutLogs: [], activities: [], bodyComposition: null, bodyCompositionHistory: [] },
    }),
  );
  await page.route("**/api/sync", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as {
        mutations: Array<{ id: string; entityType: string; idempotencyKey: string; payloadJson: string }>;
      };
      receivedBatches.push({
        workerHeader: route.request().headers()["x-sync-worker"] ?? null,
        mutations: body.mutations,
      });
      await route.fulfill({
        json: {
          ok: true,
          results: body.mutations.map((m) => ({
            id: m.id,
            idempotencyKey: m.idempotencyKey,
            entityType: m.entityType,
            status: "synced",
          })),
          syncedCount: body.mutations.length,
          duplicateCount: 0,
          rejectedCount: 0,
          syncedAt: new Date().toISOString(),
        },
      });
      return;
    }
    await route.fulfill({ json: { syncedCount: 0, lastSyncedAt: null, recentReceipts: [] } });
  });

  const workerScriptLoaded = page.waitForResponse(
    (res) => res.url().includes("/sync-worker.js") && res.status() === 200,
  );
  await page.goto("/fitness");
  await workerScriptLoaded;
  await expect(page.getByTestId("live-telemetry-panel")).toBeVisible();

  // 1. Simulate network interface disconnect
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));

  // 2. Record telemetry session + 2 HR samples + Day 1 workout log while disconnected
  await page.getByTestId("telemetry-start-btn").click();
  await page.getByTestId("telemetry-sample-128").click();
  await page.getByTestId("telemetry-sample-164").click();
  await page.getByRole("button", { name: /^Save Day \d+ log/ }).first().click();

  const offlineBadge = page.getByTestId("offline-sync-badge");
  await expect(offlineBadge).toBeVisible();
  await expect(offlineBadge).toContainText("Offline · SQLite Queue: 4 pending");
  // Dedicated same-origin /sync-worker.js Web Worker initialized cleanly under strict CSP
  await expect(offlineBadge).toHaveAttribute("data-worker-mode", "web-worker");
  expect(receivedBatches).toHaveLength(0);

  // 3. Reconnect network interface -> BackgroundSyncWorker automatically flushes batch to /api/sync
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));

  await expect.poll(() => receivedBatches.length).toBeGreaterThanOrEqual(1);
  await expect(page.getByTestId("offline-sync-badge")).toHaveCount(0);
  await expect(page.getByTestId("bg-sync-synced-badge")).toContainText("Neon Synced (4)");

  // Confirm all 4 SQLite mutations were delivered by the background Web Worker in priority order
  const allMutations = receivedBatches.flatMap((b) => b.mutations);
  expect(allMutations).toHaveLength(4);
  expect(receivedBatches[0].workerHeader).toBe("web-worker");
  expect(allMutations[0].entityType).toBe("workout_log");
  expect(allMutations.some((m) => m.entityType === "telemetry_sample")).toBe(true);
});
