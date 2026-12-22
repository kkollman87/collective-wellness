export type CoachSummaryDomain = "workout" | "habit" | "sleep" | "fasting";

export const COACH_SUMMARY_DOMAINS: readonly CoachSummaryDomain[] = [
  "workout",
  "habit",
  "sleep",
  "fasting",
];

export type DecryptedWorkoutSummary = {
  weeklyCompleted: number;
  weeklyTarget: number;
  totalVolumeLb: number;
  activeSplit: string;
  recentFocusZones: string[];
  lastSessionDate: string | null;
};

export type DecryptedHabitSummary = {
  activeStreakDays: number;
  weeklyConsistencyPct: number;
  completedToday: string[];
  totalHabits: number;
};

export type DecryptedSleepSummary = {
  avgDurationHours: number | null;
  latestSleepScore: number | null;
  avgBedtime: string | null;
  cpapUsed: boolean;
  eveningRoutinePct: number;
};

export type DecryptedFastingSummary = {
  fastingWindow: string;
  dietStyle: string;
  activeDaysPerWeek: number;
  hydrationCupsToday: number;
  mealLogsToday: number;
};

export type DecryptedCoachContext = {
  workout: DecryptedWorkoutSummary;
  habit: DecryptedHabitSummary;
  sleep: DecryptedSleepSummary;
  fasting: DecryptedFastingSummary;
};

export type ZeroKnowledgeEnvelope = {
  version: "zk-v1";
  alg: "AES-GCM-256";
  kdf: "PBKDF2-SHA256";
  iterations: number;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  keyFingerprint: string;
  updatedAt: string;
};

export type EncryptedCoachSummaryBundle = Partial<Record<CoachSummaryDomain, ZeroKnowledgeEnvelope>>;

export class ZeroKnowledgeDecryptionError extends Error {
  constructor(message = "Unable to decrypt zero-knowledge wellness summary. Verify your passphrase.") {
    super(message);
    this.name = "ZeroKnowledgeDecryptionError";
  }
}

export const DEFAULT_PBKDF2_ITERATIONS = 120_000;
const MIN_PBKDF2_ITERATIONS = 10_000;
const MAX_PBKDF2_ITERATIONS = 600_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

function getSubtleCrypto(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c?.subtle) {
    throw new Error("Web Crypto API (crypto.subtle) is required for zero-knowledge encryption.");
  }
  return c.subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function computeFingerprint(salt: Uint8Array): Promise<string> {
  const subtle = getSubtleCrypto();
  const digest = await subtle.digest("SHA-256", toArrayBuffer(salt));
  return Array.from(new Uint8Array(digest).slice(0, 8))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Derives a non-extractable AES-256-GCM key strictly client-side via PBKDF2-SHA256.
 * The passphrase and derived key NEVER leave the client.
 */
export async function deriveZeroKnowledgeKey(
  passphrase: string,
  salt: Uint8Array,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  const normalized = passphrase.trim();
  if (normalized.length < 4) {
    throw new ZeroKnowledgeDecryptionError("Passphrase must be at least 4 characters.");
  }
  const safeIterations = Math.min(MAX_PBKDF2_ITERATIONS, Math.max(MIN_PBKDF2_ITERATIONS, Math.round(iterations)));
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();

  const keyMaterial = await subtle.importKey(
    "raw",
    encoder.encode(normalized),
    "PBKDF2",
    false,
    ["deriveKey"],
  );

  return subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: toArrayBuffer(salt),
      iterations: safeIterations,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false, // Non-extractable: key bytes cannot be exported
    ["encrypt", "decrypt"],
  );
}

/**
 * Encrypts a wellness summary object strictly on the client using Web Crypto AES-256-GCM
 * with a fresh random 128-bit salt and 96-bit IV before persisting opaque ciphertext to Neon PostgreSQL.
 */
export async function encryptCoachSummaryClientSide<T>(
  summary: T,
  passphrase: string,
  options?: { iterations?: number },
): Promise<ZeroKnowledgeEnvelope> {
  const subtle = getSubtleCrypto();
  const iterations = Math.min(
    MAX_PBKDF2_ITERATIONS,
    Math.max(MIN_PBKDF2_ITERATIONS, Math.round(options?.iterations ?? DEFAULT_PBKDF2_ITERATIONS)),
  );
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveZeroKnowledgeKey(passphrase, salt, iterations);

  const plaintextBytes = new TextEncoder().encode(JSON.stringify(summary));
  const cipherBuffer = await subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plaintextBytes),
  );

  return {
    version: "zk-v1",
    alg: "AES-GCM-256",
    kdf: "PBKDF2-SHA256",
    iterations,
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(cipherBuffer)),
    keyFingerprint: await computeFingerprint(salt),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Decrypts an opaque ZeroKnowledgeEnvelope strictly on the client using the user's passphrase.
 * Throws ZeroKnowledgeDecryptionError if the passphrase is wrong or ciphertext/tag was tampered with.
 */
export async function decryptCoachSummaryClientSide<T>(
  envelope: ZeroKnowledgeEnvelope,
  passphrase: string,
): Promise<T> {
  if (!isValidZeroKnowledgeEnvelope(envelope)) {
    throw new ZeroKnowledgeDecryptionError("Invalid zero-knowledge ciphertext envelope.");
  }
  const subtle = getSubtleCrypto();
  const salt = base64ToBytes(envelope.saltB64);
  const iv = base64ToBytes(envelope.ivB64);
  const ciphertext = base64ToBytes(envelope.ciphertextB64);

  const key = await deriveZeroKnowledgeKey(passphrase, salt, envelope.iterations);
  try {
    const plainBuffer = await subtle.decrypt(
      { name: "AES-GCM", iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext),
    );
    const json = new TextDecoder().decode(plainBuffer);
    return JSON.parse(json) as T;
  } catch {
    throw new ZeroKnowledgeDecryptionError(
      "Could not decrypt summary with this passphrase (wrong key or tampered ciphertext).",
    );
  }
}

