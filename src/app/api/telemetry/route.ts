import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { handleApiError, NO_STORE_HEADERS, parseJsonObject } from "../../../lib/api-error";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";
import {
  computeHeartRateZones,
  DEFAULT_MAX_HR,
  TELEMETRY_PROTOCOL,
  type TelemetryServerMessage,
} from "../../../lib/telemetry";
import { computeWebSocketAcceptKey, getTelemetrySessionHub } from "../../../lib/telemetry-ws";

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

export async function GET(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to open a live workout telemetry stream." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const url = new URL(request.url);
    const sessionId = url.searchParams.get("sessionId")?.trim().slice(0, 64) || "active-workout";
    const upgradeHeader = request.headers.get("upgrade")?.toLowerCase();
    const wsKey = request.headers.get("sec-websocket-key")?.trim();

    // If a WebSocket upgrade reaches the App Router HTTP handler directly without the Node upgrade hook,
    // return RFC 6455 negotiation metadata + duplex SSE fallback hint.
    if (upgradeHeader === "websocket" && wsKey) {
      return Response.json(
        {
          upgradeRequired: true,
          protocol: TELEMETRY_PROTOCOL,
          wsAccept: computeWebSocketAcceptKey(wsKey),
          sseFallback: `/api/telemetry?stream=1&sessionId=${encodeURIComponent(sessionId)}`,
          upstreamEndpoint: "/api/telemetry",
        },
        {
          status: 426,
          headers: {
            ...NO_STORE_HEADERS,
            Upgrade: "websocket",
            Connection: "Upgrade",
            "Sec-WebSocket-Accept": computeWebSocketAcceptKey(wsKey),
            "X-Telemetry-Protocol": TELEMETRY_PROTOCOL,
          },
        },
      );
    }

    const hub = getTelemetrySessionHub();
    const wantsStream =
      url.searchParams.get("stream") === "1" ||
      (request.headers.get("accept") || "").includes("text/event-stream");

    if (wantsStream) {
      const encoder = new TextEncoder();
      const subscriberId = randomUUID();
      let cleanup: (() => void) | null = null;

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          let closed = false;
          const pushEvent = (msg: TelemetryServerMessage) => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(`event: ${msg.type}\ndata: ${JSON.stringify(msg)}\n\n`));
            } catch {
              closed = true;
            }
          };

          const { ack, unsubscribe } = hub.subscribe(userId, sessionId, {
            id: subscriberId,
            transport: "sse-duplex",
            send: pushEvent,
          });
          pushEvent(ack);

          const heartbeat = setInterval(() => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(`: heartbeat ${Date.now()}\n\n`));
            } catch {
              closed = true;
            }
          }, 15_000);

          cleanup = () => {
            if (closed) return;
            closed = true;
            clearInterval(heartbeat);
            unsubscribe();
            try {
              controller.close();
            } catch {
              /* stream already closed */
            }
          };

          request.signal.addEventListener("abort", () => cleanup?.(), { once: true });
        },
        cancel() {
          cleanup?.();
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-store, no-transform",
          Connection: "keep-alive",
          "X-Telemetry-Protocol": TELEMETRY_PROTOCOL,
        },
      });
    }

    const snapshot = hub.getSessionSnapshot(userId, sessionId);
    const maxHr = snapshot?.summary.maxHr ?? DEFAULT_MAX_HR;

    return Response.json(
      {
        protocol: TELEMETRY_PROTOCOL,
        transports: ["websocket", "sse-duplex"],
        wsPath: `/api/telemetry?sessionId=${encodeURIComponent(sessionId)}`,
        ssePath: `/api/telemetry?stream=1&sessionId=${encodeURIComponent(sessionId)}`,
        coachingPath: `/api/telemetry/coaching?sessionId=${encodeURIComponent(sessionId)}`,
        zones: computeHeartRateZones(maxHr),
        notifications: snapshot?.notifications ?? [],
        session: snapshot,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "telemetry/GET", "Unable to initialize workout telemetry stream.");
  }
}

export async function POST(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to stream workout telemetry metrics." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;

    const hub = getTelemetrySessionHub();
    const frames = hub.processRawMessage(userId, parsed.body, "sse-duplex");
    const errorFrame = frames.find((f) => f.type === "error");
    if (errorFrame && errorFrame.type === "error") {
      return Response.json(
        { error: errorFrame.message, code: errorFrame.code },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    return Response.json(
      {
        ok: true,
        protocol: TELEMETRY_PROTOCOL,
        frames,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "telemetry/POST", "Unable to process workout telemetry sample.");
  }
}

export async function DELETE(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to close a workout telemetry session." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const url = new URL(request.url);
    const sessionId = url.searchParams.get("sessionId")?.trim().slice(0, 64);
    if (!sessionId) {
      return Response.json({ error: "sessionId query parameter is required." }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const hub = getTelemetrySessionHub();
    const ended = hub.processMessage(userId, { type: "session:end", sessionId }, "sse-duplex");
    const deleted = hub.deleteSession(userId, sessionId);

    return Response.json({ ok: true, deleted, frames: ended }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleApiError(error, "telemetry/DELETE", "Unable to end workout telemetry session.");
  }
}
