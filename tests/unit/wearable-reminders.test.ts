import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  DEFAULT_WEARABLE_REMINDER_STATE,
  evaluateWearableReminderOnAppOpen,
  type WearableReminderState,
} from "../../src/lib/wearable-reminders";
import type { WearableConnectionRecord } from "../../src/lib/wearable-partners";

type ReminderDbRow = {
  user_id: string;
  app_open_count: number;
  wearable_prompt_shown_first: boolean;
  wearable_reminders_disabled: boolean;
  last_prompt_open_count: number;
  updated_at: string;
};

type ConnDbRow = {
  user_id: string;
  device_name: string;
  partner_app: string;
  sync_method: string;
  status: string;
  updated_at: string;
};

const db = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000777" as string | null,
  onboardingProfile: {
    hardware: ["Garmin Connect", "Oura Ring"],
    customWearables: [],
  } as Record<string, unknown> | null,
  connections: new Map<string, ConnDbRow>(),
  reminders: new Map<string, ReminderDbRow>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (db.sessionUserId ? { value: "valid-token" } : undefined),
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && db.sessionUserId ? { sub: db.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.join("?").replace(/\s+/g, " ").trim();

    if (query.startsWith("CREATE TABLE IF NOT EXISTS") || query.startsWith("ALTER TABLE")) {
      return [];
    }

    if (query.includes("FROM user_settings") && query.startsWith("SELECT")) {
      return db.onboardingProfile ? [{ onboarding_profile: db.onboardingProfile }] : [];
    }

    if (query.includes("FROM wearable_connections") && query.startsWith("SELECT")) {
      const userId = String(values[0]);
      return [...db.connections.values()].filter((row) => row.user_id === userId);
    }

    if (query.startsWith("INSERT INTO wearable_connections")) {
      const [userId, deviceName, partnerApp, syncMethod, status] = values as [
        string,
        string,
        string,
        string,
        string,
      ];
      const row: ConnDbRow = {
        user_id: userId,
        device_name: deviceName,
        partner_app: partnerApp,
        sync_method: syncMethod,
        status,
        updated_at: "2026-12-16T23:30:00.000Z",
      };
      db.connections.set(`${userId}:${deviceName}`, row);
      return [row];
    }

    if (query.includes("FROM wearable_reminder_state") && query.startsWith("SELECT")) {
      const userId = String(values[0]);
      const row = db.reminders.get(userId);
      return row ? [row] : [];
    }

    if (query.startsWith("INSERT INTO wearable_reminder_state")) {
      const [userId, appOpenCount, shownFirst, disabled, lastPrompt] = values as [
        string,
        number,
        boolean,
        boolean,
        number,
      ];
      const row: ReminderDbRow = {
        user_id: userId,
        app_open_count: appOpenCount,
        wearable_prompt_shown_first: shownFirst,
        wearable_reminders_disabled: disabled,
        last_prompt_open_count: lastPrompt,
        updated_at: "2026-12-16T23:30:00.000Z",
      };
      db.reminders.set(userId, row);
      return [row];
    }

    return [];
  },
}));

import { GET as getReminders, PATCH as patchReminders, POST as postReminders } from "../../src/app/api/wearables/reminders/route";
import { POST as postWearables } from "../../src/app/api/wearables/route";

