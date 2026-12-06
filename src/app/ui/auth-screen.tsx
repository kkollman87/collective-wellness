"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { AuthError } from "../../lib/auth";
import { useAuth } from "../../lib/auth-provider";

type AuthMode = "sign-in" | "create-account";

const INITIAL_AUTH_FORM = {
  email: "",
  username: "",
  password: "",
  rememberMe: false,
  authenticatorCode: "",
} as const;

const ANTI_AUTOFILL_PROPS = {
  autoCorrect: "off",
  autoCapitalize: "none",
  spellCheck: false,
  "data-lpignore": "true",
  "data-1p-ignore": "true",
  "data-bwignore": "true",
  "data-form-type": "other",
} as const;

export default function AuthScreen({ initialMode = "sign-in" }: { initialMode?: AuthMode }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const { createAccount, signIn, completeTotpSignIn } = useAuth();

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState<string>(INITIAL_AUTH_FORM.email);
  const [username, setUsername] = useState<string>(INITIAL_AUTH_FORM.username);
  const [password, setPassword] = useState<string>(INITIAL_AUTH_FORM.password);
  const [rememberMe, setRememberMe] = useState<boolean>(INITIAL_AUTH_FORM.rememberMe);
  const [authenticatorRequired, setAuthenticatorRequired] = useState(false);
  const [authenticatorCode, setAuthenticatorCode] = useState<string>(INITIAL_AUTH_FORM.authenticatorCode);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const creating = mode === "create-account";

  const clearFormValues = useCallback(() => {
    setEmail("");
    setUsername("");
    setPassword("");
    setRememberMe(false);
    setAuthenticatorCode("");
    formRef.current?.reset();
  }, []);

  // Force empty initial state on mount and whenever restored from browser back/forward cache.
  useEffect(() => {
    let active = true;
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        clearFormValues();
      }
    };
    window.addEventListener("pageshow", handlePageShow);

    void Promise.resolve().then(() => {
      if (!active) return;
      clearFormValues();
      const params = new URLSearchParams(window.location.search);
      const queryMode = params.get("mode");
      if (queryMode === "create-account" || queryMode === "sign-in") setMode(queryMode);
      if (params.get("auth") === "totp") setAuthenticatorRequired(true);
      if (params.get("authError") === "google-not-configured") {
        setError("Google sign-in needs its OAuth client credentials configured for this app.");
      }
      if (params.get("authError") === "google-account-exists") {
        setError("An account with this Google email already exists. Choose Sign in with Google instead.");
      }
      if (params.get("authError") === "google-verification-failed") {
        setError("Google sign-in could not be verified. Please try again.");
      }
    });

    return () => {
      active = false;
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [clearFormValues]);

  // Prefetch the onboarding questionnaire so initial registration redirects immediately.
  useEffect(() => {
    if (creating) {
      router.prefetch("/onboarding");
    }
  }, [creating, router]);

  function changeMode(nextMode: AuthMode) {
    setMode(nextMode);
    clearFormValues();
    setAuthenticatorRequired(false);
    setError("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (authenticatorRequired) {
        await completeTotpSignIn(authenticatorCode);
        router.replace("/");
      } else if (creating) {
        await createAccount(email, username, password);
        router.replace("/onboarding");
      } else {
        await signIn(username, password, rememberMe);
        router.replace("/");
      }
    } catch (reason) {
      if (reason instanceof AuthError && reason.code === "totp-required") {
        setAuthenticatorRequired(true);
        setAuthenticatorCode("");
      } else {
        setError(reason instanceof AuthError ? reason.message : "We couldn’t complete that request. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-shell subpage-shell">
      <section className="subpage-panel sign-in-panel" data-testid="auth-screen">
        <Link className="auth-logo-link" href="/" aria-label="Collective Wellness home">
          <Image src="/logo.png" width={90} height={66} alt="Collective Wellness" priority />
        </Link>
        <p className="eyebrow">
          {authenticatorRequired ? "TWO-STEP VERIFICATION" : creating ? "WELCOME ABOARD" : "WELCOME BACK"}
        </p>
        <h1>
          {authenticatorRequired ? (
            <>
              Verify it’s
              <br />
              you.
            </>
          ) : creating ? (
            <>
              Start your
              <br />
              wellness journey.
            </>
          ) : (
            <>
              Your wellness,
              <br />
              your way.
            </>
          )}
        </h1>
        <p className="hero-copy">
          {authenticatorRequired
            ? "Enter the current six-digit code from Google Authenticator, Microsoft Authenticator, or another TOTP app."
            : creating
              ? "Create an account to launch your personalized onboarding questionnaire."
              : "Sign in to continue your Collective Wellness journey."}
        </p>

        {!authenticatorRequired && (
          <div className="auth-tabs" role="tablist" aria-label="Account access">
            <button
              type="button"
              role="tab"
              aria-selected={!creating}
              className={!creating ? "auth-tab active" : "auth-tab"}
              onClick={() => changeMode("sign-in")}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={creating}
              className={creating ? "auth-tab active" : "auth-tab"}
              onClick={() => changeMode("create-account")}
            >
              Create account
            </button>
          </div>
        )}

        <form
          key={authenticatorRequired ? "totp" : mode}
          ref={formRef}
          className="sign-in-form"
          autoComplete="off"
          onSubmit={handleSubmit}
        >
          {authenticatorRequired ? (
            <>
              <label htmlFor="authenticator-code">Authenticator code</label>
              <input
                id="authenticator-code"
                name="one-time-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="000000"
                value={authenticatorCode}
                onChange={(event) => setAuthenticatorCode(event.target.value)}
                required
              />
            </>
          ) : creating ? (
            <>
              <label htmlFor="username">Username</label>
              <input
                id="username"
                name="username"
                type="text"
                autoComplete="off"
                placeholder="Choose a username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                required
                minLength={2}
                maxLength={32}
                {...ANTI_AUTOFILL_PROPS}
              />
              <label htmlFor="create-email">Email address</label>
              <input
                id="create-email"
                name="email"
                type="email"
                autoComplete="off"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                {...ANTI_AUTOFILL_PROPS}
              />
              <label htmlFor="create-password">Password</label>
              <input
                id="create-password"
                name="password"
                type="password"
                autoComplete="new-password"
                placeholder="Create a password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                minLength={8}
                {...ANTI_AUTOFILL_PROPS}
              />
            </>
          ) : (
            <>
              <label htmlFor="sign-in-username">Username or email</label>
              <input
                id="sign-in-username"
                name="username"
                type="text"
                autoComplete="off"
                placeholder="Your username or email"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                required
                {...ANTI_AUTOFILL_PROPS}
              />
              <label htmlFor="sign-in-password">Password</label>
              <input
                id="sign-in-password"
                name="password"
                type="password"
                autoComplete="new-password"
                placeholder="Your password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                {...ANTI_AUTOFILL_PROPS}
              />
              <label className="remember-option">
                <input
                  type="checkbox"
                  name="rememberMe"
                  checked={rememberMe}
                  onChange={(event) => setRememberMe(event.target.checked)}
                />
                Remember me on this device
              </label>
            </>
          )}

          <button className="primary-link" type="submit" disabled={busy}>
            {busy ? "Please wait…" : authenticatorRequired ? "Verify and sign in" : creating ? "Create account" : "Sign in"}
            <span aria-hidden="true">↗</span>
          </button>

          {error && (
            <p className="auth-message auth-error" role="alert">
              {error}
            </p>
          )}
        </form>

        {!authenticatorRequired && (
          <>
            <div className="auth-divider">
              <span>or continue with</span>
            </div>
            {/* OAuth redirects to accounts.google.com require full-document navigation, not Next.js client <Link>. */}
            <a className="google-auth-link" href={`/api/auth/google/start?intent=${creating ? "signup" : "signin"}`}>
              <GoogleMark />
              {creating ? "Sign up with Google" : "Sign in with Google"}
            </a>
            <p className="auth-footnote">
              Authenticator apps are available as an added sign-in verification step in Settings after you sign in.
            </p>
          </>
        )}

        <Link className="text-link" href="/">
          ← Back to welcome
        </Link>
      </section>
    </main>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width="18" height="18">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.77 7.18l7.73 6c4.51-4.17 7.08-10.31 7.08-17.65Z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59a14.4 14.4 0 0 1 0-9.18l-7.98-6.2a23.9 23.9 0 0 0 0 21.58l7.98-6.2Z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.73-6c-2.14 1.45-4.88 2.3-8.17 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.2C6.51 42.62 14.62 48 24 48Z"
      />
    </svg>
  );
}
