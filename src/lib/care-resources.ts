export type RecoveryResource = {
  id: "samhsa" | "aa" | "na";
  name: string;
  tagline: string;
  description: string;
  availability: string;
  phoneDisplay?: string;
  phoneHref?: string;
  secondaryPhone?: string;
  primaryUrl: string;
  primaryLabel: string;
  secondaryUrl: string;
  secondaryLabel: string;
  highlights: readonly string[];
};

export type UsRegion = "Northeast" | "Midwest" | "South" | "West";

export type StateSocialServiceEntry = {
  code: string;
  name: string;
  region: UsRegion;
  representativeZip: string;
  state211Name: string;
  state211Url: string;
  findHelpUrl: string;
};

export type SocialServiceNeedCategory = {
  id: string;
  label: string;
  searchTerm: string;
  summary: string;
};

export type ResolvedCareLocation = {
  rawInput: string;
  zip: string | null;
  stateCode: string | null;
  stateName: string | null;
  displayLabel: string;
  findHelpUrl: string;
  twoOneOneUrl: string;
  twoOneOneLabel: string;
  samhsaLocatorUrl: string;
  aaLocalUrl: string;
  naLocalUrl: string;
};

export const CARE_LOCATION_STORAGE_KEY = "collective-wellness:care-location";

export const RECOVERY_SUPPORT_RESOURCES: readonly RecoveryResource[] = [
  {
    id: "samhsa",
    name: "SAMHSA National Helpline",
    tagline: "Free, confidential 24/7 treatment referral & support",
    description:
      "The Substance Abuse and Mental Health Services Administration (SAMHSA) National Helpline provides confidential, round-the-clock guidance in English and Spanish for individuals and families facing mental health or substance use challenges.",
    availability: "24/7 · 365 days · English & Spanish",
    phoneDisplay: "1-800-662-4357",
    phoneHref: "tel:18006624357",
    secondaryPhone: "TTY: 1-800-487-4889",
    primaryUrl: "https://www.samhsa.gov/find-help/national-helpline",
    primaryLabel: "Visit SAMHSA Helpline",
    secondaryUrl: "https://findtreatment.gov/",
    secondaryLabel: "Search FindTreatment.gov",
    highlights: [
      "No insurance required to call or get referrals",
      "Connects to local treatment facilities & support groups",
      "Text your 5-digit ZIP to 435748 (HELP4U)",
    ],
  },
  {
    id: "aa",
    name: "Alcoholics Anonymous (AA)",
    tagline: "Peer-led local & online alcohol recovery fellowship",
    description:
      "Alcoholics Anonymous connects people seeking recovery from alcohol use with local in-person meetings, virtual groups, and area intergroup offices across every U.S. state and worldwide.",
    availability: "Daily local & online meetings",
    primaryUrl: "https://www.aa.org/find-aa",
    primaryLabel: "Find local AA meetings",
    secondaryUrl: "https://www.aa.org/meeting-guide-app",
    secondaryLabel: "AA Meeting Guide App",
    highlights: [
      "Free peer-led meetings with no dues or fees",
      "Search by neighborhood, format, or online access",
      "Open meetings welcome family and support allies",
    ],
  },
  {
    id: "na",
    name: "Narcotics Anonymous (NA)",
    tagline: "Community recovery fellowship for substance dependence",
    description:
      "Narcotics Anonymous offers a supportive network of recovering peers with daily local meetings, virtual rooms, and regional helplines for anyone seeking freedom from drug addiction.",
    availability: "In-person & 24/7 virtual rooms",
    primaryUrl: "https://na.org/meetingsearch/",
    primaryLabel: "Search NA meetings",
    secondaryUrl: "https://na.org/",
    secondaryLabel: "Visit Narcotics Anonymous",
    highlights: [
      "Confidential peer fellowship open to all substances",
      "Search by ZIP code, city, weekday, and language",
      "Virtual meeting directory available anytime",
    ],
  },
] as const;

