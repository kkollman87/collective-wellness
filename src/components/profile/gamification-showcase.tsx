"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import {
  applyBadgeUnlock,
  BAND_ROSTERS,
  loadLocalGamificationState,
  normalizeGamificationState,
  saveLocalGamificationState,
  XP_LEVELS,
  type BandMemberBadgeId,
  type EmblemArtStyle,
  type GamificationProgressState,
  type GamificationUnlockResult,
} from "../../lib/gamification";
import {
  BadgeUnlockPopup,
  BandMemberEmblem,
  GamificationMap,
  MetallicStatueTrophy,
  type UnlockPopupPayload,
} from "../gamification";

type GamificationViewTab = "showcase" | "map";

export default function GamificationShowcase() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;

  const [state, setState] = useState<GamificationProgressState>(() => normalizeGamificationState());
  const [activeView, setActiveView] = useState<GamificationViewTab>("showcase");
  const [busyBadgeId, setBusyBadgeId] = useState<BandMemberBadgeId | null>(null);
  const [activePopup, setActivePopup] = useState<UnlockPopupPayload | null>(null);
  const [syncNote, setSyncNote] = useState<string>("");

  // Support direct deep-links like /profile?tab=map or /profile#gamification-map
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "map" || window.location.hash === "#gamification-map") {
      queueMicrotask(() => setActiveView("map"));
    }
  }, []);

  // Hydrate gamification progress from Neon Postgres (/api/gamification) with localStorage fallback
  useEffect(() => {
    if (!ready) return;
    let active = true;
    const controller = new AbortController();

    async function hydrate() {
      const local = loadLocalGamificationState(window.localStorage, userScope);
      if (active) setState(local);

      if (!userScope) return;
      try {
        const res = await fetch("/api/gamification", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok || !active) return;
        const data = (await res.json()) as { progress?: GamificationProgressState };
        if (data.progress && active) {
          const normalized = saveLocalGamificationState(data.progress, window.localStorage, userScope);
          setState(normalized);
        }
      } catch {
        /* retain local fallback when offline */
      }
    }

    void hydrate();
    return () => {
      active = false;
      controller.abort();
    };
  }, [ready, userScope]);

  const handleSetArtStyle = useCallback(
    async (artStyle: EmblemArtStyle) => {
      const next = saveLocalGamificationState(
        { ...state, preferredArtStyle: artStyle },
        window.localStorage,
        userScope,
      );
      setState(next);

      if (!userScope) return;
      try {
        await fetch("/api/gamification", {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "set_art_style", artStyle }),
        });
      } catch {
        /* local preference already persisted */
      }
    },
    [state, userScope],
  );

  const handleUnlockBadge = useCallback(
    async (badgeId: BandMemberBadgeId) => {
      if (state.unlockedBadgeIds.includes(badgeId) || busyBadgeId) return;
      setBusyBadgeId(badgeId);
      setSyncNote("");

      const optimistic = applyBadgeUnlock(state, badgeId);
      let resolved: GamificationUnlockResult = optimistic;

      if (userScope) {
        try {
          const res = await fetch("/api/gamification", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "unlock_badge", badgeId }),
          });
          if (res.ok) {
            const data = (await res.json()) as Partial<GamificationUnlockResult> & {
              progress?: GamificationProgressState;
            };
            if (data.progress) {
              resolved = {
                progress: normalizeGamificationState(data.progress),
                newlyUnlockedBadges: data.newlyUnlockedBadges ?? optimistic.newlyUnlockedBadges,
                newlyUnlockedTrophies: data.newlyUnlockedTrophies ?? optimistic.newlyUnlockedTrophies,
                xpEarned: data.xpEarned ?? optimistic.xpEarned,
                previousLevel: data.previousLevel ?? optimistic.previousLevel,
                currentLevel: data.currentLevel ?? optimistic.currentLevel,
                leveledUp: Boolean(data.leveledUp),
              };
              setSyncNote("Badge & XP saved to Neon PostgreSQL.");
            }
          }
        } catch {
          setSyncNote("Badge saved locally on this device.");
        }
      } else {
        setSyncNote("Badge unlocked on this device (sign in to sync to Neon PostgreSQL).");
      }

      const persisted = saveLocalGamificationState(resolved.progress, window.localStorage, userScope);
      setState(persisted);
      setBusyBadgeId(null);

      if (resolved.newlyUnlockedBadges.length > 0 || resolved.newlyUnlockedTrophies.length > 0) {
        setActivePopup({
          badgeIds: resolved.newlyUnlockedBadges,
          trophyIds: resolved.newlyUnlockedTrophies,
          xpEarned: resolved.xpEarned,
          leveledUp: resolved.leveledUp,
          newLevel: resolved.currentLevel,
          artStyle: persisted.preferredArtStyle,
        });
      }
    },
    [busyBadgeId, state, userScope],
  );

  const { levelProgress, preferredArtStyle, unlockedBadgeIds, unlockedTrophyIds } = state;

  return (
    <section
      className="gamification-showcase-section"
      aria-labelledby="gamification-showcase-heading"
      data-testid="gamification-showcase"
    >
      <div className="gamification-hero-card sh-card">
        <div className="gamification-hero-top">
          <div>
            <p className="eyebrow">CW-1120 · BAND BADGE SHOWCASE &amp; XP MASTERY</p>
            <h2 id="gamification-showcase-heading">
              Level {levelProgress.level} · {levelProgress.title}
            </h2>
            <p className="group-hint">{levelProgress.tagline}</p>
          </div>
          <div className="gamification-hero-pills">
            <span className="sh-status-badge tone-green" data-testid="gamification-xp-total">
              {levelProgress.totalXp.toLocaleString()} XP
            </span>
            <span className="sh-status-badge tone-honey" data-testid="gamification-badge-count">
              {unlockedBadgeIds.length} / 12 Badges
            </span>
            <span className="sh-status-badge tone-terracotta" data-testid="gamification-trophy-count">
              {unlockedTrophyIds.length} / 2 Statues
            </span>
          </div>
        </div>

        {/* XP Level Threshold Progress Bar (Novice -> Mothership Maestro) */}
        <div className="gamification-xp-bar-wrap">
          <div className="gamification-xp-bar-labels">
            <strong data-testid="gamification-current-level">
              Lvl {levelProgress.level}: {levelProgress.title}
            </strong>
            <small data-testid="gamification-next-level">
              {levelProgress.isMaxLevel
                ? "Max Rank Achieved — Mothership Maestro ★"
                : `${levelProgress.xpToNext.toLocaleString()} XP to Level ${levelProgress.level + 1} (${levelProgress.nextLevelTitle})`}
            </small>
          </div>
          <div
            className="habit-progress-track"
            role="progressbar"
            aria-label="XP level progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={levelProgress.progressPct}
          >
            <span className="habit-progress-fill" style={{ width: `${levelProgress.progressPct}%` }} />
          </div>
          <div className="gamification-level-ladder" data-testid="gamification-level-ladder">
            {XP_LEVELS.map((lvl) => {
              const reached = levelProgress.totalXp >= lvl.minXp;
              const isCurrent = levelProgress.level === lvl.level;
              return (
                <div
                  key={lvl.level}
                  className={`gamification-level-step${reached ? " is-reached" : ""}${isCurrent ? " is-current" : ""}`}
                  data-testid={`xp-level-step-${lvl.level}`}
                >
                  <span className="gamification-level-num">L{lvl.level}</span>
                  <strong>{lvl.title}</strong>
                  <small>{lvl.minXp.toLocaleString()} XP</small>
                </div>
              );
            })}
          </div>
        </div>

        {/* Dedicated CW-1120 View Switcher: Badge Showcase | Gamification Map */}
        <div className="gamification-view-tabs" role="tablist" aria-label="Gamification views">
          <button
            type="button"
            role="tab"
            aria-selected={activeView === "showcase"}
            className={activeView === "showcase" ? "gamification-view-tab active" : "gamification-view-tab"}
            data-testid="gamification-tab-showcase"
            onClick={() => setActiveView("showcase")}
          >
            Badge Showcase ({unlockedBadgeIds.length}/12)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === "map"}
            className={activeView === "map" ? "gamification-view-tab active" : "gamification-view-tab"}
            data-testid="gamification-tab-map"
            onClick={() => setActiveView("map")}
          >
            Gamification Map · Acts I &amp; II
          </button>
        </div>

        {/* 16-Bit Pixel Art vs Vector Headshot Style Toggle */}
        <div className="gamification-controls-row">
          <div className="gamification-art-toggle" role="group" aria-label="Emblem artwork mode">
            <button
              type="button"
              className={preferredArtStyle === "pixel" ? "fitness-sync-chip selected" : "fitness-sync-chip"}
              aria-pressed={preferredArtStyle === "pixel"}
              data-testid="gamification-art-toggle-pixel"
              onClick={() => void handleSetArtStyle("pixel")}
            >
              16-Bit Pixel Art
            </button>
            <button
              type="button"
              className={preferredArtStyle === "vector" ? "fitness-sync-chip selected" : "fitness-sync-chip"}
              aria-pressed={preferredArtStyle === "vector"}
              data-testid="gamification-art-toggle-vector"
              onClick={() => void handleSetArtStyle("vector")}
            >
              Vector Headshots
            </button>
          </div>
          {syncNote && (
            <small className="gamification-sync-note" aria-live="polite" data-testid="gamification-sync-note">
              {syncNote}
            </small>
          )}
        </div>
      </div>

      {activeView === "map" ? (
        <GamificationMap
          state={state}
          artStyle={preferredArtStyle}
          busyBadgeId={busyBadgeId}
          onUnlockBadge={(badgeId) => void handleUnlockBadge(badgeId)}
        />
      ) : (
        /* Band Rosters & 3D Metallic Statue Trophy Showcase */
        BAND_ROSTERS.map((roster) => {
          const unlockedInBand = roster.members.filter((m) => unlockedBadgeIds.includes(m.id)).length;
          const trophyUnlocked = unlockedTrophyIds.includes(roster.trophyId);

          return (
            <div
              key={roster.id}
              className="gamification-band-panel sh-card"
              data-testid={`band-roster-${roster.id}`}
            >
              <div className="gamification-band-head">
                <div>
                  <p className="eyebrow">
                    ACT {roster.actNumber === 1 ? "I" : "II"} · BAND ROSTER · {unlockedInBand} / {roster.members.length} COLLECTED
                  </p>
                  <h3>{roster.name}</h3>
                  <p className="group-hint">
                    {roster.subtitle} · Finale Venue: <strong>{roster.venue.name}</strong>
                  </p>
                </div>
                <span
                  className={trophyUnlocked ? "sh-status-badge tone-green" : "sh-status-badge tone-honey"}
                >
                  {trophyUnlocked ? "Roster Complete ★" : `${roster.members.length - unlockedInBand} remaining`}
                </span>
              </div>

              <div className="gamification-roster-grid" data-testid={`band-grid-${roster.id}`}>
                {roster.members.map((member) => {
                  const isUnlocked = unlockedBadgeIds.includes(member.id);
                  const isBusy = busyBadgeId === member.id;
                  return (
                    <div
                      key={member.id}
                      className={`gamification-badge-card${isUnlocked ? " is-unlocked" : " is-locked"}`}
                      data-testid={`badge-card-${member.id}`}
                      data-unlocked={isUnlocked ? "true" : "false"}
                    >
                      <BandMemberEmblem
                        memberId={member.id}
                        name={member.name}
                        artStyle={preferredArtStyle}
                        unlocked={isUnlocked}
                        accentHex={member.accentHex}
                        bgHex={member.bgHex}
                      />
                      <div className="gamification-badge-body">
                        <span className="module-tag">{member.wellnessPillar.toUpperCase()}</span>
                        <h4>{member.name}</h4>
                        <small className="gamification-badge-role">{member.instrumentRole}</small>
                        <p className="gamification-badge-criteria">{member.unlockCriteria}</p>
                      </div>
                      <div className="gamification-badge-footer">
                        <span className="gamification-xp-chip">+{member.xpReward} XP</span>
                        {isUnlocked ? (
                          <span className="gamification-unlocked-pill">Unlocked ✓</span>
                        ) : (
                          <button
                            type="button"
                            className="secondary-button compact-log-btn"
                            data-testid={`unlock-badge-${member.id}`}
                            disabled={Boolean(busyBadgeId)}
                            onClick={() => void handleUnlockBadge(member.id)}
                          >
                            {isBusy ? "Unlocking..." : "Claim badge ★"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <MetallicStatueTrophy
                roster={roster}
                unlockedCount={unlockedInBand}
                unlocked={trophyUnlocked}
              />
            </div>
          );
        })
      )}

      <BadgeUnlockPopup unlock={activePopup} onClose={() => setActivePopup(null)} />
    </section>
  );
}
