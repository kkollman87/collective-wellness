import { NextRequest } from "next/server";
import { NO_STORE_HEADERS } from "../../../../lib/api-error";

export const dynamic = "force-dynamic";

type NormalizedEvent = {
  id: string; title: string; category: string; startAt: string; venue: string;
  location: string; source: string; url: string; description?: string; promoter?: string;
};
type Coordinates = { latitude: number; longitude: number };
type LocalistCalendar = { name: string; url: string; latitude?: number; longitude?: number };
type JsonRecord = Record<string, unknown>;
const MAX_COORDINATE_CACHE_ENTRIES = 500;
const coordinateCache = new Map<string, { value: Coordinates; expiresAt: number }>();
const inFlightGeocodes = new Map<string, Promise<Coordinates | null>>();
let previousGeocodeRequestAt = 0;

function safeHostname(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" ? parsed.hostname : null;
  } catch {
    return null;
  }
}

function cacheCoordinates(key: string, value: Coordinates) {
  const now = Date.now();
  if (coordinateCache.size >= MAX_COORDINATE_CACHE_ENTRIES) {
    for (const [entryKey, entry] of coordinateCache) {
      if (entry.expiresAt <= now) coordinateCache.delete(entryKey);
    }
    while (coordinateCache.size >= MAX_COORDINATE_CACHE_ENTRIES) {
      const oldestKey = coordinateCache.keys().next().value;
      if (oldestKey === undefined) break;
      coordinateCache.delete(oldestKey);
    }
  }
  coordinateCache.set(key, { value, expiresAt: now + 43200000 });
}