export const SOCIAL_SERVICE_NEEDS: readonly SocialServiceNeedCategory[] = [
  { id: "food", label: "Food & Groceries", searchTerm: "food", summary: "Food pantries, SNAP, and community meals" },
  { id: "housing", label: "Housing & Rent", searchTerm: "housing", summary: "Rent relief, shelter, and eviction defense" },
  { id: "health", label: "Healthcare & Mental Health", searchTerm: "health", summary: "Sliding-scale clinics and counseling" },
  { id: "utilities", label: "Utilities & Bills", searchTerm: "utilities", summary: "Energy, water, and internet bill assistance" },
  { id: "work", label: "Jobs & Training", searchTerm: "work", summary: "Job placement, resume help, and training" },
  { id: "family", label: "Childcare & Family", searchTerm: "care", summary: "Childcare subsidies and family services" },
] as const;

const RAW_STATE_DIRECTORY: ReadonlyArray<[string, string, UsRegion, string, string]> = [
  ["AL", "Alabama", "South", "35203", "https://www.211connectsalabama.org/"],
  ["AK", "Alaska", "West", "99501", "https://alaska211.org/"],
  ["AZ", "Arizona", "West", "85004", "https://211arizona.org/"],
  ["AR", "Arkansas", "South", "72201", "https://www.211.org/about-us/your-local-211?state=AR"],
  ["CA", "California", "West", "94102", "https://www.211ca.org/"],
  ["CO", "Colorado", "West", "80202", "https://www.211colorado.org/"],
  ["CT", "Connecticut", "Northeast", "06103", "https://www.211ct.org/"],
  ["DE", "Delaware", "South", "19801", "https://delaware211.org/"],
  ["DC", "District of Columbia", "South", "20001", "https://www.211.org/about-us/your-local-211?state=DC"],
  ["FL", "Florida", "South", "33130", "https://www.211.org/about-us/your-local-211?state=FL"],
  ["GA", "Georgia", "South", "30303", "https://211online.unitedwayatlanta.org/"],
  ["HI", "Hawaii", "West", "96813", "https://www.auw211.org/"],
  ["ID", "Idaho", "West", "83702", "https://211-idaho.communityos.org/"],
  ["IL", "Illinois", "Midwest", "60602", "https://211metrochicago.org/"],
  ["IN", "Indiana", "Midwest", "46204", "https://in211.communityos.org/"],
  ["IA", "Iowa", "Midwest", "50309", "https://www.211iowa.org/"],
  ["KS", "Kansas", "Midwest", "67202", "https://www.211kansas.org/"],
  ["KY", "Kentucky", "South", "40202", "https://www.211.org/about-us/your-local-211?state=KY"],
  ["LA", "Louisiana", "South", "70112", "https://www.louisiana211.org/"],
  ["ME", "Maine", "Northeast", "04101", "https://211maine.org/"],
  ["MD", "Maryland", "South", "21202", "https://211md.org/"],
  ["MA", "Massachusetts", "Northeast", "02108", "https://mass211.org/"],
  ["MI", "Michigan", "Midwest", "48226", "https://www.mi211.org/"],
  ["MN", "Minnesota", "Midwest", "55401", "https://www.211unitedway.org/"],
  ["MS", "Mississippi", "South", "39201", "https://www.211ms.com/"],
  ["MO", "Missouri", "Midwest", "63101", "https://www.211helps.org/"],
  ["MT", "Montana", "West", "59601", "https://montana211.org/"],
  ["NE", "Nebraska", "Midwest", "68102", "https://ne211.org/"],
  ["NV", "Nevada", "West", "89101", "https://www.nevada211.org/"],
  ["NH", "New Hampshire", "Northeast", "03301", "https://www.211nh.org/"],
  ["NJ", "New Jersey", "Northeast", "07102", "https://www.nj211.org/"],
  ["NM", "New Mexico", "West", "87102", "https://www.211.org/about-us/your-local-211?state=NM"],
  ["NY", "New York", "Northeast", "10001", "https://211nys.org/"],
  ["NC", "North Carolina", "South", "27601", "https://nc211.org/"],
  ["ND", "North Dakota", "Midwest", "58102", "https://www.myfirstlink.org/"],
  ["OH", "Ohio", "Midwest", "43215", "https://www.211.org/about-us/your-local-211?state=OH"],
  ["OK", "Oklahoma", "South", "73102", "https://www.211oklahoma.org/"],
  ["OR", "Oregon", "West", "97204", "https://www.211info.org/"],
  ["PA", "Pennsylvania", "Northeast", "19107", "https://www.pa211.org/"],
  ["RI", "Rhode Island", "Northeast", "02903", "https://www.unitedwayri.org/get-help/2-1-1/"],
  ["SC", "South Carolina", "South", "29201", "https://www.sc211.org/"],
  ["SD", "South Dakota", "Midwest", "57104", "https://www.helplinecenter.org/2-1-1/"],
  ["TN", "Tennessee", "South", "37219", "https://tn211.myresourcedirectory.com/"],
  ["TX", "Texas", "South", "78701", "https://www.211texas.org/"],
  ["UT", "Utah", "West", "84111", "https://211utah.org/"],
  ["VT", "Vermont", "Northeast", "05401", "https://vermont211.org/"],
  ["VA", "Virginia", "South", "23219", "https://www.211virginia.org/"],
  ["WA", "Washington", "West", "98101", "https://wa211.org/"],
  ["WV", "West Virginia", "South", "25301", "https://wv211.org/"],
  ["WI", "Wisconsin", "Midwest", "53202", "https://211wisconsin.communityos.org/"],
  ["WY", "Wyoming", "West", "82001", "https://wy211.communityos.org/"],
];

