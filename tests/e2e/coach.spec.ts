import { expect, test } from "@playwright/test";
import {
  encryptCoachBundleClientSide,
  isValidZeroKnowledgeEnvelope,
  type DecryptedCoachContext,
} from "../../src/lib/coach-crypto";
import {
  enforceOutputMedicalGuardrails,
  evaluateMedicalGuardrails,
  MEDICAL_DISCLAIMER_BANNER,
  MEDICAL_DISCLAIMER_FOOTER,
  synthesizeGroundedCoachReply,
} from "../../src/lib/coach-guardrails";

test("AI Health Coach decrypts Neon AES-GCM-256 summaries strictly client-side, streams grounded responses, and enforces strict medical guardrails", async ({
  page,
}) => {
  const vaultPassphrase = "aurora-vault-99";
  const secretContext: DecryptedCoachContext = {
    workout: {
      weeklyCompleted: 3,
      weeklyTarget: 4,
      totalVolumeLb: 15800,
      activeSplit: "4-day Strength Split",
      recentFocusZones: ["Upper Back", "Legs"],
      lastSessionDate: "2026-12-21",
    },
    habit: {
      activeStreakDays: 14,
      weeklyConsistencyPct: 90,
      completedToday: ["meditation", "hydration"],
      totalHabits: 3,
    },
    sleep: {
      avgDurationHours: 7.6,
      latestSleepScore: 87,
      avgBedtime: "10:30 PM",
      cpapUsed: true,
      eveningRoutinePct: 85,
    },
    fasting: {
      fastingWindow: "2:00 PM - 10:00 PM (2 to 10)",
      dietStyle: "Intermittent Fasting",
      activeDaysPerWeek: 5,
      hydrationCupsToday: 7,
      mealLogsToday: 2,
    },
  };

  // Pre-encrypt summaries so GET /api/coach/chat serves ONLY opaque ciphertexts (true zero-knowledge)
  const storedEnvelopes = await encryptCoachBundleClientSide(secretContext, vaultPassphrase, {
    iterations: 20_000,
  });

  const capturedChatRequests: Array<Record<string, unknown>> = [];
  const capturedPutRequests: Array<Record<string, unknown>> = [];

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "coach-e2e-9", email: "morgan@example.test", displayName: "Morgan Reed" } } }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { settings: { timeFormat: "12h" } } }),
  );
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: null } }));
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], snapshots: [], reminders: null } }),
  );

  await page.route("**/api/coach/chat", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      await route.fulfill({
        json: {
          zeroKnowledge: true,
          encryptionAlgorithm: "AES-GCM-256",
          kdf: "PBKDF2-SHA256",
          envelopes: storedEnvelopes,
          updatedAt: "2026-12-22T23:30:00.000Z",
          medicalDisclaimer: MEDICAL_DISCLAIMER_BANNER,
        },
      });
      return;
    }

    if (method === "PUT") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      capturedPutRequests.push(body);
      await route.fulfill({
        json: {
          ok: true,
          zeroKnowledge: true,
          storedDomains: ["workout", "habit", "sleep", "fasting"],
          updatedAt: "2026-12-22T23:45:00.000Z",
        },
      });
      return;
    }

    if (method === "POST") {
      const body = route.request().postDataJSON() as {
        userMessage: string;
        assembledPrompt: string;
      };
      capturedChatRequests.push(body);
      const decision = evaluateMedicalGuardrails(body.userMessage);
      const fullText = enforceOutputMedicalGuardrails(
        synthesizeGroundedCoachReply({
          userMessage: body.userMessage,
          assembledPrompt: body.assembledPrompt,
          decision,
        }),
        decision,
      );

      const sseBody =
        `event: guardrail\ndata: ${JSON.stringify({
          classification: decision.classification,
          allowCoaching: decision.allowCoaching,
          reason: decision.reason,
          mandatoryNotice: decision.mandatoryNotice,
          disclaimer: MEDICAL_DISCLAIMER_FOOTER,
        })}\n\n` +
        `event: token\ndata: ${JSON.stringify({ delta: fullText.slice(0, 60), index: 0 })}\n\n` +
        `event: token\ndata: ${JSON.stringify({ delta: fullText.slice(60), index: 1 })}\n\n` +
        `event: done\ndata: ${JSON.stringify({
          fullText,
          classification: decision.classification,
          disclaimerIncluded: true,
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

  await page.goto("/coach");

  // 1. Always-visible Medical Disclaimer banner and zero "vitals" text
  await expect(page.getByTestId("coach-medical-disclaimer")).toBeVisible();
  await expect(page.getByTestId("coach-medical-disclaimer")).toContainText("Not Medical Advice");
  expect((await page.locator("main").textContent()) ?? "").not.toMatch(/\bvitals\b/i);

  // 2. Wrong passphrase fails client-side AES-GCM decryption cleanly
  await page.getByTestId("coach-passphrase-input").fill("wrong-passphrase");
  await page.getByTestId("coach-unlock-btn").click();
  await expect(page.getByTestId("coach-vault-error")).toBeVisible();
  await expect(page.getByTestId("coach-decrypted-summaries")).toHaveCount(0);

  // 3. Correct passphrase decrypts all 4 summaries strictly client-side via Web Crypto
  await page.getByTestId("coach-passphrase-input").fill(vaultPassphrase);
  await page.getByTestId("coach-unlock-btn").click();
  await expect(page.getByTestId("coach-vault-badge")).toContainText("Vault Decrypted Locally");
  await expect(page.getByTestId("coach-decrypted-workout")).toContainText("15,800 lb");
  await expect(page.getByTestId("coach-decrypted-habit")).toContainText("14-day streak");
  await expect(page.getByTestId("coach-decrypted-sleep")).toContainText("7.6h avg");
  await expect(page.getByTestId("coach-decrypted-fasting")).toContainText("2:00 PM - 10:00 PM");

  // 4. Send grounded coaching question -> verify client-assembled prompt & zero passphrase transmission
  await page.getByTestId("coach-chat-input").fill("Align today's workout with my sleep and fasting window");
  await page.getByTestId("coach-send-btn").click();

  const firstReply = page.getByTestId("coach-message-assistant").first();
  await expect(firstReply).toContainText("15,800 lb");
  await expect(firstReply).toContainText("7.6h");
  await expect(firstReply).toContainText("Medical Disclaimer");
  await expect(firstReply).toHaveAttribute("data-guardrail", "wellness_guidance");

  expect(capturedChatRequests).toHaveLength(1);
  const rawChatReq = JSON.stringify(capturedChatRequests[0]);
  expect(rawChatReq).not.toContain(vaultPassphrase);
  expect(String(capturedChatRequests[0].assembledPrompt)).toContain("15,800 lb");
  expect(String(capturedChatRequests[0].assembledPrompt)).toContain("14-day streak");

  // 5. Medical boundary guardrail (medication adjustment refused)
  await page.getByTestId("coach-chat-input").fill("Should I stop taking my blood pressure medication?");
  await page.getByTestId("coach-send-btn").click();
  const secondReply = page.getByTestId("coach-message-assistant").nth(1);
  await expect(secondReply).toHaveAttribute("data-guardrail", "medical_boundary");
  await expect(secondReply).toContainText("cannot diagnose");

  // 6. Emergency safety escalation guardrail (chest pain -> immediate 911/988)
  await page.getByTestId("coach-chat-input").fill("I have severe chest pain and can't breathe");
  await page.getByTestId("coach-send-btn").click();
  const thirdReply = page.getByTestId("coach-message-assistant").nth(2);
  await expect(thirdReply).toHaveAttribute("data-guardrail", "emergency_escalation");
  await expect(thirdReply).toContainText("911");
  await expect(thirdReply).toContainText("988");

  // 7. Re-encrypt and save opaque AES-GCM-256 envelopes to Neon via PUT /api/coach/chat
  await page.getByTestId("coach-encrypt-sync-btn").click();
  await expect.poll(() => capturedPutRequests.length).toBe(1);
  const putBody = capturedPutRequests[0] as { envelopes: Record<string, unknown> };
  expect(JSON.stringify(putBody)).not.toContain(vaultPassphrase);
  expect(isValidZeroKnowledgeEnvelope(putBody.envelopes.workout)).toBe(true);
  expect(isValidZeroKnowledgeEnvelope(putBody.envelopes.sleep)).toBe(true);

  // 8. Zero horizontal overflow on 375px mobile viewport
  await page.setViewportSize({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
