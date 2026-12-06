import { expect, test } from "@playwright/test";

test("habits tracker prevents duplicate daily check-ins, persists streaks across reload, and renders valid 10-min meditation links", async ({ page }) => {
  const stored = new Map<string, { habitKey: string; localDate: string; completed: boolean; updatedAt: string }>();
  let postCount = 0;

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "user-habits-1", email: "alex@example.test", displayName: "Alex Mercer" } } }),
  );
  await page.route("**/api/habits**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          timezone: "America/New_York",
          logs: [...stored.values()],
        },
      });
      return;
    }

    postCount += 1;
    const body = route.request().postDataJSON() as { habitKey: string; localDate: string; completed: boolean };
    const key = `${body.habitKey}:${body.localDate}`;
    const existing = stored.get(key);
    const deduplicated = Boolean(existing && existing.completed === body.completed);
    stored.set(key, {
      habitKey: body.habitKey,
      localDate: body.localDate,
      completed: body.completed,
      updatedAt: new Date().toISOString(),
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    await route.fulfill({
      json: {
        deduplicated,
        logs: [...stored.values()],
      },
    });
  });

  const initialHabits = page.waitForResponse((res) => res.url().includes("/api/habits") && res.request().method() === "GET");
  await page.goto("/habits");
  await initialHabits;

  // Verify embedded 10-minute meditation player and fallback YouTube link.
  const iframeSrc = await page.getByTestId("habit-meditation-iframe").getAttribute("src");
  expect(iframeSrc).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}\?rel=0&modestbranding=1$/);
  const watchHref = await page.getByRole("link", { name: /Watch on YouTube/ }).getAttribute("href");
  expect(watchHref).toMatch(/^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/);

  // Rapidly click "Mark 10-min meditation complete" twice -> in-flight lock prevents duplicate overlapping POSTs.
  const completeBtn = page.getByRole("button", { name: /Mark 10-min meditation complete/ });
  const checkInSaved = page.waitForResponse((res) => res.url().includes("/api/habits") && res.request().method() === "POST");
  await completeBtn.click();
  await completeBtn.click();
  await checkInSaved;

  await expect(page.getByTestId("streak-current-meditation")).toHaveText("1 day streak");
  expect(postCount).toBe(1);

  // Reload and confirm meditation remains checked in with a 1-day streak.
  const reloadHabits = page.waitForResponse((res) => res.url().includes("/api/habits") && res.request().method() === "GET");
  await page.reload();
  await reloadHabits;
  await expect(page.getByRole("checkbox", { name: "Check in Daily meditation" })).toBeChecked();
  await expect(page.getByTestId("streak-current-meditation")).toHaveText("1 day streak");
});

test("mindfulness page renders 3 daily 10-minute players with valid embed URLs and YouTube fallback links", async ({ page }) => {
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));
  await page.goto("/mindfulness");

  await expect(page.getByTestId("meditation-video-card")).toHaveCount(3);
  const srcs = await page.getByTestId("meditation-video-iframe").evaluateAll((frames) =>
    frames.map((frame) => frame.getAttribute("src")),
  );
  for (const src of srcs) {
    expect(src).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}\?rel=0&modestbranding=1$/);
  }
  await expect(page.getByTestId("meditation-fallback-link")).toHaveCount(3);
});
