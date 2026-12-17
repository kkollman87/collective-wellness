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

export type CoachingNotificationKind = "trainer_nudge" | "form_reminder" | "peer_encouragement";

export type CoachingNotificationPriority = "info" | "focus" | "celebration";

export type CoachingNotification = {
  id: string;
  sessionId: string;
  kind: CoachingNotificationKind;
  senderName: string;
  senderRole: "Trainer" | "Form Coach" | "Community Peer";
  title: string;
  message: string;
  exerciseName?: string | null;
  zoneHint?: HeartRateZoneNumber | null;
  priority: CoachingNotificationPriority;
  createdAtMs: number;
  acknowledged?: boolean;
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
      type: "coaching:send";
      sessionId: string;
      kind: CoachingNotificationKind;
      senderName?: string;
      title?: string;
      message: string;
      exerciseName?: string | null;
      zoneHint?: HeartRateZoneNumber | null;
      priority?: CoachingNotificationPriority;
    }
  | {
      type: "coaching:ack";
      sessionId: string;
      notificationId: string;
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
      notifications?: CoachingNotification[];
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
      type: "coaching:notification";
      sessionId: string;
      notification: CoachingNotification;
      serverTs: number;
    }
  | {
      type: "coaching:acknowledged";
      sessionId: string;
      notificationId: string;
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

  if (type === "coaching:send") {
    if (!isValidCoachingKind(obj.kind)) {
      return {
        ok: false,
        error: "kind must be trainer_nudge, form_reminder, or peer_encouragement.",
      };
    }
    const message = typeof obj.message === "string" ? obj.message.trim().slice(0, 280) : "";
    if (!message) {
      return { ok: false, error: "Coaching notification message is required." };
    }
    const priority: CoachingNotificationPriority | undefined =
      obj.priority === "info" || obj.priority === "focus" || obj.priority === "celebration"
        ? obj.priority
        : undefined;
    return {
      ok: true,
      message: {
        type: "coaching:send",
        sessionId,
        kind: obj.kind,
        senderName: typeof obj.senderName === "string" ? obj.senderName.trim().slice(0, 60) : undefined,
        title: typeof obj.title === "string" ? obj.title.trim().slice(0, 80) : undefined,
        message,
        exerciseName: typeof obj.exerciseName === "string" ? obj.exerciseName.trim().slice(0, 80) : null,
        zoneHint: isValidZoneNumber(obj.zoneHint) ? obj.zoneHint : null,
        priority,
      },
    };
  }

  if (type === "coaching:ack") {
    const notificationId =
      typeof obj.notificationId === "string" ? obj.notificationId.trim().slice(0, 80) : "";
    if (!notificationId) {
      return { ok: false, error: "notificationId is required." };
    }
    return {
      ok: true,
      message: { type: "coaching:ack", sessionId, notificationId },
    };
  }

  if (type === "session:pause" || type === "session:resume" || type === "session:end") {
    return { ok: true, message: { type, sessionId } };
  }

  return { ok: false, error: `Unsupported telemetry message type: ${type || "(empty)"}` };
}

export function isValidCoachingKind(value: unknown): value is CoachingNotificationKind {
  return value === "trainer_nudge" || value === "form_reminder" || value === "peer_encouragement";
}

export function defaultCoachingMetadata(kind: CoachingNotificationKind): {
  senderName: string;
  senderRole: CoachingNotification["senderRole"];
  title: string;
  priority: CoachingNotificationPriority;
} {
  if (kind === "trainer_nudge") {
    return {
      senderName: "Coach Elena",
      senderRole: "Trainer",
      title: "Trainer Pacing Nudge",
      priority: "focus",
    };
  }
  if (kind === "form_reminder") {
    return {
      senderName: "Movement Form Coach",
      senderRole: "Form Coach",
      title: "Live Form Check",
      priority: "info",
    };
  }
  return {
    senderName: "Maya from Circle",
    senderRole: "Community Peer",
    title: "Live Peer Encouragement",
    priority: "celebration",
  };
}

export const COACHING_QUICK_PRESETS: ReadonlyArray<{
  id: string;
  kind: CoachingNotificationKind;
  senderName: string;
  title: string;
  message: string;
  priority: CoachingNotificationPriority;
}> = [
  {
    id: "preset-trainer-pace",
    kind: "trainer_nudge",
    senderName: "Coach Elena",
    title: "Dial In Tempo",
    message: "Strong output — hold steady nasal breathing and keep shoulders relaxed on the next interval.",
    priority: "focus",
  },
  {
    id: "preset-form-brace",
    kind: "form_reminder",
    senderName: "Movement Form Coach",
    title: "Core & Spine Cue",
    message: "Brace ribs over pelvis, pack shoulder blades down, and drive smoothly through mid-foot.",
    priority: "info",
  },
  {
    id: "preset-peer-cheer",
    kind: "peer_encouragement",
    senderName: "Devon (Running Crew)",
    title: "Crew High-Five",
    message: "You're crushing this session! Keep that rhythm rolling all the way through the finish!",
    priority: "celebration",
  },
];

export function buildAutomaticCoachingCue(input: {
  sessionId: string;
  zone: TelemetryZoneClassification;
  targetZone: HeartRateZoneNumber;
  activityType: string;
  sampleCount: number;
  cadenceRpm?: number | null;
  nowMs?: number;
}): CoachingNotification | null {
  const nowMs = input.nowMs ?? Date.now();

  if (input.zone.zone > input.targetZone) {
    return {
      id: `auto-nudge-${input.sampleCount}-${nowMs}`,
      sessionId: input.sessionId,
      kind: "trainer_nudge",
      senderName: "Coach Elena",
      senderRole: "Trainer",
      title: `Zone ${input.zone.zone} Pacing Nudge`,
      message: `Heart rate climbed into Zone ${input.zone.zone} (${input.zone.name}). Lengthen your exhale and ease pace slightly to settle into Zone ${input.targetZone}.`,
      exerciseName: input.activityType,
      zoneHint: input.targetZone,
      priority: "focus",
      createdAtMs: nowMs,
      acknowledged: false,
    };
  }

  if (input.sampleCount === 1 || input.sampleCount % 3 === 0) {
    const cadenceCue =
      input.cadenceRpm && input.cadenceRpm >= 95
        ? "Quick turnover detected — keep your torso tall and soften foot strike."
        : "Check posture: crown tall, jaw unclenched, ribs stacked over hips.";
    return {
      id: `auto-form-${input.sampleCount}-${nowMs}`,
      sessionId: input.sessionId,
      kind: "form_reminder",
      senderName: "Movement Form Coach",
      senderRole: "Form Coach",
      title: `${input.activityType} Form Check`,
      message: cadenceCue,
      exerciseName: input.activityType,
      zoneHint: input.zone.zone,
      priority: "info",
      createdAtMs: nowMs,
      acknowledged: false,
    };
  }

  return null;
}
