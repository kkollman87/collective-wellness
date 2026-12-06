export type AuthUser = { email: string; displayName: string; passwordHash: string };
export type AuthSession = Pick<AuthUser, "email" | "displayName"> & { id?: string; username?: string };

const USERS_KEY = "collective-wellness:users";
const SESSION_KEY = "collective-wellness:session";

export type AuthErrorCode = "duplicate-email" | "invalid-credentials" | "invalid-input" | "crypto-unavailable" | "api-unavailable" | "totp-required";
export class AuthError extends Error {
  constructor(public readonly code: AuthErrorCode, message: string) { super(message); this.name = "AuthError"; }
}

function readUsers(): AuthUser[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(USERS_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed as AuthUser[] : [];
  } catch { return []; }
}

async function hashPassword(password: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new AuthError("crypto-unavailable", "Secure password hashing is unavailable in this browser.");
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(password));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createAccount(email: string, displayName: string, password: string): Promise<AuthSession> {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedName = displayName.trim();
  if (!normalizedEmail || !normalizedName || password.length < 8) throw new AuthError("invalid-input", "Enter a name, valid email, and password of at least 8 characters.");
  const users = readUsers();
  if (users.some((user) => user.email.toLowerCase() === normalizedEmail)) throw new AuthError("duplicate-email", "An account with this email already exists. Sign in instead.");
  const user: AuthUser = { email: normalizedEmail, displayName: normalizedName, passwordHash: await hashPassword(password) };
  localStorage.setItem(USERS_KEY, JSON.stringify([...users, user]));
  const session = { email: user.email, displayName: user.displayName };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

export async function signIn(email: string, password: string, rememberMe = false): Promise<AuthSession> {
  const normalizedEmail = email.trim().toLowerCase();
  const user = readUsers().find((entry) => entry.email.toLowerCase() === normalizedEmail || entry.displayName.toLowerCase() === normalizedEmail);
  if (!user || user.passwordHash !== await hashPassword(password)) throw new AuthError("invalid-credentials", "Email or password is incorrect.");
  const session = { email: user.email, displayName: user.displayName };
  if (rememberMe) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

export function getStoredSession(): AuthSession | null {
  try {
    const session = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? localStorage.getItem(SESSION_KEY) ?? "null") as AuthSession | null;
    return session?.email && session?.displayName ? session : null;
  } catch { return null; }
}

export function signOut(): void { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); }