function record(value: unknown): JsonRecord { return value && typeof value === "object" ? value as JsonRecord : {}; }
function records(value: unknown): JsonRecord[] { return Array.isArray(value) ? value.map(record) : []; }
function string(value: unknown): string { return typeof value === "string" ? value : ""; }
function nestedName(value: unknown): string { return string(record(value).name); }
function getLocalistCalendars(): LocalistCalendar[] {
  const configured = process.env.COMMUNITY_LOCALIST_CALENDARS;
  let calendars: LocalistCalendar[] = [];
  if (configured) {
    try {
      const parsed: unknown = JSON.parse(configured);
      if (Array.isArray(parsed)) {
        calendars = parsed
          .map((item) => {
            const entry = record(item);
            const url = string(entry.url).trim();
            const hostname = safeHostname(url);
            if (!hostname) return null;
            return {
              name: string(entry.name) || hostname,
              url,
              ...(Number.isFinite(Number(entry.latitude)) ? { latitude: Number(entry.latitude) } : {}),
              ...(Number.isFinite(Number(entry.longitude)) ? { longitude: Number(entry.longitude) } : {}),
            };
          })
          .filter((calendar): calendar is LocalistCalendar => calendar !== null);
      }
    } catch { calendars = []; }
  }
  const legacyUrl = process.env.COMMUNITY_LOCALIST_CALENDAR_URL?.trim();
  const legacyHost = legacyUrl ? safeHostname(legacyUrl) : null;
  if (legacyUrl && legacyHost && !calendars.some((calendar) => calendar.url === legacyUrl)) {
    calendars.push({ name: process.env.COMMUNITY_LOCALIST_PARTNER_NAME || legacyHost, url: legacyUrl });
  }
  return calendars;
}
function distanceMiles(a: Coordinates, b: Coordinates): number {
  const radians = (value: number) => value * Math.PI / 180;
  const dLat = radians(b.latitude - a.latitude); const dLon = radians(b.longitude - a.longitude);
  const part = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.atan2(Math.sqrt(part), Math.sqrt(1 - part));
}
function coordinatesFromLocation(location: string): Coordinates | null {
  const match = location.match(/^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (!match) return null;
  const latitude = Number(match[1]); const longitude = Number(match[2]);
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}
async function resolveCoordinates(location: string): Promise<Coordinates | null> {
  const direct = coordinatesFromLocation(location);
  if (direct) return direct;
  const key = location.toLowerCase();
  const cached = coordinateCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const existingRequest = inFlightGeocodes.get(key);
  if (existingRequest) return existingRequest;

  const lookup = (async (): Promise<Coordinates | null> => {
    try {
      const wait = Math.max(0, 1000 - (Date.now() - previousGeocodeRequestAt));
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      previousGeocodeRequestAt = Date.now();
      const url = new URL(process.env.COMMUNITY_GEOCODER_URL || "https://nominatim.openstreetmap.org/search");
      url.searchParams.set("q", location); url.searchParams.set("format", "jsonv2"); url.searchParams.set("limit", "1");
      const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000), headers: { Accept: "application/json", "User-Agent": "CollectiveWellness/1.0 (community event discovery)" } });
      if (!response.ok) return null;
      const results = await response.json() as Array<{ lat?: string; lon?: string }>;
      const latitude = Number(results[0]?.lat); const longitude = Number(results[0]?.lon);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
      const value = { latitude, longitude };
      cacheCoordinates(key, value);
      return value;
    } catch { return null; } finally {
      inFlightGeocodes.delete(key);
    }
  })();

  inFlightGeocodes.set(key, lookup);
  return lookup;
}
function categoryFor(value: string): string {
  const text = value.toLowerCase();
  if (/gathering|music social/.test(text)) return "Live music gatherings";
  if (/concert|music|live music/.test(text)) return "Live music";
  if (/fair|market|street/.test(text)) return "Street fairs";
  if (/culture|museum|heritage|arts|festival|performing/.test(text)) return "Cultural events";
  if (/class|workshop|education/.test(text)) return "Free community classes";
  return "Local activities";
}
function mapPredictHQ(value: unknown): NormalizedEvent {
  const event = record(value); const address = record(record(event.geo).address);
  const venue = records(event.entities).find((entity) => string(entity.type) === "venue");
  const locality = [string(address.locality), string(address.region), string(address.country_code)].filter(Boolean).join(", ");
  const coords = Array.isArray(event.location) ? event.location : [];
  return {
    id: "phq-" + string(event.id), title: string(event.title) || "Local gathering",
    category: categoryFor([string(event.category), ...records(event.phq_labels).map((item) => string(item.label))].join(" ")),
    startAt: string(event.start) || string(event.start_local), venue: string(venue?.name) || locality || "Local venue",
    location: string(address.formatted_address) || locality || (coords.length >= 2 ? String(coords[1]) + ", " + String(coords[0]) : ""),
    source: "PredictHQ", url: string(event.url) || "https://www.predicthq.com/", description: string(event.description) || undefined,
  };
}
function mapTicketmaster(value: unknown): NormalizedEvent {
  const event = record(value); const embedded = record(event._embedded); const venue = records(embedded.venues)[0] || {};
  const start = record(record(event.dates).start);
  const startAt = string(start.dateTime) || (string(start.localDate) ? string(start.localDate) + "T" + (string(start.localTime) || "12:00:00") : "");
  const city = nestedName(venue.city); const state = nestedName(venue.state); const country = nestedName(venue.country);
  const address = [string(record(venue.address).line1), city, state, string(venue.postalCode), country].filter(Boolean).join(", ");
  const classifications = records(event.classifications); const classification = classifications.find((item) => item.primary) || classifications[0] || {};
  const promoter = records(event.promoters).map((item) => string(item.name)).filter(Boolean)[0];
  return {
    id: "tm-" + string(event.id), title: string(event.name) || "Local event",
    category: categoryFor([nestedName(classification.segment), nestedName(classification.genre), nestedName(classification.subGenre), string(event.name)].join(" ")),
    startAt, venue: string(venue.name) || city || "Local venue", location: address,
    source: "Ticketmaster", url: string(event.url) || "https://www.ticketmaster.com/",
    description: string(event.info) || string(event.pleaseNote) || undefined, promoter,
  };
}
function mapLocalist(value: unknown, partnerName: string): NormalizedEvent {
  const wrapper = record(value); const event = record(wrapper.event || wrapper); const instance = records(event.event_instances)[0] || {};
  const venue = record(event.location || event.venue); const address = [string(venue.address), string(venue.city), string(venue.state)].filter(Boolean).join(", ");
  const filters = records(event.filters).map((item) => string(item.name)).join(" ");
  return {
    id: "localist-" + string(event.id), title: string(event.name) || "Local community event",
    category: categoryFor(string(event.name) + " " + filters),
    startAt: string(instance.starts_at) || string(instance.start), venue: string(venue.name) || "Community venue",
    location: address, source: partnerName, url: string(event.url) || string(event.localist_url), description: string(event.description_text) || undefined,
  };
}
async function getPredictHQ(coords: Coordinates, promoter: string): Promise<NormalizedEvent[]> {
  const url = new URL("https://api.predicthq.com/v1/events/");
  url.searchParams.set("within", "25mi@" + coords.latitude + "," + coords.longitude);
  url.searchParams.set("category", "concerts,festivals,performing-arts,community,expos");
  url.searchParams.set("start.gte", new Date().toISOString()); url.searchParams.set("start.lte", new Date(Date.now() + 31 * 86400000).toISOString());
  url.searchParams.set("limit", "100"); url.searchParams.set("sort", "start"); if (promoter) url.searchParams.set("q", promoter);
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000), headers: { Authorization: "Bearer " + process.env.PREDICTHQ_API_KEY, Accept: "application/json" } });
  if (!response.ok) throw new Error("PredictHQ returned " + response.status);
  return records(record(await response.json()).results).map(mapPredictHQ).filter((event) => event.startAt);
}
async function getTicketmaster(location: string, coords: Coordinates | null, promoter: string): Promise<NormalizedEvent[]> {
  const url = new URL("https://app.ticketmaster.com/discovery/v2/events.json");
  url.searchParams.set("apikey", process.env.TICKETMASTER_API_KEY || ""); url.searchParams.set("size", "100"); url.searchParams.set("sort", "date,asc");
  url.searchParams.set("startDateTime", new Date().toISOString()); url.searchParams.set("endDateTime", new Date(Date.now() + 31 * 86400000).toISOString());
  if (coords) { url.searchParams.set("latlong", coords.latitude + "," + coords.longitude); url.searchParams.set("radius", "25"); url.searchParams.set("unit", "miles"); }
  else if (/^\d{5}(?:-\d{4})?$/.test(location)) url.searchParams.set("postalCode", location);
  else url.searchParams.set("city", location);
  if (promoter) url.searchParams.set("keyword", promoter);
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Ticketmaster returned " + response.status);
  return records(record(record(await response.json())._embedded).events).map(mapTicketmaster).filter((event) => event.startAt);
}
async function getLocalist(calendar: LocalistCalendar, coords: Coordinates | null, location: string): Promise<NormalizedEvent[]> {
  const endpoint = new URL(calendar.url);
  endpoint.searchParams.set("search", "community activities classes music events"); endpoint.searchParams.set("start", new Date().toISOString().slice(0, 10));
  endpoint.searchParams.set("days", "31"); endpoint.searchParams.set("pp", "100");
  if (coords) { endpoint.searchParams.set("near", coords.latitude + "," + coords.longitude); endpoint.searchParams.set("within", "25"); endpoint.searchParams.set("units", "mi"); }
  else endpoint.searchParams.set("search", "community activities classes music events " + location);
  const response = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Local partner feed returned " + response.status);
  return records(record(await response.json()).events).map((item) => mapLocalist(item, calendar.name)).filter((event) => event.startAt);
}

