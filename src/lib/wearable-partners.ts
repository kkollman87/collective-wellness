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
] as const;

export type PartnerAppName = (typeof PARTNER_APP_NAMES)[number];

export type PartnerAppInfo = {
  readonly name: PartnerAppName;
  readonly connectUrl: string;
  readonly webhookProviderSlug: string;
  readonly description: string;
};

export const PARTNER_APPS: readonly PartnerAppInfo[] = [
  {
    name: "Garmin Connect",
    connectUrl: "https://connect.garmin.com/modern/",
    webhookProviderSlug: "garmin",
    description: "Required for Garmin watches, cycling computers, and Index scales",
  },
  {
    name: "Apple Health",
    connectUrl: "https://www.apple.com/ios/health/",
    webhookProviderSlug: "apple-health",
    description: "Required for Apple Watch and iPhone Health data sync",
  },
  {
    name: "Fitbit",
    connectUrl: "https://www.fitbit.com/settings/applications",
    webhookProviderSlug: "fitbit",
    description: "Required for Fitbit Charge, Versa, Sense, and Inspire trackers",
  },
  {
    name: "Oura",
    connectUrl: "https://cloud.ouraring.com/",
    webhookProviderSlug: "oura",
    description: "Required for Oura Ring sleep, readiness, and HRV sync",
  },
  {
    name: "WHOOP",
    connectUrl: "https://app.whoop.com/",
    webhookProviderSlug: "whoop",
    description: "Required for WHOOP strap strain, recovery, and sleep sync",
  },
  {
    name: "Samsung Health",
    connectUrl: "https://www.samsung.com/us/apps/samsung-health/",
    webhookProviderSlug: "samsung-health",
    description: "Required for Galaxy Watch, Galaxy Ring, and Samsung Health sync",
  },
  {
    name: "Polar Flow",
    connectUrl: "https://flow.polar.com/",
    webhookProviderSlug: "polar-flow",
    description: "Required for Polar Vantage, Grit X, Ignite, and H10 sensors",
  },
  {
    name: "Withings",
    connectUrl: "https://account.withings.com/",
    webhookProviderSlug: "withings",
    description: "Required for Withings ScanWatch and smart body composition scales",
  },
  {
    name: "Renpho",
    connectUrl: "https://renpho.com/pages/renpho-health-app",
    webhookProviderSlug: "google-fit",
    description: "Required for Renpho smart body fat scales and wellness devices",
  },
  {
    name: "Google Fit / Health Connect",
    connectUrl: "https://health.google/health-connect-android/",
    webhookProviderSlug: "google-fit",
    description: "Required for Android Health Connect, Pixel Watch, Google Fit, and Nothing X",
  },
  {
    name: "Strava",
    connectUrl: "https://www.strava.com/settings/apps",
    webhookProviderSlug: "strava",
    description: "Required for Strava GPS activities, Coros, Suunto, and Wahoo exports",
  },
] as const;

const PARTNER_BY_NAME = new Map<string, PartnerAppInfo>(
  PARTNER_APPS.map((app) => [app.name.toLowerCase(), app]),
);

export type WearableConnectionStatus = "connected" | "not_connected";

export type WearableConnectionRecord = {
  deviceName: string;
  partnerApp: PartnerAppName;
  partnerUrl: string;
  status: WearableConnectionStatus;
  updatedAt: string | null;
};

export const WEARABLE_CONNECTIONS_STORAGE_KEY = "collective-wellness:wearable-connections:v1";
export const WEARABLE_CONNECTIONS_UPDATED_EVENT = "collective-wellness:wearable-connections-updated";

export function getPartnerAppInfo(name: unknown): PartnerAppInfo | null {
  if (typeof name !== "string") return null;
  const key = name.trim().toLowerCase();
  if (PARTNER_BY_NAME.has(key)) return PARTNER_BY_NAME.get(key) ?? null;
  if (key === "google fit" || key === "health connect" || key === "google fit/health connect") {
    return PARTNER_BY_NAME.get("google fit / health connect") ?? null;
  }
  if (key === "oura ring") return PARTNER_BY_NAME.get("oura") ?? null;
  if (key === "polar") return PARTNER_BY_NAME.get("polar flow") ?? null;
  return null;
}

