"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import {
  buildCuratedCommunityEvents,
  EVENT_CATEGORIES,
  filterCommunityEvents,
  loadLocalEventRsvps,
  NEIGHBORHOOD_TAGS,
  saveLocalEventRsvps,
  type CommunityEvent,
  type RsvpStatus,
} from "../../lib/events";
import { addDaysToDateKey, getZonedDateKey } from "../../lib/habits";

type EventsApiResponse = {
  events?: CommunityEvent[];
  rsvps?: Record<string, RsvpStatus>;
  anchorDateKey?: string;
};

type RsvpFilterMode = "all" | "going" | "interested" | "saved";

function localTodayKey(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    return getZonedDateKey(new Date(), tz);
  } catch {
    return getZonedDateKey(new Date(), "UTC");
  }
}

export default function EventCalendar() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;
  const [anchorDate] = useState<string>(() => localTodayKey());
  const [startDate, setStartDate] = useState<string>(() => localTodayKey());
  const [endDate, setEndDate] = useState<string>(() => addDaysToDateKey(localTodayKey(), 30));
  const [category, setCategory] = useState<string>("All");
  const [neighborhood, setNeighborhood] = useState<string>("All");
  const [rsvpFilter, setRsvpFilter] = useState<RsvpFilterMode>("all");
  const [catalog, setCatalog] = useState<CommunityEvent[]>(() => buildCuratedCommunityEvents(localTodayKey()));
  const [rsvps, setRsvps] = useState<Record<string, RsvpStatus>>({});
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [statusWarning, setStatusWarning] = useState<boolean>(false);

  const mountedRef = useRef(true);
  const userToggledRef = useRef(false);
  const rsvpsRef = useRef<Record<string, RsvpStatus>>(rsvps);
  const pendingIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    userToggledRef.current = false;

    async function hydrate() {
      const localRsvps = loadLocalEventRsvps(localStorage, userScope);
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
        const response = await fetch(`/api/events?timezone=${encodeURIComponent(tz)}`, {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.ok) {
          const data = await response.json() as EventsApiResponse;
          if (!controller.signal.aborted) {
            if (Array.isArray(data.events) && data.events.length > 0) {
              setCatalog(data.events);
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
  }, [ready, userScope]);

  const filteredEvents = useMemo(
    () =>
      filterCommunityEvents(catalog, {
        startDate,
        endDate,
        category,
        neighborhood,
        rsvpFilter,
        rsvps,
      }),
    [catalog, category, endDate, neighborhood, rsvpFilter, rsvps, startDate],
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
        const data = await response.json() as { rsvps?: Record<string, RsvpStatus> };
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
          <h2>Filter by date range, neighborhood, and interest</h2>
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
        <div>
          <span className="eyebrow">NEIGHBORHOODS</span>
          <div className="category-pills" role="group" aria-label="Filter by neighborhood">
            <button
              type="button"
              aria-pressed={neighborhood === "All"}
              className={neighborhood === "All" ? "category-pill selected" : "category-pill"}
              onClick={() => setNeighborhood("All")}
            >
              All neighborhoods
            </button>
            {NEIGHBORHOOD_TAGS.map((hood) => (
              <button
                key={hood}
                type="button"
                aria-pressed={neighborhood === hood}
                className={neighborhood === hood ? "category-pill selected" : "category-pill"}
                onClick={() => setNeighborhood(hood)}
              >
                {hood}
              </button>
            ))}
          </div>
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

      <p className="group-hint event-results-summary" aria-live="polite">
        Showing {filteredEvents.length} {filteredEvents.length === 1 ? "event" : "events"}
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
                <span className="event-neighborhood-tag">{event.neighborhood}</span>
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
          <p>Widen your date range or clear the neighborhood, category, or RSVP filters above.</p>
        </div>
      )}
    </section>
  );
}
