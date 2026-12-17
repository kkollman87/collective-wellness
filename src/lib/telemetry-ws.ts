import { createHash, randomUUID } from "node:crypto";
import {
  buildAutomaticCoachingCue,
  buildZoneGuidance,
  classifyHeartRateZone,
  computeHeartRateZones,
  createInitialTelemetrySummary,
  defaultCoachingMetadata,
  validateTelemetryClientMessage,
  type ActiveTelemetrySummary,
  type CoachingNotification,
  type TelemetryClientMessage,
  type TelemetryServerMessage,
  type WorkoutMetricSample,
} from "./telemetry";

const WS_MAGIC_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
export const WS_OPCODE_CONTINUATION = 0x0;
export const WS_OPCODE_TEXT = 0x1;
export const WS_OPCODE_BINARY = 0x2;
export const WS_OPCODE_CLOSE = 0x8;
export const WS_OPCODE_PING = 0x9;
export const WS_OPCODE_PONG = 0xa;

export const MAX_WS_FRAME_BYTES = 64 * 1024; // 64 KiB per telemetry frame

/**
 * Computes the standard RFC 6455 Sec-WebSocket-Accept header value.
 */
export function computeWebSocketAcceptKey(secWebSocketKey: string): string {
  return createHash("sha1")
    .update(secWebSocketKey.trim() + WS_MAGIC_GUID, "utf8")
    .digest("base64");
}

/**
 * Encodes a server-to-client (unmasked) RFC 6455 WebSocket frame.
 */
export function encodeWsFrame(payload: Buffer | string, opcode: number = WS_OPCODE_TEXT): Buffer {
  const data = typeof payload === "string" ? Buffer.from(payload, "utf8") : payload;
  const len = data.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, data]);
}

export type DecodedWsFrame = {
  fin: boolean;
  opcode: number;
  masked: boolean;
  payload: Buffer;
};

/**
 * Decodes zero or more complete RFC 6455 frames from a raw TCP buffer,
 * returning both decoded frames and any incomplete trailing bytes.
 */
export function decodeWsFrames(buffer: Buffer): {
  frames: DecodedWsFrame[];
  remainder: Buffer;
  protocolError?: string;
} {
  const frames: DecodedWsFrame[] = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const firstByte = buffer[offset];
    const secondByte = buffer[offset + 1];
    const fin = (firstByte & 0x80) !== 0;
    const opcode = firstByte & 0x0f;
    const masked = (secondByte & 0x80) !== 0;
    let payloadLen = secondByte & 0x7f;
    let headerLen = 2;

    if (payloadLen === 126) {
      if (offset + 4 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buffer.length) break;
      const bigLen = buffer.readBigUInt64BE(offset + 2);
      if (bigLen > BigInt(MAX_WS_FRAME_BYTES)) {
        return { frames, remainder: Buffer.alloc(0), protocolError: "Frame exceeds max telemetry size." };
      }
      payloadLen = Number(bigLen);
      headerLen = 10;
    }

    if (payloadLen > MAX_WS_FRAME_BYTES) {
      return { frames, remainder: Buffer.alloc(0), protocolError: "Frame exceeds max telemetry size." };
    }

    const maskBytes = masked ? 4 : 0;
    const totalLen = headerLen + maskBytes + payloadLen;
    if (offset + totalLen > buffer.length) break;

    const payloadStart = offset + headerLen + maskBytes;
    const rawPayload = Buffer.from(buffer.subarray(payloadStart, payloadStart + payloadLen));
    if (masked) {
      const maskKey = buffer.subarray(offset + headerLen, offset + headerLen + 4);
      for (let i = 0; i < rawPayload.length; i++) {
        rawPayload[i] ^= maskKey[i % 4];
      }
    }

    frames.push({ fin, opcode, masked, payload: rawPayload });
    offset += totalLen;
  }

  return {
    frames,
    remainder: offset < buffer.length ? Buffer.from(buffer.subarray(offset)) : Buffer.alloc(0),
  };
}

export type TelemetrySubscriber = {
  id: string;
  transport: "websocket" | "sse-duplex";
  send: (message: TelemetryServerMessage) => void;
};

type InternalSession = {
  userId: string;
  summary: ActiveTelemetrySummary;
  bpmSum: number;
  recentSamples: WorkoutMetricSample[];
  notifications: CoachingNotification[];
  subscribers: Map<string, TelemetrySubscriber>;
};

const MAX_RECENT_SAMPLES = 60;
const MAX_NOTIFICATIONS = 40;