export async function GET(request: NextRequest) {
  try {
    const location = request.nextUrl.searchParams.get("location")?.trim() || "";
    const promoter = request.nextUrl.searchParams.get("promoter")?.trim() || "";
    const rawRadius = Number(request.nextUrl.searchParams.get("radius") || 50);
    const radius = Number.isFinite(rawRadius) ? Math.min(250, Math.max(1, rawRadius)) : 50;
    if (!location) return Response.json({ events: [], promoters: [], sourceStatus: "location_required" }, { headers: NO_STORE_HEADERS });
    const calendars = getLocalistCalendars();
    const activeProviders = [
      ...(process.env.PREDICTHQ_API_KEY ? ["PredictHQ"] : []),
      ...(process.env.TICKETMASTER_API_KEY ? ["Ticketmaster"] : []),
      ...(calendars.length ? ["Local partner"] : []),
    ];
    if (!activeProviders.length) return Response.json({ events: [], promoters: [], sourceStatus: "source_not_configured" }, { headers: NO_STORE_HEADERS });
    const coordinates = (process.env.PREDICTHQ_API_KEY || calendars.length) ? await resolveCoordinates(location) : null;
    const nearbyCalendars: Array<LocalistCalendar & { distanceMiles: number | null }> = [];
    for (const calendar of calendars) {
      if (!coordinates || calendar.latitude === undefined || calendar.longitude === undefined) {
        nearbyCalendars.push({ ...calendar, distanceMiles: null });
        continue;
      }
      const distance = distanceMiles(coordinates, { latitude: calendar.latitude, longitude: calendar.longitude });
      if (distance <= radius) nearbyCalendars.push({ ...calendar, distanceMiles: Math.round(distance * 10) / 10 });
    }
    const jobs: Array<{ name: string; request: Promise<NormalizedEvent[]> }> = [];
    if (process.env.PREDICTHQ_API_KEY) jobs.push({ name: "PredictHQ", request: coordinates ? getPredictHQ(coordinates, promoter) : Promise.reject(new Error("Location could not be resolved to coordinates")) });
    if (process.env.TICKETMASTER_API_KEY) jobs.push({ name: "Ticketmaster", request: getTicketmaster(location, coordinates, promoter) });
    for (const calendar of nearbyCalendars) jobs.push({ name: calendar.name, request: getLocalist(calendar, coordinates, location) });
    const results = await Promise.allSettled(jobs.map((job) => job.request)); const events: NormalizedEvent[] = []; const failedProviders: string[] = [];
    results.forEach((result, index) => { if (result.status === "fulfilled") events.push(...result.value); else failedProviders.push(jobs[index].name); });
    const unique = [...new Map(events.map((event) => [event.id, event])).values()].sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
    const promoterCounts = new Map<string, number>();
    for (const event of unique) if (event.promoter) promoterCounts.set(event.promoter, (promoterCounts.get(event.promoter) || 0) + 1);
    const promoters = [...promoterCounts].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name]) => name);
    const partnerCalendars = nearbyCalendars.map(({ name, url, distanceMiles: distance }) => ({ name, url, distanceMiles: distance }));
    if (failedProviders.length && !unique.length) return Response.json({ events: [], promoters: [], providers: activeProviders, partnerCalendars, failedProviders, sourceStatus: "source_unavailable" }, { status: 502, headers: NO_STORE_HEADERS });
    return Response.json({ events: unique, promoters, providers: activeProviders, partnerCalendars, failedProviders, sourceStatus: "connected", refreshedAt: new Date().toISOString() }, { headers: NO_STORE_HEADERS });
  } catch {
    return Response.json({ events: [], promoters: [], sourceStatus: "source_unavailable" }, { status: 503, headers: { ...NO_STORE_HEADERS, "Retry-After": "2" } });
  }
}
