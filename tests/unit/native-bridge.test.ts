import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  ALLOWED_NATIVE_ROUTES,
  clearNativeBackHandlers,
  consumeInitialNativeDeepLink,
  dispatchNativeBackPress,
  flushNativeSessionCookies,
  getNativePlatformInfo,
  installNativeBridgeRuntime,
  NATIVE_APP_SCHEME,
  NATIVE_LIVE_HOST,
  parseNativeDeepLink,
  registerNativeBackHandler,
} from "../../src/lib/native/bridge";

const mockCookieSet = vi.fn();
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: mockCookieSet }),
}));

describe("Android wrapper configuration and web native bridge handlers", () => {
  afterEach(() => {
    clearNativeBackHandlers();
    mockCookieSet.mockReset();
    delete (globalThis as { window?: unknown }).window;
  });

  test("parses valid deep links and blocks untrusted schemes or open redirects", () => {
    expect(parseNativeDeepLink("collectivewellness://mindfulness")).toBe("/mindfulness");
    expect(parseNativeDeepLink("collectivewellness://MINDFULNESS//")).toBe("/mindfulness");
    expect(parseNativeDeepLink("collectivewellness://habits?tab=streaks#top")).toBe("/habits?tab=streaks#top");
    expect(parseNativeDeepLink("collectivewellness:///fitness/")).toBe("/fitness");
    expect(parseNativeDeepLink("https://collective-wellness-zeta.vercel.app/community#cw-evt-sunrise-river-yoga")).toBe(
      "/community#cw-evt-sunrise-river-yoga",
    );
    expect(parseNativeDeepLink("/nutrition?plan=18:6")).toBe("/nutrition?plan=18:6");

    // Untrusted hosts, schemes, or non-allowlisted paths must be rejected.
    expect(parseNativeDeepLink("https://evil.example/mindfulness")).toBeNull();
    expect(parseNativeDeepLink("//evil.example/mindfulness")).toBeNull();
    expect(parseNativeDeepLink("javascript:alert(1)")).toBeNull();
    expect(parseNativeDeepLink("collectivewellness://unknown-admin-route")).toBeNull();
    expect(parseNativeDeepLink("")).toBeNull();
  });

  test("runs LIFO back handlers before SPA history and exits cleanly at root or index 0", () => {
    const navigateBack = vi.fn();
    const firstHandler = vi.fn(() => false);
    const modalHandler = vi.fn(() => true);

    const offFirst = registerNativeBackHandler(firstHandler);
    const offModal = registerNativeBackHandler(modalHandler);

    // Topmost handler intercepts back press cleanly.
    expect(dispatchNativeBackPress({ currentPath: "/habits", historyLength: 3, canGoBack: true, navigateBack })).toBe("handled");
    expect(modalHandler).toHaveBeenCalledTimes(1);
    expect(firstHandler).not.toHaveBeenCalled();
    expect(navigateBack).not.toHaveBeenCalled();

    // After closing modal, history back is invoked on non-root routes when canGoBack is true.
    offModal();
    expect(dispatchNativeBackPress({ currentPath: "/habits", historyLength: 3, canGoBack: true, navigateBack })).toBe("handled");
    expect(firstHandler).toHaveBeenCalledTimes(1);
    expect(navigateBack).toHaveBeenCalledTimes(1);

    // At root route with no active handlers, returns exit even if WebView still has tab history.
    offFirst();
    expect(dispatchNativeBackPress({ currentPath: "/", historyLength: 3, canGoBack: true, navigateBack })).toBe("exit");
    // At index 0 on a deep-linked non-root route (forward entries make historyLength > 1), canGoBack: false exits cleanly.
    expect(dispatchNativeBackPress({ currentPath: "/mindfulness", historyLength: 2, canGoBack: false, navigateBack })).toBe("exit");
    expect(dispatchNativeBackPress({ currentPath: "/habits", historyLength: 1, navigateBack })).toBe("exit");
  });

  test("runtime forwards native WebView canGoBack flag to back navigation handler", () => {
    const onBack = vi.fn();
    const onNavigate = vi.fn();
    let currentPath = "/mindfulness";
    (globalThis as { window?: unknown }).window = {
      history: { length: 4 },
    };

    const teardown = installNativeBridgeRuntime({
      getCurrentPath: () => currentPath,
      onNavigate,
      onBack,
    });

    const runtime = (globalThis as { window?: { __CW_NATIVE_BRIDGE__?: { handleBack: (canGoBack?: boolean) => string } } }).window
      ?.__CW_NATIVE_BRIDGE__;
    expect(runtime?.handleBack(false)).toBe("exit");
    expect(onBack).not.toHaveBeenCalled();

    expect(runtime?.handleBack(true)).toBe("handled");
    expect(onBack).toHaveBeenCalledTimes(1);

    currentPath = "/";
    expect(runtime?.handleBack(true)).toBe("exit");
    expect(onBack).toHaveBeenCalledTimes(1);

    teardown();
  });

  test("setSessionCookie always writes a persistent maxAge so Android WebView retains sessions across restarts", async () => {
    const prevSecret = process.env.NEXTAUTH_SECRET;
    process.env.NEXTAUTH_SECRET = "test-secret-for-native-cookie-persistence";
    try {
      const { SESSION_COOKIE, setSessionCookie } = await import("../../src/lib/session");

      await setSessionCookie("user-1", false);
      expect(mockCookieSet).toHaveBeenCalledWith(
        SESSION_COOKIE,
        expect.any(String),
        expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 12 }),
      );

      await setSessionCookie("user-1", true);
      expect(mockCookieSet).toHaveBeenCalledWith(
        SESSION_COOKIE,
        expect.any(String),
        expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 }),
      );
    } finally {
      if (prevSecret === undefined) delete process.env.NEXTAUTH_SECRET;
      else process.env.NEXTAUTH_SECRET = prevSecret;
    }
  });

  test("flushes native cookies, consumes cold-start deep link, and reads platform info safely", () => {
    const flushCookies = vi.fn();
    const consumeInitialDeepLink = vi.fn(() => "collectivewellness://mindfulness");
    const getPlatformInfo = vi.fn(() => JSON.stringify({ platform: "android", sdkInt: 34, versionName: "1.0.0" }));

    (globalThis as { window?: unknown }).window = {
      AndroidNativeBridge: { flushCookies, consumeInitialDeepLink, getPlatformInfo },
    };

    expect(flushNativeSessionCookies()).toBe(true);
    expect(flushCookies).toHaveBeenCalledTimes(1);
    expect(consumeInitialNativeDeepLink()).toBe("/mindfulness");
    expect(getNativePlatformInfo()).toEqual({ platform: "android", sdkInt: 34, versionName: "1.0.0" });
  });

  test("verifies Android manifest and MainActivity wire deep links, predictive back, and cookie flushing", () => {
    // Always verify the web-side native bridge contract (runs in both monorepo and standalone web CI checkouts).
    expect(NATIVE_APP_SCHEME).toBe("collectivewellness");
    expect(NATIVE_LIVE_HOST).toBe("collective-wellness-zeta.vercel.app");
    expect(ALLOWED_NATIVE_ROUTES).toEqual([
      "/",
      "/onboarding",
      "/fitness",
      "/nutrition",
      "/habits",
      "/mindfulness",
      "/community",
      "/care",
      "/settings",
      "/sign-in",
      "/sign-up",
    ]);

    const androidMainDir = path.resolve(
      process.cwd(),
      "..",
      "android",
      "Collective_Wellness_Android_Project",
      "app",
      "src",
      "main",
    );
    const manifestPath = path.join(androidMainDir, "AndroidManifest.xml");
    if (!fs.existsSync(manifestPath)) {
      // Standalone web repository (e.g. GitHub Actions) does not include the sibling ../android project.
      return;
    }
    const manifest = fs.readFileSync(manifestPath, "utf8");
    const mainActivity = fs.readFileSync(
      path.join(androidMainDir, "java", "com", "collectivewellness", "app", "MainActivity.java"),
      "utf8",
    );
    const alarmReceiver = fs.readFileSync(
      path.join(androidMainDir, "java", "com", "collectivewellness", "app", "MeditationAlarmReceiver.java"),
      "utf8",
    );

    expect(manifest).toContain('android:launchMode="singleTask"');
    expect(manifest).toContain('android:enableOnBackInvokedCallback="true"');
    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).toContain('android:usesCleartextTraffic="false"');
    expect(manifest).toContain('android:scheme="collectivewellness"');
    expect(manifest).toContain('android:host="collective-wellness-zeta.vercel.app"');

    expect(mainActivity).toContain('webView.addJavascriptInterface(nativeBridge, "AndroidNativeBridge")');
    expect(mainActivity).toContain("onNewIntent(Intent intent)");
    expect(mainActivity).toContain("STATE_CONSUMED_INITIAL_DEEP_LINK");
    expect(mainActivity).toContain("clearIntentData(");
    expect(mainActivity).toContain("nativeBridge.setPendingDeepLinkPath(null)");
    expect(mainActivity).toContain("registerOnBackInvokedCallback");
    expect(mainActivity).toContain("handleBack(\" + canGoBack + \")");
    expect(mainActivity).toContain('"\\"exit\\"".equals(result)');
    expect(mainActivity).toContain("moveTaskToBack(true)");
    expect(mainActivity).toContain("CookieManager.getInstance().flush()");
    expect(mainActivity).toContain("errorResponse.getStatusCode() >= 500");
    expect(mainActivity).toContain("Build.VERSION.SDK_INT < Build.VERSION_CODES.M");
    expect(mainActivity).toContain("protected void onResume()");

    expect(alarmReceiver).toContain('Uri.parse("collectivewellness://mindfulness")');
  });
});
