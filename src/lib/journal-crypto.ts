import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const CIPHER_ALGO = "aes-256-gcm";
const IV_BYTES = 12;
const VERSION_PREFIX = "v1";

function deriveJournalKey(): Buffer {
  const material =
    process.env.JOURNAL_ENCRYPTION_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.AUTH_SECRET?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    "collective-wellness-dev-journal-key";
  return createHash("sha256").update(material, "utf8").digest();
}

/**
 * Encrypts sensitive journal text using AES-256-GCM with a fresh random 96-bit IV.
 * Output format: `v1:<iv_base64>:<authTag_base64>:<ciphertext_base64>`
 */
export function encryptJournalField(plaintext: string): string {
  const key = deriveJournalKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(CIPHER_ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${VERSION_PREFIX}:${iv.toString("base64")}:${authTag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts AES-256-GCM journal ciphertext back to UTF-8 plaintext.
 */
export function decryptJournalField(payload: string): string {
  if (typeof payload !== "string" || !payload.startsWith(`${VERSION_PREFIX}:`)) {
    return typeof payload === "string" ? payload : "";
  }
  const parts = payload.split(":");
  if (parts.length !== 4) return "";
  try {
    const [, ivB64, tagB64, cipherB64] = parts;
    const key = deriveJournalKey();
    const iv = Buffer.from(ivB64, "base64");
    const authTag = Buffer.from(tagB64, "base64");
    const ciphertext = Buffer.from(cipherB64, "base64");
    const decipher = createDecipheriv(CIPHER_ALGO, key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    return "[Encrypted entry could not be decrypted with current key]";
  }
}

export function isEncryptedJournalPayload(value: string): boolean {
  return typeof value === "string" && value.startsWith(`${VERSION_PREFIX}:`) && value.split(":").length === 4;
}