export class TelemetrySessionHub {
  private sessions = new Map<string, InternalSession>();

  private sessionKey(userId: string, sessionId: string): string {
    return `${userId}:${sessionId}`;
  }

  getOrCreateSession(
    userId: string,
    sessionId: string,
    init?: { activityType?: string; maxHr?: number; restingHr?: number; targetZone?: 1 | 2 | 3 | 4 | 5 },
    nowMs = Date.now(),
  ): InternalSession {
    const key = this.sessionKey(userId, sessionId);
    const existing = this.sessions.get(key);
    if (existing) return existing;

    const created: InternalSession = {
      userId,
      summary: createInitialTelemetrySummary({
        sessionId,
        activityType: init?.activityType,
        maxHr: init?.maxHr,
        restingHr: init?.restingHr,
        targetZone: init?.targetZone,
        nowMs,
      }),
      bpmSum: 0,
      recentSamples: [],
      notifications: [],
      subscribers: new Map(),
    };
    this.sessions.set(key, created);
    return created;
  }

  getSessionSnapshot(userId: string, sessionId: string): {
    summary: ActiveTelemetrySummary;
    recentSamples: WorkoutMetricSample[];
    notifications: CoachingNotification[];
    connectedClients: number;
  } | null {
    const session = this.sessions.get(this.sessionKey(userId, sessionId));
    if (!session) return null;
    return {
      summary: { ...session.summary, zoneSeconds: { ...session.summary.zoneSeconds } },
      recentSamples: [...session.recentSamples],
      notifications: session.notifications.map((n) => ({ ...n })),
      connectedClients: session.subscribers.size,
    };
  }

  getSessionNotifications(userId: string, sessionId: string): CoachingNotification[] {
    const session = this.sessions.get(this.sessionKey(userId, sessionId));
    if (!session) return [];
    return session.notifications.map((n) => ({ ...n }));
  }

  subscribe(
    userId: string,
    sessionId: string,
    subscriber: TelemetrySubscriber,
  ): { ack: TelemetryServerMessage; unsubscribe: () => void } {
    const session = this.getOrCreateSession(userId, sessionId);
    session.subscribers.set(subscriber.id, subscriber);

    const ack: TelemetryServerMessage = {
      type: "session:ack",
      sessionId,
      transport: subscriber.transport,
      connectedClients: session.subscribers.size,
      summary: { ...session.summary, zoneSeconds: { ...session.summary.zoneSeconds } },
      zones: computeHeartRateZones(session.summary.maxHr),
      notifications: session.notifications.map((n) => ({ ...n })),
      serverTs: Date.now(),
    };

    return {
      ack,
      unsubscribe: () => {
        session.subscribers.delete(subscriber.id);
      },
    };
  }

  private broadcast(session: InternalSession, message: TelemetryServerMessage): void {
    for (const sub of session.subscribers.values()) {
      try {
        sub.send(message);
      } catch {
        session.subscribers.delete(sub.id);
      }
    }
  }

  processRawMessage(
    userId: string,
    raw: unknown,
    transport: "websocket" | "sse-duplex" = "websocket",
    nowMs = Date.now(),
  ): TelemetryServerMessage[] {
    const validated = validateTelemetryClientMessage(raw);
    if (!validated.ok) {
      return [{ type: "error", code: "INVALID_MESSAGE", message: validated.error }];
    }
    return this.processMessage(userId, validated.message, transport, nowMs);
  }

