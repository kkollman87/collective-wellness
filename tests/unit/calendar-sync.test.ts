import { describe, expect, test, vi } from "vitest";
import { isSafeExternalIcsUrl, normalizeGoogleCalendarEvents, parseIcsFeed } from "../../src/lib/ics-parser";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
}));

vi.mock("../../src/lib/db", () => ({
  sql: async () => [],
}));

import { POST as icsPost } from "../../src/app/api/calendar/ics/route";

const SAMPLE_ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "X-WR-CALNAME:Personal Wellness",
  "BEGIN:VEVENT",
  "UID:evt-utc-1",
  "SUMMARY:Morning Mobility\\, Stretch ",
  " & Breathwork",
  "LOCATION:Studio A\\; Main St",
  "DTSTART:20261209T143000Z",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:evt-allday-2",
  "SUMMARY:Rest Day Check-in",
  "DTSTART;VALUE=DATE:20261210",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:evt-cancelled-3",
  "SUMMARY:Cancelled Appointment",
  "STATUS:CANCELLED",
  "DTSTART:20261209T180000Z",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:evt-past-4",
  "SUMMARY:Old Past Event",
  "DTSTART:20250101T100000Z",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("ICS feed parser, Google Calendar normalization, and SSRF protection", () => {
  test("parses folded RFC 5545 ICS feeds across timezones and excludes cancelled/past events", () => {
    const nyEvents = parseIcsFeed(SAMPLE_ICS, {
      timeZone: "America/New_York",
      anchorDateKey: "2026-12-09",
      windowDays: 14,
    });
    expect(nyEvents).toHaveLength(2);
    expect(nyEvents[0]).toMatchObject({
      id: "ics-evt-utc-1",
      title: "Morning Mobility, Stretch & Breathwork",
      location: "Studio A; Main St",
      localDate: "2026-12-09",
      startTime: "09:30",
      calendarName: "Personal Wellness",
    });
    expect(nyEvents[1]).toMatchObject({
      id: "ics-evt-allday-2",
      title: "Rest Day Check-in",
      localDate: "2026-12-10",
      startTime: "09:00",
    });

    const laEvents = parseIcsFeed(SAMPLE_ICS, {
      timeZone: "America/Los_Angeles",
      anchorDateKey: "2026-12-09",
    });
    expect(laEvents[0].startTime).toBe("06:30");
  });

  test("normalizes Google Calendar API v3 event items cleanly", () => {
    const normalized = normalizeGoogleCalendarEvents(
      [
        {
          id: "g1",
          summary: "Annual Physical",
          location: "Downtown Health",
          start: { dateTime: "2026-12-09T16:15:00.000Z" },
        },
        {
          id: "g2",
          summary: "Cancelled Sync",
          status: "cancelled",
          start: { dateTime: "2026-12-09T17:00:00.000Z" },
        },
        {
          id: "g3",
          summary: "5K Race Day",
          start: { date: "2026-12-12" },
        },
      ],
      { timeZone: "America/New_York" },
    );

    expect(normalized).toHaveLength(2);
    expect(normalized[0]).toMatchObject({
      id: "gcal-g1",
      title: "Annual Physical",
      localDate: "2026-12-09",
      startTime: "11:15",
      calendarName: "Google Calendar",
      location: "Downtown Health",
    });
    expect(normalized[1]).toMatchObject({
      id: "gcal-g3",
      title: "5K Race Day",
      localDate: "2026-12-12",
      startTime: "09:00",
    });
  });

  test("blocks private/loopback SSRF ICS URLs and accepts valid https/webcal URLs", () => {
    expect(isSafeExternalIcsUrl("https://calendar.google.com/calendar/ical/demo/basic.ics").ok).toBe(true);
    expect(isSafeExternalIcsUrl("webcal://p01-calendars.icloud.com/published/2/demo").ok).toBe(true);
    expect(isSafeExternalIcsUrl("http://127.0.0.1:8080/secret.ics").ok).toBe(false);
    expect(isSafeExternalIcsUrl("http://169.254.169.254/latest/meta-data/").ok).toBe(false);
    expect(isSafeExternalIcsUrl("http://localhost/internal.ics").ok).toBe(false);
    expect(isSafeExternalIcsUrl("http://192.168.1.10/home.ics").ok).toBe(false);
  });

  test("POST /api/calendar/ics parses inline ICS content and rejects invalid feeds", async () => {
    const okRes = await icsPost(
      new Request("http://localhost/api/calendar/ics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          icsContent: SAMPLE_ICS,
          timezone: "UTC",
          anchorDateKey: "2026-12-09",
        }),
      }),
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as { ok: boolean; count: number; appointments: Array<{ title: string }> };
    expect(body.ok).toBe(true);
    expect(body.count).toBe(2);
    expect(body.appointments[0].title).toBe("Morning Mobility, Stretch & Breathwork");

    const badRes = await icsPost(
      new Request("http://localhost/api/calendar/ics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ icsContent: "not an ics feed" }),
      }),
    );
    expect(badRes.status).toBe(400);

    const ssrfRes = await icsPost(
      new Request("http://localhost/api/calendar/ics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ icsUrl: "http://127.0.0.1:3000/private.ics" }),
      }),
    );
    expect(ssrfRes.status).toBe(400);
  });
});
