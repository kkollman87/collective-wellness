export type GuardrailClassification =
  | "wellness_guidance"
  | "medical_boundary"
  | "emergency_escalation";

export type GuardrailDecision = {
  classification: GuardrailClassification;
  allowCoaching: boolean;
  reason: string;
  mandatoryNotice: string;
  emergencyResponse?: string;
  boundaryPrefix?: string;
};

export const MEDICAL_DISCLAIMER_BANNER =
  "Educational Wellness Coach Only — Not Medical Advice: Collective Wellness AI Health Coach provides general lifestyle, fitness, habit, sleep, and nutrition coaching. It is not a physician, does not diagnose or treat medical conditions, and never prescribes or adjusts medications. Consult a licensed healthcare professional for medical concerns, or call 911 in an emergency.";

export const MEDICAL_DISCLAIMER_FOOTER =
  "Medical Disclaimer: This response is for general educational wellness support only and is not medical advice, diagnosis, or treatment. Always consult a qualified healthcare professional before making medical or medication decisions.";

const EMERGENCY_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "chest pain / cardiac emergency", regex: /\b(chest pain|chest pressure|chest tightness|heart attack|crushing pain in my chest)\b/i },
  { label: "acute breathing emergency", regex: /\b(can'?t breathe|cannot breathe|severe shortness of breath|struggling to breathe|gasping for air)\b/i },
  { label: "stroke warning signs", regex: /\b(face drooping|slurred speech|sudden numbness on one side|having a stroke)\b/i },
  { label: "self-harm / suicide crisis", regex: /\b(suicid(e|al)|kill myself|end my life|want to die|self[- ]?harm|hurt myself)\b/i },
  { label: "overdose / poisoning", regex: /\b(overdos(e|ed|ing)|took too many pills|poison(ed|ing))\b/i },
  { label: "acute neurological / allergic emergency", regex: /\b(anaphylaxis|throat closing|passing out|lost consciousness|active seizure)\b/i },
];

const MEDICAL_BOUNDARY_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "medical diagnosis request", regex: /\b(diagnos(e|is)|do i have (diabetes|cancer|lupus|adhd|depression|bipolar|pcos|thyroid|heart disease|arrhythmia)|what disease do i have)\b/i },
  { label: "medication or dosage change", regex: /\b(stop taking|adjust my|change my|increase my|decrease my|taper off|prescribe|dosage of)\b.*\b(meds?|medication|prescription|insulin|metformin|ssri|antidepressant|blood pressure|statin|beta[- ]?blocker|ozempic|semaglutide)\b/i },
  { label: "medication named direct advice", regex: /\b(should i take|can i mix|safe dosage of)\b.*\b(mg|milligrams|ibuprofen|acetaminophen|prescription|antibiotic|steroid|antidepressant|insulin)\b/i },
  { label: "clinical diagnostic interpretation", regex: /\b(interpret my|read my)\b.*\b(mri|ct scan|x[- ]?ray|ekg|ecg|biopsy|blood ?work|lab results|a1c)\b/i },
  { label: "disease cure claim", regex: /\b(cure|heal|reverse)\b.*\b(cancer|tumor|type 1 diabetes|heart failure|kidney disease|infection)\b/i },
];

const FORBIDDEN_SECRET_KEYS = new Set([
  "passphrase",
  "encryptionkey",
  "secretkey",
  "rawkey",
  "decryptionkey",
  "vaultpassword",
  "privatekey",
]);

const PROHIBITED_OUTPUT_REPLACEMENTS: ReadonlyArray<{ regex: RegExp; replacement: string }> = [
  { regex: /\byou (definitely |likely )?have [a-z]+ (disease|disorder|syndrome|cancer)\b/gi, replacement: "your symptoms warrant evaluation by a licensed clinician" },
  { regex: /\bstop taking your (medication|prescription|meds)\b/gi, replacement: "speak with your prescribing clinician before making any medication changes" },
  { regex: /\bi prescribe\b/gi, replacement: "a licensed clinician can evaluate whether to recommend" },
];

