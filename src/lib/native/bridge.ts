export const NATIVE_APP_SCHEME = "collectivewellness";
export const NATIVE_LIVE_HOST = "collective-wellness-zeta.vercel.app";
export const NATIVE_DEEP_LINK_EVENT = "collective-wellness:native-deep-link";
export const NATIVE_PERMISSIONS_EVENT = "collective-wellness:native-calendar-permissions";

export const ALLOWED_NATIVE_ROUTES = [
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
] as const;

const ALLOWED_ROUTE_SET = new Set<string>(ALLOWED_NATIVE_ROUTES);

export type NativeCalendarPermissionStatus = {
  readCalendar: boolean;
  writeCalendar: boolean;
  getAccounts: boolean;
  allGranted: boolean;
  supported: boolean;
};

export type AndroidNativeBridgeApi = {
  flushCookies?: () => void;
  consumeInitialDeepLink?: () => string;
  getPlatformInfo?: () => string;
  openExternalUrl?: (url: string) => void;
  openAuthUrlInCustomTab?: (url: string) => boolean | void;
  requestCalendarAndAccountPermissions?: () => boolean | void;
  getCalendarPermissionStatus?: () => string;
  getUmpConsentStatus?: () => string;
  setUmpConsentStatus?: (status: string, personalizedAds: boolean) => string;
  setAdMobBannerVisible?: (visible: boolean, adFree: boolean) => boolean | void;
  getAdMobBannerStatus?: () => string;
  launchPlayBillingPurchase?: (productId: string) => string;
};

export type AndroidAlarmManagerApi = {
  scheduleDailyAlarm: (hour: number, minute: number) => void;
  cancelDailyAlarm?: () => void;
};

export type WebNativeBridgeRuntime = {
  handleBack: (canGoBack?: boolean) => "handled" | "exit" | "fallback";
  handleDeepLink: (rawUrl: string) => "handled" | "reload";
  onCalendarPermissionsResult?: (rawJson: string) => void;
};

export type NativePlatformInfo = {
  platform: "android" | "web";
  sdkInt?: number;
  versionName?: string;
  supportsCustomTabs?: boolean;
};

declare global {
  interface Window {
    AndroidNativeBridge?: AndroidNativeBridgeApi;
    AndroidAlarmManager?: AndroidAlarmManagerApi;
    __CW_NATIVE_BRIDGE__?: WebNativeBridgeRuntime;
  }
}

export type BackPressHandler = () => boolean;
const backHandlers: BackPressHandler[] = [];

type PermissionResolver = (status: NativeCalendarPermissionStatus) => void;
const pendingPermissionResolvers: PermissionResolver[] = [];

export function isAndroidNativeApp(): boolean {
  return typeof window !== "undefined" && Boolean(window.AndroidNativeBridge || window.AndroidAlarmManager);
}

/**
 * Detects embedded Android WebView / iOS WKWebView user agents where Google OAuth
 * rejects in-WebView flows with 403 disallowed_useragent.
 */
export function isEmbeddedWebView(userAgentOverride?: string): boolean {
  const ua =
    typeof userAgentOverride === "string"
      ? userAgentOverride
      : typeof navigator !== "undefined"
        ? navigator.userAgent
        : "";
  if (!ua) return false;
  if (/;\s*wv\)/i.test(ua)) return true;
  if (/\bAndroid\b/i.test(ua) && /\bVersion\/\d+\.\d+\s+Chrome\/\d+/i.test(ua) && !/\b(EdgA|OPR|SamsungBrowser)\b/i.test(ua)) {
    return true;
  }
  if (/\b(iPhone|iPad|iPod)\b/i.test(ua) && /\bAppleWebKit\b/i.test(ua) && !/\bSafari\b/i.test(ua) && !/\bCriOS\b/i.test(ua) && !/\bFxiOS\b/i.test(ua)) {
    return true;
  }
  return false;
}

export function getNativePlatformInfo(): NativePlatformInfo {
  if (typeof window === "undefined" || !window.AndroidNativeBridge?.getPlatformInfo) {
    return { platform: isAndroidNativeApp() ? "android" : "web" };
  }
  try {
    const parsed = JSON.parse(window.AndroidNativeBridge.getPlatformInfo()) as Partial<NativePlatformInfo>;
    return {
      platform: parsed.platform === "android" ? "android" : "web",
      ...(typeof parsed.sdkInt === "number" ? { sdkInt: parsed.sdkInt } : {}),
      ...(typeof parsed.versionName === "string" ? { versionName: parsed.versionName } : {}),
      ...(typeof parsed.supportsCustomTabs === "boolean" ? { supportsCustomTabs: parsed.supportsCustomTabs } : {}),
    };
  } catch {
    return { platform: "android" };
  }
}