describe("Wearable connection reminder workflow (first-entry, 5-opening cadence, all-connected stop, and opt-out)", () => {
  beforeEach(() => {
    db.sessionUserId = "00000000-0000-4000-8000-000000000777";
    db.connections.clear();
    db.reminders.clear();
  });

  test("pure cadence evaluator triggers on first entry, every 5 app openings, stops when all connected, and honors opt-out", () => {
    const unconnected: WearableConnectionRecord[] = [
      {
        deviceName: "Garmin Connect",
        partnerApp: "Garmin Connect",
        partnerUrl: "https://connect.garmin.com/modern/",
        syncMethod: "OAuth/API",
        status: "not_connected",
        supported: true,
        unsupportedAlert: null,
        updatedAt: null,
      },
    ];

    // Open 1: first entry -> prompts
    let state: WearableReminderState = { ...DEFAULT_WEARABLE_REMINDER_STATE };
    const open1 = evaluateWearableReminderOnAppOpen(state, unconnected);
    expect(open1.shouldPrompt).toBe(true);
    expect(open1.nextState).toMatchObject({
      appOpenCount: 1,
      wearablePromptShownFirst: true,
      lastPromptOpenCount: 1,
      wearableRemindersDisabled: false,
    });
    state = open1.nextState;

    // Opens 2..5 -> do NOT prompt
    for (let open = 2; open <= 5; open++) {
      const res = evaluateWearableReminderOnAppOpen(state, unconnected);
      expect(res.shouldPrompt, `open ${open}`).toBe(false);
      expect(res.nextState.appOpenCount).toBe(open);
      state = res.nextState;
    }

    // Open 6 (5 openings after 1) -> re-prompts!
    const open6 = evaluateWearableReminderOnAppOpen(state, unconnected);
    expect(open6.shouldPrompt).toBe(true);
    expect(open6.nextState).toMatchObject({ appOpenCount: 6, lastPromptOpenCount: 6 });
    state = open6.nextState;

    // All connected -> stops immediately even at open 11
    const allConnected: WearableConnectionRecord[] = [{ ...unconnected[0], status: "connected" }];
    for (let open = 7; open <= 11; open++) {
      const res = evaluateWearableReminderOnAppOpen(state, allConnected);
      expect(res.shouldPrompt, `all-connected open ${open}`).toBe(false);
      state = res.nextState;
    }

    // Opt-out -> never prompts even with unconnected wearables
    const disabledState: WearableReminderState = {
      appOpenCount: 10,
      wearablePromptShownFirst: true,
      wearableRemindersDisabled: true,
      lastPromptOpenCount: 1,
      updatedAt: null,
    };
    const afterOptOut = evaluateWearableReminderOnAppOpen(disabledState, unconnected);
    expect(afterOptOut.shouldPrompt).toBe(false);
  });

  test("API persists app_open_count, wearable_prompt_shown_first, wearable_reminders_disabled in Neon Postgres across cadence, all-connected stop, and opt-out/re-enable", async () => {
    const recordOpen = async () => {
      const res = await postReminders(
        new Request("http://localhost:3000/api/wearables/reminders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "app_open" }),
        }),
      );
      expect(res.status).toBe(200);
      return (await res.json()) as {
        shouldPrompt: boolean;
        state: WearableReminderState;
        unconnectedWearables: WearableConnectionRecord[];
      };
    };

    // 1. First dashboard entry -> prompts with both Garmin Connect and Oura Ring
    const r1 = await recordOpen();
    expect(r1.shouldPrompt).toBe(true);
    expect(r1.state).toMatchObject({
      appOpenCount: 1,
      wearablePromptShownFirst: true,
      wearableRemindersDisabled: false,
      lastPromptOpenCount: 1,
    });
    expect(r1.unconnectedWearables.map((w) => w.deviceName)).toEqual(["Garmin Connect", "Oura Ring"]);

    // 2. Opens 2, 3, 4, 5 -> suppressed
    for (let i = 2; i <= 5; i++) {
      const r = await recordOpen();
      expect(r.shouldPrompt).toBe(false);
      expect(r.state.appOpenCount).toBe(i);
    }

    // 3. Open 6 (5 openings later) -> re-prompts!
    const r6 = await recordOpen();
    expect(r6.shouldPrompt).toBe(true);
    expect(r6.state.appOpenCount).toBe(6);

    // 4. Opt-out ("Don't remind me again") -> persists wearable_reminders_disabled = true
    const optOutRes = await postReminders(
      new Request("http://localhost:3000/api/wearables/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "disable", wearableRemindersDisabled: true }),
      }),
    );
    expect(optOutRes.status).toBe(200);
    expect(db.reminders.get("00000000-0000-4000-8000-000000000777")?.wearable_reminders_disabled).toBe(true);

    // Even after 5 more openings (7..11), opt-out blocks prompts
    for (let i = 7; i <= 11; i++) {
      const r = await recordOpen();
      expect(r.shouldPrompt).toBe(false);
    }

    // 5. Re-enable via Settings PATCH -> wearable_reminders_disabled = false, next open prompts since >= 5 elapsed since lastPromptOpenCount (6)
    const reenableRes = await patchReminders(
      new Request("http://localhost:3000/api/wearables/reminders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wearableRemindersDisabled: false }),
      }),
    );
    expect(reenableRes.status).toBe(200);
    const getAfterEnable = (await (await getReminders()).json()) as { state: WearableReminderState };
    expect(getAfterEnable.state.wearableRemindersDisabled).toBe(false);

    const r12 = await recordOpen();
    expect(r12.shouldPrompt).toBe(true);
    expect(r12.state.lastPromptOpenCount).toBe(12);

    // 6. Connect all chosen wearables -> all-connected stop condition suppresses future prompts
    for (const dev of ["Garmin Connect", "Oura Ring"]) {
      await postWearables(
        new Request("http://localhost:3000/api/wearables", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceName: dev, status: "connected" }),
        }),
      );
    }
    for (let i = 13; i <= 18; i++) {
      const r = await recordOpen();
      expect(r.shouldPrompt).toBe(false);
      expect(r.unconnectedWearables).toHaveLength(0);
    }
  });
});