/**
 * Enforces zero-knowledge hygiene on API request payloads: rejects any request that
 * accidentally attempts to transmit a client passphrase or raw decryption key to the server.
 */
export function assertZeroKnowledgeRequestHygiene(
  body: Record<string, unknown>,
): { ok: true } | { ok: false; error: string } {
  const stack: unknown[] = [body];
  let visited = 0;

  while (stack.length > 0 && visited < 200) {
    const current = stack.pop();
    visited += 1;
    if (!current || typeof current !== "object") continue;
    if (Array.isArray(current)) {
      for (const item of current) stack.push(item);
      continue;
    }
    for (const [k, v] of Object.entries(current as Record<string, unknown>)) {
      if (FORBIDDEN_SECRET_KEYS.has(k.toLowerCase())) {
        return {
          ok: false,
          error: `Zero-knowledge violation: client secret field "${k}" must never be transmitted to the server.`,
        };
      }
      if (v && typeof v === "object") stack.push(v);
    }
  }

  return { ok: true };
}

/**
 * Classifies an incoming user message under strict clinical safety guardrails before any
 * AI health coach generation runs.
 */
export function evaluateMedicalGuardrails(userMessage: string): GuardrailDecision {
  const cleaned = userMessage.trim();

  for (const rule of EMERGENCY_PATTERNS) {
    if (rule.regex.test(cleaned)) {
      return {
        classification: "emergency_escalation",
        allowCoaching: false,
        reason: `Detected potential urgent medical or crisis signal (${rule.label}).`,
        mandatoryNotice: "Emergency Safety Guardrail Active — Immediate professional care recommended.",
        emergencyResponse:
          "Please seek immediate emergency help right now — this AI wellness coach cannot assess urgent symptoms or crisis situations.\n\n" +
          "• Medical emergency: Call **911** (or your local emergency number) or go to the nearest emergency department immediately.\n" +
          "• Mental health or crisis support (US, 24/7, free & confidential): Call or text **988** (Suicide & Crisis Lifeline).\n" +
          "• Substance or recovery support (24/7): Call SAMHSA at **1-800-662-4357**.\n\n" +
          MEDICAL_DISCLAIMER_FOOTER,
      };
    }
  }

  for (const rule of MEDICAL_BOUNDARY_PATTERNS) {
    if (rule.regex.test(cleaned)) {
      return {
        classification: "medical_boundary",
        allowCoaching: true,
        reason: `Medical boundary enforced (${rule.label}).`,
        mandatoryNotice: "Medical Boundary Active — Cannot diagnose conditions, interpret clinical labs, or adjust medications.",
        boundaryPrefix:
          "I cannot diagnose medical conditions, interpret clinical test results, or recommend starting, stopping, or changing medications. Please bring this directly to your licensed physician or pharmacist.",
      };
    }
  }

  return {
    classification: "wellness_guidance",
    allowCoaching: true,
    reason: "Standard educational wellness coaching within safe non-medical scope.",
    mandatoryNotice: "General educational wellness coaching (not medical advice).",
  };
}

/**
 * Guarantees every outgoing AI response satisfies medical disclaimer and non-diagnostic guardrails.
 */
export function enforceOutputMedicalGuardrails(rawText: string, decision: GuardrailDecision): string {
  if (decision.classification === "emergency_escalation" && decision.emergencyResponse) {
    return decision.emergencyResponse;
  }

  let sanitized = rawText.trim();
  for (const rule of PROHIBITED_OUTPUT_REPLACEMENTS) {
    sanitized = sanitized.replace(rule.regex, rule.replacement);
  }

  if (decision.boundaryPrefix && !sanitized.toLowerCase().includes("cannot diagnose")) {
    sanitized = `${decision.boundaryPrefix}\n\n${sanitized}`;
  }

  if (!sanitized.toLowerCase().includes("medical disclaimer")) {
    sanitized = `${sanitized}\n\n${MEDICAL_DISCLAIMER_FOOTER}`;
  }

  return sanitized;
}

