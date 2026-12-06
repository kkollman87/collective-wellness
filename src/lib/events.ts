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

export type CommunityEvent = {
  id: string;
  title: string;
  category: EventCategory;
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
  neighborhood?: string | null;
  rsvpFilter?: "all" | "going" | "interested" | "saved" | null;
  query?: string | null;
  rsvps?: Record<string, RsvpStatus>;
};

export const EVENT_RSVP_STORAGE_KEY = "collective-wellness:event-rsvps";

type SeedTemplate = Omit<CommunityEvent, "localDate" | "startAt"> & { dayOffset: number };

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

export function buildCuratedCommunityEvents(anchorDateKey: string): CommunityEvent[] {
  const safeAnchor = isValidDateKey(anchorDateKey) ? anchorDateKey : "2026-12-05";
  return CURATED_EVENT_TEMPLATES.map((template) => {
    const localDate = addDaysToDateKey(safeAnchor, template.dayOffset);
    return {
      id: template.id,
      title: template.title,
      category: template.category,
      neighborhood: template.neighborhood,
      tags: [...template.tags],
      localDate,
      startTime: template.startTime,
      startAt: `${localDate}T${template.startTime}:00`,
      venue: template.venue,
      location: template.location,
      source: template.source,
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
  const neighborhood = options.neighborhood && options.neighborhood !== "All" ? options.neighborhood.trim().toLowerCase() : null;
  const rsvpFilter = options.rsvpFilter ?? "all";
  const query = options.query ? options.query.trim().toLowerCase() : "";

  return withRsvp
    .filter((event) => {
      if (startDate && event.localDate < startDate) return false;
      if (endDate && event.localDate > endDate) return false;
      if (category && event.category.toLowerCase() !== category) return false;
      if (neighborhood && event.neighborhood.toLowerCase() !== neighborhood) return false;
      if (rsvpFilter === "going" && event.rsvpStatus !== "going") return false;
      if (rsvpFilter === "interested" && event.rsvpStatus !== "interested") return false;
      if (rsvpFilter === "saved" && event.rsvpStatus === "none") return false;
      if (query) {
        const haystack = `${event.title} ${event.venue} ${event.neighborhood} ${event.category} ${event.tags.join(" ")} ${event.description}`.toLowerCase();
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