/**
 * Maps every preset wearable and user-added custom wearable to its required partner app.
 */
export function resolveWearablePartnerApp(
  deviceName: string,
  explicitPartnerApp?: string | null,
): PartnerAppInfo {
  const explicit = getPartnerAppInfo(explicitPartnerApp);
  if (explicit) return explicit;

  const lower = deviceName.trim().toLowerCase();
  if (/garmin|forerunner|fenix|instinct|venu|epix/.test(lower)) {
    return PARTNER_BY_NAME.get("garmin connect")!;
  }
  if (/apple|watchos|iphone health/.test(lower)) {
    return PARTNER_BY_NAME.get("apple health")!;
  }
  if (/fitbit|versa|charge|sense|inspire/.test(lower)) {
    return PARTNER_BY_NAME.get("fitbit")!;
  }
  if (/oura|aura/.test(lower)) {
    return PARTNER_BY_NAME.get("oura")!;
  }
  if (/whoop/.test(lower)) {
    return PARTNER_BY_NAME.get("whoop")!;
  }
  if (/samsung|galaxy/.test(lower)) {
    return PARTNER_BY_NAME.get("samsung health")!;
  }
  if (/polar|vantage|grit x|ignite/.test(lower)) {
    return PARTNER_BY_NAME.get("polar flow")!;
  }
  if (/withings|scanwatch|body\+/.test(lower)) {
    return PARTNER_BY_NAME.get("withings")!;
  }
  if (/renpho/.test(lower)) {
    return PARTNER_BY_NAME.get("renpho")!;
  }
  if (/strava|coros|suunto|wahoo|zwift/.test(lower)) {
    return PARTNER_BY_NAME.get("strava")!;
  }
  if (/google fit|health connect|pixel|wear os|nothing|android/.test(lower)) {
    return PARTNER_BY_NAME.get("google fit / health connect")!;
  }
  return PARTNER_BY_NAME.get("google fit / health connect")!;
}

export function wearableDeviceSlug(deviceName: string): string {
  return deviceName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "wearable";
}

export function mergeWearablesWithConnections(input: {
  presetHardware: readonly string[];
  customWearables: readonly { name: string; partnerApp: PartnerAppName }[];
  storedConnections: readonly WearableConnectionRecord[];
}): WearableConnectionRecord[] {
  const storedByKey = new Map<string, WearableConnectionRecord>();
  for (const conn of input.storedConnections) {
    storedByKey.set(conn.deviceName.trim().toLowerCase(), conn);
  }

  const seen = new Set<string>();
  const result: WearableConnectionRecord[] = [];

  const addEntry = (deviceName: string, explicitPartner?: PartnerAppName) => {
    const clean = deviceName.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);

    const stored = storedByKey.get(key);
    const partner = resolveWearablePartnerApp(clean, explicitPartner ?? stored?.partnerApp);
    result.push({
      deviceName: clean,
      partnerApp: partner.name,
      partnerUrl: partner.connectUrl,
      status: stored?.status === "connected" ? "connected" : "not_connected",
      updatedAt: stored?.updatedAt ?? null,
    });
  };

  for (const hw of input.presetHardware) {
    addEntry(hw);
  }
  for (const custom of input.customWearables) {
    addEntry(custom.name, custom.partnerApp);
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
      .filter((item): item is WearableConnectionRecord => Boolean(item && typeof item === "object" && typeof (item as WearableConnectionRecord).deviceName === "string"))
      .map((item) => {
        const partner = resolveWearablePartnerApp(item.deviceName, item.partnerApp);
        return {
          deviceName: item.deviceName.trim(),
          partnerApp: partner.name,
          partnerUrl: partner.connectUrl,
          status: item.status === "connected" ? "connected" : "not_connected",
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
    const partner = resolveWearablePartnerApp(clean, item.partnerApp);
    dedupedMap.set(clean.toLowerCase(), {
      deviceName: clean,
      partnerApp: partner.name,
      partnerUrl: partner.connectUrl,
      status: item.status === "connected" ? "connected" : "not_connected",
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
