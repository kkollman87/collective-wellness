import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  calculateSleepDurationMinutes,
  computeSleepScore,
  computeSleepSummary,
  formatSleepClockTime,
  formatSleepDuration,
  validateSleepLogInput,
  type SleepLogRecord,
} from "../../src/lib/sleep";

type StoredSleepRow = {
  id: string;
  user_id: string;
  local_date: string;
  bedtime: string;
  wake_time: string;
  duration_minutes: number;
  sleep_score: number;
  cpap_enabled: boolean;
  cpap_used: boolean;
  cpap_hours: number | null;
  cpap_mask_seal: string | null;
  evening_routine: string[];
  notes: string | null;
  updated_at: string;
};

const dbState = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000077" as string | null,
  rows: new Map<string, StoredSleepRow>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (dbState.sessionUserId ? { value: "valid-token" } : undefined),
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && dbState.sessionUserId ? { sub: dbState.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.join("?").replace(/\s+/g, " ").trim();

    if (query.startsWith("SELECT onboarding_profile FROM user_settings")) {
      return [{ onboarding_profile: { habitBaselines: { timezone: "UTC" } } }];
    }

    if (query.startsWith("SELECT id::text AS id")) {
      const userId = String(values[0]);
      return [...dbState.rows.values()]
        .filter((row) => row.user_id === userId)
        .sort((a, b) => b.local_date.localeCompare(a.local_date));
    }

    if (query.startsWith("INSERT INTO sleep_logs")) {
      const [
        userId,
        localDate,
        bedtime,
        wakeTime,
        durationMinutes,
        sleepScore,
        cpapEnabled,
        cpapUsed,
        cpapHours,
        cpapMaskSeal,
        routineJson,
        notes,
      ] = values as [
        string,
        string,
        string,
        string,
        number,
        number,
        boolean,
        boolean,
        number | null,
        string | null,
        string,
        string | null,
      ];
      const key = `${userId}:${localDate}`;
      const existing = dbState.rows.get(key);
      const saved: StoredSleepRow = {
        id: existing?.id ?? `sleep-row-${dbState.rows.size + 1}`,
        user_id: userId,
        local_date: localDate,
        bedtime,
        wake_time: wakeTime,
        duration_minutes: durationMinutes,
        sleep_score: sleepScore,
        cpap_enabled: cpapEnabled,
        cpap_used: cpapUsed,
        cpap_hours: cpapHours,
        cpap_mask_seal: cpapMaskSeal,
        evening_routine: JSON.parse(routineJson) as string[],
        notes,
        updated_at: new Date().toISOString(),
      };
      dbState.rows.set(key, saved);
      return [saved];
    }

    if (query.startsWith("DELETE FROM sleep_logs")) {
      const [userId, localDate] = values as [string, string];
      dbState.rows.delete(`${userId}:${localDate}`);
      return [];
    }

    return [];
  },
}));

import { DELETE, GET, POST } from "../../src/app/api/sleep/route";