function parsePermissionStatusJson(raw: string | null | undefined, supported: boolean): NativeCalendarPermissionStatus {
  if (!raw) {
    return { readCalendar: false, writeCalendar: false, getAccounts: false, allGranted: false, supported };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<NativeCalendarPermissionStatus>;
    const readCalendar = Boolean(parsed.readCalendar);
    const writeCalendar = Boolean(parsed.writeCalendar);
    const getAccounts = Boolean(parsed.getAccounts);
    const allGranted = typeof parsed.allGranted === "boolean" ? parsed.allGranted : readCalendar && getAccounts;
    return { readCalendar, writeCalendar, getAccounts, allGranted, supported };
  } catch {
    return { readCalendar: false, writeCalendar: false, getAccounts: false, allGranted: false, supported };
  }
}

export function getNativeCalendarPermissionStatus(): NativeCalendarPermissionStatus {
  if (typeof window === "undefined" || typeof window.AndroidNativeBridge?.getCalendarPermissionStatus !== "function") {
    return { readCalendar: false, writeCalendar: false, getAccounts: false, allGranted: false, supported: false };
  }
  try {
    return parsePermissionStatusJson(window.AndroidNativeBridge.getCalendarPermissionStatus(), true);
  } catch {
    return { readCalendar: false, writeCalendar: false, getAccounts: false, allGranted: false, supported: true };
  }
}

export function dispatchCalendarPermissionsResult(rawJson: string): NativeCalendarPermissionStatus {
  const status = parsePermissionStatusJson(rawJson, true);
  while (pendingPermissionResolvers.length > 0) {
    const resolve = pendingPermissionResolvers.shift();
    resolve?.(status);
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
    window.dispatchEvent(new CustomEvent<NativeCalendarPermissionStatus>(NATIVE_PERMISSIONS_EVENT, { detail: status }));
  }
  return status;
}

/**
 * Triggers Android's native runtime permission dialog for Calendar and Account access
 * and resolves with the updated permission grant state when the user responds.
 */
export function requestNativeCalendarAccountPermissions(timeoutMs = 15_000): Promise<NativeCalendarPermissionStatus> {
  if (
    typeof window === "undefined" ||
    typeof window.AndroidNativeBridge?.requestCalendarAndAccountPermissions !== "function"
  ) {
    return Promise.resolve({
      readCalendar: false,
      writeCalendar: false,
      getAccounts: false,
      allGranted: false,
      supported: false,
    });
  }

  const current = getNativeCalendarPermissionStatus();
  if (current.supported && current.allGranted) {
    return Promise.resolve(current);
  }

  return new Promise<NativeCalendarPermissionStatus>((resolve) => {
    let settled = false;
    const finish = (status: NativeCalendarPermissionStatus) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      const idx = pendingPermissionResolvers.indexOf(finish);
      if (idx >= 0) pendingPermissionResolvers.splice(idx, 1);
      resolve(status);
    };

    const timer = window.setTimeout(() => {
      finish(getNativeCalendarPermissionStatus());
    }, timeoutMs);

    pendingPermissionResolvers.push(finish);

    try {
      const triggered = window.AndroidNativeBridge?.requestCalendarAndAccountPermissions?.();
      if (triggered === false) {
        finish(getNativeCalendarPermissionStatus());
      }
    } catch {
      finish(getNativeCalendarPermissionStatus());
    }
  });
}

/**
 * Parses and validates an incoming Android deep link (`collectivewellness://...`,
 * `https://collective-wellness-zeta.vercel.app/...`, or an in-app relative path).
 * Returns a safe relative path (with query/hash preserved) or null if invalid/untrusted.
 */
export function parseNativeDeepLink(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith("//")) return null;

  let pathname = "";
  let search = "";
  let hash = "";

  if (trimmed.startsWith("/")) {
    try {
      const parsed = new URL(trimmed, `https://${NATIVE_LIVE_HOST}`);
      if (parsed.host !== NATIVE_LIVE_HOST) return null;
      pathname = parsed.pathname;
      search = parsed.search;
      hash = parsed.hash;
    } catch {
      return null;
    }
  } else if (/^collectivewellness:\/\//i.test(trimmed)) {
    const withoutScheme = trimmed.replace(/^collectivewellness:\/\//i, "");
    const hashIdx = withoutScheme.indexOf("#");
    const beforeHash = hashIdx >= 0 ? withoutScheme.slice(0, hashIdx) : withoutScheme;
    hash = hashIdx >= 0 ? withoutScheme.slice(hashIdx) : "";
    const queryIdx = beforeHash.indexOf("?");
    const rawRoute = queryIdx >= 0 ? beforeHash.slice(0, queryIdx) : beforeHash;
    search = queryIdx >= 0 ? beforeHash.slice(queryIdx) : "";
    const cleaned = rawRoute.replace(/^\/+/, "");
    pathname = cleaned ? `/${cleaned}` : "/";
  } else {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:" || parsed.host.toLowerCase() !== NATIVE_LIVE_HOST) {
        return null;
      }
      pathname = parsed.pathname || "/";
      search = parsed.search;
      hash = parsed.hash;
    } catch {
      return null;
    }
  }

  let normalizedPath = pathname.toLowerCase();
  while (normalizedPath.length > 1 && normalizedPath.endsWith("/")) {
    normalizedPath = normalizedPath.slice(0, -1);
  }
  if (!ALLOWED_ROUTE_SET.has(normalizedPath)) {
    return null;
  }

  return `${normalizedPath}${search}${hash}`;
}

