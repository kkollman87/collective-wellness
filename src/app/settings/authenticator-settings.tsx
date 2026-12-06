"use client";

import { useEffect, useState } from "react";

type Setup = { secret: string; uri: string };

export default function AuthenticatorSettings() {
  const [enabled, setEnabled] = useState(false);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/auth/totp/status", { credentials: "same-origin", cache: "no-store" }).then(async (response) => {
      if (!response.ok) return;
      const result = await response.json() as { enabled: boolean };
      setEnabled(result.enabled);
    }).catch(() => setMessage("Authenticator settings are unavailable right now."));
  }, []);

  async function request(path: string, body?: Record<string, string>) {
    const response = await fetch(path, { method: body ? "POST" : "GET", credentials: "same-origin", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    const result = await response.json().catch(() => ({})) as { error?: string; enabled?: boolean; secret?: string; uri?: string };
    if (!response.ok) throw new Error(result.error ?? "Could not update authenticator settings.");
    return result;
  }

  async function beginSetup() {
    setBusy(true); setMessage("");
    try { const result = await request("/api/auth/totp/setup", {}); if (result.secret && result.uri) setSetup({ secret: result.secret, uri: result.uri }); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not start setup."); }
    finally { setBusy(false); }
  }

  async function submitCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const result = await request(enabled ? "/api/auth/totp/disable" : "/api/auth/totp/verify", { code });
      setEnabled(Boolean(result.enabled)); setSetup(null); setCode(""); setMessage(result.enabled ? "Authenticator verification is enabled." : "Authenticator verification is disabled.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not verify that code."); }
    finally { setBusy(false); }
  }

  return <div className="authenticator-options">
    <p>Use time-based codes from Google Authenticator, Microsoft Authenticator, or another compatible authenticator app as an extra step after your password.</p>
    {enabled ? <><p className="authenticator-enabled">Authenticator verification is on.</p><form onSubmit={submitCode} className="totp-form"><label htmlFor="disable-totp-code">Enter a current code to turn it off</label><input id="disable-totp-code" name="one-time-code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value)} required /><button className="secondary-button" type="submit" disabled={busy}>{busy ? "Please wait…" : "Turn off"}</button></form></> : setup ? <><p>In your authenticator app, add an account using this setup key. Keep it private.</p><code className="totp-secret">{setup.secret}</code><details><summary>Manual setup details</summary><p className="totp-uri">{setup.uri}</p></details><form onSubmit={submitCode} className="totp-form"><label htmlFor="enable-totp-code">Enter the six-digit code shown in the app</label><input id="enable-totp-code" name="one-time-code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value)} required /><button className="primary-link" type="submit" disabled={busy}>{busy ? "Checking…" : "Verify and enable"}</button></form></> : <button className="secondary-button" type="button" onClick={beginSetup} disabled={busy}>{busy ? "Preparing…" : "Set up authenticator app"}</button>}
    {message && <p className="auth-message" role="status">{message}</p>}
  </div>;
}
