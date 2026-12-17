export const WEARABLE_SYNC_METHODS = [
  "OAuth/API",
  "Health Connect/Apple Health bridge",
  "Webhook",
  "Manual",
] as const;

export type WearableSyncMethod = (typeof WEARABLE_SYNC_METHODS)[number];

export const PARTNER_APP_NAMES = [
  "Garmin Connect",
  "Apple Health",
  "Fitbit",
  "Oura",
  "WHOOP",
  "Samsung Health",
  "Polar Flow",
  "Withings",
  "Renpho",
  "Google Fit / Health Connect",
  "Strava",
  "Zepp (Amazfit)",
  "COROS",
  "Suunto",
  "Ultrahuman",
  "Other / Niche Companion",
] as const;

export type PartnerAppName = (typeof PARTNER_APP_NAMES)[number];

export type PartnerAppInfo = {
  readonly name: PartnerAppName;
  readonly connectUrl: string;
  readonly webhookProviderSlug: string;
  readonly defaultSyncMethod: WearableSyncMethod;
  readonly description: string;
};

export const UNLISTED_WEARABLE_SUGGESTIONS = [
  "Amazfit Balance",
  "Coros Pace 3",
  "Suunto Race",
  "Ultrahuman Ring AIR",
] as const;

export const PARTNER_APPS: readonly PartnerAppInfo[] = [
  {
    name: "Garmin Connect",
    connectUrl: "https://connect.garmin.com/modern/",
    webhookProviderSlug: "garmin",
    defaultSyncMethod: "OAuth/API",
    description: "Required for Garmin watches, cycling computers, and Index scales",
  },
  {
    name: "Apple Health",
    connectUrl: "https://www.apple.com/ios/health/",
    webhookProviderSlug: "apple-health",
    defaultSyncMethod: "Health Connect/Apple Health bridge",
    description: "Required for Apple Watch and iPhone Health data sync",
  },
  {
    name: "Fitbit",
    connectUrl: "https://www.fitbit.com/settings/applications",
    webhookProviderSlug: "fitbit",
    defaultSyncMethod: "OAuth/API",
    description: "Required for Fitbit Charge, Versa, Sense, and Inspire trackers",
  },
  {
    name: "Oura",
    connectUrl: "https://cloud.ouraring.com/",
    webhookProviderSlug: "oura",
    defaultSyncMethod: "OAuth/API",
    description: "Required for Oura Ring sleep, readiness, and HRV sync",
  },
  {
    name: "WHOOP",
    connectUrl: "https://app.whoop.com/",
    webhookProviderSlug: "whoop",
    defaultSyncMethod: "OAuth/API",
    description: "Required for WHOOP strap strain, recovery, and sleep sync",
  },
  {
    name: "Samsung Health",
    connectUrl: "https://www.samsung.com/us/apps/samsung-health/",
    webhookProviderSlug: "samsung-health",
    defaultSyncMethod: "Health Connect/Apple Health bridge",
    description: "Required for Galaxy Watch, Galaxy Ring, and Samsung Health sync",
  },
  {
    name: "Polar Flow",
    connectUrl: "https://flow.polar.com/",
    webhookProviderSlug: "polar-flow",
    defaultSyncMethod: "OAuth/API",
    description: "Required for Polar Vantage, Grit X, Ignite, and H10 sensors",
  },
  {
    name: "Withings",
    connectUrl: "https://account.withings.com/",
    webhookProviderSlug: "withings",
    defaultSyncMethod: "OAuth/API",
    description: "Required for Withings ScanWatch and smart body composition scales",
  },
  {
    name: "Renpho",
    connectUrl: "https://renpho.com/pages/renpho-health-app",
    webhookProviderSlug: "google-fit",
    defaultSyncMethod: "Health Connect/Apple Health bridge",
    description: "Required for Renpho smart body fat scales and wellness devices",
  },
  {
    name: "Google Fit / Health Connect",
    connectUrl: "https://health.google/health-connect-android/",
    webhookProviderSlug: "google-fit",
    defaultSyncMethod: "Health Connect/Apple Health bridge",
    description: "Required for Android Health Connect, Pixel Watch, Google Fit, and Nothing X",
  },
  {
    name: "Strava",
    connectUrl: "https://www.strava.com/settings/apps",
    webhookProviderSlug: "strava",
    defaultSyncMethod: "OAuth/API",
    description: "Required for Strava GPS activities, Wahoo, Zwift, and cycling exports",
  },
  {
    name: "Zepp (Amazfit)",
    connectUrl: "https://www.zepp.com/",
    webhookProviderSlug: "google-fit",
    defaultSyncMethod: "Health Connect/Apple Health bridge",
    description: "Required for Amazfit Balance, GTR, GTS, Bip, T-Rex, and Helio Ring",
  },
  {
    name: "COROS",
    connectUrl: "https://training.coros.com/",
    webhookProviderSlug: "strava",
    defaultSyncMethod: "OAuth/API",
    description: "Required for COROS Pace, Apex, and Vertix endurance watches",
  },
  {
    name: "Suunto",
    connectUrl: "https://www.suunto.com/suunto-app/",
    webhookProviderSlug: "strava",
    defaultSyncMethod: "OAuth/API",
    description: "Required for Suunto Race, Vertical, and Suunto 9 adventure watches",
  },
  {
    name: "Ultrahuman",
    connectUrl: "https://www.ultrahuman.com/",
    webhookProviderSlug: "oura",
    defaultSyncMethod: "Webhook",
    description: "Required for Ultrahuman Ring AIR and M1 metabolic biomarkers",
  },
  {
    name: "Other / Niche Companion",
    connectUrl: "https://health.google/health-connect-android/",
    webhookProviderSlug: "google-fit",
    defaultSyncMethod: "Manual",
    description: "Use for custom, open-source, or niche trackers synced via webhook or manual check-in",
  },
] as const;

