export type HeartRateZoneNumber = 1 | 2 | 3 | 4 | 5;

export type HeartRateZoneSpec = {
  readonly zone: HeartRateZoneNumber;
  readonly name: string;
  readonly description: string;
  readonly minPercent: number;
  readonly maxPercent: number;
  readonly minBpm: number;
  readonly maxBpm: number;
  readonly tone: "teal" | "sage" | "honey" | "clay" | "terracotta";
};

export type WorkoutMetricSample = {
  bpm: number;
  cadenceRpm?: number | null;
  powerWatts?: number | null;
  distanceMeters?: number | null;
  calories?: number | null;
  reps?: number | null;
  sets?: number | null;
  timestampMs: number;
};

export type TelemetryZoneClassification = {
  zone: HeartRateZoneNumber;
  name: string;
  percentMaxHr: number;
  tone: HeartRateZoneSpec["tone"];
  minBpm: number;
  maxBpm: number;
};

export type TelemetryZoneGuidance = {
  currentZone: HeartRateZoneNumber;
  targetZone: HeartRateZoneNumber;
  status: "below" | "in-zone" | "above";
  cue: string;
};

export type ActiveTelemetrySummary = {
  sessionId: string;
  activityType: string;
  status: "active" | "paused" | "ended";
  maxHr: number;
  restingHr: number;
  targetZone: HeartRateZoneNumber;
  startedAtMs: number;
  lastSampleAtMs: number | null;
  elapsedSeconds: number;
  sampleCount: number;
  currentBpm: number | null;
  avgBpm: number | null;
  peakBpm: number | null;
  currentZone: HeartRateZoneNumber | null;
  zoneSeconds: Record<HeartRateZoneNumber, number>;
  totalCalories: number;
  totalDistanceMeters: number;
  totalReps: number;
  totalSets: number;
  latestCadenceRpm: number | null;
  latestPowerWatts: number | null;
};

export type TelemetryClientMessage =
  | {
      type: "session:start";
      sessionId: string;
      activityType?: string;
      maxHr?: number;
      restingHr?: number;
      targetZone?: HeartRateZoneNumber;
    }
  | {
      type: "metric:sample";
      sessionId: string;
      bpm: number;
      cadenceRpm?: number | null;
      powerWatts?: number | null;
      distanceMeters?: number | null;
      calories?: number | null;
      reps?: number | null;
      sets?: number | null;
      timestampMs?: number;
    }
  | {
      type: "command:set-target-zone";
      sessionId: string;
      targetZone: HeartRateZoneNumber;
    }
  | {
      type: "session:pause" | "session:resume" | "session:end";
      sessionId: string;
    }
  | {
      type: "ping";
      clientTs: number;
    };

export type TelemetryServerMessage =
  | {
      type: "session:ack";
      sessionId: string;
      transport: "websocket" | "sse-duplex";
      connectedClients: number;
      summary: ActiveTelemetrySummary;
      zones: HeartRateZoneSpec[];
      serverTs: number;
    }
  | {
      type: "telemetry:frame";
      sessionId: string;
      sample: WorkoutMetricSample;
      zone: TelemetryZoneClassification;
      guidance: TelemetryZoneGuidance;
      summary: ActiveTelemetrySummary;
      latencyMs: number;
      serverTs: number;
    }
  | {
      type: "zone:guidance";
      sessionId: string;
      guidance: TelemetryZoneGuidance;
      summary: ActiveTelemetrySummary;
      serverTs: number;
    }
  | {
      type: "session:summary";
      sessionId: string;
      summary: ActiveTelemetrySummary;
      serverTs: number;
    }
  | {
      type: "pong";
      clientTs: number;
      serverTs: number;
      rttHintMs: number;
    }
  | {
      type: "error";
      code: string;
      message: string;
    };

export const TELEMETRY_PROTOCOL = "cw-telemetry-v1";
export const DEFAULT_MAX_HR = 190;
export const DEFAULT_RESTING_HR = 60;

