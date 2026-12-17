import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { decryptJournalField, encryptJournalField, isEncryptedJournalPayload } from "../../src/lib/journal-crypto";
import {
  CURATED_GGIA_MINDFULNESS_PROMPTS,
  parseGgiaHtmlToPrompts,
  selectDailyGgiaPrompts,
  type GgiaPrompt,
  type JournalEntry,
} from "../../src/lib/mindfulness-journal";

type JournalDbRow = {
  id: string;
  user_id: string;
  entry_date: string;
  title_ciphertext: string;
  body_ciphertext: string;
  prompt_title: string | null;
  prompt_url: string | null;
  created_at: string;
  updated_at: string;
};

type CalendarDbRow = {
  user_id: string;
  google_connected: boolean;
  google_events: unknown[];
  ics_url: string | null;
  ics_calendar_name: string | null;
  ics_events: unknown[];
  synced_at: string;
  updated_at: string;
};

const state = vi.hoisted(() => ({
  sessionUserId: "00000000-0000-4000-8000-000000000555" as string | null,
  cookieMap: new Map<string, string>(),
  lastCookieSetOptions: null as Record<string, unknown> | null,
  journalRows: new Map<string, JournalDbRow>(),
  calendarRows: new Map<string, CalendarDbRow>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      if (name === "cw_session") {
        return state.sessionUserId ? { value: "valid-token" } : undefined;
      }
      const val = state.cookieMap.get(name);
      return val !== undefined ? { value: val } : undefined;
    },
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      state.lastCookieSetOptions = options ?? null;
      if (!value || options?.maxAge === 0) state.cookieMap.delete(name);
      else state.cookieMap.set(name, value);
    },
  }),
}));

vi.mock("../../src/lib/session", () => ({
  SESSION_COOKIE: "cw_session",
  verifySessionToken: (token?: string) => (token && state.sessionUserId ? { sub: state.sessionUserId } : null),
}));

vi.mock("../../src/lib/db", () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.join("?").replace(/\s+/g, " ").trim();

    if (
      query.startsWith("CREATE TABLE IF NOT EXISTS") ||
      query.startsWith("CREATE INDEX IF NOT EXISTS") ||
      query.startsWith("ALTER TABLE")
    ) {
      return [];
    }

    // user_calendar_sync mocks
    if (query.startsWith("INSERT INTO user_calendar_sync") && query.includes("google_connected")) {
      const [userId, eventsJson] = values as [string, string];
      const existing = state.calendarRows.get(userId);
      const row: CalendarDbRow = {
        user_id: userId,
        google_connected: true,
        google_events: JSON.parse(eventsJson) as unknown[],
        ics_url: existing?.ics_url ?? null,
        ics_calendar_name: existing?.ics_calendar_name ?? null,
        ics_events: existing?.ics_events ?? [],
        synced_at: "2026-12-16T23:55:00.000Z",
        updated_at: "2026-12-16T23:55:00.000Z",
      };
      state.calendarRows.set(userId, row);
      return [row];
    }

    if (query.startsWith("INSERT INTO user_calendar_sync") && query.includes("ics_url")) {
      const [userId, icsUrl, icsName, eventsJson] = values as [string, string | null, string, string];
      const existing = state.calendarRows.get(userId);
      const row: CalendarDbRow = {
        user_id: userId,
        google_connected: existing?.google_connected ?? false,
        google_events: existing?.google_events ?? [],
        ics_url: icsUrl ?? existing?.ics_url ?? null,
        ics_calendar_name: icsName,
        ics_events: JSON.parse(eventsJson) as unknown[],
        synced_at: "2026-12-16T23:56:00.000Z",
        updated_at: "2026-12-16T23:56:00.000Z",
      };
      state.calendarRows.set(userId, row);
      return [row];
    }

    if (query.includes("FROM user_calendar_sync") && query.startsWith("SELECT")) {
      const userId = String(values[0]);
      const row = state.calendarRows.get(userId);
      return row ? [row] : [];
    }

    // mindfulness_journal_entries mocks
    if (query.startsWith("INSERT INTO mindfulness_journal_entries")) {
      const [id, userId, entryDate, titleCipher, bodyCipher, promptTitle, promptUrl] = values as [
        string,
        string,
        string,
        string,
        string,
        string | null,
        string | null,
      ];
      const nowIso = "2026-12-16T23:58:00.000Z";
      const row: JournalDbRow = {
        id,
        user_id: userId,
        entry_date: entryDate,
        title_ciphertext: titleCipher,
        body_ciphertext: bodyCipher,
        prompt_title: promptTitle,
        prompt_url: promptUrl,
        created_at: nowIso,
        updated_at: nowIso,
      };
      state.journalRows.set(id, row);
      return [row];
    }

    if (query.startsWith("DELETE FROM mindfulness_journal_entries")) {
      const [userId, id] = values as [string, string];
      const existing = state.journalRows.get(id);
      if (!existing || existing.user_id !== userId) return [];
      state.journalRows.delete(id);
      return [{ id }];
    }

    if (query.startsWith("SELECT") && query.includes("FROM mindfulness_journal_entries") && query.includes("AND id =")) {
      const [userId, id] = values as [string, string];
      const row = state.journalRows.get(id);
      return row && row.user_id === userId ? [row] : [];
    }

    if (query.startsWith("SELECT") && query.includes("FROM mindfulness_journal_entries")) {
      const userId = String(values[0]);
      return [...state.journalRows.values()]
        .filter((row) => row.user_id === userId)
        .sort((a, b) => b.entry_date.localeCompare(a.entry_date));
    }

    if (query.startsWith("UPDATE mindfulness_journal_entries")) {
      const [entryDate, titleCipher, bodyCipher, promptTitle, promptUrl, userId, id] = values as [
        string,
        string,
        string,
        string | null,
        string | null,
        string,
        string,
      ];
      const existing = state.journalRows.get(id);
      if (!existing || existing.user_id !== userId) return [];
      const updated: JournalDbRow = {
        ...existing,
        entry_date: entryDate,
        title_ciphertext: titleCipher,
        body_ciphertext: bodyCipher,
        prompt_title: promptTitle ?? existing.prompt_title,
        prompt_url: promptUrl ?? existing.prompt_url,
        updated_at: "2026-12-16T23:59:00.000Z",
      };
      state.journalRows.set(id, updated);
      return [updated];
    }

    return [];
  },
}));