const PARTNER_BY_NAME = new Map<string, PartnerAppInfo>(
  PARTNER_APPS.map((app) => [app.name.toLowerCase(), app]),
);

const SYNC_METHOD_BY_LOWER = new Map<string, WearableSyncMethod>(
  WEARABLE_SYNC_METHODS.map((method) => [method.toLowerCase(), method]),
);

export type WearableConnectionStatus = "connected" | "not_connected";

export type WearableConnectionRecord = {
  deviceName: string;
  partnerApp: PartnerAppName;
  partnerUrl: string;
  syncMethod: WearableSyncMethod;
  status: WearableConnectionStatus;
  supported: boolean;
  unsupportedAlert: string | null;
  updatedAt: string | null;
};

export type WearablePartnerDetection = {
  supported: boolean;
  partner: PartnerAppInfo;
  alertMessage: string | null;
};

export function buildUnsupportedWearableAlert(deviceName: string): string {
  const clean = deviceName.trim() || "this device";
  return `No native partner app found for "${clean}". Choose a supported bridge app (such as Google Fit / Health Connect) or use Manual sync.`;
}

export const WEARABLE_CONNECTIONS_STORAGE_KEY = "collective-wellness:wearable-connections:v1";
export const WEARABLE_CONNECTIONS_UPDATED_EVENT = "collective-wellness:wearable-connections-updated";

export function normalizeWearableSyncMethod(value: unknown): WearableSyncMethod | null {
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase();
  if (!key) return null;
  if (SYNC_METHOD_BY_LOWER.has(key)) return SYNC_METHOD_BY_LOWER.get(key) ?? null;
  if (key === "oauth" || key === "api" || key === "oauth / api") return "OAuth/API";
  if (key === "bridge" || key.includes("health connect") || key.includes("apple health")) {
    return "Health Connect/Apple Health bridge";
  }
  if (key === "webhook" || key === "webhooks") return "Webhook";
  if (key === "manual" || key === "csv" || key === "export") return "Manual";
  return null;
}

export function getPartnerAppInfo(name: unknown): PartnerAppInfo | null {
  if (typeof name !== "string") return null;
  const key = name.trim().toLowerCase();
  if (PARTNER_BY_NAME.has(key)) return PARTNER_BY_NAME.get(key) ?? null;
  if (key === "google fit" || key === "health connect" || key === "google fit/health connect") {
    return PARTNER_BY_NAME.get("google fit / health connect") ?? null;
  }
  if (key === "oura ring") return PARTNER_BY_NAME.get("oura") ?? null;
  if (key === "polar") return PARTNER_BY_NAME.get("polar flow") ?? null;
  if (key === "zepp" || key === "amazfit") return PARTNER_BY_NAME.get("zepp (amazfit)") ?? null;
  if (key === "coros app" || key === "coros training hub") return PARTNER_BY_NAME.get("coros") ?? null;
  if (key === "suunto app") return PARTNER_BY_NAME.get("suunto") ?? null;
  if (key === "ultrahuman app" || key === "ultrahuman ring") return PARTNER_BY_NAME.get("ultrahuman") ?? null;
  if (key === "other" || key === "manual" || key === "custom") {
    return PARTNER_BY_NAME.get("other / niche companion") ?? null;
  }
  return null;
}

