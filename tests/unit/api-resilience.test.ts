import { beforeEach, describe, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  classifyApiError,
  createSchemaHealer,
  extractPgCode,
  handleApiError,
  parseJsonObject,
} from "../../src/lib/api-error";
import {
  DatabaseBusyError,
  DatabaseTimeoutError,
  DatabaseUnavailableError,
  isTransientDbError,
  withDbConcurrencyLimit,
  withDbRetry,
  withQueryTimeout,
} from "../../src/lib/db";

const mockState = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000050" as string | null,
  nextError: null as unknown,
  totpEnabled: false,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (mockState.sessionUserId ? { value: "valid-token" } : undefined),
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && mockState.sessionUserId ? { sub: mockState.sessionUserId } : null),
  verifySignedChallenge: () => null,
  setSessionCookie: async () => undefined,
  setMfaChallengeCookie: async () => undefined,
  clearMfaChallengeCookie: async () => undefined,
  clearSessionCookie: async () => undefined,
}));

vi.mock("../../src/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/db")>();
  return {
    ...actual,
    sql: async (strings: TemplateStringsArray) => {
      if (mockState.nextError) {
        throw mockState.nextError;
      }
      const query = strings.join("?").replace(/\s+/g, " ").trim();
      if (query.startsWith("SELECT email, totp_enabled FROM users")) {
        return [{ email: "alex@example.test", totp_enabled: mockState.totpEnabled }];
      }
      if (query.startsWith("UPDATE users SET totp_secret")) {
        if (mockState.totpEnabled) return [];
        mockState.totpEnabled = true;
        return [{ id: mockState.sessionUserId }];
      }
      return [];
    },
  };
});

import { POST as loginPost } from "../../src/app/api/auth/login/route";
import { POST as registerPost } from "../../src/app/api/auth/register/route";
import { GET as meGet } from "../../src/app/api/auth/me/route";
import { POST as totpSetupPost } from "../../src/app/api/auth/totp/setup/route";
import { GET as totpStatusGet } from "../../src/app/api/auth/totp/status/route";
import { GET as settingsGet } from "../../src/app/api/settings/route";
import { GET as habitsGet, POST as habitsPost } from "../../src/app/api/habits/route";
import { GET as mealsGet } from "../../src/app/api/meals/route";
import { GET as workoutsGet } from "../../src/app/api/workouts/route";
import { POST as eventsPost } from "../../src/app/api/events/route";
import { GET as communityEventsGet } from "../../src/app/api/community/events/route";
import { GET as profileGet, POST as profilePost } from "../../src/app/api/profile/route";
import { GET as sleepGet, POST as sleepPost } from "../../src/app/api/sleep/route";
import { GET as journalGet, POST as journalPost } from "../../src/app/api/mindfulness/journal/route";
import { GET as wearableRemindersGet, POST as wearableRemindersPost } from "../../src/app/api/wearables/reminders/route";
import { POST as telemetryPost } from "../../src/app/api/telemetry/route";
import { PATCH as telemetryCoachingPatch, POST as telemetryCoachingPost } from "../../src/app/api/telemetry/coaching/route";

