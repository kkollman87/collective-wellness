"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import {
  buildFindHelpCategoryUrl,
  getStateSocialService,
  loadSavedCareLocation,
  RECOVERY_SUPPORT_RESOURCES,
  resolveCareLocation,
  saveCareLocation,
  SOCIAL_SERVICE_NEEDS,
  US_STATE_SOCIAL_SERVICES,
  type UsRegion,
} from "../../lib/care-resources";
import { loadOnboardingProfile } from "../../lib/onboarding-profile";

const REGIONS: readonly (UsRegion | "All")[] = ["All", "Northeast", "Midwest", "South", "West"];
const COMMUNITY_LOCATION_KEY = "collective-wellness:community-location";

export default function CareHub() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;

  const [locationInput, setLocationInput] = useState<string>("");
  const [appliedLocation, setAppliedLocation] = useState<string>("");
  const [selectedStateCode, setSelectedStateCode] = useState<string>("");
  const [regionFilter, setRegionFilter] = useState<UsRegion | "All">("All");
  const [stateSearch, setStateSearch] = useState<string>("");
  const [locationNotice, setLocationNotice] = useState<string>("");

  // Auto-hydrate geographic location from Care storage, Onboarding profile, or Community location.
  useEffect(() => {
    if (!ready) return;
    let active = true;

    void Promise.resolve().then(() => {
      if (!active) return;
      const savedCare = loadSavedCareLocation(window.localStorage, userScope);
      if (savedCare.rawLocation || savedCare.stateCode) {
        setLocationInput(savedCare.rawLocation);
        setAppliedLocation(savedCare.rawLocation);
        setSelectedStateCode(savedCare.stateCode);
        return;
      }

      const onboarding = loadOnboardingProfile(window.localStorage, userScope);
      const communityLocation = window.localStorage.getItem(COMMUNITY_LOCATION_KEY) || "";
      const seedLocation = onboarding.location.trim() || communityLocation.trim();
      if (seedLocation) {
        const resolved = resolveCareLocation(seedLocation, null);
        setLocationInput(seedLocation);
        setAppliedLocation(seedLocation);
        setSelectedStateCode(resolved.stateCode ?? "");
      }
    });

    return () => {
      active = false;
    };
  }, [ready, userScope]);

  const resolvedLocation = useMemo(
    () => resolveCareLocation(appliedLocation, selectedStateCode || null),
    [appliedLocation, selectedStateCode],
  );

  const selectedStateEntry = useMemo(
    () => getStateSocialService(resolvedLocation.stateCode),
    [resolvedLocation.stateCode],
  );

  const filteredStates = useMemo(() => {
    const query = stateSearch.trim().toLowerCase();
    return US_STATE_SOCIAL_SERVICES.filter((entry) => {
      if (regionFilter !== "All" && entry.region !== regionFilter) return false;
      if (!query) return true;
      return (
        entry.name.toLowerCase().includes(query) ||
        entry.code.toLowerCase().includes(query) ||
        entry.representativeZip.includes(query)
      );
    });
  }, [regionFilter, stateSearch]);

  function applyLocationSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = locationInput.trim();
    const resolved = resolveCareLocation(trimmed, null);
    const nextStateCode = resolved.stateCode ?? selectedStateCode;
    setAppliedLocation(trimmed);
    setSelectedStateCode(nextStateCode);
    saveCareLocation({ rawLocation: trimmed, stateCode: nextStateCode }, window.localStorage, userScope);
    setLocationNotice(
      trimmed
        ? `Social services tailored for ${resolved.displayLabel}.`
        : "Showing national social services directory.",
    );
  }

  function handleStateSelect(code: string) {
    const entry = getStateSocialService(code);
    if (!entry) {
      setSelectedStateCode("");
      setAppliedLocation("");
      setLocationInput("");
      saveCareLocation({ rawLocation: "", stateCode: "" }, window.localStorage, userScope);
      setLocationNotice("Showing national social services directory.");
      return;
    }
    const label = `${entry.name} (${entry.representativeZip})`;
    setSelectedStateCode(entry.code);
    setAppliedLocation(entry.name);
    setLocationInput(entry.name);
    saveCareLocation({ rawLocation: entry.name, stateCode: entry.code }, window.localStorage, userScope);
    setLocationNotice(`Tailored FindHelp.org and 211.org links for ${label}.`);
  }

  function handleClearLocation() {
    setLocationInput("");
    setAppliedLocation("");
    setSelectedStateCode("");
    saveCareLocation({ rawLocation: "", stateCode: "" }, window.localStorage, userScope);
    setLocationNotice("Reset to United States (National) directory.");
  }

  return (
    <main className="page-shell subpage-shell">
      <section className="subpage-panel care-hub-panel">
        <div className="care-hero">
          <div>
            <p className="eyebrow">CARE &amp; SUPPORT</p>
            <h1>Support that meets you where you are.</h1>
            <p className="hero-copy">
              Independent, confidential recovery support and national + state-by-state social services—tailored to your local area.
            </p>
          </div>
          <div className="care-crisis-banner" role="note" aria-label="24/7 confidential helpline">
            <span className="module-tag">24/7 FREE &amp; CONFIDENTIAL</span>
            <strong>Need immediate support?</strong>
            <p>
              Call or text <a href="tel:988">988</a> (Suicide &amp; Crisis Lifeline) or call SAMHSA at{" "}
              <a href="tel:18006624357">1-800-662-4357</a>.
            </p>
          </div>
        </div>

        {/* Section 1: Recovery Support Resource Cards (SAMHSA, AA, NA) */}
        <section
          className="onboarding-group care-section"
          aria-labelledby="care-recovery-heading"
          data-testid="recovery-support-section"
        >
          <p className="eyebrow">RECOVERY SUPPORT</p>
          <h2 id="care-recovery-heading">Trusted national helplines &amp; peer recovery fellowships.</h2>
          <p className="group-hint">
            Connect directly with SAMHSA, Alcoholics Anonymous (AA), or Narcotics Anonymous (NA) for confidential help and local or online meetings.
          </p>

          <div className="care-resource-grid">
            {RECOVERY_SUPPORT_RESOURCES.map((resource) => {
              const primaryHref =
                resource.id === "aa"
                  ? resolvedLocation.aaLocalUrl
                  : resource.id === "na"
                    ? resolvedLocation.naLocalUrl
                    : resource.primaryUrl;
              const secondaryHref =
                resource.id === "samhsa"
                  ? resolvedLocation.samhsaLocatorUrl
                  : resource.secondaryUrl;

              return (
                <article
                  key={resource.id}
                  className="care-resource-card"
                  data-testid={`care-card-${resource.id}`}
                  aria-labelledby={`care-title-${resource.id}`}
                >
                  <div className="care-card-head">
                    <span className="module-tag">{resource.availability.toUpperCase()}</span>
                    <h3 id={`care-title-${resource.id}`}>{resource.name}</h3>
                    <p className="care-card-tagline">{resource.tagline}</p>
                  </div>

                  <p className="care-card-desc">{resource.description}</p>

                  {resource.phoneDisplay && resource.phoneHref && (
                    <div className="care-phone-box">
                      <a
                        href={resource.phoneHref}
                        className="care-phone-link"
                        data-testid={`care-phone-${resource.id}`}
                      >
                        Call {resource.phoneDisplay}
                      </a>
                      {resource.secondaryPhone && <small>{resource.secondaryPhone}</small>}
                    </div>
                  )}

                  <ul className="care-highlights">
                    {resource.highlights.map((bullet) => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>

                  <div className="care-card-actions">
                    <a
                      href={primaryHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="primary-link care-action-btn"
                      data-testid={`care-link-${resource.id}`}
                    >
                      {resource.primaryLabel}
                      <span aria-hidden="true"> ↗</span>
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                    <a
                      href={secondaryHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-link care-secondary-link"
                      data-testid={`care-secondary-${resource.id}`}
                    >
                      {resource.secondaryLabel}
                      <span aria-hidden="true"> ↗</span>
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Section 2: National & State-by-State Social Services Locator (FindHelp.org & 211.org) */}
        <section
          className="onboarding-group care-section"
          aria-labelledby="care-social-services-heading"
          data-testid="social-services-locator"
        >
          <div className="care-locator-head">
            <div>
              <p className="eyebrow">SOCIAL SERVICES LOCATOR · NATIONAL &amp; STATE-BY-STATE</p>
              <h2 id="care-social-services-heading">Find free or reduced-cost local help near you.</h2>
              <p className="group-hint">
                Enter your ZIP code or city, or select your state to tailor FindHelp.org and 211.org directories for food, housing, healthcare, utility relief, and family services.
              </p>
            </div>
            <span className="habit-count-pill" data-testid="care-active-location" aria-live="polite">
              Location: {resolvedLocation.displayLabel}
            </span>
          </div>

          <div className="care-location-panel" data-testid="care-location-panel">
            <form className="care-location-form" onSubmit={applyLocationSubmit}>
              <label className="fasting-picker care-zip-field">
                ZIP code or City, State
                <input
                  type="text"
                  aria-label="ZIP code or city"
                  data-testid="care-location-input"
                  placeholder="e.g. 78701 or Austin, TX"
                  value={locationInput}
                  onChange={(event) => setLocationInput(event.target.value)}
                />
              </label>

              <label className="fasting-picker care-state-field">
                State directory
                <select
                  aria-label="Select state"
                  data-testid="care-state-select"
                  value={selectedStateCode}
                  onChange={(event) => handleStateSelect(event.target.value)}
                >
                  <option value="">All states (National)</option>
                  {US_STATE_SOCIAL_SERVICES.map((entry) => (
                    <option key={entry.code} value={entry.code}>
                      {entry.name} ({entry.code})
                    </option>
                  ))}
                </select>
              </label>

              <div className="care-location-buttons">
                <button type="submit" className="primary-link compact-log-btn" data-testid="care-apply-location-btn">
                  Update location
                </button>
                {(appliedLocation || selectedStateCode) && (
                  <button
                    type="button"
                    className="frequency-option compact-log-btn"
                    data-testid="care-clear-location-btn"
                    onClick={handleClearLocation}
                  >
                    National view
                  </button>
                )}
              </div>
            </form>
            {locationNotice && (
              <p className="save-confirmation care-location-notice" aria-live="polite">
                {locationNotice}
              </p>
            )}
          </div>

          {/* Primary Tailored Social Services Cards: FindHelp.org & 211.org */}
          <div className="care-social-grid">
            <article className="care-social-card" data-testid="care-card-findhelp">
              <div className="care-card-head">
                <span className="module-tag">
                  {resolvedLocation.zip ? `FINDHELP.ORG · ZIP ${resolvedLocation.zip}` : "FINDHELP.ORG · NATIONAL"}
                </span>
                <h3>FindHelp.org</h3>
                <p className="care-card-tagline">
                  Search verified local food pantries, housing support, medical clinics, financial aid, and transit programs by ZIP code.
                </p>
              </div>

              <div className="care-need-chips" role="group" aria-label="FindHelp.org quick need categories">
                {SOCIAL_SERVICE_NEEDS.map((need) => (
                  <a
                    key={need.id}
                    href={buildFindHelpCategoryUrl(need.searchTerm, resolvedLocation.zip)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="care-need-chip"
                    data-testid={`findhelp-need-${need.id}`}
                    title={need.summary}
                  >
                    {need.label}
                    <span aria-hidden="true"> ↗</span>
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ))}
              </div>

              <div className="care-card-actions">
                <a
                  href={resolvedLocation.findHelpUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="primary-link care-action-btn"
                  data-testid="care-link-findhelp"
                >
                  {resolvedLocation.zip
                    ? `Search FindHelp.org for ${resolvedLocation.zip}`
                    : "Open FindHelp.org National Search"}
                  <span aria-hidden="true"> ↗</span>
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </div>
            </article>

            <article className="care-social-card" data-testid="care-card-211">
              <div className="care-card-head">
                <span className="module-tag">
                  {selectedStateEntry ? `211.ORG · ${selectedStateEntry.name.toUpperCase()}` : "211.ORG · NATIONAL"}
                </span>
                <h3>211.org Essential Community Services</h3>
                <p className="care-card-tagline">
                  24/7 confidential referral network run by United Way connecting residents to state and local crisis, utility, food, and healthcare services.
                </p>
              </div>

              <div className="care-phone-box">
                <a href="tel:211" className="care-phone-link">
                  Dial 2-1-1 (Free · 24/7)
                </a>
                <small>Available in 99% of U.S. communities in 180+ languages</small>
              </div>

              <div className="care-card-actions">
                <a
                  href={resolvedLocation.twoOneOneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="primary-link care-action-btn"
                  data-testid="care-link-211"
                >
                  {resolvedLocation.twoOneOneLabel}
                  <span aria-hidden="true"> ↗</span>
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
                {selectedStateEntry && (
                  <a
                    href={selectedStateEntry.state211Url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-link care-secondary-link"
                    data-testid="care-state-211-portal"
                  >
                    Visit {selectedStateEntry.state211Name} Portal
                    <span aria-hidden="true"> ↗</span>
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                )}
              </div>
            </article>
          </div>

          {/* State-by-State Directory */}
          <div className="care-state-directory" data-testid="care-state-directory">
            <div className="care-directory-head">
              <div>
                <p className="eyebrow">STATE-BY-STATE DIRECTORY · 50 STATES &amp; DC</p>
                <h3>Browse local FindHelp.org &amp; 211.org links by state</h3>
              </div>

              <div className="care-directory-controls">
                <div className="category-pills" role="group" aria-label="Filter states by region">
                  {REGIONS.map((region) => (
                    <button
                      key={region}
                      type="button"
                      aria-pressed={regionFilter === region}
                      className={regionFilter === region ? "category-pill selected" : "category-pill"}
                      onClick={() => setRegionFilter(region)}
                    >
                      {region}
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  className="care-state-search"
                  aria-label="Filter states"
                  data-testid="care-state-search"
                  placeholder="Filter by state or ZIP..."
                  value={stateSearch}
                  onChange={(event) => setStateSearch(event.target.value)}
                />
              </div>
            </div>

            <div className="care-state-grid">
              {filteredStates.map((entry) => {
                const isSelected = resolvedLocation.stateCode === entry.code;
                return (
                  <article
                    key={entry.code}
                    className={isSelected ? "care-state-card selected" : "care-state-card"}
                    data-testid={`care-state-card-${entry.code.toLowerCase()}`}
                  >
                    <div className="care-state-card-top">
                      <div>
                        <strong>{entry.name}</strong>
                        <small>{entry.code} · {entry.region}</small>
                      </div>
                      <button
                        type="button"
                        className={isSelected ? "frequency-option selected care-state-pick-btn" : "frequency-option care-state-pick-btn"}
                        aria-pressed={isSelected}
                        onClick={() => handleStateSelect(entry.code)}
                      >
                        {isSelected ? "Selected ✓" : "Select"}
                      </button>
                    </div>
                    <div className="care-state-card-links">
                      <a
                        href={entry.findHelpUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        FindHelp.org ({entry.representativeZip}) ↗
                        <span className="sr-only"> for {entry.name} (opens in a new tab)</span>
                      </a>
                      <a
                        href={`https://www.211.org/about-us/your-local-211?state=${entry.code}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        211.org ({entry.code}) ↗
                        <span className="sr-only"> for {entry.name} (opens in a new tab)</span>
                      </a>
                      <a
                        href={entry.state211Url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {entry.state211Name} ↗
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <div className="care-footer-links">
          <Link className="text-link" href="/mindfulness">Explore Mind &amp; Meditation →</Link>
          <Link className="text-link" href="/community">Explore Community Events →</Link>
          <Link className="text-link" href="/">← Back to dashboard</Link>
        </div>
      </section>
    </main>
  );
}