/**
 * Detects whether a wearable device resolves to a supported native partner app
 * or requires an unsupported-device alert / manual companion fallback.
 */
export function detectWearablePartnerApp(
  deviceName: string,
  explicitPartnerApp?: string | null,
): WearablePartnerDetection {
  const explicit = getPartnerAppInfo(explicitPartnerApp);
  if (explicit && explicit.name !== "Other / Niche Companion") {
    return { supported: true, partner: explicit, alertMessage: null };
  }

  const lower = deviceName.trim().toLowerCase();
  let matched: PartnerAppInfo | null = null;
  if (/garmin|forerunner|fenix|instinct|venu|epix/.test(lower)) {
    matched = PARTNER_BY_NAME.get("garmin connect")!;
  } else if (/apple|watchos|iphone health/.test(lower)) {
    matched = PARTNER_BY_NAME.get("apple health")!;
  } else if (/fitbit|versa|charge|sense|inspire/.test(lower)) {
    matched = PARTNER_BY_NAME.get("fitbit")!;
  } else if (/oura|aura/.test(lower)) {
    matched = PARTNER_BY_NAME.get("oura")!;
  } else if (/whoop/.test(lower)) {
    matched = PARTNER_BY_NAME.get("whoop")!;
  } else if (/samsung|galaxy/.test(lower)) {
    matched = PARTNER_BY_NAME.get("samsung health")!;
  } else if (/polar|vantage|grit x|ignite/.test(lower)) {
    matched = PARTNER_BY_NAME.get("polar flow")!;
  } else if (/withings|scanwatch|body\+/.test(lower)) {
    matched = PARTNER_BY_NAME.get("withings")!;
  } else if (/renpho/.test(lower)) {
    matched = PARTNER_BY_NAME.get("renpho")!;
  } else if (/amazfit|zepp|helio ring|t-rex|gtr|gts|bip/.test(lower)) {
    matched = PARTNER_BY_NAME.get("zepp (amazfit)")!;
  } else if (/coros|pace\s*\d|apex\s*\d|vertix/.test(lower)) {
    matched = PARTNER_BY_NAME.get("coros")!;
  } else if (/suunto/.test(lower)) {
    matched = PARTNER_BY_NAME.get("suunto")!;
  } else if (/ultrahuman|ring air/.test(lower)) {
    matched = PARTNER_BY_NAME.get("ultrahuman")!;
  } else if (/strava|wahoo|zwift|hammerhead/.test(lower)) {
    matched = PARTNER_BY_NAME.get("strava")!;
  } else if (/google fit|health connect|pixel|wear os|nothing|android|xiaomi|mi band|huawei|ringconn/.test(lower)) {
    matched = PARTNER_BY_NAME.get("google fit / health connect")!;
  }

  if (matched) {
    if (explicit?.name === "Other / Niche Companion") {
      return {
        supported: false,
        partner: explicit,
        alertMessage: buildUnsupportedWearableAlert(deviceName),
      };
    }
    return { supported: true, partner: matched, alertMessage: null };
  }

  const fallback = PARTNER_BY_NAME.get("other / niche companion")!;
  return {
    supported: false,
    partner: fallback,
    alertMessage: buildUnsupportedWearableAlert(deviceName),
  };
}

/**
 * Maps every preset wearable and user-added custom/unlisted wearable to its required partner app.
 */
export function resolveWearablePartnerApp(
  deviceName: string,
  explicitPartnerApp?: string | null,
): PartnerAppInfo {
  return detectWearablePartnerApp(deviceName, explicitPartnerApp).partner;
}

/**
 * Resolves the recommended or explicitly chosen sync method for a preset or custom wearable.
 */
export function resolveWearableSyncMethod(
  deviceName: string,
  explicitPartnerApp?: string | null,
  explicitSyncMethod?: string | null,
): WearableSyncMethod {
  const normalized = normalizeWearableSyncMethod(explicitSyncMethod);
  if (normalized) return normalized;
  const partner = resolveWearablePartnerApp(deviceName, explicitPartnerApp);
  return partner.defaultSyncMethod;
}

