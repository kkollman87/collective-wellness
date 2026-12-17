import { cookies } from "next/headers";
import { handleApiError, NO_STORE_HEADERS, parseJsonObject } from "../../../../lib/api-error";
import { SESSION_COOKIE, verifySessionToken } from "../../../../lib/session";
import { COACHING_QUICK_PRESETS, TELEMETRY_PROTOCOL } from "../../../../lib/telemetry";
import { getTelemetrySessionHub } from "../../../../lib/telemetry-ws";

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

export async function GET(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to receive live coaching notifications." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const url = new URL(request.url);
    const sessionId = url.searchParams.get("sessionId")?.trim().slice(0, 64) || "active-workout";
    const hub = getTelemetrySessionHub();
    const notifications = hub.getSessionNotifications(userId, sessionId);

    return Response.json(
      {
        protocol: TELEMETRY_PROTOCOL,
        sessionId,
        notifications,
        presets: COACHING_QUICK_PRESETS,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "telemetry/coaching/GET", "Unable to load coaching notifications.");
  }
}

export async function POST(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to publish live coaching notifications." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;

    const sessionId =
      typeof parsed.body.sessionId === "string" && parsed.body.sessionId.trim()
        ? parsed.body.sessionId.trim().slice(0, 64)
        : "active-workout";

    const hub = getTelemetrySessionHub();
    const frames = hub.processRawMessage(
      userId,
      {
        type: "coaching:send",
        sessionId,
        kind: parsed.body.kind,
        senderName: parsed.body.senderName,
        title: parsed.body.title,
        message: parsed.body.message,
        exerciseName: parsed.body.exerciseName,
        zoneHint: parsed.body.zoneHint,
        priority: parsed.body.priority,
      },
      "sse-duplex",
    );

    const errorFrame = frames.find((f) => f.type === "error");
    if (errorFrame && errorFrame.type === "error") {
      return Response.json(
        { error: errorFrame.message, code: errorFrame.code },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const emitted = frames.find((f) => f.type === "coaching:notification");
    return Response.json(
      {
        ok: true,
        protocol: TELEMETRY_PROTOCOL,
        notification: emitted && emitted.type === "coaching:notification" ? emitted.notification : null,
        frames,
      },
      { status: 201, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "telemetry/coaching/POST", "Unable to send coaching notification.");
  }
}

export async function PATCH(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to acknowledge coaching notifications." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;

    const sessionId =
      typeof parsed.body.sessionId === "string" && parsed.body.sessionId.trim()
        ? parsed.body.sessionId.trim().slice(0, 64)
        : "active-workout";

    const hub = getTelemetrySessionHub();
    const frames = hub.processRawMessage(
      userId,
      {
        type: "coaching:ack",
        sessionId,
        notificationId: parsed.body.notificationId,
      },
      "sse-duplex",
    );

    const errorFrame = frames.find((f) => f.type === "error");
    if (errorFrame && errorFrame.type === "error") {
      return Response.json(
        { error: errorFrame.message, code: errorFrame.code },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    return Response.json({ ok: true, frames }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleApiError(error, "telemetry/coaching/PATCH", "Unable to acknowledge coaching notification.");
  }
}
