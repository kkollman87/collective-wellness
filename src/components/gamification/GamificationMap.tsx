"use client";

import { useState } from "react";
import {
  BAND_ROSTERS,
  computeGamificationActs,
  type BandMemberBadgeId,
  type EmblemArtStyle,
  type GamificationProgressState,
} from "../../lib/gamification";
import BandMemberEmblem from "./BandMemberEmblem";
import MetallicStatueTrophy from "./MetallicStatueTrophy";
import VenueBackdrop25D from "./VenueBackdrop25D";

export type GamificationMapProps = {
  state: GamificationProgressState;
  artStyle: EmblemArtStyle;
  busyBadgeId: BandMemberBadgeId | null;
  onUnlockBadge: (badgeId: BandMemberBadgeId) => void;
};

type ActFilter = "all" | 1 | 2;

export default function GamificationMap({
  state,
  artStyle,
  busyBadgeId,
  onUnlockBadge,
}: GamificationMapProps) {
  const [actFilter, setActFilter] = useState<ActFilter>("all");
  const acts = computeGamificationActs(state);
  const act1Summary = acts[0];
  const act2Summary = acts[1];

  const visibleRosters =
    actFilter === "all"
      ? BAND_ROSTERS
      : BAND_ROSTERS.filter((roster) => roster.actNumber === actFilter);

  return (
    <div className="gamification-map-view" data-testid="gamification-map-view">
      {/* Sequential Two-Act Overview Bar */}
      <div className="gamification-map-header sh-card">
        <div className="gamification-map-header-top">
          <div>
            <p className="eyebrow">CW-1120 · TWO-ACT SEQUENTIAL TOUR MAP</p>
            <h3>Collect Every Band Legend to Reach Each 2.5D HD 16-Bit Venue Finale</h3>
            <p className="group-hint">
              Complete Act I (Grateful Tread) to headline <strong>Rep Rocks Amphitheatre</strong>, then launch into Act II
              (Parliament-Funkercise) to land at <strong>The Houston Summit: Mothership Gym-nection</strong>.
            </p>
          </div>
          <div className="gamification-act-filter" role="group" aria-label="Filter Gamification Map acts">
            <button
              type="button"
              className={actFilter === "all" ? "fitness-sync-chip selected" : "fitness-sync-chip"}
              aria-pressed={actFilter === "all"}
              data-testid="map-filter-all"
              onClick={() => setActFilter("all")}
            >
              Both Acts (I &amp; II)
            </button>
            <button
              type="button"
              className={actFilter === 1 ? "fitness-sync-chip selected" : "fitness-sync-chip"}
              aria-pressed={actFilter === 1}
              data-testid="map-filter-act-1"
              onClick={() => setActFilter(1)}
            >
              Act I · {act1Summary.collectedCount}/{act1Summary.totalCount}
            </button>
            <button
              type="button"
              className={actFilter === 2 ? "fitness-sync-chip selected" : "fitness-sync-chip"}
              aria-pressed={actFilter === 2}
              data-testid="map-filter-act-2"
              onClick={() => setActFilter(2)}
            >
              Act II · {act2Summary.collectedCount}/{act2Summary.totalCount}
            </button>
          </div>
        </div>

        <div className="gamification-act-stepper" data-testid="gamification-act-stepper">
          <div className={`gamification-act-pill${act1Summary.venueReached ? " is-complete" : " is-active"}`}>
            <span className="gamification-act-tag">ACT I</span>
            <strong>Grateful Tread → {act1Summary.venue.name}</strong>
            <small>
              {act1Summary.venueReached
                ? "Venue Reached ★ 3D Gold Statue Unlocked"
                : `${act1Summary.collectedCount}/${act1Summary.totalCount} members collected`}
            </small>
          </div>
          <span className="gamification-act-arrow" aria-hidden="true">→</span>
          <div
            className={`gamification-act-pill${act2Summary.venueReached ? " is-complete" : act1Summary.venueReached ? " is-active" : ""}`}
          >
            <span className="gamification-act-tag">ACT II</span>
            <strong>Parliament-Funkercise → {act2Summary.venue.name}</strong>
            <small>
              {act2Summary.venueReached
                ? "Venue Reached ★ 3D Chrome Statue Unlocked"
                : `${act2Summary.collectedCount}/${act2Summary.totalCount} members collected`}
            </small>
          </div>
        </div>
      </div>

      {/* Sequential Act Maps */}
      {visibleRosters.map((roster, rosterIndex) => {
        const collectedCount = roster.members.filter((m) => state.unlockedBadgeIds.includes(m.id)).length;
        const venueUnlocked = state.unlockedTrophyIds.includes(roster.trophyId);
        const pct = Math.round((collectedCount / roster.members.length) * 100);
        const isActOne = roster.actNumber === 1;

        return (
          <div key={roster.id} className="gamification-act-block">
            <section
              className={`gamification-map-act-card act-${roster.actNumber}${venueUnlocked ? " is-venue-unlocked" : ""}`}
              data-testid={`gamification-map-act-${roster.actNumber}`}
              aria-label={roster.actTitle}
            >
              <div className="gamification-map-act-head">
                <div>
                  <p className="eyebrow">
                    ACT {roster.actNumber === 1 ? "I" : "II"} · {roster.name.toUpperCase()}
                  </p>
                  <h4>{roster.actTitle}</h4>
                  <p className="group-hint">{roster.actSubtitle}</p>
                </div>
                <div className="gamification-map-act-badges">
                  <span
                    className={venueUnlocked ? "sh-status-badge tone-green" : "sh-status-badge tone-honey"}
                    data-testid={`map-act-${roster.actNumber}-status`}
                  >
                    {venueUnlocked
                      ? `${roster.venue.name} Reached ★`
                      : `${collectedCount} / ${roster.members.length} Stops Cleared`}
                  </span>
                </div>
              </div>

              <div
                className="habit-progress-track"
                role="progressbar"
                aria-label={`Act ${roster.actNumber} badge map progress`}
                aria-valuemin={0}
                aria-valuemax={roster.members.length}
                aria-valuenow={collectedCount}
              >
                <span className="habit-progress-fill" style={{ width: `${pct}%` }} />
              </div>

              {/* Winding 2.5D 16-Bit Trail Nodes (Stops 1..6 -> Venue Finale) */}
              <ol
                className="gamification-map-trail"
                data-testid={`map-trail-act-${roster.actNumber}`}
              >
                {roster.members.map((member, stopIdx) => {
                  const isCollected = state.unlockedBadgeIds.includes(member.id);
                  const isBusy = busyBadgeId === member.id;
                  return (
                    <li
                      key={member.id}
                      className={`gamification-map-node${isCollected ? " is-collected" : " is-locked"}`}
                      data-testid={`map-node-${member.id}`}
                      data-collected={isCollected ? "true" : "false"}
                    >
                      <span className="gamification-map-stop-num">
                        Stop {stopIdx + 1}
                      </span>
                      <BandMemberEmblem
                        memberId={member.id}
                        name={member.name}
                        artStyle={artStyle}
                        unlocked={isCollected}
                        accentHex={member.accentHex}
                        bgHex={member.bgHex}
                        size={64}
                      />
                      <strong className="gamification-map-node-name">{member.name}</strong>
                      <small className="gamification-map-node-pillar">{member.wellnessPillar}</small>
                      {isCollected ? (
                        <span className="gamification-unlocked-pill">Collected ✓</span>
                      ) : (
                        <button
                          type="button"
                          className="secondary-button compact-log-btn"
                          data-testid={`map-unlock-${member.id}`}
                          disabled={Boolean(busyBadgeId)}
                          onClick={() => onUnlockBadge(member.id)}
                        >
                          {isBusy ? "Unlocking..." : "Claim Stop ★"}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ol>

              {/* Act Finale Venue — 2.5D HD 16-Bit Pun-Named Venue + 3D Metallic 6-Member Statue */}
              <div
                className="gamification-map-finale"
                data-testid={`map-finale-act-${roster.actNumber}`}
              >
                <div className="gamification-map-finale-banner">
                  <div>
                    <span className="eyebrow">
                      ACT {roster.actNumber === 1 ? "I" : "II"} FINALE VENUE · {roster.venue.styleLabel.toUpperCase()}
                    </span>
                    <h5 data-testid={`map-venue-name-act-${roster.actNumber}`}>{roster.venue.name}</h5>
                    <p className="group-hint">
                      {roster.venue.description} <em>(Tour sister stop: {roster.venue.alternatePunName})</em>
                    </p>
                  </div>
                </div>

                {venueUnlocked ? (
                  <MetallicStatueTrophy
                    roster={roster}
                    unlockedCount={collectedCount}
                    unlocked
                  />
                ) : (
                  <div className="gamification-map-locked-venue">
                    <VenueBackdrop25D venue={roster.venue} unlocked={false} variant="map-finale" />
                    <div className="gamification-map-locked-caption">
                      <strong>
                        Collect {roster.members.length - collectedCount} more{" "}
                        {isActOne ? "Grateful Tread" : "Parliament-Funkercise"} badge
                        {roster.members.length - collectedCount === 1 ? "" : "s"} to unlock {roster.venue.name}
                      </strong>
                      <small>
                        Unlocks the 3D {roster.trophyFinish === "gold" ? "Burnished Gold" : "Polished Chrome"} 6-member
                        full-band statue (+{roster.trophyBonusXp} XP) over this 2.5D HD 16-bit venue backdrop!
                      </small>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {actFilter === "all" && rosterIndex === 0 && (
              <div className="gamification-map-act-bridge" data-testid="gamification-map-act-connector">
                <span>
                  {act1Summary.venueReached
                    ? "✦ Act I Headline Complete at Rep Rocks Amphitheatre · Continuing to Act II: Parliament-Funkercise ✦"
                    : "↓ Sequential Tour Progression · Act I (Rep Rocks Amphitheatre) → Act II (Mothership Gym-nection) ↓"}
                </span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
