import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PERIOD_SECONDS = 30;

export function createTotpSecret() {
  const bytes = randomBytes(20);
  let bits = 0;
  let value = 0;
  let result = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) result += BASE32[(value << (5 - bits)) & 31];
  return result;
}

function decodeBase32(secret: string) {
  const clean = secret.toUpperCase().replace(/=|\s/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const character of clean) {
    const digit = BASE32.indexOf(character);
    if (digit < 0) throw new Error("Invalid authenticator secret.");
    value = (value << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function encryptTotpSecret(secret: string) {
  const key = createHmac("sha256", process.env.NEXTAUTH_SECRET ?? "").update("collective-wellness-totp-encryption").digest();
  if (!process.env.NEXTAUTH_SECRET) throw new Error("NEXTAUTH_SECRET is required to encrypt authenticator secrets.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptTotpSecret(value: string) {
  const [ivEncoded, tagEncoded, dataEncoded] = value.split(".");
  if (!ivEncoded || !tagEncoded || !dataEncoded) throw new Error("Invalid encrypted authenticator secret.");
  const key = createHmac("sha256", process.env.NEXTAUTH_SECRET ?? "").update("collective-wellness-totp-encryption").digest();
  if (!process.env.NEXTAUTH_SECRET) throw new Error("NEXTAUTH_SECRET is required to decrypt authenticator secrets.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivEncoded, "base64url"));
  decipher.setAuthTag(Buffer.from(tagEncoded, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataEncoded, "base64url")), decipher.final()]).toString("utf8");
}

function codeFor(secret: string, counter: number) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", decodeBase32(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) | ((digest[offset + 1] & 0xff) << 16) | ((digest[offset + 2] & 0xff) << 8) | (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

export function verifyTotp(secret: string, providedCode: string, now = Date.now()) {
  const normalized = providedCode.replace(/\s/g, "");
  if (!/^\d{6}$/.test(normalized)) return false;
  const provided = Buffer.from(normalized);
  const currentCounter = Math.floor(now / 1000 / PERIOD_SECONDS);
  for (const drift of [-1, 0, 1]) {
    if (timingSafeEqual(provided, Buffer.from(codeFor(secret, currentCounter + drift)))) return true;
  }
  return false;
}

export function createTotpUri(secret: string, email: string) {
  const label = encodeURIComponent(`Collective Wellness:${email}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=Collective%20Wellness&algorithm=SHA1&digits=6&period=${PERIOD_SECONDS}`;
}