describe("Sleep tracking domain engine and Neon Postgres /api/sleep route", () => {
  beforeEach(() => {
    dbState.sessionUserId = "00000000-0000-4000-8000-000000000077";
    dbState.rows.clear();
  });

  test("calculates cross-midnight sleep duration and formats clock times cleanly", () => {
    expect(calculateSleepDurationMinutes("22:30", "06:45")).toBe(495);
    expect(calculateSleepDurationMinutes("00:30", "07:15")).toBe(405);
    expect(formatSleepDuration(495)).toBe("8h 15m");
    expect(formatSleepClockTime("22:30")).toBe("10:30 PM");
    expect(formatSleepClockTime("06:45")).toBe("6:45 AM");
  });

  test("computes Samsung Health-style sleep scores reflecting duration, bedtime, CPAP adherence, and evening routine", () => {
    const optimalCpap = computeSleepScore({
      durationMinutes: 480,
      bedtime: "22:30",
      cpapEnabled: true,
      cpapUsed: true,
      cpapHours: 7.8,
      cpapMaskSeal: "Great",
      eveningRoutineCompleted: ["cpap_mask_fit", "dim_lights", "no_screens", "evening_breathwork"],
    });
    expect(optimalCpap.score).toBe(100);
    expect(optimalCpap.band).toBe("Optimal");

    const skippedCpapShort = computeSleepScore({
      durationMinutes: 300,
      bedtime: "01:30",
      cpapEnabled: true,
      cpapUsed: false,
      cpapHours: null,
      cpapMaskSeal: null,
      eveningRoutineCompleted: [],
    });
    expect(skippedCpapShort.score).toBeLessThan(55);
    expect(skippedCpapShort.band).toBe("Needs Rest");
  });

  test("validates sleep log payloads and rejects malformed inputs", () => {
    expect(validateSleepLogInput({ localDate: "bad", bedtime: "22:30", wakeTime: "06:30" })).toMatchObject({ ok: false });
    expect(validateSleepLogInput({ localDate: "2026-12-09", bedtime: "25:00", wakeTime: "06:30" })).toMatchObject({ ok: false });
    expect(
      validateSleepLogInput({
        localDate: "2026-12-09",
        bedtime: "22:30",
        wakeTime: "06:30",
        cpapEnabled: true,
        cpapUsed: true,
        cpapHours: 22,
      }),
    ).toMatchObject({ ok: false });

    const ok = validateSleepLogInput({
      localDate: "2026-12-09",
      bedtime: "22:15",
      wakeTime: "06:30",
      cpapEnabled: true,
      cpapUsed: true,
      cpapHours: 7.9,
      cpapMaskSeal: "Great",
      eveningRoutineCompleted: ["cpap_mask_fit", "dim_lights", "no_screens"],
    });
    expect(ok.ok).toBe(true);
  });

  test("POST, GET, and DELETE /api/sleep persist sleep logs with CPAP and evening routine in Neon Postgres", async () => {
    const postRes = await POST(
      new Request("http://localhost/api/sleep", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          localDate: "2026-12-09",
          bedtime: "22:30",
          wakeTime: "06:45",
          cpapEnabled: true,
          cpapUsed: true,
          cpapHours: 7.8,
          cpapMaskSeal: "Great",
          eveningRoutineCompleted: ["cpap_mask_fit", "dim_lights", "no_screens", "evening_breathwork"],
          notes: "Restful sleep with quiet mask seal",
          timezone: "UTC",
        }),
      }),
    );
    expect(postRes.status).toBe(200);
    const postJson = await postRes.json() as { log: SleepLogRecord; logs: SleepLogRecord[] };
    expect(postJson.log.durationMinutes).toBe(495);
    expect(postJson.log.sleepScore).toBe(100);
    expect(postJson.log.cpapEnabled).toBe(true);
    expect(postJson.log.cpapMaskSeal).toBe("Great");
    expect(postJson.logs).toHaveLength(1);

    const getRes = await GET(new Request("http://localhost/api/sleep?timezone=UTC&localDate=2026-12-09"));
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json() as {
      latestLog: SleepLogRecord;
      summary: ReturnType<typeof computeSleepSummary>;
    };
    expect(getJson.latestLog.localDate).toBe("2026-12-09");
    expect(getJson.summary.averageScore).toBe(100);
    expect(getJson.summary.cpapAdherencePercent).toBe(100);

    const delRes = await DELETE(new Request("http://localhost/api/sleep?localDate=2026-12-09&timezone=UTC", { method: "DELETE" }));
    expect(delRes.status).toBe(200);
    const delJson = await delRes.json() as { deleted: string; logs: SleepLogRecord[] };
    expect(delJson.deleted).toBe("2026-12-09");
    expect(delJson.logs).toHaveLength(0);
  });

  test("rejects unauthenticated requests to /api/sleep with 401", async () => {
    dbState.sessionUserId = null;
    const res = await GET(new Request("http://localhost/api/sleep"));
    expect(res.status).toBe(401);
  });
});
