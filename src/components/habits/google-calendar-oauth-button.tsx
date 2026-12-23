"use client";

import { useEffect, useState } from "react";
import {
  getNativeCalendarPermissionStatus,
  isAndroidNativeApp,
  isEmbeddedWebView,
  NATIVE_PERMISSIONS_EVENT,
  openAuthUrlInCustomTab,
  requestNativeCalendarAccountPermissions,
  type NativeCalendarPermissionStatus,
} from "../../lib/native/bridge";

type StartOAuthJsonResponse = {
  ok?: boolean;
  authorizationUrl?: string;
  error?: string;
  code?: string;
};

type GoogleCalendarOAuthButtonProps = {
  returnTo: string;
  connected: boolean;
  disabled?: boolean;
  onStatus?: (message: string, warning: boolean) => void;
};

/**
 * Launches Google Calendar OAuth safely across desktop browsers, mobile browsers,
 * and Android WebView:
 * - On standard browsers: navigates directly to `/api/calendar/google/start`.
 * - On Android native / embedded WebViews: triggers native Calendar & Account permission
 *   prompts first, mints a Neon-backed PKCE/state handoff via `mode=native`, and opens
 *   Google OAuth in Chrome Custom Tabs / system browser (avoiding `disallowed_useragent`).
 */
export default function GoogleCalendarOAuthButton({
  returnTo,
  connected,
  disabled = false,
  onStatus,
}: GoogleCalendarOAuthButtonProps) {
  const [launching, setLaunching] = useState(false);
  const [nativeWebView, setNativeWebView] = useState(false);
  const [nativePermissionStatus, setNativePermissionStatus] = useState<NativeCalendarPermissionStatus>({
    readCalendar: false,
    writeCalendar: false,
    getAccounts: false,
    allGranted: false,
    supported: false,
  });
  const [permissionDeclinedOnce, setPermissionDeclinedOnce] = useState(false);

  const startHref = `/api/calendar/google/start?returnTo=${encodeURIComponent(returnTo)}`;

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      const inNativeOrWebView = isAndroidNativeApp() || isEmbeddedWebView();
      setNativeWebView(inNativeOrWebView);
      setNativePermissionStatus(getNativeCalendarPermissionStatus());
    });

    const onPermUpdate = (event: Event) => {
      const detail = (event as CustomEvent<NativeCalendarPermissionStatus>).detail;
      if (detail) setNativePermissionStatus(detail);
    };
    window.addEventListener(NATIVE_PERMISSIONS_EVENT, onPermUpdate);
    return () => {
      active = false;
      window.removeEventListener(NATIVE_PERMISSIONS_EVENT, onPermUpdate);
    };
  }, []);

  async function handleConnectClick(event: React.MouseEvent<HTMLAnchorElement>) {
    if (disabled || launching) {
      event.preventDefault();
      return;
    }

    const useNativeHandoff = isAndroidNativeApp() || isEmbeddedWebView();
    if (!useNativeHandoff) {
      // Standard desktop/mobile browser: let the native anchor redirect to /api/calendar/google/start.
      return;
    }

    event.preventDefault();
    setLaunching(true);

    try {
      // 1. Trigger native Android runtime permissions for Calendar & Account access first.
      const hasNativePermissionBridge =
        typeof window !== "undefined" &&
        typeof window.AndroidNativeBridge?.requestCalendarAndAccountPermissions === "function";

      if (hasNativePermissionBridge) {
        onStatus?.("Requesting calendar & account access on your phone…", false);
        const granted = await requestNativeCalendarAccountPermissions();
        setNativePermissionStatus(granted);

        if (granted.supported && !granted.readCalendar && !granted.getAccounts && !permissionDeclinedOnce) {
          setPermissionDeclinedOnce(true);
          onStatus?.(
            "Device calendar & account permissions were declined. Allow them in Android settings, or tap Connect Google Calendar again to continue in Chrome Custom Tabs.",
            true,
          );
          return;
        }
      }

      // 2. Mint single-use Neon PKCE/state OAuth handoff using the authenticated WebView session.
      onStatus?.("Opening Google Calendar authorization in Chrome Custom Tabs…", false);
      const response = await fetch(
        `/api/calendar/google/start?mode=native&returnTo=${encodeURIComponent(returnTo)}`,
        {
          credentials: "same-origin",
          cache: "no-store",
          headers: { Accept: "application/json" },
        },
      );
      const data = (await response.json().catch(() => ({}))) as StartOAuthJsonResponse;
      if (!response.ok || !data.ok || !data.authorizationUrl) {
        if (data.code === "unauthenticated") {
          onStatus?.("Sign in to your Collective Wellness account before connecting Google Calendar.", true);
        } else if (data.code === "google-calendar-not-configured") {
          onStatus?.(
            "Google Calendar OAuth needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET configured. You can still sync any ICS feed below.",
            true,
          );
        } else {
          onStatus?.(
            data.error || "Unable to open Google Calendar authorization right now. Try again or use an ICS feed below.",
            true,
          );
        }
        return;
      }

      // 3. Launch in Chrome Custom Tabs / system browser (NEVER inside Android WebView).
      const opened = openAuthUrlInCustomTab(data.authorizationUrl);
      if (opened) {
        onStatus?.(
          "Google Calendar authorization opened in Chrome Custom Tabs. Approve read-only access to return and sync automatically.",
          false,
        );
      } else {
        onStatus?.(
          "Could not launch Chrome Custom Tabs or a system browser. Open Collective Wellness in Chrome to authorize Google Calendar.",
          true,
        );
      }
    } catch {
      onStatus?.("Network error starting Google Calendar authorization. Try again or sync an ICS feed below.", true);
    } finally {
      setLaunching(false);
    }
  }

  return (
    <>
      {nativeWebView && nativePermissionStatus.supported && (
        <span
          className={nativePermissionStatus.allGranted ? "today-progress-pill" : "agenda-source-pill calendar"}
          data-testid="native-calendar-permission-status"
        >
          {nativePermissionStatus.allGranted ? "Device permissions ✓" : "Phone permission required"}
        </span>
      )}
      <a
        className="google-auth-link"
        data-testid="google-calendar-connect-link"
        data-oauth-mode={nativeWebView ? "custom-tab" : "web"}
        href={startHref}
        aria-disabled={disabled || launching}
        onClick={(event) => void handleConnectClick(event)}
      >
        {launching
          ? "Opening Google…"
          : connected
            ? "Refresh Google Calendar ↗"
            : "Connect Google Calendar ↗"}
      </a>
    </>
  );
}
