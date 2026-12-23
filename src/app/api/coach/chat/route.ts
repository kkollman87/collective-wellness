import { cookies } from "next/headers";
import {
  createSchemaHealer,
  handleApiError,
  NO_STORE_HEADERS,
  parseJsonObject,
} from "../../../../lib/api-error";
import {
  COACH_SUMMARY_DOMAINS,
  isValidZeroKnowledgeEnvelope,
  type CoachSummaryDomain,
  type EncryptedCoachSummaryBundle,
  type ZeroKnowledgeEnvelope,
} from "../../../../lib/coach-crypto";
import {
  assertZeroKnowledgeRequestHygiene,
  enforceOutputMedicalGuardrails,
  evaluateMedicalGuardrails,
  MEDICAL_DISCLAIMER_BANNER,
  MEDICAL_DISCLAIMER_FOOTER,
  synthesizeGroundedCoachReply,
} from "../../../../lib/coach-guardrails";
import { sql } from "../../../../lib/db";
import { SESSION_COOKIE, verifySessionToken } from "../../../../lib/session";

const MAX_ENVELOPE_BODY_BYTES = 160 * 1024;
const MAX_CHAT_BODY_BYTES = 64 * 1024;
const MAX_USER_MESSAGE_CHARS = 1500;
const MAX_ASSEMBLED_PROMPT_CHARS = 8000;

type EncryptedSummaryRow = {
  workout_envelope: ZeroKnowledgeEnvelope | null;
  habit_envelope: ZeroKnowledgeEnvelope | null;
  sleep_envelope: ZeroKnowledgeEnvelope | null;
  fasting_envelope: ZeroKnowledgeEnvelope | null;
  updated_at: string | null;
};

const withCoachSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS user_coach_encrypted_summaries (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    workout_envelope JSONB,
    habit_envelope JSONB,
    sleep_envelope JSONB,
    fasting_envelope JSONB,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`ALTER TABLE user_coach_encrypted_summaries ADD COLUMN IF NOT EXISTS workout_envelope JSONB`;
  await sql`ALTER TABLE user_coach_encrypted_summaries ADD COLUMN IF NOT EXISTS habit_envelope JSONB`;
  await sql`ALTER TABLE user_coach_encrypted_summaries ADD COLUMN IF NOT EXISTS sleep_envelope JSONB`;
  await sql`ALTER TABLE user_coach_encrypted_summaries ADD COLUMN IF NOT EXISTS fasting_envelope JSONB`;
  await sql`ALTER TABLE user_coach_encrypted_summaries ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`;
});

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

function splitIntoStreamChunks(text: string): string[] {
  const tokens = text.match(/\S+\s*|\n+/g);
  if (!tokens || tokens.length === 0) return [text];
  const chunks: string[] = [];
  for (let i = 0; i < tokens.length; i += 3) {
    chunks.push(tokens.slice(i, i + 3).join(""));
  }
  return chunks;
}

async function callExternalCoachLlm(options: {
  userMessage: string;
  assembledPrompt: string;
  signal: AbortSignal;
}): Promise<{ text: string; provider: string } | null> {
  const endpoint = process.env.COACH_LLM_API_URL?.trim();
  if (!endpoint) return null;

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "text/event-stream, application/json",
    };
    const apiKey = process.env.COACH_LLM_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim();
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: process.env.COACH_LLM_MODEL?.trim() || "gpt-4o-mini",
        stream: true,
        messages: [
          {
            role: "system",
            content:
              "You are the Collective Wellness educational health coach. Provide practical wellness guidance based on the user's locally decrypted context. Never diagnose medical conditions or adjust medications.",
          },
          { role: "user", content: options.assembledPrompt || options.userMessage },
        ],
      }),
      cache: "no-store",
      signal: options.signal,
    });
    if (!res.ok) return null;

    const contentType = res.headers.get("content-type") ?? "";
    if (contentType.includes("text/event-stream")) {
      const rawSse = await res.text();
      let assembled = "";
      for (const line of rawSse.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const parsed = JSON.parse(payload) as {
            delta?: string;
            choices?: Array<{ delta?: { content?: string }; text?: string }>;
          };
          const delta = parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.text ?? parsed.delta ?? "";
          if (typeof delta === "string") assembled += delta;
        } catch {
          /* ignore malformed stream chunk */
        }
      }
      const trimmedText = assembled.trim();
      return trimmedText ? { text: trimmedText, provider: "external-llm" } : null;
    }

    const body = (await res.json().catch(() => ({}))) as {
      reply?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = (body.choices?.[0]?.message?.content ?? body.reply ?? "").trim();
    return content ? { text: content, provider: "external-llm" } : null;
  } catch {
    return null;
  }
}