  processMessage(
    userId: string,
    msg: TelemetryClientMessage,
    transport: "websocket" | "sse-duplex" = "websocket",
    nowMs = Date.now(),
  ): TelemetryServerMessage[] {
    if (msg.type === "ping") {
      return [
        {
          type: "pong",
          clientTs: msg.clientTs,
          serverTs: nowMs,
          rttHintMs: Math.max(0, nowMs - msg.clientTs),
        },
      ];
    }

    if (msg.type === "session:start") {
      const key = this.sessionKey(userId, msg.sessionId);
      const existing = this.sessions.get(key);
      const subscribers = existing?.subscribers ?? new Map<string, TelemetrySubscriber>();
      const session: InternalSession = {
        userId,
        summary: createInitialTelemetrySummary({
          sessionId: msg.sessionId,
          activityType: msg.activityType,
          maxHr: msg.maxHr,
          restingHr: msg.restingHr,
          targetZone: msg.targetZone,
          nowMs,
        }),
        bpmSum: 0,
        recentSamples: [],
        notifications: existing?.notifications ?? [],
        subscribers,
      };
      this.sessions.set(key, session);

      const ack: TelemetryServerMessage = {
        type: "session:ack",
        sessionId: msg.sessionId,
        transport,
        connectedClients: session.subscribers.size,
        summary: { ...session.summary, zoneSeconds: { ...session.summary.zoneSeconds } },
        zones: computeHeartRateZones(session.summary.maxHr),
        notifications: session.notifications.map((n) => ({ ...n })),
        serverTs: nowMs,
      };
      this.broadcast(session, ack);
      return [ack];
    }

    const session = this.getOrCreateSession(userId, msg.sessionId, undefined, nowMs);

    if (msg.type === "coaching:send") {
      const defaults = defaultCoachingMetadata(msg.kind);
      const notification: CoachingNotification = {
        id: `coach-${randomUUID().slice(0, 12)}`,
        sessionId: msg.sessionId,
        kind: msg.kind,
        senderName: msg.senderName || defaults.senderName,
        senderRole: defaults.senderRole,
        title: msg.title || defaults.title,
        message: msg.message,
        exerciseName: msg.exerciseName ?? session.summary.activityType,
        zoneHint: msg.zoneHint ?? session.summary.targetZone,
        priority: msg.priority ?? defaults.priority,
        createdAtMs: nowMs,
        acknowledged: false,
      };
      this.appendNotification(session, notification);
      const out: TelemetryServerMessage = {
        type: "coaching:notification",
        sessionId: msg.sessionId,
        notification,
        serverTs: nowMs,
      };
      this.broadcast(session, out);
      return [out];
    }

    if (msg.type === "coaching:ack") {
      for (const item of session.notifications) {
        if (item.id === msg.notificationId) {
          item.acknowledged = true;
        }
      }
      const out: TelemetryServerMessage = {
        type: "coaching:acknowledged",
        sessionId: msg.sessionId,
        notificationId: msg.notificationId,
        serverTs: nowMs,
      };
      this.broadcast(session, out);
      return [out];
    }

    if (msg.type === "command:set-target-zone") {
      session.summary.targetZone = msg.targetZone;
      const currentZone = session.summary.currentZone ?? msg.targetZone;
      const guidance = buildZoneGuidance(currentZone, msg.targetZone, session.summary.maxHr);
      const out: TelemetryServerMessage = {
        type: "zone:guidance",
        sessionId: msg.sessionId,
        guidance,
        summary: { ...session.summary, zoneSeconds: { ...session.summary.zoneSeconds } },
        serverTs: nowMs,
      };
      this.broadcast(session, out);
      return [out];
    }

    if (msg.type === "session:pause") {
      session.summary.status = "paused";
      const out: TelemetryServerMessage = {
        type: "session:summary",
        sessionId: msg.sessionId,
        summary: { ...session.summary, zoneSeconds: { ...session.summary.zoneSeconds } },
        serverTs: nowMs,
      };
      this.broadcast(session, out);
      return [out];
    }

    if (msg.type === "session:resume") {
      session.summary.status = "active";
      const out: TelemetryServerMessage = {
        type: "session:summary",
        sessionId: msg.sessionId,
        summary: { ...session.summary, zoneSeconds: { ...session.summary.zoneSeconds } },
        serverTs: nowMs,
      };
      this.broadcast(session, out);
      return [out];
    }

    if (msg.type === "session:end") {
      session.summary.status = "ended";
      session.summary.elapsedSeconds = Math.max(
        session.summary.elapsedSeconds,
        Math.round((nowMs - session.summary.startedAtMs) / 1000),
      );
      const out: TelemetryServerMessage = {
        type: "session:summary",
        sessionId: msg.sessionId,
        summary: { ...session.summary, zoneSeconds: { ...session.summary.zoneSeconds } },
        serverTs: nowMs,
      };
      this.broadcast(session, out);
      return [out];
    }

    if (msg.type !== "metric:sample") {
      return [];
    }

    const sampleTs = msg.timestampMs ?? nowMs;
    const prevTs = session.summary.lastSampleAtMs;
    const deltaSec =
      prevTs !== null && sampleTs > prevTs
        ? Math.min(30, Math.max(1, Math.round((sampleTs - prevTs) / 1000)))
        : 1;

    const zone = classifyHeartRateZone(msg.bpm, session.summary.maxHr);
    session.summary.status = "active";
    session.summary.sampleCount += 1;
    session.bpmSum += msg.bpm;
    session.summary.currentBpm = msg.bpm;
    session.summary.avgBpm = Math.round(session.bpmSum / session.summary.sampleCount);
    session.summary.peakBpm =
      session.summary.peakBpm === null ? msg.bpm : Math.max(session.summary.peakBpm, msg.bpm);
    session.summary.currentZone = zone.zone;
    session.summary.zoneSeconds[zone.zone] += deltaSec;
    session.summary.lastSampleAtMs = sampleTs;
    session.summary.elapsedSeconds = Math.max(
      session.summary.elapsedSeconds + deltaSec,
      Math.round((sampleTs - session.summary.startedAtMs) / 1000),
    );

    if (typeof msg.calories === "number") {
      session.summary.totalCalories = Math.max(session.summary.totalCalories, Math.round(msg.calories));
    } else {
      // Incremental calorie estimate from active heart-rate intensity
      const kcalPerMin = Math.max(2.5, (msg.bpm - session.summary.restingHr) * 0.12);
      session.summary.totalCalories = Math.round(
        (session.summary.totalCalories + (kcalPerMin * deltaSec) / 60) * 10,
      ) / 10;
    }

    if (typeof msg.distanceMeters === "number") {
      session.summary.totalDistanceMeters = Math.max(
        session.summary.totalDistanceMeters,
        Math.round(msg.distanceMeters),
      );
    }
    if (typeof msg.reps === "number") {
      session.summary.totalReps = Math.max(session.summary.totalReps, Math.round(msg.reps));
    }
    if (typeof msg.sets === "number") {
      session.summary.totalSets = Math.max(session.summary.totalSets, Math.round(msg.sets));
    }
    if (typeof msg.cadenceRpm === "number") {
      session.summary.latestCadenceRpm = Math.round(msg.cadenceRpm);
    }
    if (typeof msg.powerWatts === "number") {
      session.summary.latestPowerWatts = Math.round(msg.powerWatts);
    }

    const sample: WorkoutMetricSample = {
      bpm: msg.bpm,
      cadenceRpm: msg.cadenceRpm ?? null,
      powerWatts: msg.powerWatts ?? null,
      distanceMeters: msg.distanceMeters ?? null,
      calories: msg.calories ?? null,
      reps: msg.reps ?? null,
      sets: msg.sets ?? null,
      timestampMs: sampleTs,
    };
    session.recentSamples.push(sample);
    if (session.recentSamples.length > MAX_RECENT_SAMPLES) {
      session.recentSamples.shift();
    }

    const guidance = buildZoneGuidance(zone.zone, session.summary.targetZone, session.summary.maxHr);
    const frame: TelemetryServerMessage = {
      type: "telemetry:frame",
      sessionId: msg.sessionId,
      sample,
      zone,
      guidance,
      summary: { ...session.summary, zoneSeconds: { ...session.summary.zoneSeconds } },
      latencyMs: Math.max(0, nowMs - sampleTs),
      serverTs: nowMs,
    };

    this.broadcast(session, frame);

    const emitted: TelemetryServerMessage[] = [frame];
    const autoCue = buildAutomaticCoachingCue({
      sessionId: msg.sessionId,
      zone,
      targetZone: session.summary.targetZone,
      activityType: session.summary.activityType,
      sampleCount: session.summary.sampleCount,
      cadenceRpm: msg.cadenceRpm,
      nowMs,
    });
    if (autoCue) {
      this.appendNotification(session, autoCue);
      const cueMsg: TelemetryServerMessage = {
        type: "coaching:notification",
        sessionId: msg.sessionId,
        notification: autoCue,
        serverTs: nowMs,
      };
      this.broadcast(session, cueMsg);
      emitted.push(cueMsg);
    }

    return emitted;
  }

  private appendNotification(session: InternalSession, notification: CoachingNotification): void {
    session.notifications.unshift(notification);
    if (session.notifications.length > MAX_NOTIFICATIONS) {
      session.notifications.length = MAX_NOTIFICATIONS;
    }
  }

  deleteSession(userId: string, sessionId: string): boolean {
    return this.sessions.delete(this.sessionKey(userId, sessionId));
  }

  clearAll(): void {
    this.sessions.clear();
  }
}

const globalHubKey = "__cwTelemetrySessionHub__";
export function getTelemetrySessionHub(): TelemetrySessionHub {
  const g = globalThis as Record<string, unknown>;
  if (!(g[globalHubKey] instanceof TelemetrySessionHub)) {
    g[globalHubKey] = new TelemetrySessionHub();
  }
  return g[globalHubKey] as TelemetrySessionHub;
}