const ZONE_TEMPLATES: ReadonlyArray<{
  zone: HeartRateZoneNumber;
  name: string;
  description: string;
  minPercent: number;
  maxPercent: number;
  tone: HeartRateZoneSpec["tone"];
}> = [
  { zone: 1, name: "Recovery", description: "Warm-up & active recovery", minPercent: 50, maxPercent: 60, tone: "teal" },
  { zone: 2, name: "Aerobic Base", description: "Endurance & fat oxidation", minPercent: 60, maxPercent: 70, tone: "sage" },
  { zone: 3, name: "Tempo", description: "Steady aerobic capacity", minPercent: 70, maxPercent: 80, tone: "honey" },
  { zone: 4, name: "Threshold", description: "Lactate threshold pace", minPercent: 80, maxPercent: 90, tone: "clay" },
  { zone: 5, name: "Peak", description: "Maximal VO2 & sprint effort", minPercent: 90, maxPercent: 100, tone: "terracotta" },
];

export function clampMaxHr(raw?: number | null): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_MAX_HR;
  return Math.min(220, Math.max(120, Math.round(raw)));
}

export function clampRestingHr(raw?: number | null): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_RESTING_HR;
  return Math.min(110, Math.max(35, Math.round(raw)));
}

export function isValidZoneNumber(value: unknown): value is HeartRateZoneNumber {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

export function computeHeartRateZones(maxHr = DEFAULT_MAX_HR): HeartRateZoneSpec[] {
  const safeMax = clampMaxHr(maxHr);
  return ZONE_TEMPLATES.map((tpl) => ({
    ...tpl,
    minBpm: Math.round((safeMax * tpl.minPercent) / 100),
    maxBpm: Math.round((safeMax * tpl.maxPercent) / 100),
  }));
}

export function classifyHeartRateZone(bpm: number, maxHr = DEFAULT_MAX_HR): TelemetryZoneClassification {
  const safeMax = clampMaxHr(maxHr);
  const safeBpm = Math.min(240, Math.max(35, Math.round(bpm)));
  const percentMaxHr = Math.min(105, Math.max(20, Math.round((safeBpm / safeMax) * 100)));
  const zones = computeHeartRateZones(safeMax);

  let matched = zones[0];
  if (percentMaxHr >= 90) matched = zones[4];
  else if (percentMaxHr >= 80) matched = zones[3];
  else if (percentMaxHr >= 70) matched = zones[2];
  else if (percentMaxHr >= 60) matched = zones[1];
  else matched = zones[0];

  return {
    zone: matched.zone,
    name: matched.name,
    percentMaxHr,
    tone: matched.tone,
    minBpm: matched.minBpm,
    maxBpm: matched.maxBpm,
  };
}

export function buildZoneGuidance(
  currentZone: HeartRateZoneNumber,
  targetZone: HeartRateZoneNumber,
  maxHr = DEFAULT_MAX_HR,
): TelemetryZoneGuidance {
  const zones = computeHeartRateZones(maxHr);
  const targetSpec = zones[targetZone - 1];
  if (currentZone < targetZone) {
    return {
      currentZone,
      targetZone,
      status: "below",
      cue: `Build intensity gently toward Zone ${targetZone} (${targetSpec.name}: ${targetSpec.minBpm}–${targetSpec.maxBpm} bpm).`,
    };
  }
  if (currentZone > targetZone) {
    return {
      currentZone,
      targetZone,
      status: "above",
      cue: `Ease pace and control your exhale to settle back into Zone ${targetZone} (${targetSpec.minBpm}–${targetSpec.maxBpm} bpm).`,
    };
  }
  return {
    currentZone,
    targetZone,
    status: "in-zone",
    cue: `Locked into Zone ${targetZone} (${targetSpec.name}) — steady rhythm.`,
  };
}

export function createInitialTelemetrySummary(input: {
  sessionId: string;
  activityType?: string;
  maxHr?: number;
  restingHr?: number;
  targetZone?: HeartRateZoneNumber;
  nowMs?: number;
}): ActiveTelemetrySummary {
  const nowMs = input.nowMs ?? Date.now();
  return {
    sessionId: input.sessionId.trim().slice(0, 64) || `wk-${nowMs}`,
    activityType: (input.activityType?.trim() || "Strength & Conditioning").slice(0, 60),
    status: "active",
    maxHr: clampMaxHr(input.maxHr),
    restingHr: clampRestingHr(input.restingHr),
    targetZone: isValidZoneNumber(input.targetZone) ? input.targetZone : 2,
    startedAtMs: nowMs,
    lastSampleAtMs: null,
    elapsedSeconds: 0,
    sampleCount: 0,
    currentBpm: null,
    avgBpm: null,
    peakBpm: null,
    currentZone: null,
    zoneSeconds: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    totalCalories: 0,
    totalDistanceMeters: 0,
    totalReps: 0,
    totalSets: 0,
    latestCadenceRpm: null,
    latestPowerWatts: null,
  };
}

export function validateTelemetryClientMessage(
  raw: unknown,
): { ok: true; message: TelemetryClientMessage } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Telemetry message must be a JSON object." };
  }
  const obj = raw as Record<string, unknown>;
  const type = typeof obj.type === "string" ? obj.type.trim() : "";

  if (type === "ping") {
    const clientTs = Number(obj.clientTs);
    return {
      ok: true,
      message: { type: "ping", clientTs: Number.isFinite(clientTs) ? clientTs : Date.now() },
    };
  }

  const sessionId = typeof obj.sessionId === "string" ? obj.sessionId.trim().slice(0, 64) : "";
  if (!sessionId) {
    return { ok: false, error: "sessionId is required." };
  }

  if (type === "session:start") {
    const targetZone = isValidZoneNumber(obj.targetZone) ? obj.targetZone : 2;
    return {
      ok: true,
      message: {
        type: "session:start",
        sessionId,
        activityType: typeof obj.activityType === "string" ? obj.activityType.trim().slice(0, 60) : undefined,
        maxHr: typeof obj.maxHr === "number" ? clampMaxHr(obj.maxHr) : undefined,
        restingHr: typeof obj.restingHr === "number" ? clampRestingHr(obj.restingHr) : undefined,
        targetZone,
      },
    };
  }

  if (type === "metric:sample") {
    const bpm = Number(obj.bpm);
    if (!Number.isFinite(bpm) || bpm < 35 || bpm > 240) {
      return { ok: false, error: "bpm must be a number between 35 and 240." };
    }
    const optionalNum = (val: unknown, min: number, max: number): number | null => {
      if (val === undefined || val === null) return null;
      const n = Number(val);
      return Number.isFinite(n) && n >= min && n <= max ? n : null;
    };
    const ts = Number(obj.timestampMs);
    return {
      ok: true,
      message: {
        type: "metric:sample",
        sessionId,
        bpm: Math.round(bpm),
        cadenceRpm: optionalNum(obj.cadenceRpm, 0, 260),
        powerWatts: optionalNum(obj.powerWatts, 0, 2500),
        distanceMeters: optionalNum(obj.distanceMeters, 0, 200_000),
        calories: optionalNum(obj.calories, 0, 10_000),
        reps: optionalNum(obj.reps, 0, 2000),
        sets: optionalNum(obj.sets, 0, 500),
        timestampMs: Number.isFinite(ts) && ts > 0 ? ts : Date.now(),
      },
    };
  }

  if (type === "command:set-target-zone") {
    if (!isValidZoneNumber(obj.targetZone)) {
      return { ok: false, error: "targetZone must be an integer between 1 and 5." };
    }
    return {
      ok: true,
      message: { type: "command:set-target-zone", sessionId, targetZone: obj.targetZone },
    };
  }

  if (type === "session:pause" || type === "session:resume" || type === "session:end") {
    return { ok: true, message: { type, sessionId } };
  }

  return { ok: false, error: `Unsupported telemetry message type: ${type || "(empty)"}` };
}
