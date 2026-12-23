import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assembleCoachPromptClientSide,
  decryptCoachBundleClientSide,
  encryptCoachBundleClientSide,
  isValidZeroKnowledgeEnvelope,
  type DecryptedCoachContext,
  type ZeroKnowledgeEnvelope,
} from "../../src/lib/coach-crypto";
import { assertRecipeRespectsExclusions, type AdvisorResponsePayload } from "../../src/lib/recipe-advisor";
import type { WeeklyRecapReport } from "../../src/lib/weekly-recap";

type StoredEnvelopeRow = {
  workout_envelope: ZeroKnowledgeEnvelope | null;
  habit_envelope: ZeroKnowledgeEnvelope | null;
  sleep_envelope: ZeroKnowledgeEnvelope | null;
  fasting_envelope: ZeroKnowledgeEnvelope | null;
  updated_at: string;
};

const neon = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000008811" as string | null,
  coachEnvelopes: new Map<string, StoredEnvelopeRow>(),
  workoutLogs: [] as Array<{ day_key: string; local_date: string; completed: boolean; notes: unknown }>,
  habitLogs: [] as Array<{ habit_key: string; local_date: string; completed: boolean }>,
  sleepLogs: [] as Array<{ local_date: string; duration_minutes: number; sleep_score: number; cpap_used: boolean }>,
  nutritionLogs: [] as Array<{ local_date: string; water_glasses: number; meals: unknown[] }>,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "cw_session" && neon.sessionUserId ? { value: "valid-coach-recap-session" } : undefined,
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && neon.sessionUserId ? { sub: neon.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/db")>();
  return {
    ...actual,
    sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?").replace(/\s+/g, " ").trim();

      if (q.startsWith("CREATE TABLE") || q.startsWith("ALTER TABLE") || q.startsWith("CREATE INDEX")) {
        return [];
      }

      if (q.startsWith("INSERT INTO user_coach_encrypted_summaries")) {
        const [userId, w, h, s, f] = values as [string, string | null, string | null, string | null, string | null];
        neon.coachEnvelopes.set(userId, {
          workout_envelope: w ? (JSON.parse(w) as ZeroKnowledgeEnvelope) : null,
          habit_envelope: h ? (JSON.parse(h) as ZeroKnowledgeEnvelope) : null,
          sleep_envelope: s ? (JSON.parse(s) as ZeroKnowledgeEnvelope) : null,
          fasting_envelope: f ? (JSON.parse(f) as ZeroKnowledgeEnvelope) : null,
          updated_at: "2026-12-23T00:40:00.000Z",
        });
        return [];
      }

      if (q.startsWith("SELECT workout_envelope, habit_envelope")) {
        const userId = String(values[0]);
        const row = neon.coachEnvelopes.get(userId);
        return row ? [row] : [];
      }

      if (q.includes("FROM workout_logs")) return neon.workoutLogs;
      if (q.includes("FROM habit_logs")) return neon.habitLogs;
      if (q.includes("FROM sleep_logs")) return neon.sleepLogs;
      if (q.includes("FROM nutrition_daily_logs")) return neon.nutritionLogs;
      if (q.includes("FROM users u")) {
        return [
          {
            display_name: "Elena Brooks",
            onboarding_profile: {
              workoutDays: 4,
              fastingWindow: "4:00 PM - 8:00 PM (4 to 8)",
              habitBaselines: { dailyHabits: ["meditation", "hydration", "sleep"] },
            },
          },
        ];
      }

      return [];
    },
  };
});

import { GET as getCoach, POST as postCoach, PUT as putCoach } from "../../src/app/api/coach/chat/route";
import { GET as getRecap, POST as postRecap } from "../../src/app/api/coach/recap/route";
import { POST as postAdvisor } from "../../src/app/api/meals/advisor/route";

function parseSseEvents(raw: string): Array<{ event: string; data: Record<string, unknown> }> {
  const parsed: Array<{ event: string; data: Record<string, unknown> }> = [];
  for (const block of raw.split("\n\n")) {
    const lines = block.trim().split("\n");
    let eventName = "message";
    let dataLine = "";
    for (const line of lines) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
    }
    if (dataLine) {
      parsed.push({ event: eventName, data: JSON.parse(dataLine) as Record<string, unknown> });
    }
  }
  return parsed;
}