/**
 * GET /api/coach/chat
 * Returns ONLY opaque client-encrypted AES-GCM-256 summary envelopes from Neon PostgreSQL.
 * The server never decrypts these summaries and never receives the user's passphrase or key.
 */
export async function GET() {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to access your encrypted AI Health Coach vault." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const rows = await withCoachSchemaHeal(async () => {
      return (await sql`
        SELECT workout_envelope, habit_envelope, sleep_envelope, fasting_envelope, updated_at
        FROM user_coach_encrypted_summaries
        WHERE user_id = ${userId}
        LIMIT 1
      `) as EncryptedSummaryRow[];
    });

    const row = rows[0];
    const envelopes: EncryptedCoachSummaryBundle = {};
    if (row?.workout_envelope && isValidZeroKnowledgeEnvelope(row.workout_envelope)) {
      envelopes.workout = row.workout_envelope;
    }
    if (row?.habit_envelope && isValidZeroKnowledgeEnvelope(row.habit_envelope)) {
      envelopes.habit = row.habit_envelope;
    }
    if (row?.sleep_envelope && isValidZeroKnowledgeEnvelope(row.sleep_envelope)) {
      envelopes.sleep = row.sleep_envelope;
    }
    if (row?.fasting_envelope && isValidZeroKnowledgeEnvelope(row.fasting_envelope)) {
      envelopes.fasting = row.fasting_envelope;
    }

    return Response.json(
      {
        zeroKnowledge: true,
        encryptionAlgorithm: "AES-GCM-256",
        kdf: "PBKDF2-SHA256",
        envelopes,
        updatedAt: row?.updated_at ?? null,
        medicalDisclaimer: MEDICAL_DISCLAIMER_BANNER,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "coach/chat/GET", "Unable to load encrypted wellness summaries.");
  }
}

/**
 * PUT /api/coach/chat
 * Persists client-encrypted AES-GCM-256 envelopes (workout, habit, sleep, fasting) to Neon PostgreSQL.
 * Strictly rejects plaintext health summaries or client passphrases/keys.
 */
