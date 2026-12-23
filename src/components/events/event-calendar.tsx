"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import {
  buildCuratedCommunityEvents,
  EVENT_CATEGORIES,
  filterCommunityEvents,
  loadLocalCommunityLocation,
  loadLocalEventRsvps,
  normalizeCommunityLocation,
  resolveCommunityLocation,
  reverseGeocodeCoordinates,
  saveLocalCommunityLocation,
  saveLocalEventRsvps,
  type CommunityEvent,
  type CommunityLocation,
  type RsvpStatus,
} from "../../lib/events";
import { addDaysToDateKey, getZonedDateKey } from "../../lib/habits";

type EventsApiResponse = {
  events?: CommunityEvent[];
  rsvps?: Record<string, RsvpStatus>;
  communityLocation?: CommunityLocation | null;
  anchorDateKey?: string;
  error?: string;
};

type RsvpFilterMode = "all" | "going" | "interested" | "saved";

export const COMMUNITY_LOCATION_UPDATED_EVENT = "collective-wellness:community-location-updated";

function localTodayKey(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    return getZonedDateKey(new Date(), tz);
  } catch {
    return getZonedDateKey(new Date(), "UTC");
  }
}

function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export default function EventCalendar() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;
  const [anchorDate] = useState<string>(() => localTodayKey());
  const [startDate, setStartDate] = useState<string>(() => localTodayKey());
  const [endDate, setEndDate] = useState<string>(() => addDaysToDateKey(localTodayKey(), 30));
  const [category, setCategory] = useState<string>("All");
  const [communityLocation, setCommunityLocation] = useState<CommunityLocation | null>(null);
  const [draftCommunity, setDraftCommunity] = useState<string>("");
  const [locatingGps, setLocatingGps] = useState<boolean>(false);
  const [communityError, setCommunityError] = useState<string>("");
  const [rsvpFilter, setRsvpFilter] = useState<RsvpFilterMode>("all");
  const [catalog, setCatalog] = useState<CommunityEvent[]>(() => buildCuratedCommunityEvents(localTodayKey()));
  const [rsvps, setRsvps] = useState<Record<string, RsvpStatus>>({});
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [statusWarning, setStatusWarning] = useState<boolean>(false);

  const mountedRef = useRef(true);
  const userToggledRef = useRef(false);
  const userChangedCommunityRef = useRef(false);
  const rsvpsRef = useRef<Record<string, RsvpStatus>>(rsvps);
  const pendingIdsRef = useRef<Set<string>>(new Set());
  const locationInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const broadcastCommunity = useCallback((loc: CommunityLocation | null) => {
    try {
      window.dispatchEvent(new CustomEvent<CommunityLocation | null>(COMMUNITY_LOCATION_UPDATED_EVENT, { detail: loc }));
    } catch {
      /* ignore non-browser event errors */
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    userToggledRef.current = false;
    userChangedCommunityRef.current = false;

    async function hydrate() {
      const localRsvps = loadLocalEventRsvps(localStorage, userScope);
      const localCommunity = loadLocalCommunityLocation(localStorage, userScope);

      if (localCommunity && !userChangedCommunityRef.current) {
        setCommunityLocation(localCommunity);
        setDraftCommunity(localCommunity.label);
        setCatalog(buildCuratedCommunityEvents(anchorDate, localCommunity));
      }

      try {
        const tz = browserTimezone();
        const params = new URLSearchParams({ timezone: tz });
        if (!userScope && localCommunity?.label) {
          params.set("community", localCommunity.label);
        }
        const response = await fetch(`/api/events?${params.toString()}`, {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.ok) {
          const data = (await response.json()) as EventsApiResponse;
          if (!controller.signal.aborted) {
            if (!userChangedCommunityRef.current) {
              const serverCommunity = normalizeCommunityLocation(data.communityLocation);
              const resolvedCommunity = serverCommunity ?? localCommunity;
              if (resolvedCommunity) {
                saveLocalCommunityLocation(resolvedCommunity, localStorage, userScope);
                setCommunityLocation(resolvedCommunity);
                setDraftCommunity(resolvedCommunity.label);
                broadcastCommunity(resolvedCommunity);
              }
              if (Array.isArray(data.events) && data.events.length > 0) {
                setCatalog(data.events);
              } else {
                setCatalog(buildCuratedCommunityEvents(anchorDate, resolvedCommunity));
              }
            }
            if (!userToggledRef.current) {
              const merged = saveLocalEventRsvps(
                { ...localRsvps, ...(data.rsvps ?? {}) },
                localStorage,
                userScope,
              );
              rsvpsRef.current = merged;
              setRsvps(merged);
              return;
            }
          }
        }
      } catch {
        /* fall back to curated catalog & local RSVPs */
      }

      if (!controller.signal.aborted && !userToggledRef.current) {
        rsvpsRef.current = localRsvps;
        setRsvps(localRsvps);
      }
    }

    void hydrate();
    return () => {
      controller.abort();
    };
  }, [anchorDate, broadcastCommunity, ready, userScope]);

  const applyResolvedCommunity = useCallback(
    async (
      optimistic: CommunityLocation,
      payload: { query?: string; latitude?: number; longitude?: number },
    ) => {
      userChangedCommunityRef.current = true;
      setCommunityError("");
      setStatusWarning(false);

      const savedLocal = saveLocalCommunityLocation(optimistic, localStorage, userScope) ?? optimistic;
      setCommunityLocation(savedLocal);
      setDraftCommunity(savedLocal.label);
      setCatalog(buildCuratedCommunityEvents(anchorDate, savedLocal));
      broadcastCommunity(savedLocal);
      setStatusMessage(
        savedLocal.source === "gps"
          ? `Showing community events near ${savedLocal.label} (GPS).`
          : `Showing community events for ${savedLocal.label}.`,
      );

      const tz = browserTimezone();
      try {
        if (userScope) {
          const response = await fetch("/api/events", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "set_community",
              timezone: tz,
              ...payload,
            }),
          });
          if (!response.ok) {
            if (mountedRef.current) {
              setStatusWarning(true);
              setStatusMessage(`Applied ${savedLocal.label} locally. Cloud sync failed — try again.`);
            }
            return;
          }
          const data = (await response.json()) as EventsApiResponse;
          if (!mountedRef.current) return;
          const serverLoc = normalizeCommunityLocation(data.communityLocation) ?? savedLocal;
          saveLocalCommunityLocation(serverLoc, localStorage, userScope);
          setCommunityLocation(serverLoc);
          setDraftCommunity(serverLoc.label);
          broadcastCommunity(serverLoc);
          if (Array.isArray(data.events) && data.events.length > 0) {
            setCatalog(data.events);
          } else {
            setCatalog(buildCuratedCommunityEvents(anchorDate, serverLoc));
          }
          setStatusMessage(
            serverLoc.source === "gps"
              ? `Community updated to ${serverLoc.label} via GPS and synced.`
              : `Community updated to ${serverLoc.label} and synced.`,
          );
        } else if (payload.latitude !== undefined && payload.longitude !== undefined) {
          const response = await fetch(
            `/api/events?lat=${encodeURIComponent(String(payload.latitude))}&lng=${encodeURIComponent(String(payload.longitude))}&timezone=${encodeURIComponent(tz)}`,
            { cache: "no-store" },
          );
          if (response.ok && mountedRef.current) {
            const data = (await response.json()) as EventsApiResponse;
            const serverLoc = normalizeCommunityLocation(data.communityLocation) ?? savedLocal;
            saveLocalCommunityLocation(serverLoc, localStorage, userScope);
            setCommunityLocation(serverLoc);
            setDraftCommunity(serverLoc.label);
            broadcastCommunity(serverLoc);
            if (Array.isArray(data.events) && data.events.length > 0) {
              setCatalog(data.events);
            }
          }
        }
      } catch {
        if (mountedRef.current) {
          setStatusWarning(true);
          setStatusMessage(`Applied ${savedLocal.label} on this device. Cloud sync unavailable.`);
        }
      }
    },
    [anchorDate, broadcastCommunity, userScope],
  );

  function handleApplyManualCommunity(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = draftCommunity.trim();
    if (!cleaned) {
      setCommunityError("Enter a city, state, or ZIP code to set your community.");
      return;
    }
    const resolved = resolveCommunityLocation(cleaned, "manual");
    if (!resolved) {
      setCommunityError("Could not recognize that location. Try a city, state, or 5-digit ZIP code.");
      return;
    }
    void applyResolvedCommunity(resolved, { query: cleaned });
  }

  function handleUseCurrentGps() {
    setCommunityError("");
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setCommunityError("Browser geolocation is unavailable here. Enter a city, state, or ZIP code instead.");
      locationInputRef.current?.focus();
      return;
    }

    setLocatingGps(true);
    setStatusWarning(false);
    setStatusMessage("Detecting your current GPS location…");

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!mountedRef.current) return;
        setLocatingGps(false);
        const { latitude, longitude } = position.coords;
        const resolved = reverseGeocodeCoordinates(latitude, longitude);
        if (!resolved) {
          setCommunityError("Unable to resolve those GPS coordinates. Enter a city, state, or ZIP code instead.");
          locationInputRef.current?.focus();
          return;
        }
        void applyResolvedCommunity(resolved, { latitude, longitude });
      },
      (geoError) => {
        if (!mountedRef.current) return;
        setLocatingGps(false);
        const denied = geoError?.code === 1;
        setCommunityError(
          denied
            ? "Location permission was denied. Enter a city, state, or ZIP code instead."
            : "Unable to read your current GPS location. Enter a city, state, or ZIP code instead.",
        );
        setStatusMessage("");
        locationInputRef.current?.focus();
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  }

  async function handleClearCommunity() {
    userChangedCommunityRef.current = true;
    setCommunityError("");
    setStatusWarning(false);
    setCommunityLocation(null);
    setDraftCommunity("");
    saveLocalCommunityLocation(null, localStorage, userScope);
    setCatalog(buildCuratedCommunityEvents(anchorDate, null));
    broadcastCommunity(null);
    setStatusMessage("Community filter reset to default local events.");

    if (userScope) {
      try {
        await fetch("/api/events", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "clear_community", timezone: browserTimezone() }),
        });
      } catch {
        /* local reset already applied */
      }
    }
  }

  const filteredEvents = useMemo(
    () =>
      filterCommunityEvents(catalog, {
        startDate,
        endDate,
        category,
        rsvpFilter,
        rsvps,
      }),
    [catalog, category, endDate, rsvpFilter, rsvps, startDate],
  );

  const updateRsvp = useCallback(
    async (event: CommunityEvent, desiredStatus: RsvpStatus) => {
      if (pendingIdsRef.current.has(event.id)) return;
      userToggledRef.current = true;

      const currentStatus: RsvpStatus = rsvpsRef.current[event.id] ?? "none";
      const nextStatus: RsvpStatus = currentStatus === desiredStatus ? "none" : desiredStatus;

      pendingIdsRef.current.add(event.id);
      setStatusWarning(false);

      const nextMap: Record<string, RsvpStatus> = { ...rsvpsRef.current };
      if (nextStatus === "none") delete nextMap[event.id];
      else nextMap[event.id] = nextStatus;

      const savedLocal = saveLocalEventRsvps(nextMap, localStorage, userScope);
      rsvpsRef.current = savedLocal;
      setRsvps(savedLocal);

      try {
        if (!userScope) {
          setStatusMessage(
            nextStatus === "none"
              ? `RSVP cleared for ${event.title}.`
              : `Saved "${nextStatus}" RSVP for ${event.title} on this device.`,
          );
          return;
        }

        const response = await fetch("/api/events", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            eventId: event.id,
            status: nextStatus,
            eventTitle: event.title,
            eventDate: event.localDate,
          }),
        });
        if (!response.ok) {
          if (mountedRef.current) {
            setStatusWarning(true);
            setStatusMessage("RSVP saved locally. Cloud sync failed — try again.");
          }
          return;
        }
        const data = (await response.json()) as { rsvps?: Record<string, RsvpStatus> };
        if (!mountedRef.current) return;
        if (data.rsvps) {
          const synced = saveLocalEventRsvps(data.rsvps, localStorage, userScope);
          rsvpsRef.current = synced;
          setRsvps(synced);
        }
        setStatusMessage(
          nextStatus === "none"
            ? `RSVP removed for ${event.title}.`
            : `RSVP synced (${nextStatus}) for ${event.title}.`,
        );
      } catch {
        if (mountedRef.current) {
          setStatusWarning(true);
          setStatusMessage("RSVP saved locally. Cloud sync unavailable.");
        }
      } finally {
        pendingIdsRef.current.delete(event.id);
      }
    },
    [userScope],
  );

  function applyRangePreset(daysAhead: number) {
    setStartDate(anchorDate);
    setEndDate(addDaysToDateKey(anchorDate, daysAhead));
  }

  return (
    <section className="event-calendar-section" aria-label="Community event calendar and RSVPs">
      <div className="results-heading">
        <div>
          <p className="eyebrow">COMMUNITY EVENT CALENDAR</p>
          <h2>Filter by community, date range, and category</h2>
        </div>
        <div className="frequency-options" role="group" aria-label="Date range presets">
          <button
            type="button"
            aria-pressed={startDate === anchorDate && endDate === anchorDate}
            className={startDate === anchorDate && endDate === anchorDate ? "frequency-option selected" : "frequency-option"}
            onClick={() => applyRangePreset(0)}
          >
            Today
          </button>
          <button
            type="button"
            aria-pressed={startDate === anchorDate && endDate === addDaysToDateKey(anchorDate, 7)}
            className={startDate === anchorDate && endDate === addDaysToDateKey(anchorDate, 7) ? "frequency-option selected" : "frequency-option"}
            onClick={() => applyRangePreset(7)}
          >
            Next 7 days
          </button>
          <button
            type="button"
            aria-pressed={startDate === anchorDate && endDate === addDaysToDateKey(anchorDate, 30)}
            className={startDate === anchorDate && endDate === addDaysToDateKey(anchorDate, 30) ? "frequency-option selected" : "frequency-option"}
            onClick={() => applyRangePreset(30)}
          >
            Next 30 days
          </button>
        </div>
      </div>

      <div className="event-filter-bar">
        <label className="fasting-picker">
          From date
          <input
            type="date"
            aria-label="From date"
            value={startDate}
            onChange={(event) => {
              const nextStart = event.target.value;
              setStartDate(nextStart);
              if (endDate && nextStart > endDate) setEndDate(nextStart);
            }}
          />
        </label>
        <label className="fasting-picker">
          To date
          <input
            type="date"
            aria-label="To date"
            value={endDate}
            min={startDate}
            onChange={(event) => setEndDate(event.target.value)}
          />
        </label>
        <label className="fasting-picker">
          RSVP filter
          <select
            aria-label="RSVP filter"
            value={rsvpFilter}
            onChange={(event) => setRsvpFilter(event.target.value as RsvpFilterMode)}
          >
            <option value="all">All events</option>
            <option value="going">Going</option>
            <option value="interested">Interested</option>
            <option value="saved">Any RSVP</option>
          </select>
        </label>
      </div>

      <div className="event-tag-rows">
        {/* Community Selector (replaces Neighborhoods filter): GPS geolocation + manual city, state, or ZIP */}
        <div
          className="community-selector-box"
          role="group"
          aria-label="Select community location"
          data-testid="community-selector"
        >
          <div className="community-selector-head">
            <span className="eyebrow">COMMUNITY</span>
            <div className="community-active-wrap">
              <span
                className={communityLocation ? "community-active-badge is-set" : "community-active-badge"}
                data-testid="active-community-badge"
              >
                {communityLocation
                  ? `${communityLocation.label}${communityLocation.source === "gps" ? " (GPS)" : ""}`
                  : "Local Community (Default)"}
              </span>
              {communityLocation && (
                <button
                  type="button"
                  className="community-clear-btn"
                  data-testid="community-clear-btn"
                  onClick={() => void handleClearCommunity()}
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="community-selector-controls">
            <form className="community-manual-form" onSubmit={handleApplyManualCommunity}>
              <input
                ref={locationInputRef}
                type="text"
                maxLength={90}
                aria-label="Community city, state, or ZIP"
                data-testid="community-location-input"
                placeholder="City, state, or ZIP (e.g. Denver, CO or 78701)"
                value={draftCommunity}
                onChange={(event) => {
                  setDraftCommunity(event.target.value);
                  if (communityError) setCommunityError("");
                }}
              />
              <button
                type="submit"
                className="secondary-button"
                data-testid="community-apply-btn"
                disabled={locatingGps}
              >
                Set community
              </button>
            </form>

            <button
              type="button"
              className="community-gps-btn"
              data-testid="community-gps-btn"
              aria-label="Use my current GPS location"
              disabled={locatingGps}
              onClick={handleUseCurrentGps}
            >
              {locatingGps ? "Locating…" : "◎ Use current GPS"}
            </button>
          </div>

          {communityError && (
            <p role="alert" className="community-selector-error" data-testid="community-gps-error">
              {communityError}
            </p>
          )}
        </div>

        <div>
          <span className="eyebrow">CATEGORIES</span>
          <div className="category-pills" role="group" aria-label="Filter by category">
            <button
              type="button"
              aria-pressed={category === "All"}
              className={category === "All" ? "category-pill selected" : "category-pill"}
              onClick={() => setCategory("All")}
            >
              All categories
            </button>
            {EVENT_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                aria-pressed={category === cat}
                className={category === cat ? "category-pill selected" : "category-pill"}
                onClick={() => setCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {statusMessage && (
        <p role="status" className={statusWarning ? "save-warning event-status" : "save-confirmation event-status"}>
          {statusMessage}
        </p>
      )}

      <p className="group-hint event-results-summary" data-testid="event-results-summary" aria-live="polite">
        Showing {filteredEvents.length} {filteredEvents.length === 1 ? "event" : "events"}
        {communityLocation ? ` in ${communityLocation.label}` : ""}
      </p>

      {filteredEvents.length > 0 ? (
        <div className="gathering-list" data-testid="community-event-list">
          {filteredEvents.map((event) => (
            <article
              className="gathering-card"
              key={event.id}
              id={event.id}
              data-testid={`event-card-${event.id}`}
              aria-labelledby={`event-title-${event.id}`}
            >
              <div className="event-tag-strip">
                <span className="gathering-category">{event.category}</span>
                <span className="event-community-tag" data-testid="event-community-tag">
                  {event.community}
                </span>
              </div>
              <h3 id={`event-title-${event.id}`}>{event.title}</h3>
              <p>
                {event.localDate} · {event.startTime} · {event.venue}
              </p>
              <p>{event.description}</p>
              <div className="event-rsvp-row" role="group" aria-label={`RSVP options for ${event.title}`}>
                <button
                  type="button"
                  aria-pressed={event.rsvpStatus === "going"}
                  className={event.rsvpStatus === "going" ? "rsvp-button active" : "rsvp-button"}
                  onClick={() => void updateRsvp(event, "going")}
                >
                  {event.rsvpStatus === "going" && <span aria-hidden="true">✓ </span>}Going
                </button>
                <button
                  type="button"
                  aria-pressed={event.rsvpStatus === "interested"}
                  className={event.rsvpStatus === "interested" ? "rsvp-button active" : "rsvp-button"}
                  onClick={() => void updateRsvp(event, "interested")}
                >
                  {event.rsvpStatus === "interested" && <span aria-hidden="true">★ </span>}Interested
                </button>
                <small className="event-rsvp-count" data-testid={`rsvp-count-${event.id}`}>
                  {event.rsvpCount} going
                </small>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="community-empty" data-testid="community-events-empty">
          <span aria-hidden="true">✳</span>
          <h3>No events match these filters</h3>
          <p>Widen your date range or adjust your community, category, or RSVP filters above.</p>
        </div>
      )}
    </section>
  );
}
