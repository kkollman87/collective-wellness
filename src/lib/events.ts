import { addDaysToDateKey, isValidDateKey } from "./habits";
import { COMMUNITY_CATEGORIES } from "./mindfulness";

export const EVENT_CATEGORIES = COMMUNITY_CATEGORIES;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const NEIGHBORHOOD_TAGS = [
  "Downtown",
  "Riverfront",
  "Arts District",
  "Midtown",
  "Eastside",
  "West End",
] as const;
export type NeighborhoodTag = (typeof NEIGHBORHOOD_TAGS)[number];

export const RSVP_STATUSES = ["going", "interested", "none"] as const;
export type RsvpStatus = (typeof RSVP_STATUSES)[number];

export type CommunityLocationSource = "gps" | "manual" | "default";

export type CommunityLocation = {
  label: string;
  city: string;
  state: string;
  zip: string;
  latitude: number | null;
  longitude: number | null;
  source: CommunityLocationSource;
  updatedAt?: string | null;
};

export type CommunityEvent = {
  id: string;
  title: string;
  category: EventCategory;
  community: string;
  neighborhood: NeighborhoodTag;
  tags: string[];
  localDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  startAt: string; // ISO-like local timestamp YYYY-MM-DDTHH:MM:00
  venue: string;
  location: string;
  source: string;
  url: string;
  description: string;
  baseRsvpCount: number;
};

export type EventWithRsvp = CommunityEvent & {
  rsvpStatus: RsvpStatus;
  rsvpCount: number;
};

export type EventFilterOptions = {
  startDate?: string | null;
  endDate?: string | null;
  category?: string | null;
  community?: string | null;
  neighborhood?: string | null;
  rsvpFilter?: "all" | "going" | "interested" | "saved" | null;
  query?: string | null;
  rsvps?: Record<string, RsvpStatus>;
};

export const EVENT_RSVP_STORAGE_KEY = "collective-wellness:event-rsvps";
export const COMMUNITY_LOCATION_STORAGE_KEY = "collective-wellness:community-location-v2";

type MetroSeed = {
  city: string;
  state: string;
  zips: readonly string[];
  zipPrefix: string;
  lat: number;
  lng: number;
};

const US_COMMUNITY_METROS: readonly MetroSeed[] = [
  { city: "Denver", state: "CO", zips: ["80202", "80203", "80204", "80205", "80206", "80211"], zipPrefix: "802", lat: 39.7392, lng: -104.9903 },
  { city: "Boulder", state: "CO", zips: ["80301", "80302", "80303", "80304"], zipPrefix: "803", lat: 40.015, lng: -105.2705 },
  { city: "Austin", state: "TX", zips: ["78701", "78702", "78704", "78705"], zipPrefix: "787", lat: 30.2672, lng: -97.7431 },
  { city: "Houston", state: "TX", zips: ["77002", "77004", "77006", "77007"], zipPrefix: "770", lat: 29.7604, lng: -95.3698 },
  { city: "Dallas", state: "TX", zips: ["75201", "75204", "75206"], zipPrefix: "752", lat: 32.7767, lng: -96.797 },
  { city: "San Francisco", state: "CA", zips: ["94102", "94103", "94107", "94110", "94117"], zipPrefix: "941", lat: 37.7749, lng: -122.4194 },
  { city: "Los Angeles", state: "CA", zips: ["90001", "90012", "90026", "90291"], zipPrefix: "900", lat: 34.0522, lng: -118.2437 },
  { city: "San Diego", state: "CA", zips: ["92101", "92103", "92104"], zipPrefix: "921", lat: 32.7157, lng: -117.1611 },
  { city: "Seattle", state: "WA", zips: ["98101", "98102", "98103", "98109"], zipPrefix: "981", lat: 47.6062, lng: -122.3321 },
  { city: "Portland", state: "OR", zips: ["97201", "97204", "97205", "97209"], zipPrefix: "972", lat: 45.5152, lng: -122.6784 },
  { city: "New York", state: "NY", zips: ["10001", "10002", "10003", "10011", "11201"], zipPrefix: "100", lat: 40.7128, lng: -74.006 },
  { city: "Brooklyn", state: "NY", zips: ["11201", "11211", "11215", "11217"], zipPrefix: "112", lat: 40.6782, lng: -73.9442 },
  { city: "Chicago", state: "IL", zips: ["60601", "60607", "60611", "60614", "60647"], zipPrefix: "606", lat: 41.8781, lng: -87.6298 },
  { city: "Atlanta", state: "GA", zips: ["30303", "30305", "30306", "30308", "30309"], zipPrefix: "303", lat: 33.749, lng: -84.388 },
  { city: "Miami", state: "FL", zips: ["33101", "33127", "33131", "33139"], zipPrefix: "331", lat: 25.7617, lng: -80.1918 },
  { city: "Boston", state: "MA", zips: ["02108", "02110", "02115", "02116"], zipPrefix: "021", lat: 42.3601, lng: -71.0589 },
  { city: "Philadelphia", state: "PA", zips: ["19102", "19103", "19104", "19123"], zipPrefix: "191", lat: 39.9526, lng: -75.1652 },
  { city: "Washington", state: "DC", zips: ["20001", "20002", "20009", "20036"], zipPrefix: "200", lat: 38.9072, lng: -77.0369 },
  { city: "Minneapolis", state: "MN", zips: ["55401", "55402", "55403", "55408"], zipPrefix: "554", lat: 44.9778, lng: -93.265 },
  { city: "Nashville", state: "TN", zips: ["37201", "37203", "37206", "37212"], zipPrefix: "372", lat: 36.1627, lng: -86.7816 },
  { city: "Phoenix", state: "AZ", zips: ["85003", "85004", "85006", "85016"], zipPrefix: "850", lat: 33.4484, lng: -112.074 },
  { city: "Asheville", state: "NC", zips: ["28801", "28803", "28804"], zipPrefix: "288", lat: 35.5951, lng: -82.5515 },
];