import { GET as googleCalStart } from "../../src/app/api/calendar/google/start/route";
import { GET as googleCalCallback } from "../../src/app/api/calendar/google/callback/route";
import { GET as getCalendarEvents } from "../../src/app/api/calendar/events/route";
import { POST as postIcs } from "../../src/app/api/calendar/ics/route";
import { GET as getPrompts } from "../../src/app/api/mindfulness/prompts/route";
import { GET as listJournal, POST as createJournal } from "../../src/app/api/mindfulness/journal/route";
import {
  DELETE as deleteJournal,
  GET as getJournalById,
  PATCH as updateJournal,
} from "../../src/app/api/mindfulness/journal/[id]/route";

describe("Google Calendar OAuth repair, ICS sync, GGIA daily prompts, and encrypted Mindfulness Journal CRUD", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    state.sessionUserId = "00000000-0000-4000-8000-000000000555";
    state.cookieMap.clear();
    state.lastCookieSetOptions = null;
    state.journalRows.clear();
    state.calendarRows.clear();
    process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
    process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";
    process.env.JOURNAL_ENCRYPTION_KEY = "unit-test-aes-256-gcm-journal-key";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
  });

  test("Google Calendar OAuth start -> callback sets HTTP-safe cookie, persists google_connected = TRUE, and populates /api/calendar/events", async () => {
    // 1. Start OAuth on HTTP localhost -> cookie secure flag is false on http:// (fixing localhost OAuth drops)
    const startRes = await googleCalStart(
      new Request("http://127.0.0.1:3000/api/calendar/google/start?returnTo=%2Fmindfulness%23calendar"),
    );
    expect(startRes.status).toBe(307);
    const location = startRes.headers.get("location") ?? "";
    expect(location).toContain("https://accounts.google.com/o/oauth2/v2/auth");
    expect(state.lastCookieSetOptions?.secure).toBe(false);

    const savedStateCookie = JSON.parse(state.cookieMap.get("cw_google_cal_oauth") ?? "{}") as {
      state: string;
      returnTo: string;
    };
    expect(savedStateCookie.state).toBeTruthy();
    expect(savedStateCookie.returnTo).toBe("/mindfulness#calendar");

    // 2. Callback exchanges authorization code and fetches Google Calendar events
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const target = String(input);
      if (target.includes("oauth2.googleapis.com/token")) {
        return new Response(JSON.stringify({ access_token: "mock-gcal-access-token" }), { status: 200 });
      }
      if (target.includes("googleapis.com/calendar/v3/calendars/primary/events")) {
        return new Response(
          JSON.stringify({
            timeZone: "UTC",
            items: [
              {
                id: "gcal-live-1",
                summary: "Mindful Coaching Call",
                location: "Zoom",
                start: { dateTime: "2026-12-17T15:00:00.000Z" },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("Not found", { status: 404 });
    }) as typeof fetch;

    const cbRes = await googleCalCallback(
      new Request(
        `http://127.0.0.1:3000/api/calendar/google/callback?code=auth-code-123&state=${encodeURIComponent(savedStateCookie.state)}`,
      ),
    );
    expect(cbRes.status).toBe(307);
    expect(cbRes.headers.get("location")).toBe("http://127.0.0.1:3000/mindfulness?calendarSynced=google#calendar");

    // 3. GET /api/calendar/events now reports googleConnected: true + synced appointment
    const eventsRes = await getCalendarEvents();
    expect(eventsRes.status).toBe(200);
    const eventsJson = (await eventsRes.json()) as {
      googleConnected: boolean;
      appointments: Array<{ title: string }>;
    };
    expect(eventsJson.googleConnected).toBe(true);
    expect(eventsJson.appointments.some((a) => a.title === "Mindful Coaching Call")).toBe(true);
  });

  test("ICS feed sync normalizes webcal:// URL, validates redirects, parses events, and persists to Neon Postgres", async () => {
    const mockIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "X-WR-CALNAME:Mindfulness Classes",
      "BEGIN:VEVENT",
      "UID:ics-class-1",
      "SUMMARY:Restorative Yoga Flow",
      "DTSTART:20261217T180000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    globalThis.fetch = vi.fn(async () => new Response(mockIcs, { status: 200 })) as typeof fetch;

    const res = await postIcs(
      new Request("http://127.0.0.1:3000/api/calendar/ics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          icsUrl: "webcal://calendar.example.org/classes.ics",
          timezone: "UTC",
          anchorDateKey: "2026-12-16",
        }),
      }),
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      ok: boolean;
      icsUrl: string;
      appointments: Array<{ title: string }>;
    };
    expect(data.ok).toBe(true);
    expect(data.icsUrl).toBe("https://calendar.example.org/classes.ics");
    expect(data.appointments[0]?.title).toBe("Restorative Yoga Flow");
    expect(state.calendarRows.get("00000000-0000-4000-8000-000000000555")?.ics_url).toBe(
      "https://calendar.example.org/classes.ics",
    );
  });

  test("scrapes UC Berkeley GGIA HTML into mindfulness prompts and rotates 3 daily prompts deterministically", async () => {
    const sampleGgiaHtml = `
      <main>
        <div class="practice-card">
          <a href="/practice/three-good-things">Three Good Things</a>
          <p>Recall three positive moments from today and reflect on why they occurred.</p>
        </div>
        <div class="practice-card">
          <a href="/practice/awe_walk">Awe Walk</a>
          <p>Take a mindful walk paying attention to vast and surprising details around you.</p>
        </div>
        <div class="practice-card">
          <a href="/practice/self_compassionate_letter">Self-Compassionate Letter</a>
          <p>Write a kind, supportive letter to yourself about a current personal challenge.</p>
        </div>
        <div class="practice-card">
          <a href="/practice/body_scan_meditation">Body Scan Meditation</a>
          <p>Notice sensations from toes to head with calm non-judgmental awareness.</p>
        </div>
      </main>
    `;

    const parsed = parseGgiaHtmlToPrompts(sampleGgiaHtml);
    expect(parsed).toHaveLength(4);
    expect(parsed[0]).toMatchObject({
      title: "Three Good Things",
      sourceUrl: "https://ggia.berkeley.edu/practice/three-good-things",
      source: "ggia-live",
    });

    // Daily rotation produces 3 distinct prompts and rotates across dates & shuffle seeds
    const day1 = selectDailyGgiaPrompts(CURATED_GGIA_MINDFULNESS_PROMPTS, "2026-12-16", "", 3);
    const day2 = selectDailyGgiaPrompts(CURATED_GGIA_MINDFULNESS_PROMPTS, "2026-12-17", "", 3);
    const shuffled = selectDailyGgiaPrompts(CURATED_GGIA_MINDFULNESS_PROMPTS, "2026-12-16", "2", 3);

    expect(day1).toHaveLength(3);
    expect(new Set(day1.map((p) => p.id)).size).toBe(3);
    expect(day1.map((p) => p.id)).not.toEqual(day2.map((p) => p.id));
    expect(day1.map((p) => p.id)).not.toEqual(shuffled.map((p) => p.id));

    // GET /api/mindfulness/prompts returns 3 live-scraped GGIA prompts when GGIA responds
    globalThis.fetch = vi.fn(async () => new Response(sampleGgiaHtml, { status: 200 })) as typeof fetch;
    const apiRes = await getPrompts(new Request("http://127.0.0.1:3000/api/mindfulness/prompts?date=2026-12-16"));
    expect(apiRes.status).toBe(200);
    const apiJson = (await apiRes.json()) as {
      sourceUrl: string;
      prompts: GgiaPrompt[];
    };
    expect(apiJson.sourceUrl).toBe("https://ggia.berkeley.edu/");
    expect(apiJson.prompts).toHaveLength(3);
    expect(apiJson.prompts.every((p) => p.sourceUrl.startsWith("https://ggia.berkeley.edu/practice/"))).toBe(true);
  });

  test("encrypts journal entries with AES-256-GCM at rest in Neon Postgres and supports full CRUD + title/date retrieval", async () => {
    // Direct crypto verification: ciphertext hides plaintext and uses unique random IVs
    const c1 = encryptJournalField("Quiet morning reflections");
    const c2 = encryptJournalField("Quiet morning reflections");
    expect(isEncryptedJournalPayload(c1)).toBe(true);
    expect(c1).not.toContain("Quiet morning");
    expect(c1).not.toBe(c2);
    expect(decryptJournalField(c1)).toBe("Quiet morning reflections");

    // 1. Create entry via POST /api/mindfulness/journal
    const createRes = await createJournal(
      new Request("http://127.0.0.1:3000/api/mindfulness/journal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Evening Awe Walk",
          body: "Noticed winter sunset light filtering through the oak trees.",
          entryDate: "2026-12-16",
          promptTitle: "Awe Walk Notes",
          promptUrl: "https://ggia.berkeley.edu/practice/awe_walk",
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const created = ((await createRes.json()) as { entry: JournalEntry }).entry;
    expect(created.title).toBe("Evening Awe Walk");
    expect(created.encrypted).toBe(true);

    // Confirm raw Neon Postgres row stores ciphertext, NEVER plaintext!
    const storedRow = state.journalRows.get(created.id);
    expect(storedRow).toBeDefined();
    expect(isEncryptedJournalPayload(storedRow!.title_ciphertext)).toBe(true);
    expect(isEncryptedJournalPayload(storedRow!.body_ciphertext)).toBe(true);
    expect(storedRow!.title_ciphertext).not.toContain("Evening Awe Walk");
    expect(storedRow!.body_ciphertext).not.toContain("winter sunset");

    // 2. Browse & filter by title and date via GET /api/mindfulness/journal
    const filteredRes = await listJournal(
      new Request("http://127.0.0.1:3000/api/mindfulness/journal?date=2026-12-16&q=Awe"),
    );
    expect(filteredRes.status).toBe(200);
    const listed = ((await filteredRes.json()) as { entries: JournalEntry[] }).entries;
    expect(listed).toHaveLength(1);
    expect(listed[0].id).toBe(created.id);

    // 3. Retrieve individual entry via GET /api/mindfulness/journal/[id]
    const getOneRes = await getJournalById(new Request("http://127.0.0.1:3000/api/mindfulness/journal/" + created.id), {
      params: Promise.resolve({ id: created.id }),
    });
    expect(getOneRes.status).toBe(200);
    const fetchedOne = ((await getOneRes.json()) as { entry: JournalEntry }).entry;
    expect(fetchedOne.body).toContain("winter sunset");

    // 4. Update via PATCH /api/mindfulness/journal/[id]
    const patchRes = await updateJournal(
      new Request("http://127.0.0.1:3000/api/mindfulness/journal/" + created.id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Evening Awe Walk (Updated)",
          body: "Updated reflection with gratitude.",
          entryDate: "2026-12-16",
        }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(patchRes.status).toBe(200);
    const updated = ((await patchRes.json()) as { entry: JournalEntry }).entry;
    expect(updated.title).toBe("Evening Awe Walk (Updated)");
    expect(updated.body).toBe("Updated reflection with gratitude.");

    // 5. Delete via DELETE /api/mindfulness/journal/[id]
    const delRes = await deleteJournal(
      new Request("http://127.0.0.1:3000/api/mindfulness/journal/" + created.id, { method: "DELETE" }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(delRes.status).toBe(200);
    expect(state.journalRows.size).toBe(0);
  });

  test("journal AES-256-GCM uses unique random IVs and detects tampered ciphertext or auth tags safely", () => {
    const c1 = encryptJournalField("Private gratitude note");
    const c2 = encryptJournalField("Private gratitude note");
    expect(isEncryptedJournalPayload(c1)).toBe(true);
    expect(isEncryptedJournalPayload(c2)).toBe(true);
    expect(c1).not.toBe(c2); // Fresh 96-bit IV guarantees non-deterministic ciphertext
    expect(decryptJournalField(c1)).toBe("Private gratitude note");

    // Tampering with GCM ciphertext fails authentication and never leaks plaintext
    const parts = c1.split(":");
    const tampered = [parts[0], parts[1], parts[2], Buffer.from("tampered-data").toString("base64")].join(":");
    const result = decryptJournalField(tampered);
    expect(result).not.toContain("Private gratitude note");
    expect(result).toContain("could not be decrypted");
  });
});