export function wearableDeviceSlug(deviceName: string): string {
  return (
    deviceName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "wearable"
  );
}

export function mergeWearablesWithConnections(input: {
  presetHardware: readonly string[];
  customWearables: readonly { name: string; partnerApp: PartnerAppName; syncMethod?: WearableSyncMethod }[];
  storedConnections: readonly WearableConnectionRecord[];
}): WearableConnectionRecord[] {
  const storedByKey = new Map<string, WearableConnectionRecord>();
  for (const conn of input.storedConnections) {
    storedByKey.set(conn.deviceName.trim().toLowerCase(), conn);
  }

  const seen = new Set<string>();
  const result: WearableConnectionRecord[] = [];

  const addEntry = (
    deviceName: string,
    explicitPartner?: PartnerAppName,
    explicitSyncMethod?: WearableSyncMethod,
  ) => {
    const clean = deviceName.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);

    const stored = storedByKey.get(key);
    const detection = detectWearablePartnerApp(clean, explicitPartner ?? stored?.partnerApp);
    const partner = detection.partner;
    const syncMethod = resolveWearableSyncMethod(
      clean,
      partner.name,
      stored?.syncMethod ?? explicitSyncMethod,
    );
    result.push({
      deviceName: clean,
      partnerApp: partner.name,
      partnerUrl: partner.connectUrl,
      syncMethod,
      status: stored?.status === "connected" ? "connected" : "not_connected",
      supported: detection.supported,
      unsupportedAlert: detection.alertMessage,
      updatedAt: stored?.updatedAt ?? null,
    });
  };

  for (const hw of input.presetHardware) {
    addEntry(hw);
  }
  for (const custom of input.customWearables) {
    addEntry(custom.name, custom.partnerApp, custom.syncMethod);
  }

  return result;
}

export function wearableConnectionsStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${WEARABLE_CONNECTIONS_STORAGE_KEY}:${trimmed}` : WEARABLE_CONNECTIONS_STORAGE_KEY;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export function loadLocalWearableConnections(
  storage: StorageLike,
  scope?: string | null,
): WearableConnectionRecord[] {
  try {
    const raw = storage.getItem(wearableConnectionsStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is WearableConnectionRecord =>
        Boolean(item && typeof item === "object" && typeof (item as WearableConnectionRecord).deviceName === "string"),
      )
      .map((item) => {
        const detection = detectWearablePartnerApp(item.deviceName, item.partnerApp);
        const partner = detection.partner;
        const syncMethod = resolveWearableSyncMethod(item.deviceName, partner.name, item.syncMethod);
        return {
          deviceName: item.deviceName.trim(),
          partnerApp: partner.name,
          partnerUrl: partner.connectUrl,
          syncMethod,
          status: item.status === "connected" ? "connected" : "not_connected",
          supported: detection.supported,
          unsupportedAlert: detection.alertMessage,
          updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : null,
        };
      });
  } catch {
    return [];
  }
}

export function saveLocalWearableConnections(
  connections: readonly WearableConnectionRecord[],
  storage: StorageLike,
  scope?: string | null,
): WearableConnectionRecord[] {
  const dedupedMap = new Map<string, WearableConnectionRecord>();
  for (const item of connections) {
    const clean = item.deviceName.trim();
    if (!clean) continue;
    const detection = detectWearablePartnerApp(clean, item.partnerApp);
    const partner = detection.partner;
    const syncMethod = resolveWearableSyncMethod(clean, partner.name, item.syncMethod);
    dedupedMap.set(clean.toLowerCase(), {
      deviceName: clean,
      partnerApp: partner.name,
      partnerUrl: partner.connectUrl,
      syncMethod,
      status: item.status === "connected" ? "connected" : "not_connected",
      supported: detection.supported,
      unsupportedAlert: detection.alertMessage,
      updatedAt: item.updatedAt ?? null,
    });
  }
  const next = [...dedupedMap.values()];
  try {
    storage.setItem(wearableConnectionsStorageKey(scope), JSON.stringify(next));
  } catch {
    /* ignore storage quota failures */
  }
  return next;
}

export function dispatchWearableConnectionsUpdated(connections: readonly WearableConnectionRecord[]): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<WearableConnectionRecord[]>(WEARABLE_CONNECTIONS_UPDATED_EVENT, {
      detail: [...connections],
    }),
  );
}