export async function encryptCoachBundleClientSide(
  context: DecryptedCoachContext,
  passphrase: string,
  options?: { iterations?: number },
): Promise<EncryptedCoachSummaryBundle> {
  const [workout, habit, sleep, fasting] = await Promise.all([
    encryptCoachSummaryClientSide(context.workout, passphrase, options),
    encryptCoachSummaryClientSide(context.habit, passphrase, options),
    encryptCoachSummaryClientSide(context.sleep, passphrase, options),
    encryptCoachSummaryClientSide(context.fasting, passphrase, options),
  ]);
  return { workout, habit, sleep, fasting };
}

export async function decryptCoachBundleClientSide(
  bundle: EncryptedCoachSummaryBundle,
  passphrase: string,
): Promise<Partial<DecryptedCoachContext>> {
  const out: Partial<DecryptedCoachContext> = {};
  if (bundle.workout) {
    out.workout = await decryptCoachSummaryClientSide<DecryptedWorkoutSummary>(bundle.workout, passphrase);
  }
  if (bundle.habit) {
    out.habit = await decryptCoachSummaryClientSide<DecryptedHabitSummary>(bundle.habit, passphrase);
  }
  if (bundle.sleep) {
    out.sleep = await decryptCoachSummaryClientSide<DecryptedSleepSummary>(bundle.sleep, passphrase);
  }
  if (bundle.fasting) {
    out.fasting = await decryptCoachSummaryClientSide<DecryptedFastingSummary>(bundle.fasting, passphrase);
  }
  return out;
}

export function isValidZeroKnowledgeEnvelope(raw: unknown): raw is ZeroKnowledgeEnvelope {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== "zk-v1") return false;
  if (obj.alg !== "AES-GCM-256") return false;
  if (obj.kdf !== "PBKDF2-SHA256") return false;
  if (typeof obj.iterations !== "number" || obj.iterations < MIN_PBKDF2_ITERATIONS || obj.iterations > MAX_PBKDF2_ITERATIONS) {
    return false;
  }
  if (typeof obj.saltB64 !== "string" || obj.saltB64.length < 16 || obj.saltB64.length > 128) return false;
  if (typeof obj.ivB64 !== "string" || obj.ivB64.length < 12 || obj.ivB64.length > 64) return false;
  if (typeof obj.ciphertextB64 !== "string" || obj.ciphertextB64.length < 16 || obj.ciphertextB64.length > 64_000) {
    return false;
  }
  if (typeof obj.keyFingerprint !== "string" || obj.keyFingerprint.length < 6 || obj.keyFingerprint.length > 64) {
    return false;
  }
  if (typeof obj.updatedAt !== "string") return false;
  return true;
}

/**
 * Assembles the privacy-minimized coaching prompt STRICTLY on the client AFTER client-side
 * Web Crypto decryption of the user's Neon PostgreSQL encrypted summaries.
 */
export function assembleCoachPromptClientSide(input: {
  userMessage: string;
  decrypted: Partial<DecryptedCoachContext>;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
}): string {
  const lines: string[] = [
    "[CLIENT-DECRYPTED WELLNESS CONTEXT · ZERO-KNOWLEDGE ASSEMBLY]",
  ];

  if (input.decrypted.workout) {
    const w = input.decrypted.workout;
    lines.push(
      `Workouts: ${w.weeklyCompleted}/${w.weeklyTarget} sessions completed this week | Split: ${w.activeSplit} | Volume: ${w.totalVolumeLb.toLocaleString()} lb | Focus: ${w.recentFocusZones.join(", ") || "Balanced full body"}${w.lastSessionDate ? ` | Last session: ${w.lastSessionDate}` : ""}`,
    );
  }
  if (input.decrypted.habit) {
    const h = input.decrypted.habit;
    lines.push(
      `Habits: ${h.activeStreakDays}-day streak | Weekly consistency: ${h.weeklyConsistencyPct}% | Done today (${h.completedToday.length}/${h.totalHabits}): ${h.completedToday.join(", ") || "none yet"}`,
    );
  }
  if (input.decrypted.sleep) {
    const s = input.decrypted.sleep;
    lines.push(
      `Sleep: Avg ${s.avgDurationHours !== null ? `${s.avgDurationHours}h` : "unlogged"} | Score: ${s.latestSleepScore !== null ? `${s.latestSleepScore}/100` : "unlogged"} | Bedtime: ${s.avgBedtime ?? "unlogged"} | CPAP: ${s.cpapUsed ? "used" : "not tracked"} | Evening routine: ${s.eveningRoutinePct}%`,
    );
  }
  if (input.decrypted.fasting) {
    const f = input.decrypted.fasting;
    lines.push(
      `Fasting & Nutrition: Window ${f.fastingWindow} | Style: ${f.dietStyle} (${f.activeDaysPerWeek} days/wk) | Hydration: ${f.hydrationCupsToday} cups | Meals logged today: ${f.mealLogsToday}`,
    );
  }

  if (input.history && input.history.length > 0) {
    const recent = input.history.slice(-4);
    lines.push("[RECENT CONVERSATION]");
    for (const turn of recent) {
      lines.push(`${turn.role === "user" ? "Member" : "Coach"}: ${turn.content.slice(0, 260)}`);
    }
  }

  lines.push("[MEMBER QUESTION]");
  lines.push(input.userMessage.trim());
  return lines.join("\n");
}