export const US_STATE_SOCIAL_SERVICES: readonly StateSocialServiceEntry[] = RAW_STATE_DIRECTORY.map(
  ([code, name, region, representativeZip, state211Url]) => ({
    code,
    name,
    region,
    representativeZip,
    state211Name: `2-1-1 ${name}`,
    state211Url,
    findHelpUrl: `https://www.findhelp.org/search_results/${representativeZip}`,
  }),
);

const STATE_BY_CODE = new Map<string, StateSocialServiceEntry>(
  US_STATE_SOCIAL_SERVICES.map((entry) => [entry.code, entry]),
);
const STATE_BY_NAME = new Map<string, StateSocialServiceEntry>(
  US_STATE_SOCIAL_SERVICES.map((entry) => [entry.name.toLowerCase(), entry]),
);

const CITY_TO_STATE_AND_ZIP: Record<string, { stateCode: string; zip: string }> = {
  austin: { stateCode: "TX", zip: "78701" },
  dallas: { stateCode: "TX", zip: "75201" },
  houston: { stateCode: "TX", zip: "77002" },
  "new york": { stateCode: "NY", zip: "10001" },
  brooklyn: { stateCode: "NY", zip: "11201" },
  "los angeles": { stateCode: "CA", zip: "90012" },
  "san francisco": { stateCode: "CA", zip: "94102" },
  "san diego": { stateCode: "CA", zip: "92101" },
  chicago: { stateCode: "IL", zip: "60602" },
  seattle: { stateCode: "WA", zip: "98101" },
  portland: { stateCode: "OR", zip: "97204" },
  denver: { stateCode: "CO", zip: "80202" },
  miami: { stateCode: "FL", zip: "33130" },
  orlando: { stateCode: "FL", zip: "32801" },
  atlanta: { stateCode: "GA", zip: "30303" },
  boston: { stateCode: "MA", zip: "02108" },
  philadelphia: { stateCode: "PA", zip: "19107" },
  phoenix: { stateCode: "AZ", zip: "85004" },
  minneapolis: { stateCode: "MN", zip: "55401" },
  detroit: { stateCode: "MI", zip: "48226" },
  nashville: { stateCode: "TN", zip: "37219" },
  charlotte: { stateCode: "NC", zip: "28202" },
  raleigh: { stateCode: "NC", zip: "27601" },
  washington: { stateCode: "DC", zip: "20001" },
  "las vegas": { stateCode: "NV", zip: "89101" },
  "salt lake city": { stateCode: "UT", zip: "84111" },
  baltimore: { stateCode: "MD", zip: "21202" },
  columbus: { stateCode: "OH", zip: "43215" },
  indianapolis: { stateCode: "IN", zip: "46204" },
  milwaukee: { stateCode: "WI", zip: "53202" },
};