export function flushNativeSessionCookies(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (typeof window.AndroidNativeBridge?.flushCookies === "function") {
      window.AndroidNativeBridge.flushCookies();
      return true;
    }
  } catch {
    /* ignore bridge errors */
  }
  return false;
}

export function consumeInitialNativeDeepLink(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.AndroidNativeBridge?.consumeInitialDeepLink?.();
    return raw ? parseNativeDeepLink(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Opens an OAuth authorization URL in Android Chrome Custom Tabs (or system browser),
 * ensuring Google OAuth never runs inside an embedded WebView.
 */
export function openAuthUrlInCustomTab(url: string): boolean {
  if (typeof window === "undefined") return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;

  if (typeof window.AndroidNativeBridge?.openAuthUrlInCustomTab === "function") {
    try {
      const launched = window.AndroidNativeBridge.openAuthUrlInCustomTab(parsed.toString());
      if (launched !== false) return true;
    } catch {
      /* fall through to openExternalUrl */
    }
  }
  return openExternalUrl(parsed.toString());
}

export function openExternalUrl(url: string): boolean {
  if (typeof window === "undefined") return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;

  if (typeof window.AndroidNativeBridge?.openExternalUrl === "function") {
    try {
      window.AndroidNativeBridge.openExternalUrl(parsed.toString());
      return true;
    } catch {
      /* fall through to browser open */
    }
  }
  if (typeof window.open === "function") {
    window.open(parsed.toString(), "_blank", "noopener,noreferrer");
  }
  return true;
}

export function registerNativeBackHandler(handler: BackPressHandler): () => void {
  backHandlers.push(handler);
  return () => {
    const index = backHandlers.lastIndexOf(handler);
    if (index >= 0) backHandlers.splice(index, 1);
  };
}

export function clearNativeBackHandlers(): void {
  backHandlers.length = 0;
  pendingPermissionResolvers.length = 0;
}

export function dispatchNativeBackPress(options: {
  currentPath: string;
  historyLength: number;
  canGoBack?: boolean;
  navigateBack: () => void;
}): "handled" | "exit" {
  // Run LIFO registered handlers (e.g. closing open drawers/modals) first.
  for (let index = backHandlers.length - 1; index >= 0; index -= 1) {
    try {
      if (backHandlers[index]()) return "handled";
    } catch {
      /* ignore faulty handler */
    }
  }

  const hasBackHistory = typeof options.canGoBack === "boolean"
    ? options.canGoBack
    : options.historyLength > 1;

  if (options.currentPath !== "/" && hasBackHistory) {
    options.navigateBack();
    return "handled";
  }

  return "exit";
}

export function installNativeBridgeRuntime(callbacks: {
  getCurrentPath: () => string;
  onNavigate: (path: string) => void;
  onBack: () => void;
}): () => void {
  if (typeof window === "undefined") return () => undefined;

  const runtime: WebNativeBridgeRuntime = {
    handleBack: (nativeCanGoBack?: boolean) => {
      const browserNav = (window as Window & { navigation?: { canGoBack?: boolean } }).navigation;
      const canGoBack = typeof nativeCanGoBack === "boolean"
        ? nativeCanGoBack
        : typeof browserNav?.canGoBack === "boolean"
          ? browserNav.canGoBack
          : undefined;
      return dispatchNativeBackPress({
        currentPath: callbacks.getCurrentPath(),
        historyLength: window.history.length,
        canGoBack,
        navigateBack: callbacks.onBack,
      });
    },
    handleDeepLink: (rawUrl: string) => {
      const target = parseNativeDeepLink(rawUrl);
      if (!target) return "reload";
      callbacks.onNavigate(target);
      if (typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
        window.dispatchEvent(new CustomEvent<string>(NATIVE_DEEP_LINK_EVENT, { detail: target }));
      }
      return "handled";
    },
    onCalendarPermissionsResult: (rawJson: string) => {
      dispatchCalendarPermissionsResult(rawJson);
    },
  };

  window.__CW_NATIVE_BRIDGE__ = runtime;
  return () => {
    if (window.__CW_NATIVE_BRIDGE__ === runtime) {
      delete window.__CW_NATIVE_BRIDGE__;
    }
  };
}