const US_STATE_CODES = new Set([
  "AL","AK","AZ","AR","CA","CO","CT","DE","DC","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME",
  "MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI",
  "SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY",
]);

function haversineMiles(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 3958.8 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function titleCasePlace(raw: string): string {
  return raw
    .trim()
    .split(/\s+/)
    .map((part) => (part.length <= 2 && US_STATE_CODES.has(part.toUpperCase()) ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()))
    .join(" ");
}

/**
 * Deterministic reverse geocoder turning browser GPS (latitude, longitude) into a clean
 * CommunityLocation ("Denver, CO", "Austin, TX", etc.), falling back cleanly to coordinates if remote.
 */
export function reverseGeocodeCoordinates(
  latitude: number,
  longitude: number,
): CommunityLocation | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;

  let closest: MetroSeed | null = null;
  let bestMiles = Number.POSITIVE_INFINITY;
  for (const metro of US_COMMUNITY_METROS) {
    const miles = haversineMiles(latitude, longitude, metro.lat, metro.lng);
    if (miles < bestMiles) {
      bestMiles = miles;
      closest = metro;
    }
  }

  if (closest && bestMiles <= 65) {
    return {
      label: `${closest.city}, ${closest.state}`,
      city: closest.city,
      state: closest.state,
      zip: closest.zips[0] ?? "",
      latitude: Math.round(latitude * 10000) / 10000,
      longitude: Math.round(longitude * 10000) / 10000,
      source: "gps",
      updatedAt: new Date().toISOString(),
    };
  }

  const latFixed = latitude.toFixed(3);
  const lngFixed = longitude.toFixed(3);
  return {
    label: `Near ${latFixed}, ${lngFixed}`,
    city: "",
    state: "",
    zip: "",
    latitude: Math.round(latitude * 10000) / 10000,
    longitude: Math.round(longitude * 10000) / 10000,
    source: "gps",
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Resolves a manually entered city, state, or ZIP code (e.g. "80202", "Austin, TX", "Seattle",
 * "Boulder, CO 80302", or "CO") into a normalized CommunityLocation.
 */
export function resolveCommunityLocation(
  rawInput: string,
  source: CommunityLocationSource = "manual",
): CommunityLocation | null {
  const cleaned = rawInput.trim().replace(/\s+/g, " ").slice(0, 90);
  if (!cleaned) return null;

  // Handle direct "lat, lng" input gracefully
  const coordMatch = cleaned.match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (coordMatch) {
    const reversed = reverseGeocodeCoordinates(Number(coordMatch[1]), Number(coordMatch[2]));
    return reversed ? { ...reversed, source } : null;
  }

  // Extract 5-digit ZIP if present
  const zipMatch = cleaned.match(/\b(\d{5})(?:-\d{4})?\b/);
  const zip = zipMatch ? zipMatch[1] : "";

  if (zip) {
    const exactMetro = US_COMMUNITY_METROS.find((m) => m.zips.includes(zip) || zip.startsWith(m.zipPrefix));
    if (exactMetro) {
      return {
        label: `${exactMetro.city}, ${exactMetro.state} ${zip}`,
        city: exactMetro.city,
        state: exactMetro.state,
        zip,
        latitude: exactMetro.lat,
        longitude: exactMetro.lng,
        source,
        updatedAt: new Date().toISOString(),
      };
    }
    const withoutZip = cleaned.replace(/\b\d{5}(?:-\d{4})?\b/, "").replace(/,\s*$/, "").trim();
    if (!withoutZip) {
      return {
        label: `ZIP ${zip}`,
        city: "",
        state: "",
        zip,
        latitude: null,
        longitude: null,
        source,
        updatedAt: new Date().toISOString(),
      };
    }
  }

  const lower = cleaned.toLowerCase();
  // Match known metro by city name (with or without state)
  const metroMatch = US_COMMUNITY_METROS.find((m) => {
    const cityLower = m.city.toLowerCase();
    const stateLower = m.state.toLowerCase();
    return (
      lower === cityLower ||
      lower === `${cityLower}, ${stateLower}` ||
      lower === `${cityLower} ${stateLower}` ||
      (lower.startsWith(`${cityLower},`) && lower.includes(stateLower))
    );
  });
  if (metroMatch) {
    return {
      label: zip ? `${metroMatch.city}, ${metroMatch.state} ${zip}` : `${metroMatch.city}, ${metroMatch.state}`,
      city: metroMatch.city,
      state: metroMatch.state,
      zip: zip || metroMatch.zips[0] || "",
      latitude: metroMatch.lat,
      longitude: metroMatch.lng,
      source,
      updatedAt: new Date().toISOString(),
    };
  }

  // Parse generic "City, ST" or "City, ST 12345"
  const cityStateMatch = cleaned.match(/^([A-Za-z .'-]{2,48})[,\s]+([A-Za-z]{2})(?:\s+(\d{5}))?$/);
  if (cityStateMatch && US_STATE_CODES.has(cityStateMatch[2].toUpperCase())) {
    const city = titleCasePlace(cityStateMatch[1].replace(/,+$/, ""));
    const state = cityStateMatch[2].toUpperCase();
    const matchedZip = cityStateMatch[3] || zip;
    return {
      label: matchedZip ? `${city}, ${state} ${matchedZip}` : `${city}, ${state}`,
      city,
      state,
      zip: matchedZip,
      latitude: null,
      longitude: null,
      source,
      updatedAt: new Date().toISOString(),
    };
  }

  // Single 2-letter US state code
  if (US_STATE_CODES.has(cleaned.toUpperCase())) {
    const state = cleaned.toUpperCase();
    return {
      label: state,
      city: "",
      state,
      zip: "",
      latitude: null,
      longitude: null,
      source,
      updatedAt: new Date().toISOString(),
    };
  }

  // Generic freeform city/town/community name
  const formatted = titleCasePlace(cleaned);
  return {
    label: formatted,
    city: formatted,
    state: "",
    zip,
    latitude: null,
    longitude: null,
    source,
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeCommunityLocation(raw: unknown): CommunityLocation | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const label = typeof obj.label === "string" ? obj.label.trim().slice(0, 96) : "";
  if (!label) return null;
  const source: CommunityLocationSource =
    obj.source === "gps" || obj.source === "manual" || obj.source === "default" ? obj.source : "manual";
  return {
    label,
    city: typeof obj.city === "string" ? obj.city.trim().slice(0, 60) : "",
    state: typeof obj.state === "string" ? obj.state.trim().toUpperCase().slice(0, 12) : "",
    zip: typeof obj.zip === "string" ? obj.zip.trim().slice(0, 10) : "",
    latitude: typeof obj.latitude === "number" && Number.isFinite(obj.latitude) ? obj.latitude : null,
    longitude: typeof obj.longitude === "number" && Number.isFinite(obj.longitude) ? obj.longitude : null,
    source,
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : null,
  };
}

type SeedTemplate = Omit<CommunityEvent, "localDate" | "startAt" | "community"> & { dayOffset: number };

const CURATED_EVENT_TEMPLATES: readonly SeedTemplate[] = [
  {
    id: "cw-evt-sunrise-river-yoga",
    dayOffset: 0,
    title: "Sunrise Mobility & Flow by the River",
    category: "Free community classes",
    neighborhood: "Riverfront",
    tags: ["Outdoor", "All levels", "Free"],
    startTime: "08:00",
    venue: "Riverfront Amphitheater Lawn",
    location: "Riverfront · 120 Water St",
    source: "Collective Wellness Community",
    url: "/community#cw-evt-sunrise-river-yoga",
    description: "45-minute guided mobility and breathwork session open to all experience levels.",
    baseRsvpCount: 18,
  },
  {
    id: "cw-evt-eastside-farmers-fair",
    dayOffset: 1,
    title: "Eastside Harvest Street Fair & Makers Market",
    category: "Street fairs",
    neighborhood: "Eastside",
    tags: ["Local produce", "Family-friendly", "Walkable"],
    startTime: "10:00",
    venue: "Cedar Avenue Plaza",
    location: "Eastside · Cedar Ave & 4th St",
    source: "Neighborhood Association",
    url: "/community#cw-evt-eastside-farmers-fair",
    description: "Seasonal produce stands, herbal tea makers, and community recipe swaps.",
    baseRsvpCount: 34,
  },
  {
    id: "cw-evt-arts-acoustic-circle",
    dayOffset: 2,
    title: "Acoustic Courtyard Live Music Gathering",
    category: "Live music gatherings",
    neighborhood: "Arts District",
    tags: ["Acoustic", "Evening", "Social"],
    startTime: "18:30",
    venue: "Gallery Row Courtyard",
    location: "Arts District · 415 Loom Way",
    source: "Arts District Collective",
    url: "/community#cw-evt-arts-acoustic-circle",
    description: "Relaxed community acoustic sets featuring local songwriters and tea service.",
    baseRsvpCount: 27,
  },
  {
    id: "cw-evt-downtown-run-club",
    dayOffset: 3,
    title: "Downtown Zone 2 Social Run & Walk Club",
    category: "Local activities",
    neighborhood: "Downtown",
    tags: ["Zone 2", "Cardio", "Beginner-friendly"],
    startTime: "07:30",
    venue: "Civic Green Fountain",
    location: "Downtown · 200 Main St",
    source: "Collective Wellness Community",
    url: "/community#cw-evt-downtown-run-club",
    description: "Conversational 3-mile loop with pace groups for both walkers and runners.",
    baseRsvpCount: 41,
  },
  {
    id: "cw-evt-midtown-jazz-park",
    dayOffset: 5,
    title: "Midtown Botanical Live Jazz Evening",
    category: "Live music",
    neighborhood: "Midtown",
    tags: ["Jazz", "Outdoor", "Bring a blanket"],
    startTime: "19:00",
    venue: "Midtown Conservatory Lawn",
    location: "Midtown · 880 Park Blvd",
    source: "City Parks & Culture",
    url: "/community#cw-evt-midtown-jazz-park",
    description: "Open-air quartet performance surrounded by evening botanical paths.",
    baseRsvpCount: 52,
  },
  {
    id: "cw-evt-westend-cultural-night",
    dayOffset: 6,
    title: "West End Heritage Arts & Lantern Walk",
    category: "Cultural events",
    neighborhood: "West End",
    tags: ["Culture", "Walking tour", "Free"],
    startTime: "17:30",
    venue: "West End Heritage Hall",
    location: "West End · 54 Elm Terrace",
    source: "Cultural Heritage Alliance",
    url: "/community#cw-evt-westend-cultural-night",
    description: "Guided neighborhood storytelling walk followed by community gallery viewing.",
    baseRsvpCount: 23,
  },
  {
    id: "cw-evt-riverfront-breathwork",
    dayOffset: 9,
    title: "Evening Down-Regulation Breathwork Class",
    category: "Free community classes",
    neighborhood: "Riverfront",
    tags: ["Mindfulness", "Recovery", "Free"],
    startTime: "18:00",
    venue: "Boathouse Studio",
    location: "Riverfront · 95 Pier Rd",
    source: "Collective Wellness Community",
    url: "/community#cw-evt-riverfront-breathwork",
    description: "Guided 45-minute nervous system reset and sound bath for better sleep.",
    baseRsvpCount: 19,
  },
  {
    id: "cw-evt-downtown-street-wellness",
    dayOffset: 12,
    title: "Downtown Open Streets & Community Fair",
    category: "Street fairs",
    neighborhood: "Downtown",
    tags: ["Car-free", "Cycling", "Community"],
    startTime: "09:30",
    venue: "Market Street Corridor",
    location: "Downtown · Market St",
    source: "City Active Transit",
    url: "/community#cw-evt-downtown-street-wellness",
    description: "Car-free avenue with bike tune-ups, local food stalls, and outdoor games.",
    baseRsvpCount: 64,
  },
  {
    id: "cw-evt-eastside-trail-hike",
    dayOffset: 16,
    title: "Eastside Ridge Morning Trail Hike",
    category: "Local activities",
    neighborhood: "Eastside",
    tags: ["Hiking", "Nature", "Moderate"],
    startTime: "08:30",
    venue: "Eastside Ridge Trailhead",
    location: "Eastside · 710 Ridge Rd",
    source: "Trail Stewards",
    url: "/community#cw-evt-eastside-trail-hike",
    description: "4-mile scenic loop with warm-up stretches and post-hike coffee.",
    baseRsvpCount: 29,
  },
  {
    id: "cw-evt-arts-cultural-festival",
    dayOffset: 22,
    title: "Arts District Open Studios & Sculpture Walk",
    category: "Cultural events",
    neighborhood: "Arts District",
    tags: ["Art", "Exhibits", "Weekend"],
    startTime: "13:00",
    venue: "Foundry Commons",
    location: "Arts District · 300 Foundry Ln",
    source: "Arts District Collective",
    url: "/community#cw-evt-arts-cultural-festival",
    description: "Meet local ceramicists, painters, and musicians across twelve open studios.",
    baseRsvpCount: 38,
  },
];

export function buildCuratedCommunityEvents(
  anchorDateKey: string,
  communityLocation?: CommunityLocation | string | null,
): CommunityEvent[] {
  const safeAnchor = isValidDateKey(anchorDateKey) ? anchorDateKey : "2026-12-05";
  const resolved =
    typeof communityLocation === "string"
      ? resolveCommunityLocation(communityLocation)
      : communityLocation ?? null;
  const communityLabel = resolved?.label || "Local Community";

  return CURATED_EVENT_TEMPLATES.map((template) => {
    const localDate = addDaysToDateKey(safeAnchor, template.dayOffset);
    const localizedLocation = resolved
      ? `${communityLabel} · ${template.venue}`
      : template.location;
    const localizedSource = resolved
      ? `${communityLabel} · ${template.source}`
      : template.source;

    return {
      id: template.id,
      title: template.title,
      category: template.category,
      community: communityLabel,
      neighborhood: template.neighborhood,
      tags: resolved ? [...template.tags, communityLabel] : [...template.tags],
      localDate,
      startTime: template.startTime,
      startAt: `${localDate}T${template.startTime}:00`,
      venue: template.venue,
      location: localizedLocation,
      source: localizedSource,
      url: template.url,
      description: template.description,
      baseRsvpCount: template.baseRsvpCount,
    };
  });
}

export function isValidRsvpStatus(value: unknown): value is RsvpStatus {
  return typeof value === "string" && (RSVP_STATUSES as readonly string[]).includes(value.trim().toLowerCase());
}

export function validateRsvpInput(
  value: unknown,
): {
  ok: true;
  data: { eventId: string; status: RsvpStatus; eventTitle?: string; eventDate?: string };
} | { ok: false; error: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, error: "Invalid RSVP payload." };
  }
  const raw = value as Record<string, unknown>;
  const eventId = typeof raw.eventId === "string" ? raw.eventId.trim() : "";
  if (!eventId || eventId.length > 120 || !/^[A-Za-z0-9_.:-]+$/.test(eventId)) {
    return { ok: false, error: "Invalid eventId." };
  }
  if (!isValidRsvpStatus(raw.status)) {
    return { ok: false, error: "status must be going, interested, or none." };
  }
  const status = raw.status.trim().toLowerCase() as RsvpStatus;

  let eventDate: string | undefined;
  if (raw.eventDate !== undefined && raw.eventDate !== null && raw.eventDate !== "") {
    if (!isValidDateKey(raw.eventDate)) {
      return { ok: false, error: "eventDate must be a valid YYYY-MM-DD date." };
    }
    eventDate = raw.eventDate.trim();
  }

  const eventTitle =
    typeof raw.eventTitle === "string" && raw.eventTitle.trim()
      ? raw.eventTitle.trim().slice(0, 180)
      : undefined;

  return { ok: true, data: { eventId, status, eventTitle, eventDate } };
}

export function applyRsvpsToEvents(
  events: readonly CommunityEvent[],
  rsvps: Record<string, RsvpStatus>,
): EventWithRsvp[] {
  return events.map((event) => {
    const rsvpStatus: RsvpStatus = isValidRsvpStatus(rsvps[event.id]) ? rsvps[event.id] : "none";
    const delta = rsvpStatus === "going" ? 1 : 0;
    return {
      ...event,
      rsvpStatus,
      rsvpCount: event.baseRsvpCount + delta,
    };
  });
}

export function filterCommunityEvents(
  events: readonly CommunityEvent[],
  options: EventFilterOptions,
): EventWithRsvp[] {
  const rsvps = options.rsvps ?? {};
  const withRsvp = applyRsvpsToEvents(events, rsvps);

  const startDate = options.startDate && isValidDateKey(options.startDate) ? options.startDate.trim() : null;
  const endDate = options.endDate && isValidDateKey(options.endDate) ? options.endDate.trim() : null;
  const category = options.category && options.category !== "All" ? options.category.trim().toLowerCase() : null;
  const community = options.community && options.community !== "All" ? options.community.trim().toLowerCase() : null;
  const neighborhood = options.neighborhood && options.neighborhood !== "All" ? options.neighborhood.trim().toLowerCase() : null;
  const rsvpFilter = options.rsvpFilter ?? "all";
  const query = options.query ? options.query.trim().toLowerCase() : "";

  return withRsvp
    .filter((event) => {
      if (startDate && event.localDate < startDate) return false;
      if (endDate && event.localDate > endDate) return false;
      if (category && event.category.toLowerCase() !== category) return false;
      if (community) {
        const areaText = `${event.community} ${event.location}`.toLowerCase();
        if (!areaText.includes(community)) return false;
      }
      if (neighborhood && event.neighborhood.toLowerCase() !== neighborhood) return false;
      if (rsvpFilter === "going" && event.rsvpStatus !== "going") return false;
      if (rsvpFilter === "interested" && event.rsvpStatus !== "interested") return false;
      if (rsvpFilter === "saved" && event.rsvpStatus === "none") return false;
      if (query) {
        const haystack = `${event.title} ${event.venue} ${event.community} ${event.location} ${event.neighborhood} ${event.category} ${event.tags.join(" ")} ${event.description}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    })
    .sort((a, b) => (a.startAt === b.startAt ? a.title.localeCompare(b.title) : a.startAt.localeCompare(b.startAt)));
}

export function eventRsvpStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${EVENT_RSVP_STORAGE_KEY}:${trimmed}` : EVENT_RSVP_STORAGE_KEY;
}

type RsvpStorage = Pick<Storage, "getItem" | "setItem">;

export function loadLocalEventRsvps(storage: RsvpStorage, scope?: string | null): Record<string, RsvpStatus> {
  try {
    const raw = storage.getItem(eventRsvpStorageKey(scope));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const clean: Record<string, RsvpStatus> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (isValidRsvpStatus(val) && val !== "none") {
        clean[key] = val;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveLocalEventRsvps(
  rsvps: Record<string, RsvpStatus>,
  storage: RsvpStorage,
  scope?: string | null,
): Record<string, RsvpStatus> {
  const clean: Record<string, RsvpStatus> = {};
  for (const [key, val] of Object.entries(rsvps)) {
    if (isValidRsvpStatus(val) && val !== "none") {
      clean[key] = val;
    }
  }
  try {
    storage.setItem(eventRsvpStorageKey(scope), JSON.stringify(clean));
  } catch {
    /* ignore storage quota errors */
  }
  return clean;
}

export function communityLocationStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${COMMUNITY_LOCATION_STORAGE_KEY}:${trimmed}` : COMMUNITY_LOCATION_STORAGE_KEY;
}

type CommunityStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function loadLocalCommunityLocation(
  storage: Pick<Storage, "getItem">,
  scope?: string | null,
): CommunityLocation | null {
  try {
    const raw = storage.getItem(communityLocationStorageKey(scope));
    if (!raw) return null;
    return normalizeCommunityLocation(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveLocalCommunityLocation(
  location: CommunityLocation | null,
  storage: CommunityStorage,
  scope?: string | null,
): CommunityLocation | null {
  const key = communityLocationStorageKey(scope);
  try {
    if (!location) {
      storage.removeItem(key);
      return null;
    }
    const normalized = normalizeCommunityLocation(location);
    if (!normalized) {
      storage.removeItem(key);
      return null;
    }
    storage.setItem(key, JSON.stringify(normalized));
    return normalized;
  } catch {
    return location;
  }
}
