import Image from "next/image";
import Link from "next/link";

export default function WelcomePage() {
  return (
    <main className="welcome-shell" data-testid="welcome-gate">
      <section className="welcome-card" aria-label="Welcome to Collective Wellness">
        <Image
          className="welcome-logo"
          src="/logo.png"
          alt="Collective Wellness"
          width={190}
          height={138}
          priority
        />
        <p className="eyebrow">YOUR WELLNESS, IN ONE PLACE</p>
        <h1>
          Build strength.
          <br />
          Find your rhythm.
        </h1>
        <p className="welcome-copy">
          A calmer way to bring movement, mindful recovery, healthy routines, and community into your everyday life.
        </p>
        <div className="welcome-actions">
          <Link className="primary-link" href="/sign-in" data-testid="welcome-sign-in-link">
            Sign in <span aria-hidden="true">↗</span>
          </Link>
          <Link className="welcome-secondary" href="/sign-up" data-testid="welcome-create-account-link">
            Create account
          </Link>
        </div>
        <div className="auth-divider">
          <span>or use Google</span>
        </div>
        <div className="welcome-google-actions">
          {/* OAuth redirects to accounts.google.com require full-document navigation, not Next.js client <Link>. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className="google-auth-link" href="/api/auth/google/start?intent=signin">
            <GoogleMark />
            Sign in with Google
          </a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className="google-auth-link" href="/api/auth/google/start?intent=signup">
            <GoogleMark />
            Sign up with Google
          </a>
        </div>
        <p className="welcome-note">
          New accounts go straight into your personalized onboarding questionnaire. You can also turn on Microsoft Authenticator or Google Authenticator codes in Settings after signing in.
        </p>
        <div className="welcome-orbit welcome-orbit-one" aria-hidden="true" />
        <div className="welcome-orbit welcome-orbit-two" aria-hidden="true" />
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