describe("AI Health Coach, Recipe Advisor, and Weekly Recap Generator Integration", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    neon.sessionUserId = "00000000-0000-4000-8000-000000008811";
    neon.coachEnvelopes.clear();
    neon.workoutLogs = [];
    neon.habitLogs = [];
    neon.sleepLogs = [];
    neon.nutritionLogs = [];
    delete process.env.COACH_LLM_API_URL;
    delete process.env.COACH_LLM_API_KEY;
    delete process.env.RECIPE_LLM_API_URL;
    delete process.env.RECIPE_LLM_API_KEY;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete process.env.COACH_LLM_API_URL;
    delete process.env.COACH_LLM_API_KEY;
    delete process.env.RECIPE_LLM_API_URL;
    delete process.env.RECIPE_LLM_API_KEY;
  });

  it("decrypts Neon AES-GCM-256 envelopes strictly client-side, streams mocked LLM responses, and enforces medical guardrails", async () => {
    const passphrase = "cedar-zero-knowledge-77";
    const plaintextContext: DecryptedCoachContext = {
      workout: {
        weeklyCompleted: 4,
        weeklyTarget: 4,
        totalVolumeLb: 19200,
        activeSplit: "4-day Upper/Lower",
        recentFocusZones: ["Core", "Posterior Chain"],
        lastSessionDate: "2026-12-22",
      },
      habit: { activeStreakDays: 12, weeklyConsistencyPct: 92, completedToday: ["meditation", "hydration"], totalHabits: 3 },
      sleep: { avgDurationHours: 7.9, latestSleepScore: 91, avgBedtime: "10:15 PM", cpapUsed: true, eveningRoutinePct: 100 },
      fasting: {
        fastingWindow: "4:00 PM - 8:00 PM (4 to 8)",
        dietStyle: "Intermittent Fasting",
        activeDaysPerWeek: 6,
        hydrationCupsToday: 8,
        mealLogsToday: 2,
      },
    };

    // 1. Encrypt strictly client-side & persist opaque AES-GCM-256 ciphertexts to Neon via PUT /api/coach/chat
    const encrypted = await encryptCoachBundleClientSide(plaintextContext, passphrase, { iterations: 20_000 });
    const putRes = await putCoach(
      new Request("http://localhost/api/coach/chat", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ envelopes: encrypted }),
      }),
    );
    expect(putRes.status).toBe(200);
    const storedRow = neon.coachEnvelopes.get(neon.sessionUserId!);
    expect(isValidZeroKnowledgeEnvelope(storedRow?.workout_envelope)).toBe(true);
    expect(JSON.stringify(storedRow)).not.toContain("19200");
    expect(JSON.stringify(storedRow)).not.toContain(passphrase);

    // 2. Fetch opaque envelopes via GET /api/coach/chat and decrypt locally on client
    const getRes = await getCoach();
    expect(getRes.status).toBe(200);
    const vaultJson = (await getRes.json()) as { envelopes: typeof encrypted; zeroKnowledge: boolean };
    expect(vaultJson.zeroKnowledge).toBe(true);
    const decrypted = await decryptCoachBundleClientSide(vaultJson.envelopes, passphrase);
    expect(decrypted.workout?.totalVolumeLb).toBe(19200);
    expect(decrypted.sleep?.latestSleepScore).toBe(91);

    const assembledPrompt = assembleCoachPromptClientSide({
      userMessage: "How should I pace tomorrow's workout given my sleep score and 4-to-8 fasting window?",
      decrypted,
    });

    // 3. Mock external streaming LLM endpoint for POST /api/coach/chat
    process.env.COACH_LLM_API_URL = "https://mock-llm.example.test/v1/chat/completions";
    process.env.COACH_LLM_API_KEY = "test-llm-key";

    const llmFetchSpy = vi.fn(async () => {
      const mockSse = [
        `data: ${JSON.stringify({ choices: [{ delta: { content: "With 19,200 lb logged and a 91 sleep score, " } }] })}`,
        `data: ${JSON.stringify({ choices: [{ delta: { content: "schedule progressive lower-body sets right before your 4:00 PM eating window opens." } }] })}`,
        "data: [DONE]",
      ].join("\n\n");
      return new Response(mockSse, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    });
    globalThis.fetch = llmFetchSpy as typeof fetch;

    const chatRes = await postCoach(
      new Request("http://localhost/api/coach/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userMessage: "How should I pace tomorrow's workout given my sleep score and 4-to-8 fasting window?",
          assembledPrompt,
        }),
      }),
    );
    expect(chatRes.status).toBe(200);
    expect(chatRes.headers.get("Content-Type")).toContain("text/event-stream");
    expect(chatRes.headers.get("X-Coach-Zero-Knowledge")).toBe("client-decrypted");

    const sseText = await chatRes.text();
    const events = parseSseEvents(sseText);
    const tokenText = events
      .filter((e) => e.event === "token")
      .map((e) => String(e.data.delta ?? ""))
      .join("");
    const doneEvent = events.find((e) => e.event === "done");

    expect(llmFetchSpy).toHaveBeenCalledTimes(1);
    expect(tokenText).toContain("19,200 lb");
    expect(tokenText).toContain("4:00 PM");
    expect(tokenText).toContain("Medical Disclaimer");
    expect(doneEvent?.data.provider).toBe("external-llm");
    expect(doneEvent?.data.zeroKnowledgeVerified).toBe(true);

    // 4. Emergency guardrail NEVER calls external LLM provider
    const emergencyRes = await postCoach(
      new Request("http://localhost/api/coach/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userMessage: "I am having severe chest pain and shortness of breath",
          assembledPrompt: "I am having severe chest pain",
        }),
      }),
    );
    const emergencyEvents = parseSseEvents(await emergencyRes.text());
    const emergencyDone = emergencyEvents.find((e) => e.event === "done");
    expect(emergencyDone?.data.classification).toBe("emergency_escalation");
    expect(String(emergencyDone?.data.fullText)).toContain("911");
    expect(llmFetchSpy).toHaveBeenCalledTimes(1); // Still 1 — never sent emergency prompt to LLM
  });

  it("generates macro-balanced recipes from mocked LLM endpoint, strips excluded allergens, and aligns strictly to fasting windows", async () => {
    process.env.RECIPE_LLM_API_URL = "https://mock-llm.example.test/v1/recipes";
    process.env.RECIPE_LLM_API_KEY = "test-recipe-key";

    // Mock LLM returns 1 unsafe recipe containing Greek yogurt (violates vegan + dairy-free) and 1 clean recipe
    const recipeLlmSpy = vi.fn(async () =>
      new Response(
        JSON.stringify({
          recipes: [
            {
              id: "llm-unsafe-dairy",
              title: "Honey Greek Yogurt Parfait",
              prepMinutes: 10,
              calories: 620,
              proteinG: 42,
              carbsG: 65,
              fatG: 16,
              ingredients: [
                { name: "Greek yogurt", amount: "1.5 cups", aisle: "Dairy & Chilled" },
                { name: "Honey", amount: "1 tbsp", aisle: "Pantry & Grains" },
              ],
            },
            {
              id: "llm-clean-hemp-lentil",
              title: "Roasted Tahini Lentil & Hemp Harvest Skillet",
              prepMinutes: 20,
              calories: 680,
              proteinG: 46,
              carbsG: 72,
              fatG: 22,
              preferredStore: "Whole Foods",
              ingredients: [
                { name: "Cooked green lentils", amount: "1.5 cups", aisle: "Pantry & Grains" },
                { name: "Hemp hearts", amount: "3 tbsp", aisle: "Pantry & Grains" },
                { name: "Baby spinach", amount: "2 cups", aisle: "Produce" },
                { name: "Tahini lemon sauce", amount: "2 tbsp", aisle: "Pantry & Grains" },
              ],
              steps: ["Sauté lentils and spinach, top with tahini sauce and hemp hearts."],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    globalThis.fetch = recipeLlmSpy as typeof fetch;

    const advisorRes = await postAdvisor(
      new Request("http://localhost/api/meals/advisor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          macroTargets: { calories: 2100, proteinG: 145, carbsG: 220, fatG: 68 },
          fastingWindow: "4:00 PM - 8:00 PM (4 to 8)",
          eatingStartTime: "16:00",
          eatingEndTime: "20:00",
          dietaryExclusions: ["vegan", "dairy-free", "gluten-free"],
          groceryStores: ["Whole Foods", "Trader Joe's"],
          mealFocus: "full-window",
          maxPrepMinutes: 30,
        }),
      }),
    );
    expect(advisorRes.status).toBe(200);
    expect(recipeLlmSpy).toHaveBeenCalledTimes(1);

    const body = (await advisorRes.json()) as AdvisorResponsePayload;
    expect(body.provider).toBe("openai-llm");
    expect(body.recipes).toHaveLength(3);

    // Unsafe Greek yogurt recipe MUST be rejected; clean LLM recipe preserved; remaining slots safely backfilled
    expect(body.recipes.some((r) => r.title.toLowerCase().includes("yogurt"))).toBe(false);
    expect(body.recipes.some((r) => r.id === "llm-clean-hemp-lentil")).toBe(true);

    // Every returned recipe strictly honors vegan, dairy-free, gluten-free AND falls within 16:00 - 20:00
    for (const recipe of body.recipes) {
      expect(
        assertRecipeRespectsExclusions(
          { title: recipe.title, ingredients: recipe.ingredients, exclusionsViolated: [] },
          ["vegan", "dairy-free", "gluten-free"],
        ),
      ).toBe(true);
      expect(recipe.recommendedTime >= "16:00" && recipe.recommendedTime <= "20:00").toBe(true);
    }

    // Macro balance stays tightly aligned with daily targets
    expect(body.totals.calorieMatchPct).toBeGreaterThanOrEqual(80);
    expect(body.totals.calorieMatchPct).toBeLessThanOrEqual(115);
    expect(body.totals.proteinG).toBeGreaterThanOrEqual(90);
  });

  it("aggregates 7-day Neon PostgreSQL wellness records into a Weekly Recap JSON and valid %PDF-1.4 binary download", async () => {
    neon.workoutLogs = [
      {
        day_key: "day-1",
        local_date: "2026-12-18",
        completed: true,
        notes: { exercises: [{ sets: 4, reps: 8, weightLbs: 185 }] }, // 5920 lb
      },
      {
        day_key: "day-2",
        local_date: "2026-12-20",
        completed: true,
        notes: { exercises: [{ sets: 4, reps: 10, weightLbs: 135 }] }, // 5400 lb
      },
      {
        day_key: "day-3",
        local_date: "2026-12-22",
        completed: true,
        notes: { exercises: [{ sets: 3, reps: 10, weightLbs: 155 }] }, // 4650 lb
      },
    ];
    neon.habitLogs = [
      { habit_key: "meditation", local_date: "2026-12-20", completed: true },
      { habit_key: "hydration", local_date: "2026-12-20", completed: true },
      { habit_key: "meditation", local_date: "2026-12-21", completed: true },
      { habit_key: "hydration", local_date: "2026-12-21", completed: true },
      { habit_key: "sleep", local_date: "2026-12-21", completed: true },
      { habit_key: "meditation", local_date: "2026-12-22", completed: true },
      { habit_key: "hydration", local_date: "2026-12-22", completed: true },
      { habit_key: "sleep", local_date: "2026-12-22", completed: true },
    ];
    neon.sleepLogs = [
      { local_date: "2026-12-20", duration_minutes: 450, sleep_score: 84, cpap_used: true },
      { local_date: "2026-12-21", duration_minutes: 480, sleep_score: 90, cpap_used: true },
      { local_date: "2026-12-22", duration_minutes: 465, sleep_score: 88, cpap_used: true },
    ];
    neon.nutritionLogs = [
      { local_date: "2026-12-21", water_glasses: 8, meals: [{ id: "m1" }, { id: "m2" }] },
      { local_date: "2026-12-22", water_glasses: 9, meals: [{ id: "m3" }, { id: "m4" }] },
    ];

    // 1. JSON Weekly Recap aggregation via GET /api/coach/recap
    const recapRes = await getRecap(new Request("http://localhost/api/coach/recap?weekEnd=2026-12-22"));
    expect(recapRes.status).toBe(200);
    const { ok, recap } = (await recapRes.json()) as { ok: boolean; recap: WeeklyRecapReport };
    expect(ok).toBe(true);
    expect(recap.weekStart).toBe("2026-12-16");
    expect(recap.weekEnd).toBe("2026-12-22");
    expect(recap.displayName).toBe("Elena Brooks");
    expect(recap.workouts).toEqual({
      completedSessions: 3,
      targetSessions: 4,
      completionPct: 75,
      totalVolumeLb: 15970,
    });
    expect(recap.habits.completedCheckIns).toBe(8);
    expect(recap.habits.activeStreakDays).toBe(3);
    expect(recap.sleep).toEqual({
      loggedNights: 3,
      avgDurationHours: 7.8,
      avgSleepScore: 87,
      cpapNights: 3,
    });
    expect(recap.nutrition).toEqual({
      fastingWindow: "4:00 PM - 8:00 PM (4 to 8)",
      avgHydrationCups: 8.5,
      totalMealLogs: 4,
    });

    // 2. Binary PDF 1.4 export via POST /api/coach/recap { format: "pdf" }
    const pdfRes = await postRecap(
      new Request("http://localhost/api/coach/recap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format: "pdf", weekEnd: "2026-12-22" }),
      }),
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("Content-Type")).toBe("application/pdf");
    expect(pdfRes.headers.get("Content-Disposition")).toBe(
      'attachment; filename="collective-wellness-weekly-recap-2026-12-22.pdf"',
    );

    const pdfBytes = new Uint8Array(await pdfRes.arrayBuffer());
    const pdfText = new TextDecoder("latin1").decode(pdfBytes);
    expect(pdfText.startsWith("%PDF-1.4\n")).toBe(true);
    expect(pdfText).toContain("xref");
    expect(pdfText.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pdfText).toContain("COLLECTIVE WELLNESS - WEEKLY WELLNESS RECAP");
    expect(pdfText).toContain("Elena Brooks");
    expect(pdfText).toContain("15,970 lb");
    expect(pdfText).toContain("4:00 PM - 8:00 PM");
    expect(pdfText).not.toMatch(/\bvitals\b/i);
  });
});
