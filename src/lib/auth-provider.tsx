"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { AuthError, AuthSession, createAccount as createLocalAccount, getStoredSession, signIn as signInLocally, signOut as signOutLocally } from "./auth";
import { flushNativeSessionCookies } from "./native/bridge";

type AuthContextValue = {
  user: AuthSession | null;
  ready: boolean;
  createAccount: (email: string, displayName: string, password: string) => Promise<AuthSession>;
  signIn: (identifier: string, password: string, rememberMe: boolean) => Promise<AuthSession>;
  completeTotpSignIn: (code: string) => Promise<AuthSession>;
  signOut: () => void;
};
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthSession | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Auth API unavailable");
        const result = await response.json() as { user: AuthSession | null };
        if (mounted) setUser(result.user);
      })
      .catch(() => { if (mounted) setUser(getStoredSession()); })
      .finally(() => { if (mounted) setReady(true); });
    return () => { mounted = false; };
  }, []);

  async function postAuth(path: string, data: Record<string, string | boolean>): Promise<AuthSession> {
    let response: Response;
    try {
      response = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    } catch { throw new AuthError("api-unavailable", "API unavailable"); }
    const result = await response.json().catch(() => ({})) as { id?: string; email?: string; displayName?: string; username?: string; requiresTotp?: boolean; error?: string };
    if (!response.ok) throw new AuthError("invalid-credentials", result.error ?? "Unable to authenticate.");
    if (result.requiresTotp) throw new AuthError("totp-required", "Enter the code from your authenticator app.");
    const email = result.email;
    const displayName = result.displayName;
    if (!email || !displayName) throw new AuthError("api-unavailable", "API unavailable");
    return { id: result.id, email, displayName, username: result.username };
  }

  const register = useCallback(async (email: string, displayName: string, password: string) => {
    let session: AuthSession;
    try { session = await postAuth("/api/auth/register", { email, username: displayName, displayName, password }); }
    catch (error) {
      if (!(error instanceof AuthError) || error.code !== "api-unavailable") throw error;
      session = await createLocalAccount(email, displayName, password);
    }
    setUser(session);
    flushNativeSessionCookies();
    return session;
  }, []);
  const login = useCallback(async (email: string, password: string, rememberMe: boolean) => {
    let session: AuthSession;
    try { session = await postAuth("/api/auth/login", { username: email, password, rememberMe }); }
    catch (error) {
      if (!(error instanceof AuthError) || error.code !== "api-unavailable") throw error;
      session = await signInLocally(email, password, rememberMe);
    }
    setUser(session);
    flushNativeSessionCookies();
    return session;
  }, []);
  const completeTotpSignIn = useCallback(async (code: string) => {
    const result = await postAuth("/api/auth/login/totp", { code });
    if (!result.email || !result.displayName) throw new AuthError("api-unavailable", "Unable to complete authenticator verification.");
    const session = { id: result.id, email: result.email, displayName: result.displayName, username: result.username };
    setUser(session);
    flushNativeSessionCookies();
    return session;
  }, []);
  const logout = useCallback(() => {
    signOutLocally(); setUser(null);
    void fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" })
      .finally(() => { flushNativeSessionCookies(); })
      .catch(() => undefined);
  }, []);

  return <AuthContext.Provider value={{ user, ready, createAccount: register, signIn: login, completeTotpSignIn, signOut: logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used within AuthProvider");
  return value;
}
