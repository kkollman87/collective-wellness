"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { AuthError } from "../../lib/auth";
import { useAuth } from "../../lib/auth-provider";

type AuthMode = "sign-in" | "create-account";

export default function SignInPage() {
  const router = useRouter();
  const { createAccount, signIn } = useAuth();
  const [mode, setMode] = useState<AuthMode>("sign-in");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const creating = mode === "create-account";

  function changeMode(nextMode: AuthMode) {
    setMode(nextMode); setEmail(""); setUsername(""); setPassword(""); setRememberMe(false); setError("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      if (creating) await createAccount(email, username, password);
      else await signIn(email, password);
      router.push(creating ? "/onboarding" : "/");
    } catch (reason) {
      setError(reason instanceof AuthError ? reason.message : "We couldn’t complete that request. Please try again.");
    } finally { setBusy(false); }
  }

  return <main className="page-shell subpage-shell"><section className="subpage-panel sign-in-panel">
    <p className="eyebrow">WELCOME {creating ? "ABOARD" : "BACK"}</p>
    <h1>{creating ? <>Start your<br />wellness journey.</> : <>Your wellness,<br />your way.</>}</h1>
    <p className="hero-copy">{creating ? "Create an account to make Collective Wellness yours." : "Sign in to continue your Collective Wellness journey."}</p>
    <div className="auth-tabs" role="tablist" aria-label="Account access">
      <button type="button" role="tab" aria-selected={!creating} className={!creating ? "auth-tab active" : "auth-tab"} onClick={() => changeMode("sign-in")}>Sign in</button>
      <button type="button" role="tab" aria-selected={creating} className={creating ? "auth-tab active" : "auth-tab"} onClick={() => changeMode("create-account")}>Create account</button>
    </div>
    <form className="sign-in-form" autoComplete="off" onSubmit={handleSubmit}>
      {creating && <><label htmlFor="username">Username</label><input id="username" name="username" type="text" autoComplete="off" placeholder="Choose a username" value={username} onChange={(event) => setUsername(event.target.value)} required />
        <label htmlFor="create-email">Email address</label><input id="create-email" name="email" type="email" autoComplete="off" placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
        <label htmlFor="create-password">Password</label><input id="create-password" name="password" type="password" autoComplete="new-password" placeholder="Create a password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} /></>}
      {!creating && <><label htmlFor="sign-in-email">Email address</label><input id="sign-in-email" name="email" type="email" autoComplete="off" placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
        <label htmlFor="sign-in-password">Password</label><input id="sign-in-password" name="password" type="password" autoComplete="off" placeholder="Your password" value={password} onChange={(event) => setPassword(event.target.value)} required /></>}
      {!creating && <label className="remember-option"><input type="checkbox" name="rememberMe" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} /> Remember me on this device</label>}
      <button className="primary-link" type="submit" disabled={busy}>{busy ? "Please wait…" : creating ? "Create account" : "Continue"}<span aria-hidden="true">↗</span></button>
      {error && <p className="auth-message auth-error" role="alert">{error}</p>}
    </form>
    <Link className="text-link" href="/">← Back to dashboard</Link>
  </section></main>;
}
