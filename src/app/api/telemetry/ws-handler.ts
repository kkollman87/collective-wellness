import { randomUUID } from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";
import { TELEMETRY_PROTOCOL, type TelemetryServerMessage } from "../../../lib/telemetry";
import {
  computeWebSocketAcceptKey,
  decodeWsFrames,
  encodeWsFrame,
  getTelemetrySessionHub,
  MAX_WS_FRAME_BYTES,
  WS_OPCODE_CLOSE,
  WS_OPCODE_CONTINUATION,
  WS_OPCODE_PING,
  WS_OPCODE_PONG,
  WS_OPCODE_TEXT,
} from "../../../lib/telemetry-ws";

const HEARTBEAT_INTERVAL_MS = 20_000;

function parseCookieHeader(rawCookie?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!rawCookie) return out;
  for (const part of rawCookie.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function rejectUpgrade(socket: Duplex, statusCode: number, statusText: string, body: string): void {
  if (!socket.writable) return;
  socket.write(
    `HTTP/1.1 ${statusCode} ${statusText}\r\n` +
      `Content-Type: text/plain; charset=utf-8\r\n` +
      `Content-Length: ${Buffer.byteLength(body, "utf8")}\r\n` +
      `Connection: close\r\n\r\n` +
      body,
  );
  socket.destroy();
}

export type TelemetryWebSocketConnection = {
  id: string;
  userId: string;
  sessionId: string;
  sendMessage: (msg: TelemetryServerMessage) => void;
  close: (code?: number, reason?: string) => void;
};

/**
 * Handles an HTTP -> RFC 6455 WebSocket upgrade on `/api/telemetry`, authenticating
 * the session cookie and binding bi-directional active workout & heart-rate zone streaming.
 */
export function handleTelemetryWebSocketUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer = Buffer.alloc(0),
): TelemetryWebSocketConnection | null {
  const host = req.headers.host || "127.0.0.1";
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(req.url || "/api/telemetry", `http://${host}`);
  } catch {
    rejectUpgrade(socket, 400, "Bad Request", "Malformed upgrade URL.");
    return null;
  }

  if (parsedUrl.pathname !== "/api/telemetry") {
    return null;
  }

  const upgradeHeader = String(req.headers.upgrade || "").toLowerCase();
  const wsKey = typeof req.headers["sec-websocket-key"] === "string" ? req.headers["sec-websocket-key"].trim() : "";
  if (upgradeHeader !== "websocket" || !wsKey) {
    rejectUpgrade(socket, 400, "Bad Request", "Missing WebSocket upgrade headers.");
    return null;
  }

  const cookies = parseCookieHeader(req.headers.cookie);
  const claims = verifySessionToken(cookies[SESSION_COOKIE]);
  if (!claims?.sub) {
    rejectUpgrade(socket, 401, "Unauthorized", "Sign in required for workout telemetry WebSocket.");
    return null;
  }

  const userId = claims.sub;
  const rawSessionId = parsedUrl.searchParams.get("sessionId")?.trim().slice(0, 64);
  const sessionId = rawSessionId || `wk-${randomUUID().slice(0, 8)}`;

  const requestedProtocols = String(req.headers["sec-websocket-protocol"] || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const selectedProtocol = requestedProtocols.includes(TELEMETRY_PROTOCOL) ? TELEMETRY_PROTOCOL : null;

  const acceptKey = computeWebSocketAcceptKey(wsKey);
  const handshakeLines = [
    "HTTP/1.1 101 Switching Protocols",
    "Upgrade: websocket",
    "Connection: Upgrade",
    `Sec-WebSocket-Accept: ${acceptKey}`,
    ...(selectedProtocol ? [`Sec-WebSocket-Protocol: ${selectedProtocol}`] : []),
    "",
    "",
  ];
  socket.write(handshakeLines.join("\r\n"));

  const clientId = randomUUID();
  const hub = getTelemetrySessionHub();
  let closed = false;
  let rxBuffer: Buffer = head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
  let fragmentedChunks: Buffer[] = [];
  let fragmentedOpcode: number | null = null;

  const sendMessage = (msg: TelemetryServerMessage) => {
    if (closed || !socket.writable) return;
    socket.write(encodeWsFrame(JSON.stringify(msg), WS_OPCODE_TEXT));
  };

  const close = (code = 1000, reason = "") => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    unsubscribe();
    if (socket.writable) {
      const reasonBuf = Buffer.from(reason, "utf8");
      const closePayload = Buffer.alloc(2 + reasonBuf.length);
      closePayload.writeUInt16BE(code, 0);
      reasonBuf.copy(closePayload, 2);
      socket.write(encodeWsFrame(closePayload, WS_OPCODE_CLOSE));
    }
    socket.end();
  };

  const { ack, unsubscribe } = hub.subscribe(userId, sessionId, {
    id: clientId,
    transport: "websocket",
    send: sendMessage,
  });

  // Immediately deliver session:ack with heart-rate zones and active summary.
  sendMessage(ack);

  const heartbeat = setInterval(() => {
    if (closed || !socket.writable) {
      close(1001, "Socket closed");
      return;
    }
    socket.write(encodeWsFrame(Buffer.from("cw-hb", "utf8"), WS_OPCODE_PING));
  }, HEARTBEAT_INTERVAL_MS);
  if (typeof heartbeat.unref === "function") heartbeat.unref();

  const processBuffer = () => {
    if (closed || rxBuffer.length === 0) return;
    const { frames, remainder, protocolError } = decodeWsFrames(rxBuffer);
    rxBuffer = remainder;

    if (protocolError) {
      sendMessage({ type: "error", code: "PROTOCOL_ERROR", message: protocolError });
      close(1009, protocolError);
      return;
    }

    for (const frame of frames) {
      if (frame.opcode === WS_OPCODE_CLOSE) {
        close(1000, "Client closed");
        return;
      }
      if (frame.opcode === WS_OPCODE_PING) {
        if (socket.writable) socket.write(encodeWsFrame(frame.payload, WS_OPCODE_PONG));
        continue;
      }
      if (frame.opcode === WS_OPCODE_PONG) {
        continue;
      }

      if (frame.opcode === WS_OPCODE_TEXT || frame.opcode === WS_OPCODE_CONTINUATION) {
        if (frame.opcode === WS_OPCODE_TEXT) {
          fragmentedOpcode = WS_OPCODE_TEXT;
          fragmentedChunks = [frame.payload];
        } else if (fragmentedOpcode === WS_OPCODE_TEXT) {
          fragmentedChunks.push(frame.payload);
        }

        if (frame.fin && fragmentedOpcode === WS_OPCODE_TEXT) {
          const totalBytes = fragmentedChunks.reduce((acc, chunk) => acc + chunk.length, 0);
          fragmentedOpcode = null;
          if (totalBytes > MAX_WS_FRAME_BYTES) {
            fragmentedChunks = [];
            sendMessage({ type: "error", code: "FRAME_TOO_LARGE", message: "Telemetry frame too large." });
            close(1009, "Frame too large");
            return;
          }
          const rawText = Buffer.concat(fragmentedChunks).toString("utf8");
          fragmentedChunks = [];

          let parsedJson: unknown;
          try {
            parsedJson = JSON.parse(rawText);
          } catch {
            sendMessage({ type: "error", code: "INVALID_JSON", message: "Telemetry frame must be valid JSON." });
            continue;
          }

          // Default sessionId to the socket's bound sessionId when omitted by client.
          const enriched =
            parsedJson &&
            typeof parsedJson === "object" &&
            !Array.isArray(parsedJson) &&
            !("sessionId" in parsedJson)
              ? { ...(parsedJson as Record<string, unknown>), sessionId }
              : parsedJson;

          const responses = hub.processRawMessage(userId, enriched, "websocket");
          // Ping & error replies are unicast to sender; session broadcasts already went out via hub.
          for (const reply of responses) {
            if (reply.type === "pong" || reply.type === "error") {
              sendMessage(reply);
            }
          }
        }
      }
    }
  };

  socket.on("data", (chunk: Buffer) => {
    if (closed) return;
    rxBuffer = Buffer.concat([rxBuffer, chunk]);
    if (rxBuffer.length > MAX_WS_FRAME_BYTES * 2) {
      sendMessage({ type: "error", code: "BUFFER_OVERFLOW", message: "Inbound telemetry buffer limit exceeded." });
      close(1009, "Buffer overflow");
      return;
    }
    processBuffer();
  });

  socket.on("close", () => {
    if (!closed) {
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
    }
  });

  socket.on("error", () => {
    if (!closed) {
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
    }
  });

  // Process any trailing bytes sent immediately with the HTTP upgrade packet.
  if (rxBuffer.length > 0) {
    processBuffer();
  }

  return { id: clientId, userId, sessionId, sendMessage, close };
}

/**
 * Attaches the bi-directional `/api/telemetry` WebSocket upgrade listener to a Node HTTP server.
 */
export function attachTelemetryWebSocketServer(server: Server): () => void {
  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const urlPath = (req.url || "").split("?")[0];
    if (urlPath === "/api/telemetry") {
      handleTelemetryWebSocketUpgrade(req, socket, head);
    }
  };
  server.on("upgrade", onUpgrade);
  return () => server.off("upgrade", onUpgrade);
}
