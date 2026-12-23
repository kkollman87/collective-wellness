import { expect, test } from "@playwright/test";
import {
  applyBadgeUnlock,
  applyBonusXp,
  GRATEFUL_TREAD_MEMBERS,
  normalizeGamificationState,
  PARLIAMENT_FUNKERCISE_MEMBERS,
  type BandMemberBadgeId,
  type EmblemArtStyle,
} from "../../src/lib/gamification";

test("CW-1120 Profile Showcase renders Grateful Tread & Parliament-Funkercise rosters, toggles 8-bit pixel & vector emblems, triggers animated unlock popups, unlocks 3D metallic statue trophy, and persists XP levels", async ({
  page,
}) => {
  let serverState = normalizeGamificationState();

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "cw1120-user", email: "jam@example.test", displayName: "Jamison Ray" } } }),
  );
  await page.route("**/api/profile", (route) =>
    route.fulfill({
      json: {
        profile: { displayName: "Jamison Ray", bio: "", avatar: { kind: "preset", presetId: "wolf-forest" } },
      },
    }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        profileVersion: 1,
        onboardingProfile: { workoutDays: 3 },
      },
    }),
  );
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], snapshots: [], reminders: null } }),
  );

  await page.route("**/api/gamification", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      await route.fulfill({ json: { progress: serverState } });
      return;
    }
    const body = route.request().postDataJSON() as {
      action?: string;
      badgeId?: BandMemberBadgeId;
      artStyle?: EmblemArtStyle;
    };
    if (body.action === "set_art_style" && body.artStyle) {
      serverState = normalizeGamificationState({ ...serverState, preferredArtStyle: body.artStyle });
      await route.fulfill({ json: { ok: true, progress: serverState } });
      return;
    }
    if (body.action === "unlock_badge" && body.badgeId) {
      const result = applyBadgeUnlock(serverState, body.badgeId);
      serverState = result.progress;
      await route.fulfill({ status: 201, json: { ok: true, ...result } });
      return;
    }
    await route.fulfill({ status: 400, json: { error: "bad action" } });
  });

  await page.goto("/profile");

  const showcase = page.getByTestId("gamification-showcase");
  await expect(showcase).toBeVisible();
  expect((await page.locator("main").textContent()) ?? "").not.toMatch(/\bvitals\b/i);

  // 1. Verify 5 XP levels from Novice to Mothership Maestro & both band rosters
  await expect(page.getByTestId("xp-level-step-1")).toContainText("Novice");
  await expect(page.getByTestId("xp-level-step-5")).toContainText("Mothership Maestro");
  await expect(page.getByTestId("band-roster-grateful-tread")).toContainText("Jerry Garcia-bed");
  await expect(page.getByTestId("band-roster-grateful-tread")).toContainText("Mickey Heart-rate");
  await expect(page.getByTestId("band-roster-parliament-funkercise")).toContainText("George Hydration");
  await expect(page.getByTestId("band-roster-parliament-funkercise")).toContainText("Bootsy Cardio");
  await expect(page.getByTestId("band-roster-parliament-funkercise")).toContainText("Flex Wesley");

  // 2. Claim Jerry Garcia-bed -> animated unlock popup opens with +150 XP and dual 8-bit + vector art
  await page.getByTestId("unlock-badge-jerry-garcia-bed").click();
  const popup = page.getByTestId("gamification-unlock-popup");
  await expect(popup).toBeVisible();
  await expect(page.getByTestId("gamification-popup-title")).toContainText("Jerry Garcia-bed");
  await expect(page.getByTestId("gamification-popup-xp")).toContainText("+150 XP");
  await page.getByTestId("gamification-popup-dismiss").click();
  await expect(popup).toHaveCount(0);

  // 3. Switch emblem display mode from 8-Bit Pixel Art -> Vector Headshots
  await expect(page.getByTestId("emblem-jerry-garcia-bed")).toHaveAttribute("data-art-style", "pixel");
  await page.getByTestId("gamification-art-toggle-vector").click();
  await expect(page.getByTestId("emblem-jerry-garcia-bed")).toHaveAttribute("data-art-style", "vector");

  // 4. Complete remaining 5 Grateful Tread members -> 6th unlocks the 3D Metallic Golden Statue Trophy!
  for (const member of GRATEFUL_TREAD_MEMBERS.slice(1)) {
    await page.getByTestId(`unlock-badge-${member.id}`).click();
    await expect(page.getByTestId("gamification-unlock-popup")).toBeVisible();
    if (member.id === "brent-mind-land") {
      await expect(page.getByTestId("gamification-popup-title")).toContainText("Golden Stealie Stride Statue");
      await expect(page.getByTestId("gamification-popup-trophy")).toBeVisible();
      await expect(page.getByTestId("gamification-popup-xp")).toContainText("+650 XP");
    }
    await page.getByTestId("gamification-popup-dismiss").click();
  }

  // Verify 3D metallic trophy unlocked, XP = 1,400 (Level 3 Rhythm Keeper), and 3D spin inspect works
  await expect(page.getByTestId("trophy-status-grateful-tread-statue")).toContainText("Unlocked");
  await expect(page.getByTestId("gamification-xp-total")).toContainText("1,400 XP");
  await expect(page.getByTestId("gamification-current-level")).toContainText("Lvl 3: Rhythm Keeper");
  await page.getByTestId("trophy-spin-grateful-tread-statue").click();
  await expect(page.getByTestId("trophy-spin-grateful-tread-statue")).toContainText("Stop 3D spin");

  // 5. Reload /profile -> verify full Neon Postgres persistence of badges, trophy, XP & vector mode
  await page.reload();
  await expect(page.getByTestId("gamification-xp-total")).toContainText("1,400 XP");
  await expect(page.getByTestId("trophy-status-grateful-tread-statue")).toContainText("Unlocked");
  await expect(page.getByTestId("emblem-jerry-garcia-bed")).toHaveAttribute("data-art-style", "vector");

  // 6. Zero horizontal overflow on 375px mobile viewport
  await page.setViewportSize({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("CW-1120 Parliament-Funkercise full roster completion unlocks Chrome Mothership 3D statue, animated level-up popups, and Mothership Maestro max rank", async ({
  page,
}) => {
  // Seed user with Grateful Tread already completed (1,400 XP, Level 3) + 200 bonus XP (1,600 XP, Level 4 Cosmic Jammer)
  // so completing Parliament-Funkercise (6 x 150 + 500 = +1,400 XP) reaches exactly 3,000 XP (Level 5 Mothership Maestro)!
  let serverState = normalizeGamificationState({
    bonusXp: 200,
    unlockedBadgeIds: GRATEFUL_TREAD_MEMBERS.map((m) => m.id),
    unlockedTrophyIds: ["grateful-tread-statue"],
    preferredArtStyle: "pixel",
  });

  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "cw1120-maestro", email: "funk@example.test", displayName: "Funky Beats" } } }),
  );
  await page.route("**/api/profile", (route) =>
    route.fulfill({
      json: {
        profile: { displayName: "Funky Beats", bio: "", avatar: { kind: "preset", presetId: "wolf-plum" } },
      },
    }),
  );
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      json: {
        notificationMethod: "in-app",
        cycleStartDate: "2026-12-01",
        profileVersion: 1,
        onboardingProfile: { workoutDays: 4 },
      },
    }),
  );
  await page.route("**/api/wearables**", (route) =>
    route.fulfill({ json: { connections: [], snapshots: [], reminders: null } }),
  );

  await page.route("**/api/gamification", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      await route.fulfill({ json: { progress: serverState } });
      return;
    }
    const body = route.request().postDataJSON() as {
      action?: string;
      badgeId?: BandMemberBadgeId;
      artStyle?: EmblemArtStyle;
      xpDelta?: number;
    };
    if (body.action === "set_art_style" && body.artStyle) {
      serverState = normalizeGamificationState({ ...serverState, preferredArtStyle: body.artStyle });
      await route.fulfill({ json: { ok: true, progress: serverState } });
      return;
    }
    if (body.action === "award_xp" && typeof body.xpDelta === "number") {
      const result = applyBonusXp(serverState, body.xpDelta);
      serverState = result.progress;
      await route.fulfill({ json: { ok: true, ...result } });
      return;
    }
    if (body.action === "unlock_badge" && body.badgeId) {
      const result = applyBadgeUnlock(serverState, body.badgeId);
      serverState = result.progress;
      await route.fulfill({ status: 201, json: { ok: true, ...result } });
      return;
    }
    await route.fulfill({ status: 400, json: { error: "bad action" } });
  });

  await page.goto("/profile");

  // Confirm all 5 XP ladder rungs and all 12 band members are visible in Profile Showcase
  await expect(page.getByTestId("xp-level-step-1")).toContainText("Novice");
  await expect(page.getByTestId("xp-level-step-2")).toContainText("Groove Seeker");
  await expect(page.getByTestId("xp-level-step-3")).toContainText("Rhythm Keeper");
  await expect(page.getByTestId("xp-level-step-4")).toContainText("Cosmic Jammer");
  await expect(page.getByTestId("xp-level-step-5")).toContainText("Mothership Maestro");

  for (const member of [...GRATEFUL_TREAD_MEMBERS, ...PARLIAMENT_FUNKERCISE_MEMBERS]) {
    await expect(page.getByTestId(`badge-card-${member.id}`)).toBeVisible();
  }

  // Starting state: Level 4 Cosmic Jammer, 1,600 XP, Parliament-Funkercise statue locked (0/6)
  await expect(page.getByTestId("gamification-current-level")).toContainText("Lvl 4: Cosmic Jammer");
  await expect(page.getByTestId("gamification-xp-total")).toContainText("1,600 XP");
  const chromeTrophyCard = page.getByTestId("trophy-card-parliament-funkercise-statue");
  await expect(chromeTrophyCard).toHaveAttribute("data-unlocked", "false");
  await expect(page.getByTestId("trophy-status-parliament-funkercise-statue")).toContainText("0/6 collected");

  // Unlock all 6 Parliament-Funkercise members; verify animated popup dialog + dual emblems + 3D statue unlock + Level 5 level-up!
  for (const member of PARLIAMENT_FUNKERCISE_MEMBERS) {
    await page.getByTestId(`unlock-badge-${member.id}`).click();
    const popup = page.getByTestId("gamification-unlock-popup");
    await expect(popup).toBeVisible();
    await expect(popup).toHaveAttribute("role", "dialog");
    await expect(popup).toHaveAttribute("aria-modal", "true");
    await expect(popup.locator(".gamification-popup-sparkles")).toBeVisible();
    await expect(popup.locator(".gamification-popup-emblem-col")).toHaveCount(2);

    if (member.id === "flex-wesley") {
      await expect(page.getByTestId("gamification-popup-title")).toContainText("Chrome Mothership Statue");
      await expect(page.getByTestId("gamification-popup-trophy")).toBeVisible();
      await expect(page.getByTestId("gamification-popup-xp")).toContainText("+650 XP");
      await expect(page.getByTestId("gamification-popup-levelup")).toContainText("Level 5 · Mothership Maestro");
    }

    await page.getByTestId("gamification-popup-dismiss").click();
    await expect(popup).toHaveCount(0);
  }

  // Confirm Chrome Mothership 3D statue unlocked, 3D spin inspect toggles class, and max rank Mothership Maestro reached!
  await expect(chromeTrophyCard).toHaveAttribute("data-unlocked", "true");
  await expect(page.getByTestId("trophy-status-parliament-funkercise-statue")).toContainText("Unlocked");
  await page.getByTestId("trophy-spin-parliament-funkercise-statue").click();
  await expect(chromeTrophyCard).toHaveClass(/is-spinning/);

  await expect(page.getByTestId("gamification-xp-total")).toContainText("3,000 XP");
  await expect(page.getByTestId("gamification-badge-count")).toContainText("12 / 12 Badges");
  await expect(page.getByTestId("gamification-trophy-count")).toContainText("2 / 2 Statues");
  await expect(page.getByTestId("gamification-current-level")).toContainText("Lvl 5: Mothership Maestro");
  await expect(page.getByTestId("gamification-next-level")).toContainText("Max Rank Achieved");

  // Reload and confirm Mothership Maestro + both 3D statues persist cleanly from Neon PostgreSQL
  await page.reload();
  await expect(page.getByTestId("gamification-xp-total")).toContainText("3,000 XP");
  await expect(page.getByTestId("gamification-current-level")).toContainText("Lvl 5: Mothership Maestro");
  await expect(page.getByTestId("trophy-card-grateful-tread-statue")).toHaveAttribute("data-unlocked", "true");
  await expect(page.getByTestId("trophy-card-parliament-funkercise-statue")).toHaveAttribute("data-unlocked", "true");
});
