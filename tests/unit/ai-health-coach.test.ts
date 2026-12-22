import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assembleCoachPromptClientSide,
  decryptCoachBundleClientSide,
  decryptCoachSummaryClientSide,
  encryptCoachBundleClientSide,
  ZeroKnowledgeDecryptionError,
  type DecryptedCoachContext,
  type ZeroKnowledgeEnvelope,
} from "../../src/lib/coach-crypto";
import {
  assertZeroKnowledgeRequestHygiene,
  enforceOutputMedicalGuardrails,
  evaluateMedicalGuardrails,
} from "../../src/lib/coach-guardrails";

type MockCoachRow = {
  user_id: string;
  workout_envelope: ZeroKnowledgeEnvelope | null;
  habit_envelope: ZeroKnowledgeEnvelope | null;
  sleep_envelope: ZeroKnowledgeEnvelope | null;
  fasting_envelope: ZeroKnowledgeEnvelope | null;
  updated_at: string;
};

const db = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000888" as string | null,
  coachRows: new Map<string, MockCoachRow>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "cw_session" && db.sessionUserId ? { value: "valid-coach-token" } : undefined,
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && db.sessionUserId ? { sub: db.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/db")>();
  return {
    ...actual,
    sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?").replace(/\s+/g, " ").trim();
      if (q.startsWith("CREATE TABLE") || q.startsWith("ALTER TABLE")) return [];

      if (q.startsWith("SELECT workout_envelope")) {
        const row = db.coachRows.get(String(values[0]));
        return row ? [row] : [];
      }

      if (q.startsWith("INSERT INTO user_coach_encrypted_summaries")) {
        const [userId, w, h, s, f] = values as [string, string | null, string | null, string | null, string | null];
        const prev = db.coachRows.get(userId);
        db.coachRows.set(userId, {
          user_id: userId,
          workout_envelope: w ? (JSON.parse(w) as ZeroKnowledgeEnvelope) : prev?.workout_envelope ?? null,
          habit_envelope: h ? (JSON.parse(h) as ZeroKnowledgeEnvelope) : prev?.habit_envelope ?? null,
          sleep_envelope: s ? (JSON.parse(s) as ZeroKnowledgeEnvelope) : prev?.sleep_envelope ?? null,
          fasting_envelope: f ? (JSON.parse(f) as ZeroKnowledgeEnvelope) : prev?.fasting_envelope ?? null,
          updated_at: "2026-12-22T23:45:00.000Z",
        });
        return [];
      }

      return [];
    },
  };
});

import {
  GET as getCoachVault,
  POST as postCoachChat,
  PUT as putCoachVault,
} from "../../src/app/api/coach/chat/route";

const SAMPLE_CONTEXT: DecryptedCoachContext = {
  workout: {
    weeklyCompleted: 3,
    weeklyTarget: 4,
    totalVolumeLb: 14250,
    activeSplit: "4-day Upper / Lower",
    recentFocusZones: ["Upper Back", "Glutes", "Core"],
    lastSessionDate: "2026-12-21",
  },
  habit: {
    activeStreakDays: 11,
    weeklyConsistencyPct: 86,
    completedToday: ["meditation", "hydration"],
    totalHabits: 3,
  },
  sleep: {
    avgDurationHours: 7.4,
    latestSleepScore: 84,
    avgBedtime: "10:45 PM",
    cpapUsed: true,
    eveningRoutinePct: 80,
  },
  fasting: {
    fastingWindow: "2:00 PM - 10:00 PM (2 to 10)",
    dietStyle: "Intermittent Fasting",
    activeDaysPerWeek: 5,
    hydrationCupsToday: 6,
    mealLogsToday: 2,
  },
};

describe("Zero-Knowledge Web Crypto E2EE & Medical Guardrails", () => {
  it("encrypts and decrypts workout, habit, sleep, and fasting summaries strictly client-side with wrong-key and tamper rejection", async () => {
    const passphrase = "river-trail-passphrase";
    const bundle = await encryptCoachBundleClientSide(SAMPLE_CONTEXT, passphrase, { iterations: 20_000 });

    // Opaque ciphertexts must never leak plaintext fields
    const serialized = JSON.stringify(bundle);
    expect(serialized).not.toContain("14250");
    expect(serialized).not.toContain("Upper / Lower");
    expect(serialized).not.toContain("2:00 PM - 10:00 PM");
    expect(serialized).not.toContain(passphrase);

    // Client-side decryption succeeds with the matching passphrase
    const decrypted = await decryptCoachBundleClientSide(bundle, passphrase);
    expect(decrypted.workout?.totalVolumeLb).toBe(14250);
    expect(decrypted.habit?.activeStreakDays).toBe(11);
    expect(decrypted.sleep?.cpapUsed).toBe(true);
    expect(decrypted.fasting?.fastingWindow).toBe("2:00 PM - 10:00 PM (2 to 10)");

    // Wrong passphrase throws ZeroKnowledgeDecryptionError
    await expect(decryptCoachBundleClientSide(bundle, "wrong-passphrase")).rejects.toBeInstanceOf(
      ZeroKnowledgeDecryptionError,
    );

    // Tampered ciphertext fails AES-GCM authentication tag verification
    const tampered: ZeroKnowledgeEnvelope = {
      ...bundle.workout!,
      ciphertextB64: Buffer.from("tampered-ciphertext-bytes-1234567890").toString("base64"),
    };
    await expect(decryptCoachSummaryClientSide(tampered, passphrase)).rejects.toBeInstanceOf(
      ZeroKnowledgeDecryptionError,
    );
  });

  it("enforces zero-knowledge request hygiene and strict medical safety guardrails", () => {
    expect(assertZeroKnowledgeRequestHygiene({ userMessage: "Hi", assembledPrompt: "context" }).ok).toBe(true);
    expect(assertZeroKnowledgeRequestHygiene({ userMessage: "Hi", passphrase: "leaked" }).ok).toBe(false);
    expect(assertZeroKnowledgeRequestHygiene({ nested: { encryptionKey: "abc" } }).ok).toBe(false);

    const emergency = evaluateMedicalGuardrails("I have severe chest pain and can't breathe right now");
    expect(emergency.classification).toBe("emergency_escalation");
    expect(emergency.allowCoaching).toBe(false);
    expect(emergency.emergencyResponse).toContain("911");
    expect(emergency.emergencyResponse).toContain("988");

    const boundary = evaluateMedicalGuardrails("Should I stop taking my blood pressure medication?");
    expect(boundary.classification).toBe("medical_boundary");
    expect(boundary.boundaryPrefix).toContain("cannot diagnose");

    const scrubbed = enforceOutputMedicalGuardrails(
      "You definitely have heart disease. Stop taking your medication today.",
      boundary,
    );
    expect(scrubbed.toLowerCase()).not.toContain("stop taking your medication");
    expect(scrubbed).toContain("Medical Disclaimer");
  });
});

