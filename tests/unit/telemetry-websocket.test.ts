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
  buildZoneGuidance,
  classifyHeartRateZone,
  computeHeartRateZones,
  TELEMETRY_PROTOCOL,
  validateTelemetryClientMessage,
  type TelemetryServerMessage,
} from "../../src/lib/telemetry";
import {
  computeWebSocketAcceptKey,
  decodeWsFrames,
  encodeWsFrame,
  getTelemetrySessionHub,
  WS_OPCODE_CLOSE,
  WS_OPCODE_PING,
  WS_OPCODE_PONG,
  WS_OPCODE_TEXT,
} from "../../src/lib/telemetry-ws";
import { attachTelemetryWebSocketServer } from "../../src/app/api/telemetry/ws-handler";
import { DELETE as deleteTelemetry, GET as getTelemetry, POST as postTelemetry } from "../../src/app/api/telemetry/route";

/** Encodes a masked client-to-server RFC 6455 frame. */
function encodeMaskedClientFrame(payload: Buffer | string, opcode: number = WS_OPCODE_TEXT): Buffer {
  const data = typeof payload === "string" ? Buffer.from(payload, "utf8") : payload;
  const maskKey = randomBytes(4);
  const masked = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++) {
    masked[i] = data[i] ^ maskKey[i % 4];
  }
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

type TestWsClient = {
  handshakeHeaders: string;
  sendJson: (payload: unknown) => void;
  sendRawFrame: (payload: Buffer | string, opcode: number) => void;
  nextJson: (predicate?: (msg: TelemetryServerMessage) => boolean, timeoutMs?: number) => Promise<TelemetryServerMessage>;
  nextControlFrame: (opcode: number, timeoutMs?: number) => Promise<Buffer>;
  close: () => void;
};

