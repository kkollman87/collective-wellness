import fs from "node:fs";
import { expect, test } from "@playwright/test";
import {
  encryptCoachBundleClientSide,
  type DecryptedCoachContext,
} from "../../src/lib/coach-crypto";
import {
  MEDICAL_DISCLAIMER_BANNER,
  MEDICAL_DISCLAIMER_FOOTER,
} from "../../src/lib/coach-guardrails";
import { aggregateWeeklyRecap, buildWeeklyRecapPdf } from "../../src/lib/weekly-recap";

test("AI Health Coach decrypts zero-knowledge summaries locally, streams mocked LLM tokens, aggregates Weekly Recap, and downloads a valid PDF", async ({
  page,
}) => {
  const passphrase = "summit-zk-passphrase";
  const secretContext: DecryptedCoachContext = {
    workout: {
      weeklyCompleted: 4,
      weeklyTarget: 4,
      totalVolumeLb: 18450,
      activeSplit: "4-day Strength & Conditioning",
      recentFocusZones: ["Posterior Chain", "Core"],
      lastSessionDate: "2026-12-22",
    },
    habit: {
      activeStreakDays: 16,
      weeklyConsistencyPct: 95,
      completedToday: ["meditation", "hydration", "sleep"],
      totalHabits: 3,
    },
    sleep: {
      avgDurationHours: 7.9,
      latestSleepScore: 90,
      avgBedtime: "10:15 PM",
      cpapUsed: true,
      eveningRoutinePct: 100,
    },
    fasting: {
      fastingWindow: "4:00 PM - 8:00 PM (4 to 8)",
      dietStyle: "Intermittent Fasting",
      activeDaysPerWeek: 6,
      hydrationCupsToday: 9,
      mealLogsToday: 2,
    },
  };

  const encryptedEnvelopes = await encryptCoachBundleClientSide(secretContext, passphrase, {
    iterations: 20_000,
  });

  const capturedChatPayloads: Array<{ userMessage: string; assembledPrompt: string }> = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "recap-e2e-1", email: "elena@example.test", displayName: "Elena Brooks" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { settings: { timeFormat: "12h" } } }),
  );
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: null } }));
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], snapshots: [], reminders: null } }),
  );

  await page.route("**/api/coach/chat", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          zeroKnowledge: true,
          encryptionAlgorithm: "AES-GCM-256",
          kdf: "PBKDF2-SHA256",
          envelopes: encryptedEnvelopes,
          updatedAt: "2026-12-22T23:00:00.000Z",
          medicalDisclaimer: MEDICAL_DISCLAIMER_BANNER,
        },
      });
      return;
    }

    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { userMessage: string; assembledPrompt: string };
      capturedChatPayloads.push(body);
      const streamedReply =
        `Based on your locally decrypted 18,450 lb weekly volume, 16-day habit streak, and 7.9h sleep average, ` +
        `open your 4:00 PM - 8:00 PM eating window with 45g protein post-workout. ${MEDICAL_DISCLAIMER_FOOTER}`;

      const sseBody =
        `event: guardrail\ndata: ${JSON.stringify({
          classification: "wellness_guidance",
          allowCoaching: true,
          reason: "Educational wellness coaching.",
          mandatoryNotice: null,
          disclaimer: MEDICAL_DISCLAIMER_FOOTER,
        })}\n\n` +
        `event: token\ndata: ${JSON.stringify({ delta: streamedReply.slice(0, 75), index: 0 })}\n\n` +
        `event: token\ndata: ${JSON.stringify({ delta: streamedReply.slice(75), index: 1 })}\n\n` +
        `event: done\ndata: ${JSON.stringify({
          fullText: streamedReply,
          classification: "wellness_guidance",
          disclaimerIncluded: true,
          provider: "external-llm",
          zeroKnowledgeVerified: true,
        })}\n\n`;

      await route.fulfill({
        status: 200,
        contentType: "text/event-stream; charset=utf-8",
        body: sseBody,
      });
      return;
    }

    await route.continue();
  });

  await page.route("**/api/coach/recap**", async (route) => {
    const body =
      route.request().method() === "POST"
        ? (route.request().postDataJSON() as { format?: string; displayName?: string; decryptedContext?: Partial<DecryptedCoachContext> })
        : { format: "json" };

    const recap = aggregateWeeklyRecap({
      weekEndDate: "2026-12-22",
      displayName: body.displayName || "Elena Brooks",
      decryptedContext: body.decryptedContext ?? secretContext,
    });

    if (body.format === "pdf") {
      const pdfBytes = buildWeeklyRecapPdf(recap);
      await route.fulfill({
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": 'attachment; filename="collective-wellness-weekly-recap-2026-12-22.pdf"',
        },
        body: Buffer.from(pdfBytes),
      });
      return;
    }

    await route.fulfill({ json: { ok: true, recap } });
  });

  await page.goto("/coach");

  // 1. Unlock zero-knowledge vault locally via Web Crypto AES-GCM-256
  await page.getByTestId("coach-passphrase-input").fill(passphrase);
  await page.getByTestId("coach-unlock-btn").click();
  await expect(page.getByTestId("coach-vault-badge")).toContainText("Vault Decrypted Locally");
  await expect(page.getByTestId("coach-decrypted-workout")).toContainText("18,450 lb");
  await expect(page.getByTestId("coach-decrypted-habit")).toContainText("16-day streak");

  // 2. Stream conversational reply from mocked LLM provider & confirm zero passphrase leakage
  await page.getByTestId("coach-chat-input").fill("Plan my protein timing for my 4-to-8 fasting window");
  await page.getByTestId("coach-send-btn").click();

  const reply = page.getByTestId("coach-message-assistant").first();
  await expect(reply).toContainText("18,450 lb");
  await expect(reply).toContainText("4:00 PM - 8:00 PM");
  await expect(reply).toContainText("Medical Disclaimer");
  expect(capturedChatPayloads).toHaveLength(1);
  expect(JSON.stringify(capturedChatPayloads[0])).not.toContain(passphrase);

  // 3. Generate Weekly Recap and verify aggregated 7-day metrics
  await page.getByTestId("weekly-recap-generate-btn").click();
  await expect(page.getByTestId("weekly-recap-card")).toBeVisible();
  await expect(page.getByTestId("weekly-recap-period")).toContainText("2026-12-16 to 2026-12-22");
  await expect(page.getByTestId("weekly-recap-workouts")).toContainText("4/4 (100%)");
  await expect(page.getByTestId("weekly-recap-workouts")).toContainText("18,450 lb");
  await expect(page.getByTestId("weekly-recap-habits")).toContainText("95% consistency");
  await expect(page.getByTestId("weekly-recap-sleep")).toContainText("7.9h avg");
  await expect(page.getByTestId("weekly-recap-fasting")).toContainText("4:00 PM - 8:00 PM");

  // 4. Trigger PDF Download and verify the actual downloaded binary file is a valid %PDF-1.4 document
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("weekly-recap-pdf-btn").click(),
  ]);

  expect(download.suggestedFilename()).toBe("collective-wellness-weekly-recap-2026-12-22.pdf");
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();

  const pdfBuffer = fs.readFileSync(downloadPath!);
  expect(pdfBuffer.byteLength).toBeGreaterThan(800);
  const pdfAscii = pdfBuffer.toString("latin1");
  expect(pdfAscii.startsWith("%PDF-1.4\n")).toBe(true);
  expect(pdfAscii).toContain("COLLECTIVE WELLNESS - WEEKLY WELLNESS RECAP");
  expect(pdfAscii).toContain("Elena Brooks");
  expect(pdfAscii).toContain("18,450 lb");
  expect(pdfAscii).toContain("4:00 PM - 8:00 PM");
  expect(pdfAscii.trimEnd().endsWith("%%EOF")).toBe(true);

  // Zero horizontal overflow on 375px mobile viewport
  await page.setViewportSize({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("Recipe Advisor aligns macro-balanced recipes strictly to 4:00 PM - 8:00 PM fasting window and Dairy-free + Nut-free + Gluten-free exclusions", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "recap-advisor-2", email: "dev@example.test", displayName: "Dev Shah" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { settings: { timeFormat: "12h" } } }),
  );
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: null } }));
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], snapshots: [], reminders: null } }),
  );
  await page.route("**/api/meals", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          planVersion: 1,
          config: {
            fastingWindow: "4:00 PM - 8:00 PM (4 to 8)",
            eatingStartTime: "16:00",
            eatingEndTime: "20:00",
            macroTargets: { calories: 2150, proteinG: 155, carbsG: 210, fatG: 68 },
            dietaryExclusions: [],
            groceryStores: ["Whole Foods", "Trader Joe's"],
            fastingTimer: {
              status: "fasting",
              startedAtIso: null,
              targetEndAtIso: null,
              targetDurationHours: 20,
              pausedRemainingMs: null,
              updatedAtIso: new Date().toISOString(),
            },
          },
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as { config: Record<string, unknown> };
    await route.fulfill({ json: { config: body.config, planVersion: 2 } });
  });
  await page.route("**/api/nutrition/log**", (route) =>
    route.fulfill({ json: { log: { waterGlasses: 4, waterGoalGlasses: 8, meals: [] } } }),
  );
  await page.route("**/api/grocery**", (route) =>
    route.fulfill({ json: { checkedIds: [], extraItems: [], daysCount: 3 } }),
  );

  await page.goto("/nutrition");
  await expect(page.getByTestId("recipe-advisor-panel")).toBeVisible();
  await expect(page.getByTestId("recipe-advisor-macro-pill")).toContainText("2150 kcal");

  // Apply strict Dairy-free, Nut-free, and Gluten-free exclusions
  await page.getByRole("checkbox", { name: "Dairy-free" }).check();
  await page.getByRole("checkbox", { name: "Nut-free" }).check();
  await page.getByRole("checkbox", { name: "Gluten-free" }).check();

  const [advisorResponse] = await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes("/api/meals/advisor") && res.request().method() === "POST" && res.status() === 200,
    ),
    page.getByTestId("recipe-advisor-generate-btn").click(),
  ]);

  const payload = (await advisorResponse.json()) as {
    recipes: Array<{ title: string; recommendedTime: string; calories: number; proteinG: number }>;
    totals: { calorieMatchPct: number; proteinG: number };
  };
  expect(payload.recipes).toHaveLength(3);
  for (const r of payload.recipes) {
    expect(r.recommendedTime >= "16:00" && r.recommendedTime <= "20:00").toBe(true);
  }
  expect(payload.totals.calorieMatchPct).toBeGreaterThanOrEqual(80);
  expect(payload.totals.proteinG).toBeGreaterThanOrEqual(100);

  const cards = page.getByTestId("advisor-recipe-card");
  await expect(cards).toHaveCount(3);

  const renderedText = ((await page.getByTestId("recipe-advisor-results").textContent()) ?? "").toLowerCase();
  expect(renderedText).not.toMatch(/\b(milk|yogurt|cheese|almond|walnut|cashew|peanut|wheat|pasta)\b/);
});