export async function PUT(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to save encrypted wellness summaries." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = await parseJsonObject(request, "Invalid encrypted summary payload.", MAX_ENVELOPE_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const hygiene = assertZeroKnowledgeRequestHygiene(parsed.body);
    if (!hygiene.ok) {
      return Response.json({ error: hygiene.error }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const rawEnvelopes = parsed.body.envelopes;
    if (!rawEnvelopes || typeof rawEnvelopes !== "object" || Array.isArray(rawEnvelopes)) {
      return Response.json(
        { error: "envelopes object containing zk-v1 AES-GCM-256 ciphertexts is required." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const validated: Partial<Record<CoachSummaryDomain, ZeroKnowledgeEnvelope>> = {};
    let count = 0;
    for (const domain of COACH_SUMMARY_DOMAINS) {
      const candidate = (rawEnvelopes as Record<string, unknown>)[domain];
      if (candidate === undefined || candidate === null) continue;
      if (!isValidZeroKnowledgeEnvelope(candidate)) {
        return Response.json(
          { error: `Invalid zero-knowledge envelope for "${domain}". Plaintext summaries are rejected.` },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }
      validated[domain] = candidate;
      count += 1;
    }

    if (count === 0) {
      return Response.json(
        { error: "At least one encrypted summary envelope (workout, habit, sleep, or fasting) is required." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const updatedAt = new Date().toISOString();
    await withCoachSchemaHeal(async () => {
      await sql`
        INSERT INTO user_coach_encrypted_summaries (
          user_id, workout_envelope, habit_envelope, sleep_envelope, fasting_envelope, updated_at
        )
        VALUES (
          ${userId},
          ${validated.workout ? JSON.stringify(validated.workout) : null}::jsonb,
          ${validated.habit ? JSON.stringify(validated.habit) : null}::jsonb,
          ${validated.sleep ? JSON.stringify(validated.sleep) : null}::jsonb,
          ${validated.fasting ? JSON.stringify(validated.fasting) : null}::jsonb,
          NOW()
        )
        ON CONFLICT (user_id) DO UPDATE SET
          workout_envelope = COALESCE(EXCLUDED.workout_envelope, user_coach_encrypted_summaries.workout_envelope),
          habit_envelope = COALESCE(EXCLUDED.habit_envelope, user_coach_encrypted_summaries.habit_envelope),
          sleep_envelope = COALESCE(EXCLUDED.sleep_envelope, user_coach_encrypted_summaries.sleep_envelope),
          fasting_envelope = COALESCE(EXCLUDED.fasting_envelope, user_coach_encrypted_summaries.fasting_envelope),
          updated_at = NOW()
      `;
    });

    return Response.json(
      {
        ok: true,
        zeroKnowledge: true,
        storedDomains: Object.keys(validated),
        updatedAt,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "coach/chat/PUT", "Unable to store encrypted wellness summaries.");
  }
}

/**
 * POST /api/coach/chat
 * Streams an AI health coach response via SSE (`text/event-stream`) using the client-assembled prompt
 * (built strictly client-side AFTER zero-knowledge Web Crypto decryption) with enforced medical guardrails.
 */
export async function POST(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to chat with the AI Health Coach." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = await parseJsonObject(request, "Invalid coach chat request.", MAX_CHAT_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const hygiene = assertZeroKnowledgeRequestHygiene(parsed.body);
    if (!hygiene.ok) {
      return Response.json({ error: hygiene.error }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const userMessage =
      typeof parsed.body.userMessage === "string"
        ? parsed.body.userMessage.trim().slice(0, MAX_USER_MESSAGE_CHARS)
        : "";
    if (!userMessage) {
      return Response.json(
        { error: "userMessage is required." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const assembledPrompt =
      typeof parsed.body.assembledPrompt === "string"
        ? parsed.body.assembledPrompt.trim().slice(0, MAX_ASSEMBLED_PROMPT_CHARS)
        : userMessage;

    const decision = evaluateMedicalGuardrails(userMessage);
    const externalResult = decision.allowCoaching
      ? await callExternalCoachLlm({
          userMessage,
          assembledPrompt,
          signal: request.signal,
        })
      : null;

    const rawReply =
      externalResult?.text ?? synthesizeGroundedCoachReply({ userMessage, assembledPrompt, decision });
    const activeProvider = externalResult?.provider ?? "collective-wellness-grounded-coach";
    const fullText = enforceOutputMedicalGuardrails(rawReply, decision);
    const chunks = splitIntoStreamChunks(fullText);
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const sendEvent = (eventName: string, data: unknown) => {
          controller.enqueue(encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`));
        };

        try {
          sendEvent("guardrail", {
            classification: decision.classification,
            allowCoaching: decision.allowCoaching,
            reason: decision.reason,
            mandatoryNotice: decision.mandatoryNotice,
            disclaimer: MEDICAL_DISCLAIMER_FOOTER,
          });

          for (let i = 0; i < chunks.length; i++) {
            if (request.signal.aborted) break;
            sendEvent("token", { delta: chunks[i], index: i });
          }

          sendEvent("done", {
            fullText,
            classification: decision.classification,
            disclaimerIncluded: fullText.toLowerCase().includes("medical disclaimer"),
            provider: activeProvider,
            zeroKnowledgeVerified: true,
            completedAt: new Date().toISOString(),
          });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        Connection: "keep-alive",
        "X-Coach-Zero-Knowledge": "client-decrypted",
        "X-Coach-Guardrail": decision.classification,
      },
    });
  } catch (error) {
    return handleApiError(error, "coach/chat/POST", "Unable to stream AI health coach response.");
  }
}
