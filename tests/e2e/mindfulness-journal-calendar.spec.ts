import { expect, test } from "@playwright/test";

test("Mind section verifies Google Calendar OAuth transition, ICS feed URL sync, 3 daily GGIA prompts rotation, and encrypted Journal CRUD persistence", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-16T15:00:00.000Z") });

  let googleConnected = false;
  let icsUrlSaved: string | null = null;
  let calendarEvents: Array<{
    id: string;
    title: string;
    localDate: string;
    startTime: string;
    calendarName: string;
    location?: string;
  }> = [];

  type MockEntry = {
    id: string;
    title: string;
    body: string;
    entryDate: string;
    promptTitle: string | null;
    promptUrl: string | null;
    encrypted: boolean;
    createdAt: string;
    updatedAt: string;
  };
  const journalStore = new Map<string, MockEntry>();
  let entrySeq = 0;

  const PROMPT_SETS = [
    [
      {
        id: "ggia-three-good-things",
        title: "Three Good Things",
        prompt: "Write down three good things that happened today and why they went well.",
        sourceUrl: "https://ggia.berkeley.edu/practice/three-good-things",
        category: "UC Berkeley GGIA",
        source: "ggia-live",
      },
      {
        id: "ggia-awe-walk",
        title: "Awe Walk",
        prompt: "Describe one moment of awe or quiet wonder you observed today.",
        sourceUrl: "https://ggia.berkeley.edu/practice/awe_walk",
        category: "UC Berkeley GGIA",
        source: "ggia-live",
      },
      {
        id: "ggia-self-compassion",
        title: "Self-Compassionate Letter",
        prompt: "Write a supportive letter to yourself from a wise, caring friend.",
        sourceUrl: "https://ggia.berkeley.edu/practice/self_compassionate_letter",
        category: "UC Berkeley GGIA",
        source: "ggia-live",
      },
    ],
    [
      {
        id: "ggia-mindful-breathing",
        title: "Mindful Breathing Reflection",
        prompt: "Observe your breath for 5 minutes and note sensations in your body.",
        sourceUrl: "https://ggia.berkeley.edu/practice/mindful_breathing",
        category: "UC Berkeley GGIA",
        source: "ggia-live",
      },
      {
        id: "ggia-savoring-walk",
        title: "Savoring Walk",
        prompt: "Recall positive sights, sounds, and textures from a short mindful walk.",
        sourceUrl: "https://ggia.berkeley.edu/practice/savoring_walk",
        category: "UC Berkeley GGIA",
        source: "ggia-live",
      },
      {
        id: "ggia-best-possible-self",
        title: "Best Possible Self",
        prompt: "Imagine a fulfilling day five years from now with steady mindful habits.",
        sourceUrl: "https://ggia.berkeley.edu/practice/best_possible_self",
        category: "UC Berkeley GGIA",
        source: "ggia-live",
      },
    ],
  ];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "mind-user-1", email: "maya@example.test", displayName: "Maya Lin" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        timeFormat: "12h",
        profileVersion: 1,
        onboardingProfile: { workoutDays: 3 },
      },
    }),
  );
  await page.route("**/api/calendar/google/start**", async (route) => {
    // Simulate completed Google OAuth roundtrip returning to /mindfulness?calendarSynced=google#calendar.
    googleConnected = true;
    calendarEvents = [
      ...calendarEvents.filter((e) => !e.id.startsWith("gcal-")),
      {
        id: "gcal-e2e-1",
        title: "Therapist Check-In",
        localDate: "2026-12-16",
        startTime: "16:30",
        calendarName: "Google Calendar",
        location: "Video Call",
      },
    ];
    await route.fulfill({
      status: 302,
      headers: { Location: "/mindfulness?calendarSynced=google#calendar" },
    });
  });
  await page.route("**/api/calendar/events**", async (route) => {
    if (route.request().method() === "DELETE") {
      googleConnected = false;
      calendarEvents = calendarEvents.filter((e) => !e.id.startsWith("gcal-"));
      await route.fulfill({ json: { ok: true } });
      return;
    }
    await route.fulfill({
      json: {
        googleConnected,
        icsConnected: Boolean(icsUrlSaved),
        icsUrl: icsUrlSaved,
        icsCalendarName: icsUrlSaved ? "Studio Schedule" : null,
        appointments: calendarEvents,
      },
    });
  });
  await page.route("**/api/calendar/ics", async (route) => {
    const body = route.request().postDataJSON() as { icsUrl?: string };
    icsUrlSaved = (body.icsUrl ?? "").replace(/^webcal:\/\//i, "https://");
    const icsAppt = {
      id: "ics-e2e-url-1",
      title: "Evening Sound Bath",
      localDate: "2026-12-16",
      startTime: "19:00",
      calendarName: "Studio Schedule",
      location: "Community Loft",
    };
    calendarEvents = [...calendarEvents.filter((e) => e.id !== icsAppt.id), icsAppt];
    await route.fulfill({
      json: {
        ok: true,
        count: 1,
        icsUrl: icsUrlSaved,
        calendarName: "Studio Schedule",
        appointments: [icsAppt],
      },
    });
  });
  await page.route("**/api/mindfulness/prompts**", async (route) => {
    const reqUrl = new URL(route.request().url());
    const shuffle = Number(reqUrl.searchParams.get("shuffle") ?? "0");
    const chosen = PROMPT_SETS[shuffle % PROMPT_SETS.length];
    await route.fulfill({
      json: {
        dateKey: "2026-12-16",
        source: "ggia-live",
        sourceName: "UC Berkeley Greater Good in Action",
        sourceUrl: "https://ggia.berkeley.edu/",
        prompts: chosen,
      },
    });
  });
  await page.route("**/api/mindfulness/journal/**", async (route) => {
    const id = route.request().url().split("/").pop() ?? "";
    const method = route.request().method();
    if (method === "GET") {
      const found = journalStore.get(id);
      if (!found) return route.fulfill({ status: 404, json: { error: "Not found" } });
      return route.fulfill({ json: { ok: true, entry: found } });
    }
    if (method === "PATCH") {
      const existing = journalStore.get(id);
      if (!existing) return route.fulfill({ status: 404, json: { error: "Not found" } });
      const body = route.request().postDataJSON() as { title: string; body: string; entryDate: string };
      const updated = { ...existing, ...body, updatedAt: "2026-12-16T15:30:00.000Z" };
      journalStore.set(id, updated);
      return route.fulfill({ json: { ok: true, entry: updated } });
    }
    if (method === "DELETE") {
      journalStore.delete(id);
      return route.fulfill({ json: { ok: true, deletedId: id } });
    }
    return route.continue();
  });
  await page.route("**/api/mindfulness/journal", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          encryptedAtRest: true,
          algorithm: "AES-256-GCM",
          entries: [...journalStore.values()],
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as {
      title: string;
      body: string;
      entryDate: string;
      promptTitle?: string | null;
      promptUrl?: string | null;
    };
    entrySeq += 1;
    const created: MockEntry = {
      id: `entry-${entrySeq}`,
      title: body.title,
      body: body.body,
      entryDate: body.entryDate,
      promptTitle: body.promptTitle ?? null,
      promptUrl: body.promptUrl ?? null,
      encrypted: true,
      createdAt: `2026-12-16T15:0${entrySeq}:00.000Z`,
      updatedAt: `2026-12-16T15:0${entrySeq}:00.000Z`,
    };
    journalStore.set(created.id, created);
    await route.fulfill({ status: 201, json: { ok: true, encryptedAtRest: true, entry: created } });
  });

  // 1. Navigate to /mindfulness: Google Calendar starts "Not connected"; clicking Connect transitions cleanly to "Connected ✓".
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/mindfulness");
  await expect(page.getByTestId("google-calendar-status")).toHaveText("Not connected");
  await expect(page.getByTestId("ics-sync-status")).toHaveText("Not synced");

  await page.getByTestId("google-calendar-connect-link").click();
  await expect(page.getByTestId("google-calendar-status")).toHaveText("Connected ✓");
  await expect(page.getByTestId("calendar-synced-preview")).toContainText("Therapist Check-In");

  // 2. Sync a webcal:// ICS feed URL -> transitions ICS status to "Synced ✓" and displays parsed appointment.
  await page.getByTestId("ics-url-input").fill("webcal://studio.example.org/mindfulness.ics");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/calendar/ics") && res.request().method() === "POST"),
    page.getByTestId("sync-ics-url-button").click(),
  ]);
  await expect(page.getByTestId("ics-sync-status")).toHaveText("Synced ✓");
  await expect(page.getByTestId("calendar-synced-preview")).toContainText("Evening Sound Bath");

  // 3. GGIA 3 daily prompts render with ggia.berkeley.edu links, and Shuffle rotates to 3 fresh prompts.
  await expect(page.getByTestId("ggia-prompt-card-0")).toContainText("Three Good Things");
  await expect(page.getByTestId("ggia-prompt-card-1")).toContainText("Awe Walk");
  await expect(page.getByTestId("ggia-prompt-card-2")).toContainText("Self-Compassionate Letter");
  await expect(page.getByTestId("ggia-prompt-link-0")).toHaveAttribute(
    "href",
    "https://ggia.berkeley.edu/practice/three-good-things",
  );

  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/mindfulness/prompts") && res.url().includes("shuffle=1")),
    page.getByTestId("ggia-shuffle-prompts").click(),
  ]);
  await expect(page.getByTestId("ggia-prompt-card-0")).toContainText("Mindful Breathing Reflection");

  // 4. Use a GGIA prompt, write Title & Body, save encrypted entry, add a second entry on another date, reload, browse/retrieve, edit, and delete.
  await page.getByTestId("ggia-use-prompt-0").click();
  await expect(page.getByTestId("journal-title-input")).toHaveValue("Mindful Breathing Reflection");
  await page.getByTestId("journal-body-input").fill("Slow 4-second inhales settled my shoulders before lunch.");
  await Promise.all([
    page.waitForResponse((res) => res.url().endsWith("/api/mindfulness/journal") && res.request().method() === "POST"),
    page.getByTestId("journal-save-button").click(),
  ]);
  await expect(page.getByTestId("journal-reader-title")).toHaveText("Mindful Breathing Reflection");
  await expect(page.getByTestId("journal-reader-body")).toContainText("Slow 4-second inhales");

  await page.getByTestId("journal-title-input").fill("Gratitude Note");
  await page.getByTestId("journal-date-input").fill("2026-12-15");
  await page.getByTestId("journal-body-input").fill("Grateful for a quiet evening walk with tea.");
  await Promise.all([
    page.waitForResponse((res) => res.url().endsWith("/api/mindfulness/journal") && res.request().method() === "POST"),
    page.getByTestId("journal-save-button").click(),
  ]);

  // Reload and confirm Google Calendar Connected status + both encrypted journal entries persist.
  await page.reload();
  await expect(page.getByTestId("google-calendar-status")).toHaveText("Connected ✓");
  await expect(page.getByTestId("journal-entry-item-entry-1")).toContainText("Mindful Breathing Reflection");
  await expect(page.getByTestId("journal-entry-item-entry-2")).toContainText("Gratitude Note");

  // Browse by date (2026-12-15) and retrieve the individual entry.
  await page.getByTestId("journal-filter-date").fill("2026-12-15");
  await expect(page.getByTestId("journal-entry-item-entry-1")).toHaveCount(0);
  await page.getByTestId("journal-entry-item-entry-2").click();
  await expect(page.getByTestId("journal-reader-title")).toHaveText("Gratitude Note");
  await expect(page.getByTestId("journal-reader-body")).toContainText("quiet evening walk");

  // Edit & update the retrieved entry, then delete it cleanly.
  await page.getByTestId("journal-reader-edit").click();
  await page.getByTestId("journal-title-input").fill("Gratitude Note Revised");
  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/mindfulness/journal/entry-2") && res.request().method() === "PATCH"),
    page.getByTestId("journal-save-button").click(),
  ]);
  await expect(page.getByTestId("journal-reader-title")).toHaveText("Gratitude Note Revised");

  await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/mindfulness/journal/entry-2") && res.request().method() === "DELETE"),
    page.getByTestId("journal-reader-delete").click(),
  ]);
  await expect(page.getByTestId("journal-entry-item-entry-2")).toHaveCount(0);

  // 5. Verify zero horizontal overflow at 375px on /mindfulness.
  await page.setViewportSize({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