// Lightweight 3-digit USPS ZIP prefix -> state resolver for tailoring 211.org state links from ZIP input.
const ZIP_PREFIX_RANGES: ReadonlyArray<[number, number, string]> = [
  [10, 27, "MA"],
  [28, 29, "RI"],
  [30, 38, "NH"],
  [39, 49, "ME"],
  [50, 59, "VT"],
  [60, 69, "CT"],
  [70, 89, "NJ"],
  [100, 149, "NY"],
  [150, 196, "PA"],
  [197, 199, "DE"],
  [200, 205, "DC"],
  [206, 219, "MD"],
  [220, 246, "VA"],
  [247, 268, "WV"],
  [270, 289, "NC"],
  [290, 299, "SC"],
  [300, 319, "GA"],
  [320, 349, "FL"],
  [350, 369, "AL"],
  [370, 385, "TN"],
  [386, 397, "MS"],
  [400, 427, "KY"],
  [430, 459, "OH"],
  [460, 479, "IN"],
  [480, 499, "MI"],
  [500, 528, "IA"],
  [530, 549, "WI"],
  [550, 567, "MN"],
  [570, 577, "SD"],
  [580, 588, "ND"],
  [590, 599, "MT"],
  [600, 629, "IL"],
  [630, 658, "MO"],
  [660, 679, "KS"],
  [680, 693, "NE"],
  [700, 714, "LA"],
  [716, 729, "AR"],
  [730, 749, "OK"],
  [750, 799, "TX"],
  [800, 816, "CO"],
  [820, 831, "WY"],
  [832, 838, "ID"],
  [840, 847, "UT"],
  [850, 865, "AZ"],
  [870, 884, "NM"],
  [889, 898, "NV"],
  [900, 961, "CA"],
  [967, 968, "HI"],
  [970, 979, "OR"],
  [980, 994, "WA"],
  [995, 999, "AK"],
];

export function resolveStateFromZip(zip: string): StateSocialServiceEntry | null {
  const match = /^(\d{5})/.exec(zip.trim());
  if (!match) return null;
  const prefix = Number(match[1].slice(0, 3));
  for (const [min, max, code] of ZIP_PREFIX_RANGES) {
    if (prefix >= min && prefix <= max) {
      return STATE_BY_CODE.get(code) ?? null;
    }
  }
  return null;
}

export function getStateSocialService(stateCode?: string | null): StateSocialServiceEntry | null {
  if (!stateCode) return null;
  return STATE_BY_CODE.get(stateCode.trim().toUpperCase()) ?? null;
}

export function buildFindHelpCategoryUrl(searchTerm: string, zip?: string | null): string {
  const cleanTerm = encodeURIComponent(searchTerm.trim() || "food");
  if (zip && /^\d{5}$/.test(zip.trim())) {
    return `https://www.findhelp.org/search/text?term=${cleanTerm}&postal=${zip.trim()}`;
  }
  return `https://www.findhelp.org/search/text?term=${cleanTerm}`;
}

/**
 * Resolves a free-form geographic input (ZIP, "City, ST", state name) and/or explicit state code
 * into tailored FindHelp.org, 211.org, and Recovery locator links.
 */