async function connectRawWebSocket(options: {
  port: number;
  path: string;
  cookie?: string;
  protocol?: string;
}): Promise<{ statusLine: string; headersRaw: string; client: TestWsClient | null }> {
  return new Promise((resolve, reject) => {
    const wsKey = randomBytes(16).toString("base64");
    const socket = net.connect({ host: "127.0.0.1", port: options.port }, () => {
      const reqLines = [
        `GET ${options.path} HTTP/1.1`,
        `Host: 127.0.0.1:${options.port}`,
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Key: ${wsKey}`,
        "Sec-WebSocket-Version: 13",
        ...(options.protocol ? [`Sec-WebSocket-Protocol: ${options.protocol}`] : []),
        ...(options.cookie ? [`Cookie: ${options.cookie}`] : []),
        "",
        "",
      ];
      socket.write(reqLines.join("\r\n"));
    });

    let handshakeDone = false;
    let rawBuf: Buffer = Buffer.alloc(0);
    const jsonQueue: TelemetryServerMessage[] = [];
    const controlQueue: Array<{ opcode: number; payload: Buffer }> = [];
    const waiters: Array<() => void> = [];

    const notify = () => {
      for (const fn of waiters.splice(0, waiters.length)) fn();
    };

    const drainFrames = () => {
      const { frames, remainder } = decodeWsFrames(rawBuf);
      rawBuf = remainder;
      for (const frame of frames) {
        if (frame.opcode === WS_OPCODE_TEXT) {
          try {
            jsonQueue.push(JSON.parse(frame.payload.toString("utf8")) as TelemetryServerMessage);
          } catch {
            /* ignore non-JSON */
          }
        } else {
          controlQueue.push({ opcode: frame.opcode, payload: frame.payload });
        }
      }
      notify();
    };

    socket.on("error", (err) => {
      if (!handshakeDone) reject(err);
    });

    socket.on("data", (chunk: Buffer) => {
      rawBuf = Buffer.concat([rawBuf, chunk]);
      if (!handshakeDone) {
        const headerEnd = rawBuf.indexOf("\r\n\r\n");
        if (headerEnd === -1) return;
        handshakeDone = true;
        const headersRaw = rawBuf.subarray(0, headerEnd).toString("utf8");
        const statusLine = headersRaw.split("\r\n")[0] || "";
        rawBuf = rawBuf.subarray(headerEnd + 4);

        if (!statusLine.includes("101")) {
          socket.destroy();
          resolve({ statusLine, headersRaw, client: null });
          return;
        }

        const expectedAccept = computeWebSocketAcceptKey(wsKey);
        expect(headersRaw).toContain(`Sec-WebSocket-Accept: ${expectedAccept}`);

        const client: TestWsClient = {
          handshakeHeaders: headersRaw,
          sendJson: (payload) => {
            socket.write(encodeMaskedClientFrame(JSON.stringify(payload), WS_OPCODE_TEXT));
          },
          sendRawFrame: (payload, opcode) => {
            socket.write(encodeMaskedClientFrame(payload, opcode));
          },
          nextJson: (predicate, timeoutMs = 2000) =>
            new Promise((res, rej) => {
              const tryPop = () => {
                const idx = predicate ? jsonQueue.findIndex(predicate) : 0;
                if (idx >= 0 && idx < jsonQueue.length) {
                  const [item] = jsonQueue.splice(idx, 1);
                  clearTimeout(timer);
                  res(item);
                  return true;
                }
                return false;
              };
              const timer = setTimeout(() => rej(new Error("Timed out waiting for WebSocket JSON frame")), timeoutMs);
              if (!tryPop()) {
                const check = () => {
                  if (!tryPop()) waiters.push(check);
                };
                waiters.push(check);
              }
            }),
          nextControlFrame: (opcode, timeoutMs = 2000) =>
            new Promise((res, rej) => {
              const tryPop = () => {
                const idx = controlQueue.findIndex((f) => f.opcode === opcode);
                if (idx >= 0) {
                  const [item] = controlQueue.splice(idx, 1);
                  clearTimeout(timer);
                  res(item.payload);
                  return true;
                }
                return false;
              };
              const timer = setTimeout(() => rej(new Error(`Timed out waiting for WS opcode ${opcode}`)), timeoutMs);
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
        };

        if (rawBuf.length > 0) drainFrames();
        resolve({ statusLine, headersRaw, client });
        return;
      }

      drainFrames();
    });
  });
}

describe("Telemetry Heart Rate Zone Engine & RFC 6455 Codec", () => {
  it("computes 5 heart-rate zones and classifies BPM accurately", () => {
    const zones = computeHeartRateZones(190);
    expect(zones).toHaveLength(5);
    expect(zones[0].name).toBe("Recovery");
    expect(zones[1].name).toBe("Aerobic Base");
    expect(zones[4].name).toBe("Peak");

    expect(classifyHeartRateZone(108, 190).zone).toBe(1);
    expect(classifyHeartRateZone(128, 190).zone).toBe(2);
    expect(classifyHeartRateZone(146, 190).zone).toBe(3);
    expect(classifyHeartRateZone(164, 190).zone).toBe(4);
    expect(classifyHeartRateZone(180, 190).zone).toBe(5);

    expect(buildZoneGuidance(2, 2, 190).status).toBe("in-zone");
    expect(buildZoneGuidance(1, 3, 190).status).toBe("below");
    expect(buildZoneGuidance(4, 2, 190).status).toBe("above");
  });

  it("matches RFC 6455 Section 1.3 accept-key vector and round-trips masked frames", () => {
    expect(computeWebSocketAcceptKey("dGhlIHNhbXBsZSBub25jZQ==")).toBe("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");

    const payload = JSON.stringify({ type: "metric:sample", sessionId: "s1", bpm: 142 });
    const unmasked = encodeWsFrame(payload, WS_OPCODE_TEXT);
    const decodedUnmasked = decodeWsFrames(unmasked);
    expect(decodedUnmasked.frames).toHaveLength(1);
    expect(decodedUnmasked.frames[0].payload.toString("utf8")).toBe(payload);

    const masked = encodeMaskedClientFrame(payload, WS_OPCODE_TEXT);
    const decodedMasked = decodeWsFrames(masked);
    expect(decodedMasked.frames).toHaveLength(1);
    expect(decodedMasked.frames[0].masked).toBe(true);
    expect(decodedMasked.frames[0].payload.toString("utf8")).toBe(payload);
  });

  it("validates inbound telemetry messages and rejects out-of-range BPM", () => {
    expect(validateTelemetryClientMessage({ type: "metric:sample", sessionId: "w1", bpm: 135 }).ok).toBe(true);
    const invalid = validateTelemetryClientMessage({ type: "metric:sample", sessionId: "w1", bpm: 310 });
    expect(invalid.ok).toBe(false);
  });
});

describe("Bi-directional WebSocket Upgrade Handler (/api/telemetry)", () => {
  let server: Server;
  let detach: () => void;
  let port: number;
  let authCookie: string;
  const previousSecret = process.env.NEXTAUTH_SECRET;

  beforeAll(async () => {
    process.env.NEXTAUTH_SECRET = "telemetry-unit-test-secret-key";
    authCookie = `${SESSION_COOKIE}=${createSessionToken("user-telemetry-1")}`;
    server = createServer((_, res) => {
      res.statusCode = 404;
      res.end("Not found");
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
    if (previousSecret === undefined) {
      delete process.env.NEXTAUTH_SECRET;
    } else {
      process.env.NEXTAUTH_SECRET = previousSecret;
    }
  });

  beforeEach(() => {
    getTelemetrySessionHub().clearAll();
  });

  it("rejects unauthenticated WebSocket upgrade attempts with HTTP 401", async () => {
    const res = await connectRawWebSocket({ port, path: "/api/telemetry?sessionId=unauth-1" });
    expect(res.statusLine).toContain("401");
    expect(res.client).toBeNull();
  });

  it("streams active workout metrics, heart-rate zones, target commands, and multi-client broadcasts over WebSocket", async () => {
    const sessionPath = "/api/telemetry?sessionId=live-run-42";
    const conn1 = await connectRawWebSocket({
      port,
      path: sessionPath,
      cookie: authCookie,
      protocol: TELEMETRY_PROTOCOL,
    });
    expect(conn1.statusLine).toContain("101");
    expect(conn1.headersRaw).toContain(`Sec-WebSocket-Protocol: ${TELEMETRY_PROTOCOL}`);
    const ws1 = conn1.client!;

    // Immediately receives session:ack with 5 heart rate zones
    const ack1 = await ws1.nextJson((m) => m.type === "session:ack");
    expect(ack1.type).toBe("session:ack");
    if (ack1.type === "session:ack") {
      expect(ack1.transport).toBe("websocket");
      expect(ack1.zones).toHaveLength(5);
    }

    // Second client joins the same workout session to verify bi-directional fan-out
    const conn2 = await connectRawWebSocket({
      port,
      path: sessionPath,
      cookie: authCookie,
      protocol: TELEMETRY_PROTOCOL,
    });
    const ws2 = conn2.client!;
    await ws2.nextJson((m) => m.type === "session:ack");

    // Start workout session
    ws1.sendJson({
      type: "session:start",
      sessionId: "live-run-42",
      activityType: "Running",
      maxHr: 190,
      targetZone: 2,
    });
    const startedAck = await ws2.nextJson((m) => m.type === "session:ack" && m.summary.activityType === "Running");
    expect(startedAck.type).toBe("session:ack");

    // Stream BPM 128 -> Zone 2 Aerobic Base (in-zone)
    ws1.sendJson({
      type: "metric:sample",
      sessionId: "live-run-42",
      bpm: 128,
      cadenceRpm: 84,
      timestampMs: Date.now(),
    });
    const frame1 = await ws1.nextJson((m) => m.type === "telemetry:frame" && m.sample.bpm === 128);
    const peerFrame1 = await ws2.nextJson((m) => m.type === "telemetry:frame" && m.sample.bpm === 128);
    expect(frame1.type).toBe("telemetry:frame");
    expect(peerFrame1.type).toBe("telemetry:frame");
    if (frame1.type === "telemetry:frame") {
      expect(frame1.zone.zone).toBe(2);
      expect(frame1.guidance.status).toBe("in-zone");
      expect(frame1.summary.currentBpm).toBe(128);
    }

    // Stream BPM 166 -> Zone 4 Threshold (above target Zone 2)
    ws1.sendJson({
      type: "metric:sample",
      sessionId: "live-run-42",
      bpm: 166,
      cadenceRpm: 98,
      timestampMs: Date.now(),
    });
    const frame2 = await ws1.nextJson((m) => m.type === "telemetry:frame" && m.sample.bpm === 166);
    if (frame2.type === "telemetry:frame") {
      expect(frame2.zone.zone).toBe(4);
      expect(frame2.guidance.status).toBe("above");
      expect(frame2.summary.peakBpm).toBe(166);
    }

    // Switch target zone from client 2 -> broadcast zone:guidance to client 1
    ws2.sendJson({
      type: "command:set-target-zone",
      sessionId: "live-run-42",
      targetZone: 4,
    });
    const guidanceUpdate = await ws1.nextJson((m) => m.type === "zone:guidance");
    if (guidanceUpdate.type === "zone:guidance") {
      expect(guidanceUpdate.guidance.targetZone).toBe(4);
      expect(guidanceUpdate.guidance.status).toBe("in-zone");
    }

    // Application-level ping -> pong
    const sentAt = Date.now();
    ws1.sendJson({ type: "ping", clientTs: sentAt });
    const pong = await ws1.nextJson((m) => m.type === "pong");
    if (pong.type === "pong") {
      expect(pong.clientTs).toBe(sentAt);
    }

    // RFC 6455 binary control PING -> server responds with PONG matching payload
    ws1.sendRawFrame(Buffer.from("cw-ping", "utf8"), WS_OPCODE_PING);
    const pongPayload = await ws1.nextControlFrame(WS_OPCODE_PONG);
    expect(pongPayload.toString("utf8")).toBe("cw-ping");

    // End session -> summary broadcast
    ws1.sendJson({ type: "session:end", sessionId: "live-run-42" });
    const ended = await ws2.nextJson((m) => m.type === "session:summary");
    if (ended.type === "session:summary") {
      expect(ended.summary.status).toBe("ended");
      expect(ended.summary.sampleCount).toBe(2);
    }

    ws1.close();
    ws2.close();
  });
});

describe("Next.js App Router /api/telemetry HTTP/SSE Duplex Fallback", () => {
  const previousSecret = process.env.NEXTAUTH_SECRET;

  beforeAll(() => {
    process.env.NEXTAUTH_SECRET = "telemetry-unit-test-secret-key";
  });

  afterAll(() => {
    if (previousSecret === undefined) {
      delete process.env.NEXTAUTH_SECRET;
    } else {
      process.env.NEXTAUTH_SECRET = previousSecret;
    }
  });

  beforeEach(() => {
    getTelemetrySessionHub().clearAll();
    mockCookieValue = createSessionToken("user-http-1");
  });

  it("returns 401 when unauthenticated", async () => {
    mockCookieValue = undefined;
    const res = await getTelemetry(new Request("http://localhost/api/telemetry"));
    expect(res.status).toBe(401);
  });

  it("returns 426 with Sec-WebSocket-Accept and sseFallback when Upgrade header hits HTTP GET", async () => {
    const res = await getTelemetry(
      new Request("http://localhost/api/telemetry?sessionId=http-ws-1", {
        headers: {
          Upgrade: "websocket",
          "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        },
      }),
    );
    expect(res.status).toBe(426);
    expect(res.headers.get("Sec-WebSocket-Accept")).toBe("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
    const body = (await res.json()) as { upgradeRequired: boolean; sseFallback: string };
    expect(body.upgradeRequired).toBe(true);
    expect(body.sseFallback).toContain("stream=1");
  });

  it("pushes POST metric samples in real time to an active GET ?stream=1 SSE subscriber and cleans up on DELETE", async () => {
    const controller = new AbortController();
    const sseRes = await getTelemetry(
      new Request("http://localhost/api/telemetry?stream=1&sessionId=duplex-7", {
        signal: controller.signal,
      }),
    );
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("Content-Type")).toContain("text/event-stream");

    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();

    // First chunk is session:ack
    const firstChunk = await reader.read();
    expect(decoder.decode(firstChunk.value)).toContain("event: session:ack");

    // Upstream POST sample pushes telemetry:frame immediately over SSE
    const postRes = await postTelemetry(
      new Request("http://localhost/api/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "metric:sample",
          sessionId: "duplex-7",
          bpm: 148,
          cadenceRpm: 92,
          timestampMs: Date.now(),
        }),
      }),
    );
    expect(postRes.status).toBe(200);

    const frameChunk = await reader.read();
    const frameText = decoder.decode(frameChunk.value);
    expect(frameText).toContain("event: telemetry:frame");
    expect(frameText).toContain('"bpm":148');

    controller.abort();
    await reader.cancel();

    // Invalid payload returns 400
    const badPost = await postTelemetry(
      new Request("http://localhost/api/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "metric:sample", sessionId: "duplex-7", bpm: 500 }),
      }),
    );
    expect(badPost.status).toBe(400);

    // DELETE tears down the session
    const delRes = await deleteTelemetry(new Request("http://localhost/api/telemetry?sessionId=duplex-7"));
    expect(delRes.status).toBe(200);
    const delBody = (await delRes.json()) as { ok: boolean; deleted: boolean };
    expect(delBody.ok).toBe(true);
    expect(delBody.deleted).toBe(true);
  });
});
