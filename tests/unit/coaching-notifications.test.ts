import { createServer, type Server } from "node:http";
import net from "node:net";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let mockCookieValue: string | undefined;

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "cw_session" && mockCookieValue ? { value: mockCookieValue } : undefined),
  }),
}));

import { createSessionToken, SESSION_COOKIE } from "../../src/lib/session";
import {
  buildAutomaticCoachingCue,
  classifyHeartRateZone,
  TELEMETRY_PROTOCOL,
  validateTelemetryClientMessage,
  type TelemetryServerMessage,
} from "../../src/lib/telemetry";
import {
  decodeWsFrames,
  getTelemetrySessionHub,
  WS_OPCODE_CLOSE,
  WS_OPCODE_TEXT,
} from "../../src/lib/telemetry-ws";
import { attachTelemetryWebSocketServer } from "../../src/app/api/telemetry/ws-handler";
import { GET as getTelemetry } from "../../src/app/api/telemetry/route";
import {
  GET as getCoaching,
  PATCH as patchCoaching,
  POST as postCoaching,
} from "../../src/app/api/telemetry/coaching/route";

function encodeMaskedClientFrame(payload: Buffer | string, opcode: number = WS_OPCODE_TEXT): Buffer {
  const data = typeof payload === "string" ? Buffer.from(payload, "utf8") : payload;
  const maskKey = randomBytes(4);
  const masked = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++) masked[i] = data[i] ^ maskKey[i % 4];
  let header: Buffer;
  if (data.length < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | data.length;
  } else {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(data.length, 2);
  }
  return Buffer.concat([header, maskKey, masked]);
}

type WsHandle = {
  sendJson: (payload: unknown) => void;
  nextJson: (predicate?: (msg: TelemetryServerMessage) => boolean, timeoutMs?: number) => Promise<TelemetryServerMessage>;
  close: () => void;
};