describe("database retries, error classification, and route handler concurrency hardening", () => {
  beforeEach(() => {
    mockState.sessionUserId = "00000000-0000-4000-8000-000000000050";
    mockState.nextError = null;
    mockState.totpEnabled = false;
    process.env.NEXTAUTH_SECRET = "test-secret-for-unit-tests-1234567890";
  });

  test("retries transient DB concurrency/connection errors and succeeds without propagating 500", async () => {
    let attempts = 0;
    const result = await withDbRetry(async () => {
      attempts += 1;
      if (attempts === 1) throw Object.assign(new Error("deadlock detected"), { code: "40P01" });
      if (attempts === 2) throw Object.assign(new Error("too many connections"), { code: "53300" });
      return "ok";
    }, 3);

    expect(result).toBe("ok");
    expect(attempts).toBe(3);

    // Non-transient constraint errors fail immediately on attempt 1.
    let deterministicAttempts = 0;
    await expect(
      withDbRetry(async () => {
        deterministicAttempts += 1;
        throw Object.assign(new Error("duplicate key"), { code: "23505" });
      }, 3),
    ).rejects.toThrow("duplicate key");
    expect(deterministicAttempts).toBe(1);
    expect(isTransientDbError(new Error("ECONNRESET"))).toBe(true);
    expect(isTransientDbError({ code: "22P02" })).toBe(false);
  });

  test("classifies PostgreSQL and pool errors into precise HTTP status codes without leaking internals", async () => {
    expect(classifyApiError(new DatabaseUnavailableError())).toMatchObject({ status: 503, retryAfterSeconds: 2 });
    expect(classifyApiError({ code: "53300" })).toMatchObject({ status: 503, retryAfterSeconds: 2 });
    expect(classifyApiError({ code: "40P01" })).toMatchObject({ status: 409, retryAfterSeconds: 1 });
    expect(classifyApiError({ code: "40001" })).toMatchObject({ status: 409, retryAfterSeconds: 1 });
    expect(classifyApiError({ code: "23505" })).toMatchObject({ status: 409 });
    expect(classifyApiError({ code: "22P02" })).toMatchObject({ status: 400 });
    expect(classifyApiError({ code: "23514" })).toMatchObject({ status: 400 });
    expect(classifyApiError({ code: "23503" })).toMatchObject({ status: 401 });

    const res503 = handleApiError({ code: "53300" }, "test");
    expect(res503.status).toBe(503);
    expect(res503.headers.get("Retry-After")).toBe("2");
    expect(res503.headers.get("Cache-Control")).toBe("no-store");

    // Non-object JSON payloads return 400 instead of throwing TypeError.
    const nullJson = await parseJsonObject(new Request("http://localhost/x", { method: "POST", body: "null" }));
    expect(nullJson.ok).toBe(false);
    if (!nullJson.ok) expect(nullJson.response.status).toBe(400);

    const arrayJson = await parseJsonObject(new Request("http://localhost/x", { method: "POST", body: "[1,2]" }));
    expect(arrayJson.ok).toBe(false);
    if (!arrayJson.ok) expect(arrayJson.response.status).toBe(400);
  });

  test("returns structured 400/409/503 responses instead of unhandled 500 across API routes under DB failures", async () => {
    // JSON `null` to login returns 400 instead of TypeError 500.
    const nullLogin = await loginPost(new Request("http://localhost/api/auth/login", { method: "POST", body: "null" }));
    expect(nullLogin.status).toBe(400);

    // Pool exhaustion (53300) maps cleanly to 503 + Retry-After across routes.
    mockState.nextError = Object.assign(new Error("too many connections"), { code: "53300" });
    const [settingsRes, meRes, habitsRes, eventsRes] = await Promise.all([
      settingsGet(),
      meGet(),
      habitsPost(
        new Request("http://localhost/api/habits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ habitKey: "meditation", localDate: "2026-12-05", completed: true, timezone: "UTC" }),
        }),
      ),
      eventsPost(
        new Request("http://localhost/api/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ eventId: "cw-evt-sunrise-river-yoga", status: "going" }),
        }),
      ),
    ]);
    for (const res of [settingsRes, meRes, habitsRes, eventsRes]) {
      expect(res.status).toBe(503);
      expect(res.headers.get("Retry-After")).toBe("2");
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }

    // Deadlock (40P01) returns 409 Conflict instead of 500.
    mockState.nextError = Object.assign(new Error("deadlock detected"), { code: "40P01" });
    const deadlockRes = await eventsPost(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId: "cw-evt-sunrise-river-yoga", status: "going" }),
      }),
    );
    expect(deadlockRes.status).toBe(409);

    // Invalid UUID syntax (22P02) in /api/auth/me resolves cleanly as unauthenticated.
    mockState.nextError = Object.assign(new Error("invalid input syntax for type uuid"), { code: "22P02" });
    const badUuidMe = await meGet();
    expect(badUuidMe.status).toBe(200);
    expect(await badUuidMe.json()).toEqual({ user: null });
  });

  test("handles 20 concurrent TOTP setup requests with zero 500 errors and only one winner", async () => {
    const responses = await Promise.all(Array.from({ length: 20 }, () => totpSetupPost()));
    const statuses = responses.map((res) => res.status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(19);
    expect(statuses.some((status) => status >= 500)).toBe(false);
  });

  test("enforces bounded DB concurrency, per-query timeouts, and nested cause error classification", async () => {
    // Concurrency semaphore bounds active executions and sheds overflow with DatabaseBusyError (503).
    let peakActive = 0;
    let currentActive = 0;
    const tasks = Array.from({ length: 8 }, () =>
      withDbConcurrencyLimit(
        async () => {
          currentActive += 1;
          peakActive = Math.max(peakActive, currentActive);
          await new Promise((resolve) => setTimeout(resolve, 20));
          currentActive -= 1;
          return "ok";
        },
        { maxConcurrent: 2, maxQueued: 2, queueTimeoutMs: 500 },
      ),
    );
    const settled = await Promise.allSettled(tasks);
    expect(peakActive).toBeLessThanOrEqual(2);
    const fulfilled = settled.filter((item) => item.status === "fulfilled");
    const rejected = settled.filter((item): item is PromiseRejectedResult => item.status === "rejected");
    expect(fulfilled).toHaveLength(4); // 2 active + 2 queued
    expect(rejected).toHaveLength(4); // 4 shed immediately
    for (const item of rejected) {
      expect(item.reason).toBeInstanceOf(DatabaseBusyError);
      expect(classifyApiError(item.reason)).toMatchObject({ status: 503, retryAfterSeconds: 2 });
    }

    // Per-attempt query timeout rejects hung queries with DatabaseTimeoutError (503, retryable).
    await expect(
      withQueryTimeout(() => new Promise((resolve) => setTimeout(resolve, 200)), 20),
    ).rejects.toBeInstanceOf(DatabaseTimeoutError);
    expect(isTransientDbError(new DatabaseTimeoutError())).toBe(true);
    expect(isTransientDbError(new DatabaseBusyError())).toBe(false);

    // Nested cause codes are extracted and classified properly.
    const nestedConnErr = new Error("query failed", { cause: Object.assign(new Error("timeout"), { code: "57014" }) });
    expect(extractPgCode(nestedConnErr)).toBe("57014");
    expect(isTransientDbError(nestedConnErr)).toBe(true);
    expect(classifyApiError(nestedConnErr)).toMatchObject({ status: 503, retryAfterSeconds: 2 });

    const lockErr = new Error("lock busy", { cause: { code: "55P03" } });
    expect(classifyApiError(lockErr)).toMatchObject({ status: 409, retryAfterSeconds: 1 });
  });

  test("schema healer deduplicates concurrent DDL and ignores cross-instance 23505 pg_type race", async () => {
    let schemaReady = false;
    let migrateCalls = 0;

    const withHeal = createSchemaHealer(async () => {
      migrateCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 15));
      schemaReady = true;
      // Simulate PostgreSQL concurrent CREATE TABLE IF NOT EXISTS pg_type race.
      throw Object.assign(new Error("duplicate key value violates unique constraint pg_type_typname_nsp_index"), {
        code: "23505",
      });
    });

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        withHeal(async () => {
          if (!schemaReady) throw Object.assign(new Error("relation does not exist"), { code: "42P01" });
          return idx;
        }),
      ),
    );
    expect(migrateCalls).toBe(1);
    expect(results).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  test("rejects oversized JSON payloads with 413 and maps DB saturation/conflicts across all API routes", async () => {
    const oversized = await parseJsonObject(
      new Request("http://localhost/x", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": "200000" },
        body: JSON.stringify({ payload: "a".repeat(200_000) }),
      }),
    );
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.response.status).toBe(413);

    // Register maps nested cause 23505 to 409 instead of 500, and rejects oversized passwords with 400.
    const hugePwdRes = await registerPost(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "alex@example.test", username: "alex", password: "p".repeat(300) }),
      }),
    );
    expect(hugePwdRes.status).toBe(400);

    mockState.nextError = new Error("unique violation", { cause: { code: "23505" } });
    const dupRegRes = await registerPost(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "alex@example.test", username: "alex", password: "Password123!" }),
      }),
    );
    expect(dupRegRes.status).toBe(409);

    // DatabaseBusyError and DatabaseTimeoutError produce 503 + Retry-After across meals, workouts, habits, and totp/status.
    mockState.nextError = new DatabaseBusyError();
    const busyResponses = await Promise.all([
      mealsGet(),
      workoutsGet(new Request("http://localhost/api/workouts")),
      habitsGet(new Request("http://localhost/api/habits")),
      totpStatusGet(),
    ]);
    for (const res of busyResponses) {
      expect(res.status).toBe(503);
      expect(res.headers.get("Retry-After")).toBe("2");
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }

    // Invalid UUID on /api/auth/totp/status returns 401 instead of 500.
    mockState.nextError = new Error("bad uuid", { cause: { code: "22P02" } });
    const badUuidStatus = await totpStatusGet();
    expect(badUuidStatus.status).toBe(401);

    // Community events handles invalid radius and malformed env URL without 500.
    const prevLegacyUrl = process.env.COMMUNITY_LOCALIST_CALENDAR_URL;
    process.env.COMMUNITY_LOCALIST_CALENDAR_URL = "not-a-valid-url";
    try {
      const commRes = await communityEventsGet(
        new NextRequest("http://localhost/api/community/events?location=Austin&radius=notanumber"),
      );
      expect(commRes.status).toBe(200);
      expect(commRes.headers.get("Cache-Control")).toBe("no-store");
    } finally {
      if (prevLegacyUrl === undefined) delete process.env.COMMUNITY_LOCALIST_CALENDAR_URL;
      else process.env.COMMUNITY_LOCALIST_CALENDAR_URL = prevLegacyUrl;
    }
  });

  test("enforces 400/413/503 contracts and no-store headers on profile, sleep, journal, wearable reminders, and telemetry routes", async () => {
    // Non-object JSON payloads return 400 across all newer POST/PATCH routes.
    const badJsonResponses = await Promise.all([
      profilePost(new Request("http://localhost/api/profile", { method: "POST", body: "null" })),
      sleepPost(new Request("http://localhost/api/sleep", { method: "POST", body: "null" })),
      journalPost(new Request("http://localhost/api/mindfulness/journal", { method: "POST", body: "null" })),
      wearableRemindersPost(new Request("http://localhost/api/wearables/reminders", { method: "POST", body: "null" })),
      telemetryPost(new Request("http://localhost/api/telemetry", { method: "POST", body: "null" })),
      telemetryCoachingPost(new Request("http://localhost/api/telemetry/coaching", { method: "POST", body: "[]" })),
      telemetryCoachingPatch(new Request("http://localhost/api/telemetry/coaching", { method: "PATCH", body: "null" })),
    ]);
    for (const res of badJsonResponses) {
      expect(res.status).toBe(400);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }

    // Oversized JSON payloads are rejected with 413 across telemetry, coaching, and journal routes.
    const hugeBody = JSON.stringify({ message: "x".repeat(200_000) });
    const oversizedResponses = await Promise.all([
      journalPost(
        new Request("http://localhost/api/mindfulness/journal", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Content-Length": String(hugeBody.length) },
          body: hugeBody,
        }),
      ),
      telemetryPost(
        new Request("http://localhost/api/telemetry", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Content-Length": String(hugeBody.length) },
          body: hugeBody,
        }),
      ),
      telemetryCoachingPost(
        new Request("http://localhost/api/telemetry/coaching", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Content-Length": String(hugeBody.length) },
          body: hugeBody,
        }),
      ),
    ]);
    for (const res of oversizedResponses) {
      expect(res.status).toBe(413);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }

    // DB saturation (DatabaseBusyError / 53300) maps cleanly to 503 + Retry-After on profile, sleep, journal, and wearable reminders.
    mockState.nextError = new DatabaseBusyError();
    const busyNewRoutes = await Promise.all([
      profileGet(),
      sleepGet(new Request("http://localhost/api/sleep")),
      journalGet(new Request("http://localhost/api/mindfulness/journal")),
      wearableRemindersGet(),
    ]);
    for (const res of busyNewRoutes) {
      expect(res.status).toBe(503);
      expect(res.headers.get("Retry-After")).toBe("2");
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }
  });
});