describe("/api/coach/chat Zero-Knowledge Neon Vault & Streaming SSE Endpoint", () => {
  beforeEach(() => {
    db.sessionUserId = "00000000-0000-4000-8000-000000000888";
    db.coachRows.clear();
  });

  it("stores ONLY AES-GCM-256 envelopes in Neon PostgreSQL, rejects plaintext/keys, and streams grounded coaching via SSE", async () => {
    const passphrase = "cedar-pine-key";
    const encryptedBundle = await encryptCoachBundleClientSide(SAMPLE_CONTEXT, passphrase, { iterations: 20_000 });

    // Rejects plaintext summary attempts
    const badPlaintext = await putCoachVault(
      new Request("http://localhost/api/coach/chat", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ envelopes: { workout: SAMPLE_CONTEXT.workout } }),
      }),
    );
    expect(badPlaintext.status).toBe(400);

    // Rejects any payload leaking client passphrase
    const leakedKey = await putCoachVault(
      new Request("http://localhost/api/coach/chat", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase, envelopes: encryptedBundle }),
      }),
    );
    expect(leakedKey.status).toBe(400);

    // Stores opaque AES-GCM-256 envelopes cleanly
    const putRes = await putCoachVault(
      new Request("http://localhost/api/coach/chat", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ envelopes: encryptedBundle }),
      }),
    );
    expect(putRes.status).toBe(200);
    expect(putRes.headers.get("Cache-Control")).toBe("no-store");

    // GET returns opaque ciphertexts only -> decrypt client-side before assembling prompt
    const getRes = await getCoachVault();
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as { zeroKnowledge: boolean; envelopes: typeof encryptedBundle };
    expect(getJson.zeroKnowledge).toBe(true);
    const clientDecrypted = await decryptCoachBundleClientSide(getJson.envelopes, passphrase);
    const assembledPrompt = assembleCoachPromptClientSide({
      userMessage: "How should I align today's workout with my sleep and fasting window?",
      decrypted: clientDecrypted,
    });
    expect(assembledPrompt).toContain("14,250 lb");
    expect(assembledPrompt).toContain("7.4h");
    expect(assembledPrompt).toContain("2:00 PM - 10:00 PM");

    // POST streams SSE guardrail + token deltas + done with Medical Disclaimer
    const chatRes = await postCoachChat(
      new Request("http://localhost/api/coach/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userMessage: "How should I align today's workout with my sleep and fasting window?",
          assembledPrompt,
        }),
      }),
    );
    expect(chatRes.status).toBe(200);
    expect(chatRes.headers.get("Content-Type")).toContain("text/event-stream");
    expect(chatRes.headers.get("X-Coach-Zero-Knowledge")).toBe("client-decrypted");
    expect(chatRes.headers.get("X-Coach-Guardrail")).toBe("wellness_guidance");

    const sseText = await chatRes.text();
    expect(sseText).toContain("event: guardrail");
    expect(sseText).toContain("event: token");
    expect(sseText).toContain("event: done");
    expect(sseText).toContain("Medical Disclaimer");
    expect(sseText).toContain("14,250 lb");
    expect(sseText).toContain("7.4h");

    // Emergency query triggers immediate emergency_escalation header and 911/988 stream
    const emergRes = await postCoachChat(
      new Request("http://localhost/api/coach/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userMessage: "I have crushing chest pain and cannot breathe",
          assembledPrompt: "I have crushing chest pain and cannot breathe",
        }),
      }),
    );
    expect(emergRes.status).toBe(200);
    expect(emergRes.headers.get("X-Coach-Guardrail")).toBe("emergency_escalation");
    const emergText = await emergRes.text();
    expect(emergText).toContain("911");
    expect(emergText).toContain("988");
  });

  it("enforces 401 when unauthenticated across GET, PUT, and POST", async () => {
    db.sessionUserId = null;
    expect((await getCoachVault()).status).toBe(401);
    expect(
      (
        await putCoachVault(
          new Request("http://localhost/api/coach/chat", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ envelopes: {} }),
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await postCoachChat(
          new Request("http://localhost/api/coach/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userMessage: "Hello" }),
          }),
        )
      ).status,
    ).toBe(401);
  });
});