async function connectWs(port: number, path: string, cookie: string): Promise<WsHandle> {
  return new Promise((resolve, reject) => {
    const wsKey = randomBytes(16).toString("base64");
    const socket = net.connect({ host: "127.0.0.1", port }, () => {
      socket.write(
        [
          `GET ${path} HTTP/1.1`,
          `Host: 127.0.0.1:${port}`,
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Key: ${wsKey}`,
          "Sec-WebSocket-Version: 13",
          `Sec-WebSocket-Protocol: ${TELEMETRY_PROTOCOL}`,
          `Cookie: ${cookie}`,
          "",
          "",
        ].join("\r\n"),
      );
    });

    let upgraded = false;
    let rawBuf: Buffer = Buffer.alloc(0);
    const queue: TelemetryServerMessage[] = [];
    const waiters: Array<() => void> = [];

    const drain = () => {
      const { frames, remainder } = decodeWsFrames(rawBuf);
      rawBuf = remainder;
      for (const f of frames) {
        if (f.opcode === WS_OPCODE_TEXT) {
          queue.push(JSON.parse(f.payload.toString("utf8")) as TelemetryServerMessage);
        }
      }
      for (const w of waiters.splice(0, waiters.length)) w();
    };

    socket.on("error", (err) => {
      if (!upgraded) reject(err);
    });

    socket.on("data", (chunk: Buffer) => {
      rawBuf = Buffer.concat([rawBuf, chunk]);
      if (!upgraded) {
        const end = rawBuf.indexOf("\r\n\r\n");
        if (end === -1) return;
        upgraded = true;
        rawBuf = rawBuf.subarray(end + 4);
        if (rawBuf.length > 0) drain();
        resolve({
          sendJson: (payload) => socket.write(encodeMaskedClientFrame(JSON.stringify(payload))),
          nextJson: (predicate, timeoutMs = 2000) =>
            new Promise((res, rej) => {
              const tryPop = () => {
                const idx = predicate ? queue.findIndex(predicate) : 0;
                if (idx >= 0 && idx < queue.length) {
                  const [item] = queue.splice(idx, 1);
                  clearTimeout(timer);
                  res(item);
                  return true;
                }
                return false;
              };
              const timer = setTimeout(() => rej(new Error("Timed out waiting for coaching WS message")), timeoutMs);
              if (!tryPop()) {
                const check = () => {
                  if (!tryPop()) waiters.push(check);
                };
                waiters.push(check);
              }
            }),
          close: () => {
            if (!socket.destroyed) {
              socket.write(encodeMaskedClientFrame(Buffer.alloc(0), WS_OPCODE_CLOSE));
              socket.end();
            }
          },
        });
        return;
      }
      drain();
    });
  });
}

describe("Coaching Notification Validation & Automatic Cues", () => {
  it("validates coaching:send and coaching:ack payloads strictly", () => {
    expect(
      validateTelemetryClientMessage({
        type: "coaching:send",
        sessionId: "s-1",
        kind: "trainer_nudge",
        message: "Keep breathing steady!",
      }).ok,
    ).toBe(true);

    expect(
      validateTelemetryClientMessage({
        type: "coaching:send",
        sessionId: "s-1",
        kind: "invalid_kind",
        message: "Hello",
      }).ok,
    ).toBe(false);

    expect(
      validateTelemetryClientMessage({
        type: "coaching:send",
        sessionId: "s-1",
        kind: "peer_encouragement",
        message: "   ",
      }).ok,
    ).toBe(false);

    expect(
      validateTelemetryClientMessage({
        type: "coaching:ack",
        sessionId: "s-1",
        notificationId: "coach-123",
      }).ok,
    ).toBe(true);
  });

  it("generates automatic trainer nudges when exceeding target zone and form reminders on checkpoints", () => {
    const z4 = classifyHeartRateZone(166, 190);
    const nudge = buildAutomaticCoachingCue({
      sessionId: "s-2",
      zone: z4,
      targetZone: 2,
      activityType: "Running",
      sampleCount: 2,
    });
    expect(nudge?.kind).toBe("trainer_nudge");
    expect(nudge?.message).toContain("Zone 4");

    const z2 = classifyHeartRateZone(128, 190);
    const formCue = buildAutomaticCoachingCue({
      sessionId: "s-2",
      zone: z2,
      targetZone: 2,
      activityType: "Strength & Conditioning",
      sampleCount: 1,
    });
    expect(formCue?.kind).toBe("form_reminder");
  });
});

describe("Bi-directional WebSocket Coaching Notifications (/api/telemetry)", () => {
  let server: Server;
  let detach: () => void;
  let port: number;
  let authCookie: string;
  const previousSecret = process.env.NEXTAUTH_SECRET;

  beforeAll(async () => {
    process.env.NEXTAUTH_SECRET = "coaching-ws-unit-secret";
    authCookie = `${SESSION_COOKIE}=${createSessionToken("athlete-1")}`;
    server = createServer((_, res) => {
      res.statusCode = 404;
      res.end();
    });
    detach = attachTelemetryWebSocketServer(server);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        port = typeof addr === "object" && addr ? addr.port : 0;
        resolve();
      });
    });
  });

  afterAll(async () => {
    detach();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (previousSecret === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = previousSecret;
  });

  beforeEach(() => {
    getTelemetrySessionHub().clearAll();
  });

  it("fans out trainer nudges, form reminders, peer encouragement, auto-cues, and acknowledgments across WebSocket clients", async () => {
    const path = "/api/telemetry?sessionId=coach-room-9";
    const athleteWs = await connectWs(port, path, authCookie);
    const trainerWs = await connectWs(port, path, authCookie);
    await athleteWs.nextJson((m) => m.type === "session:ack");
    await trainerWs.nextJson((m) => m.type === "session:ack");

    // 1. Trainer sends a live trainer_nudge -> athlete receives instantly
    trainerWs.sendJson({
      type: "coaching:send",
      sessionId: "coach-room-9",
      kind: "trainer_nudge",
      senderName: "Coach Elena",
      title: "Hold Strong Cadence",
      message: "Two minutes left in this block — keep cadence above 88 rpm!",
    });
    const nudgeMsg = await athleteWs.nextJson((m) => m.type === "coaching:notification");
    expect(nudgeMsg.type).toBe("coaching:notification");
    let nudgeId = "";
    if (nudgeMsg.type === "coaching:notification") {
      expect(nudgeMsg.notification.kind).toBe("trainer_nudge");
      expect(nudgeMsg.notification.senderName).toBe("Coach Elena");
      nudgeId = nudgeMsg.notification.id;
    }

    // 2. Peer sends live peer_encouragement -> athlete receives instantly
    trainerWs.sendJson({
      type: "coaching:send",
      sessionId: "coach-room-9",
      kind: "peer_encouragement",
      senderName: "Maya",
      message: "Let's go!! You've got this!",
    });
    const peerMsg = await athleteWs.nextJson(
      (m) => m.type === "coaching:notification" && m.notification.kind === "peer_encouragement",
    );
    expect(peerMsg.type).toBe("coaching:notification");

    // 3. Athlete acknowledges trainer nudge -> trainer receives coaching:acknowledged
    athleteWs.sendJson({
      type: "coaching:ack",
      sessionId: "coach-room-9",
      notificationId: nudgeId,
    });
    const acked = await trainerWs.nextJson((m) => m.type === "coaching:acknowledged");
    if (acked.type === "coaching:acknowledged") {
      expect(acked.notificationId).toBe(nudgeId);
    }

    // 4. Athlete streams BPM 168 above Zone 2 target -> server auto-emits trainer_nudge
    athleteWs.sendJson({
      type: "metric:sample",
      sessionId: "coach-room-9",
      bpm: 168,
      cadenceRpm: 96,
      timestampMs: Date.now(),
    });
    const autoNudge = await athleteWs.nextJson(
      (m) => m.type === "coaching:notification" && m.notification.kind === "trainer_nudge",
    );
    if (autoNudge.type === "coaching:notification") {
      expect(autoNudge.notification.message).toContain("Zone 4");
    }

    athleteWs.close();
    trainerWs.close();
  });
});

describe("/api/telemetry/coaching REST + Live SSE Broadcast", () => {
  const previousSecret = process.env.NEXTAUTH_SECRET;

  beforeAll(() => {
    process.env.NEXTAUTH_SECRET = "coaching-ws-unit-secret";
  });

  afterAll(() => {
    if (previousSecret === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = previousSecret;
  });

  beforeEach(() => {
    getTelemetrySessionHub().clearAll();
    mockCookieValue = createSessionToken("sse-coach-user");
  });

  it("enforces 401 when signed out and 400 on invalid coaching notification body", async () => {
    mockCookieValue = undefined;
    const unauth = await getCoaching(new Request("http://localhost/api/telemetry/coaching"));
    expect(unauth.status).toBe(401);

    mockCookieValue = createSessionToken("sse-coach-user");
    const bad = await postCoaching(
      new Request("http://localhost/api/telemetry/coaching", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: "s-rest", kind: "unknown", message: "Hi" }),
      }),
    );
    expect(bad.status).toBe(400);
  });

  it("publishes form reminders via POST and acknowledges via PATCH while streaming live to /api/telemetry SSE", async () => {
    const controller = new AbortController();
    const sseRes = await getTelemetry(
      new Request("http://localhost/api/telemetry?stream=1&sessionId=rest-live-1", {
        signal: controller.signal,
      }),
    );
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();

    // Consume initial session:ack
    await reader.read();

    const postRes = await postCoaching(
      new Request("http://localhost/api/telemetry/coaching", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: "rest-live-1",
          kind: "form_reminder",
          senderName: "Form Coach Kai",
          title: "Knee Tracking Check",
          message: "Keep knees tracking cleanly over your second toe on every squat rep.",
        }),
      }),
    );
    expect(postRes.status).toBe(201);
    const postJson = (await postRes.json()) as { notification: { id: string } };
    const notifId = postJson.notification.id;

    // Live SSE subscriber receives coaching:notification immediately
    const chunk1 = await reader.read();
    const text1 = decoder.decode(chunk1.value);
    expect(text1).toContain("event: coaching:notification");
    expect(text1).toContain("Knee Tracking Check");

    // PATCH acknowledges and broadcasts coaching:acknowledged
    const patchRes = await patchCoaching(
      new Request("http://localhost/api/telemetry/coaching", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: "rest-live-1", notificationId: notifId }),
      }),
    );
    expect(patchRes.status).toBe(200);

    const chunk2 = await reader.read();
    const text2 = decoder.decode(chunk2.value);
    expect(text2).toContain("event: coaching:acknowledged");
    expect(text2).toContain(notifId);

    // GET lists persisted session notifications with acknowledged=true
    const getRes = await getCoaching(new Request("http://localhost/api/telemetry/coaching?sessionId=rest-live-1"));
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as { notifications: Array<{ id: string; acknowledged: boolean }> };
    expect(getJson.notifications[0].id).toBe(notifId);
    expect(getJson.notifications[0].acknowledged).toBe(true);

    controller.abort();
    await reader.cancel();
  });
});