export function resolveCareLocation(
  rawLocation?: string | null,
  explicitStateCode?: string | null,
): ResolvedCareLocation {
  const cleaned = typeof rawLocation === "string" ? rawLocation.trim() : "";
  const explicitState = getStateSocialService(explicitStateCode);

  const zipMatch = /\b(\d{5})\b/.exec(cleaned);
  let zip: string | null = zipMatch ? zipMatch[1] : null;
  let state: StateSocialServiceEntry | null = explicitState;

  if (!state && zip) {
    state = resolveStateFromZip(zip);
  }

  if (!state && cleaned) {
    const lower = cleaned.toLowerCase();
    // Exact full state name match or trailing ", ST" / " ST" code.
    if (STATE_BY_NAME.has(lower)) {
      state = STATE_BY_NAME.get(lower) ?? null;
    } else {
      for (const [nameLower, entry] of STATE_BY_NAME.entries()) {
        if (lower.includes(nameLower)) {
          state = entry;
          break;
        }
      }
    }
    if (!state) {
      const codeMatch = /(?:,\s*|\s+)([A-Za-z]{2})\b/.exec(cleaned);
      if (codeMatch) {
        state = getStateSocialService(codeMatch[1]);
      } else if (/^[A-Za-z]{2}$/.test(cleaned)) {
        state = getStateSocialService(cleaned);
      }
    }
    if (!state || !zip) {
      for (const [city, info] of Object.entries(CITY_TO_STATE_AND_ZIP)) {
        if (lower.includes(city)) {
          if (!state) state = getStateSocialService(info.stateCode);
          if (!zip) zip = info.zip;
          break;
        }
      }
    }
  }

  if (state && !zip) {
    zip = state.representativeZip;
  }

  const findHelpUrl = zip
    ? `https://www.findhelp.org/search_results/${zip}`
    : "https://www.findhelp.org/";

  const twoOneOneUrl = state
    ? `https://www.211.org/about-us/your-local-211?state=${state.code}`
    : "https://www.211.org/";

  const twoOneOneLabel = state ? `Open 211.org for ${state.name}` : "Open 211.org National Directory";

  const samhsaLocatorUrl = zip
    ? `https://findtreatment.gov/locator?sAddr=${encodeURIComponent(zip)}`
    : "https://findtreatment.gov/";

  const aaLocalUrl = zip
    ? `https://www.aa.org/find-aa?location=${encodeURIComponent(zip)}`
    : "https://www.aa.org/find-aa";

  const naLocalUrl = zip
    ? `https://na.org/meetingsearch/?zip=${encodeURIComponent(zip)}`
    : "https://na.org/meetingsearch/";

  const displayLabel = cleaned
    ? state && !cleaned.toLowerCase().includes(state.name.toLowerCase()) && !new RegExp(`\\b${state.code}\\b`, "i").test(cleaned)
      ? `${cleaned} (${state.name})`
      : cleaned
    : state
      ? `${state.name} (ZIP ${state.representativeZip})`
      : "United States (National)";

  return {
    rawInput: cleaned,
    zip,
    stateCode: state?.code ?? null,
    stateName: state?.name ?? null,
    displayLabel,
    findHelpUrl,
    twoOneOneUrl,
    twoOneOneLabel,
    samhsaLocatorUrl,
    aaLocalUrl,
    naLocalUrl,
  };
}

export function careLocationStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${CARE_LOCATION_STORAGE_KEY}:${trimmed}` : CARE_LOCATION_STORAGE_KEY;
}

type CareStorage = Pick<Storage, "getItem" | "setItem">;

export function loadSavedCareLocation(
  storage: CareStorage,
  scope?: string | null,
): { rawLocation: string; stateCode: string } {
  try {
    const raw = storage.getItem(careLocationStorageKey(scope));
    if (!raw) return { rawLocation: "", stateCode: "" };
    const parsed = JSON.parse(raw) as { rawLocation?: unknown; stateCode?: unknown };
    return {
      rawLocation: typeof parsed.rawLocation === "string" ? parsed.rawLocation : "",
      stateCode: typeof parsed.stateCode === "string" ? parsed.stateCode : "",
    };
  } catch {
    return { rawLocation: "", stateCode: "" };
  }
}

export function saveCareLocation(
  value: { rawLocation: string; stateCode: string },
  storage: CareStorage,
  scope?: string | null,
): void {
  try {
    storage.setItem(careLocationStorageKey(scope), JSON.stringify(value));
  } catch {
    /* ignore storage quota errors */
  }
}
