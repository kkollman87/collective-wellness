"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getLocalCalendarDate } from "../../lib-date";
import { COMMUNITY_CATEGORIES } from "../../lib/mindfulness";
import EventCalendar, { COMMUNITY_LOCATION_UPDATED_EVENT } from "../../components/events/event-calendar";
import type { CommunityLocation } from "../../lib/events";

const categories = COMMUNITY_CATEGORIES;
const commonPromoters = ["Live Nation", "AEG Presents", "The Bowery Presents", "Goldenvoice", "Another Planet Entertainment"];
type Category = (typeof categories)[number];
type Gathering = { id: string; title: string; category: Category; startAt: string; venue: string; location: string; source: string; url: string; description?: string; promoter?: string };
type DateMode = "day" | "week" | "month";
const LOCATION_KEY = "collective-wellness:community-location";

function dateKey(date: Date) { const p = (n: number) => String(n).padStart(2, "0"); return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`; }
function startOfWeek(date: Date) { const result = new Date(date.getFullYear(), date.getMonth(), date.getDate()); result.setDate(result.getDate() - ((result.getDay() + 6) % 7)); return result; }
function nextMidnightMs() { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 100; }

export default function CommunityDiscovery() {
  const [location, setLocation] = useState("");
  const [draftLocation, setDraftLocation] = useState("");
  const [mode, setMode] = useState<DateMode>("week");
  const [anchor, setAnchor] = useState(() => new Date());
  const [category, setCategory] = useState<Category | "All">("All");
  const [events, setEvents] = useState<Gathering[]>([]);
  const [status, setStatus] = useState("Choose a city or ZIP, or use your current location to search.");
  const [monthDate, setMonthDate] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [promoters, setPromoters] = useState<string[]>([]);
  const [selectedPromoter, setSelectedPromoter] = useState("");
  const [otherPromoter, setOtherPromoter] = useState("");
  const [providerNames, setProviderNames] = useState<string[]>([]);
  const [partnerCalendars, setPartnerCalendars] = useState<Array<{ name: string; distanceMiles: number | null }>>([]);

  const refresh = useCallback(async (place = location, promoter = "") => {
    if (!place.trim()) return;
    setBusy(true);
    try {
      const params = new URLSearchParams({ location: place.trim() });
      if (promoter) params.set("promoter", promoter);
      const response = await fetch(`/api/community/events?${params}`, { cache: "no-store" });
      const result = await response.json() as { events?: Gathering[]; promoters?: string[]; providers?: string[]; partnerCalendars?: Array<{ name: string; distanceMiles: number | null }>; sourceStatus?: string };
      setEvents(Array.isArray(result.events) ? result.events : []);
      setPromoters(Array.isArray(result.promoters) ? result.promoters : []);
      setProviderNames(Array.isArray(result.providers) ? result.providers : []);
      setPartnerCalendars(Array.isArray(result.partnerCalendars) ? result.partnerCalendars : []);
      setStatus(result.sourceStatus === "connected" ? "Listings refreshed from the connected event sources." : result.sourceStatus === "source_unavailable" ? "The event source could not be reached. Try again shortly." : "Live event sources are not configured yet. You can still search public listings below.");
    } catch { setStatus("Could not refresh listings. Check your connection and try again."); }
    finally { setBusy(false); }
  }, [location]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      const saved = localStorage.getItem(LOCATION_KEY) || "";
      setLocation(saved);
      setDraftLocation(saved);
      if (saved) void refresh(saved);
    });
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    const onCommunityUpdated = (event: Event) => {
      const detail = (event as CustomEvent<CommunityLocation | null>).detail;
      const nextLabel = detail?.label ?? "";
      setLocation(nextLabel);
      setDraftLocation(nextLabel);
      if (nextLabel) {
        localStorage.setItem(LOCATION_KEY, nextLabel);
      }
    };
    window.addEventListener(COMMUNITY_LOCATION_UPDATED_EVENT, onCommunityUpdated);
    return () => window.removeEventListener(COMMUNITY_LOCATION_UPDATED_EVENT, onCommunityUpdated);
  }, []);

  useEffect(() => {
    if (!location) return;
    let timer = 0;
    const scheduleMidnightRefresh = () => { timer = window.setTimeout(() => { setAnchor(getLocalCalendarDate().date); setMonthDate(new Date()); void refresh(); scheduleMidnightRefresh(); }, nextMidnightMs()); };
    scheduleMidnightRefresh();
    return () => window.clearTimeout(timer);
  }, [location, refresh]);

  const visibleEvents = useMemo(() => {
    const now = new Date();
    const dayStart = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
    const dayEnd = new Date(dayStart); dayEnd.setDate(dayEnd.getDate() + 1);
    const weekStart = startOfWeek(anchor); const weekEnd = new Date(weekStart); weekEnd.setDate(weekEnd.getDate() + 7);
    const monthStart = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
    const monthEnd = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 1);
    return events.filter((event) => {
      const start = new Date(event.startAt);
      if (Number.isNaN(start.getTime()) || start < now || (category !== "All" && event.category !== category)) return false;
      if (mode === "day") return start >= dayStart && start < dayEnd;
      if (mode === "week") return start >= weekStart && start < weekEnd;
      return start >= monthStart && start < monthEnd;
    }).sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
  }, [anchor, category, events, mode, monthDate]);

  const calendarCells = useMemo(() => {
    const first = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7;
    const count = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate();
    return Array.from({ length: offset + count }, (_, index) => index < offset ? null : index - offset + 1);
  }, [monthDate]);
  const monthEvents = mode === "month" ? visibleEvents : events.filter((e) => { const d = new Date(e.startAt); return d.getFullYear() === monthDate.getFullYear() && d.getMonth() === monthDate.getMonth() && (category === "All" || e.category === category); });
  const datesWithEvents = new Set(monthEvents.map((event) => dateKey(new Date(event.startAt))));

  function chooseLocation(value: string) {
    const next = value.trim(); if (!next) return;
    setLocation(next); setDraftLocation(next); localStorage.setItem(LOCATION_KEY, next); setAnchor(getLocalCalendarDate().date); setMonthDate(new Date()); void refresh(next);
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) { setStatus("Location lookup isn’t supported here. Enter a city or ZIP instead."); return; }
    setStatus("Finding your location…");
    navigator.geolocation.getCurrentPosition(({ coords }) => chooseLocation(`${coords.latitude.toFixed(3)},${coords.longitude.toFixed(3)}`), () => setStatus("Location access was unavailable. Enter a city or ZIP instead."), { timeout: 10000, maximumAge: 300000 });
  }

  function moveDate(amount: number) {
    const next = new Date(anchor); next.setDate(next.getDate() + (mode === "week" ? amount * 7 : amount)); setAnchor(next);
  }

  const searchTerm = encodeURIComponent(`${location} community events activities live music street fair cultural events free classes`);

  function searchOtherPromoter() {
    const name = otherPromoter.trim();
    if (!name) return;
    setSelectedPromoter(name);
    void refresh(location, name);
  }

  return <main className="page-shell subpage-shell"><section className="community-hub">
    <div className="community-hero"><div><p className="eyebrow">COMMUNITY</p><h1>Find your people<br />out in the world.</h1><p>Browse local gatherings, music, culture, and free classes near you.</p></div><span aria-hidden="true">✳</span></div>
    <EventCalendar />
    <div className="community-tools"><form className="location-form" onSubmit={(event) => { event.preventDefault(); chooseLocation(draftLocation); }}><label htmlFor="community-location">City or ZIP</label><input id="community-location" value={draftLocation} onChange={(event) => setDraftLocation(event.target.value)} placeholder="Enter a city or ZIP" /><button className="primary-link" type="submit" disabled={!draftLocation.trim() || busy}>{busy ? "Searching…" : "Search"}</button></form><button className="location-button" type="button" onClick={useCurrentLocation}>◎ Use my location</button></div>
    <p className="community-status" role="status">{status}</p>
    <section className="community-source-panel" aria-label="Local event sources"><div><p className="eyebrow">LOCAL LIST</p><h2>Gatherings near {location || "you"}</h2><p>Browse nearby listings from connected event feeds and community partners.</p></div><div className="community-source-pills">{(providerNames.length ? providerNames : ["PredictHQ", "Ticketmaster", "Local partner"]).map((provider) => <span className="community-source-pill" key={provider}>{provider}</span>)}</div></section>
    {location && <section className="nearby-partners" aria-label="Nearby partner calendars"><div><p className="eyebrow">PARTNER CALENDARS</p><h2>Nearby community calendars</h2><p>Calendars are selected within 50 miles of your chosen location.</p></div>{partnerCalendars.length ? <ul>{partnerCalendars.map((partner) => <li key={partner.name}><span>{partner.name}</span><small>{partner.distanceMiles === null ? "Location not listed" : `${partner.distanceMiles} mi away`}</small></li>)}</ul> : <p className="nearby-partners-empty">No partner calendars are registered near this location yet.</p>}</section>}
    <div className="external-searches"><a href={`https://www.google.com/search?q=${searchTerm}`} target="_blank" rel="noreferrer">Search the web ↗</a><a href={`https://www.facebook.com/search/events/?q=${searchTerm}`} target="_blank" rel="noreferrer">Facebook Events ↗</a><a href={`https://www.instagram.com/explore/search/keyword/?q=${searchTerm}`} target="_blank" rel="noreferrer">Instagram ↗</a></div>
    <section className="promoter-panel"><div><p className="eyebrow">CONCERT PROMOTERS</p><h2>Browse by promoter</h2><p>Choose a promoter appearing in local listings, or search by another promoter name.</p></div><div className="promoter-options">{(promoters.length ? promoters : commonPromoters).slice(0, 5).map((name) => <button type="button" key={name} aria-pressed={selectedPromoter === name} className={selectedPromoter === name ? "category-pill selected" : "category-pill"} onClick={() => { const next = selectedPromoter === name ? "" : name; setSelectedPromoter(next); void refresh(location, next); }}>{name}</button>)}</div><form className="promoter-search" onSubmit={(event) => { event.preventDefault(); searchOtherPromoter(); }}><label htmlFor="community-promoter-other">Other</label><input id="community-promoter-other" value={otherPromoter} onChange={(event) => setOtherPromoter(event.target.value)} placeholder="Enter a concert promoter" /><button className="primary-link" type="submit" disabled={!otherPromoter.trim() || busy}>Find promoter</button>{selectedPromoter && <button type="button" className="refresh-button" onClick={() => { setSelectedPromoter(""); setOtherPromoter(""); void refresh(location); }}>Clear</button>}</form></section>
    <div className="community-controls"><div className="category-pills" aria-label="Filter by interest"><button type="button" className={category === "All" ? "category-pill selected" : "category-pill"} onClick={() => setCategory("All")}>All</button>{categories.map((item) => <button key={item} type="button" className={category === item ? "category-pill selected" : "category-pill"} onClick={() => setCategory(item)}>{item}</button>)}</div><div className="date-filter-row"><div className="date-toggles">{(["day", "week", "month"] as const).map((item) => <button key={item} type="button" aria-pressed={mode === item} className={mode === item ? "date-toggle selected" : "date-toggle"} onClick={() => setMode(item)}>{item === "day" ? "Day" : item === "week" ? "Week" : "Month"}</button>)}</div><button type="button" className="refresh-button" onClick={() => void refresh()} disabled={!location || busy}>{busy ? "Refreshing…" : "Refresh listings"}</button></div></div>
    {mode === "month" && <section className="community-calendar"><div className="calendar-heading"><button type="button" aria-label="Previous month" onClick={() => setMonthDate(new Date(monthDate.getFullYear(), monthDate.getMonth() - 1, 1))}>←</button><h2>{monthDate.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h2><button type="button" aria-label="Next month" onClick={() => setMonthDate(new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 1))}>→</button></div><div className="calendar-grid">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => <span className="calendar-weekday" key={day}>{day}</span>)}{calendarCells.map((day, index) => { const key = day ? dateKey(new Date(monthDate.getFullYear(), monthDate.getMonth(), day)) : ""; return <button key={index} disabled={!day} type="button" className={`calendar-cell ${day && datesWithEvents.has(key) ? "has-events" : ""} ${day && key === dateKey(getLocalCalendarDate().date) ? "calendar-today" : ""}`} onClick={() => { if (day) { setAnchor(new Date(monthDate.getFullYear(), monthDate.getMonth(), day)); setMode("day"); } }}>{day && <>{day}{datesWithEvents.has(key) && <i aria-label="Activities scheduled" />}</>}</button>; })}</div></section>}
    <section className="community-results"><div className="results-heading"><div><p className="eyebrow">UPCOMING GATHERINGS</p><h2>{mode === "day" ? "Activities for the day" : mode === "week" ? "Activities for the week" : "Activities this month"}</h2></div>{mode !== "month" && <div className="range-nav"><button type="button" onClick={() => moveDate(-1)} aria-label={`Previous ${mode}`}>←</button><span>{mode === "day" ? anchor.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }) : `${startOfWeek(anchor).toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${new Date(startOfWeek(anchor).getFullYear(), startOfWeek(anchor).getMonth(), startOfWeek(anchor).getDate() + 6).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`}</span><button type="button" onClick={() => moveDate(1)} aria-label={`Next ${mode}`}>→</button></div>}</div>
      {visibleEvents.length ? <div className="gathering-list">{visibleEvents.map((event) => <article className="gathering-card" key={event.id}><span className="gathering-category">{event.category}</span><h3>{event.title}</h3><p>{new Date(event.startAt).toLocaleString(undefined, { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · {event.venue}</p><p>{event.location}</p>{event.description && <p>{event.description}</p>}<div className="gathering-source">Source: {event.source} <a href={event.url} target="_blank" rel="noreferrer">Details ↗</a></div></article>)}</div> : <div className="community-empty"><span aria-hidden="true">✳</span><h3>{location ? "No matching listings yet" : "Start with your area"}</h3><p>{location ? "Try another category or date, or open one of the public source searches above." : "Use your location or enter a city or ZIP to browse nearby gatherings."}</p></div>}
    </section>
  </section></main>;
}