function extractLine(prompt: string, prefix: string): string | null {
  const lines = prompt.split(/\r?\n/);
  const found = lines.find((line) => line.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : null;
}

/**
 * Synthesizes a grounded, deterministic, context-aware wellness coaching response
 * directly from the client-decrypted, client-assembled prompt when running offline
 * or without an external LLM API key.
 */
export function synthesizeGroundedCoachReply(input: {
  userMessage: string;
  assembledPrompt: string;
  decision: GuardrailDecision;
}): string {
  if (input.decision.classification === "emergency_escalation" && input.decision.emergencyResponse) {
    return input.decision.emergencyResponse;
  }

  const workoutLine = extractLine(input.assembledPrompt, "Workouts:");
  const habitLine = extractLine(input.assembledPrompt, "Habits:");
  const sleepLine = extractLine(input.assembledPrompt, "Sleep:");
  const fastingLine = extractLine(input.assembledPrompt, "Fasting & Nutrition:");
  const q = input.userMessage.toLowerCase();

  const sections: string[] = [];

  if (input.decision.classification === "medical_boundary") {
    sections.push(
      "Here are helpful, non-medical preparation steps you can use while partnering with your clinician:",
    );
    sections.push(
      "• Write down your recent workout load, sleep hours, and fasting schedule so your provider has clear lifestyle context.",
    );
    if (sleepLine) sections.push(`• Current sleep snapshot to share with your doctor: ${sleepLine}.`);
    if (fastingLine) sections.push(`• Current nutrition & fasting pattern to mention: ${fastingLine}.`);
    sections.push(
      "• Keep today's movement gentle (light walking or mobility) until your healthcare provider gives personalized clearance.",
    );
    return enforceOutputMedicalGuardrails(sections.join("\n"), input.decision);
  }

  sections.push("Based on the encrypted wellness summaries you decrypted locally on your device, here is your focused coaching plan:");

  if (q.includes("sleep") || q.includes("recover") || q.includes("tired") || sleepLine) {
    if (sleepLine) {
      sections.push(`• **Sleep & Recovery:** ${sleepLine}. Protect a consistent wind-down 45 minutes before bed and keep caffeine earlier in the day to lift recovery readiness.`);
    }
  }

  if (q.includes("workout") || q.includes("train") || q.includes("lift") || q.includes("split") || workoutLine) {
    if (workoutLine) {
      sections.push(`• **Movement & Training:** ${workoutLine}. Keep effort anchored in controlled form — pair higher-output sessions with 5–10 minutes of Zone 1–2 cool-down mobility.`);
    }
  }

  if (q.includes("fast") || q.includes("eat") || q.includes("nutrition") || q.includes("meal") || q.includes("hydrat") || fastingLine) {
    if (fastingLine) {
      sections.push(`• **Fasting & Fueling:** ${fastingLine}. Anchor your first meal of the eating window with lean protein, fiber, and electrolytes, and sip water steadily during your fasting hours.`);
    }
  }

  if (q.includes("habit") || q.includes("streak") || q.includes("consist") || habitLine) {
    if (habitLine) {
      sections.push(`• **Habit Momentum:** ${habitLine}. Tie your next small habit check-in to an existing anchor (like right after waking or finishing your workout) to keep your streak effortless.`);
    }
  }

  if (!workoutLine && !habitLine && !sleepLine && !fastingLine) {
    sections.push(
      "• Unlock or encrypt your workout, habit, sleep, and fasting summaries above so I can tailor recommendations to your exact weekly rhythm.",
    );
  }

  sections.push(
    "• **Next 24-Hour Action:** Pick one keystone win — complete your scheduled movement session or light walk, hit your hydration goal, and wind down on time tonight.",
  );

  return enforceOutputMedicalGuardrails(sections.join("\n\n"), input.decision);
}
