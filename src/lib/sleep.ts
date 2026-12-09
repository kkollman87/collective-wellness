export type EveningRoutineStepId =
  | "cpap_mask_fit"
  | "dim_lights"
  | "no_screens"
  | "herbal_tea"
  | "evening_breathwork";

export type CpapMaskSeal = "Great" | "Good" | "Adjust";
export type SleepScoreBand = "Optimal" | "Good" | "Fair" | "Needs Rest";

export type EveningRoutineStepDef = {
  id: EveningRoutineStepId;
  label: string;
  shortLabel: string;
  description: string;
  cpapRelated?: boolean;
};

export const EVENING_ROUTINE_STEPS: readonly EveningRoutineStepDef[] = [
  {
    id: "cpap_mask_fit",
    label: "CPAP setup & mask seal check",
    shortLabel: "CPAP setup",
    description: "Fill humidifier chamber, check filter, and verify comfortable mask seal",
    cpapRelated: true,
  },
  {
    id: "dim_lights",
    label: "Dim lights & cool bedroom",
    shortLabel: "Dim lights",
    description: "Lower overhead lights and cool room to 65–68°F for melatonin onset",
  },
  {
    id: "no_screens",
    label: "Screens off 30 min before bed",
    shortLabel: "Screens off",
    description: "Park phones and laptops to quiet visual stimulation before sleep",
  },
  {
    id: "herbal_tea",
    label: "Warm wind-down tea or stretch",
    shortLabel: "Wind-down",
    description: "Chamomile, tart cherry, or gentle neck and shoulder release",
  },
  {
    id: "evening_breathwork",
    label: "5-min slow exhale breathwork",
    shortLabel: "Breathwork",
    description: "4-second inhale, 6-second exhale cadence to settle nervous system",
  },
] as const;

const VALID_ROUTINE_IDS = new Set<string>(EVENING_ROUTINE_STEPS.map((step) => step.id));
const VALID_MASK_SEALS = new Set<string>(["Great", "Good", "Adjust"]);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const SLEEP_LOGS_STORAGE_KEY = "collective-wellness:sleep-logs:v1";
export const SLEEP_LOGS_UPDATED_EVENT = "collective-wellness:sleep-updated";
export const TARGET_SLEEP_MINUTES = 480; // 8 hours

export type SleepLogRecord = {
  id: string;
  localDate: string; // Wake-up / morning date YYYY-MM-DD
  bedtime: string; // HH:MM (24-hour)
  wakeTime: string; // HH:MM (24-hour)
  durationMinutes: number;
  sleepScore: number;
  scoreBand: SleepScoreBand;
  cpapEnabled: boolean;
  cpapUsed: boolean;
  cpapHours: number | null;
  cpapMaskSeal: CpapMaskSeal | null;
  eveningRoutineCompleted: EveningRoutineStepId[];
  notes?: string;
  updatedAt: string;
};

export type SleepLogInput = {
  localDate: string;
  bedtime: string;
  wakeTime: string;
  cpapEnabled: boolean;
  cpapUsed: boolean;
  cpapHours: number | null;
  cpapMaskSeal: CpapMaskSeal | null;
  eveningRoutineCompleted: EveningRoutineStepId[];
  notes?: string;
};

export type SleepSummary = {
  latestLog: SleepLogRecord | null;
  todayLog: SleepLogRecord | null;
  averageScore: number;
  averageDurationMinutes: number;
  cpapAdherencePercent: number | null;
  loggedNightsLast7: number;
  last7Nights: SleepLogRecord[];
};

export function isValidSleepDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!DATE_PATTERN.test(trimmed)) return false;
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === trimmed;
}

export function isValidClockTime(value: unknown): value is string {
  return typeof value === "string" && TIME_PATTERN.test(value.trim());
}

export function parseClockMinutes(hhmm: string): number {
  const match = TIME_PATTERN.exec(hhmm.trim());
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Computes sleep duration in minutes between bedtime and wakeTime,
 * automatically rolling across midnight when wakeTime <= bedtime.
 */
export function calculateSleepDurationMinutes(bedtime: string, wakeTime: string): number {
  if (!isValidClockTime(bedtime) || !isValidClockTime(wakeTime)) return 0;
  const bedMin = parseClockMinutes(bedtime);
  const wakeMin = parseClockMinutes(wakeTime);
  const diff = wakeMin > bedMin ? wakeMin - bedMin : 1440 - bedMin + wakeMin;
  return Math.max(15, Math.min(960, diff));
}

export function formatSleepDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(minutes) ? minutes : 0));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) return `${mins}m`;
  return `${hours}h ${mins}m`;
}

export function formatSleepClockTime(hhmm: string): string {
  const match = TIME_PATTERN.exec((hhmm || "").trim());
  if (!match) return hhmm || "--:--";
  const hour24 = Number(match[1]);
  const minute = match[2];
  const period = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${minute} ${period}`;
}

export function resolveScoreBand(score: number): SleepScoreBand {
  if (score >= 85) return "Optimal";
  if (score >= 72) return "Good";
  if (score >= 55) return "Fair";
  return "Needs Rest";
}

export function sleepScoreTone(band: SleepScoreBand): "green" | "teal" | "honey" | "terracotta" {
  if (band === "Optimal") return "green";
  if (band === "Good") return "teal";
  if (band === "Fair") return "honey";
  return "terracotta";
}

/**
 * Samsung Health-inspired 0–100 Sleep Score calculation:
 * - Duration (60 pts): optimal 7.5–9h (450–540 min)
 * - Bedtime window (15 pts): optimal 9:00 PM – 11:30 PM
 * - Evening routine completion (15 pts)
 * - CPAP adherence & mask seal (10 pts when enabled; scaled by duration+routine otherwise)
 */
export function computeSleepScore(input: {
  durationMinutes: number;
  bedtime: string;
  cpapEnabled: boolean;
  cpapUsed: boolean;
  cpapHours: number | null;
  cpapMaskSeal: CpapMaskSeal | null;
  eveningRoutineCompleted: readonly string[];
}): { score: number; band: SleepScoreBand } {
  const dur = Math.max(0, Math.round(Number.isFinite(input.durationMinutes) ? input.durationMinutes : 0));

  // 1. Duration component (0..60)
  let durationPoints = 0;
  if (dur >= 450 && dur <= 540) {
    durationPoints = 60;
  } else if (dur < 450) {
    // 4h (240m) -> ~25 pts, 6h (360m) -> ~45 pts, 7.5h (450m) -> 60 pts
    durationPoints = Math.max(8, Math.round((dur / 450) * 60));
  } else {
    // Oversleeping gently tapers above 9h
    const over = dur - 540;
    durationPoints = Math.max(38, Math.round(60 - over * 0.08));
  }

  // 2. Bedtime window component (0..15)
  const bedMin = isValidClockTime(input.bedtime) ? parseClockMinutes(input.bedtime) : 1350;
  let timingPoints = 6;
  if (bedMin >= 1260 && bedMin <= 1410) {
    // 21:00 – 23:30
    timingPoints = 15;
  } else if ((bedMin > 1410 && bedMin <= 1439) || bedMin <= 30 || (bedMin >= 1200 && bedMin < 1260)) {
    // 20:00 – 20:59 or 23:31 – 00:30
    timingPoints = 11;
  }

  // 3. Evening routine completion (0..15)
  const uniqueRoutineCount = new Set(
    input.eveningRoutineCompleted.filter((step) => VALID_ROUTINE_IDS.has(step)),
  ).size;
  const routinePoints = Math.min(15, Math.round((Math.min(4, uniqueRoutineCount) / 4) * 15));

  // 4. CPAP / recovery continuity bonus (0..10)
  let recoveryPoints = 0;
  if (input.cpapEnabled) {
    if (input.cpapUsed) {
      const hours = typeof input.cpapHours === "number" && Number.isFinite(input.cpapHours)
        ? input.cpapHours
        : dur / 60;
      const sealBonus = input.cpapMaskSeal === "Great" ? 4 : input.cpapMaskSeal === "Good" ? 3 : 1;
      const hoursBonus = hours >= 6 ? 6 : hours >= 4 ? 4 : 2;
      recoveryPoints = Math.min(10, hoursBonus + sealBonus);
    } else {
      recoveryPoints = 2;
    }
  } else {
    // Non-CPAP users earn full recovery points for healthy duration + wind-down routine
    recoveryPoints = Math.min(10, Math.round((durationPoints / 60) * 7 + (routinePoints / 15) * 3));
  }

  const score = Math.min(100, Math.max(15, durationPoints + timingPoints + routinePoints + recoveryPoints));
  return { score, band: resolveScoreBand(score) };
}

export function buildSleepLogRecord(input: SleepLogInput, id?: string, updatedAt?: string): SleepLogRecord {
  const durationMinutes = calculateSleepDurationMinutes(input.bedtime, input.wakeTime);
  const routineClean = [...new Set(input.eveningRoutineCompleted.filter((item): item is EveningRoutineStepId => VALID_ROUTINE_IDS.has(item)))];
  const cpapUsed = input.cpapEnabled ? Boolean(input.cpapUsed) : false;
  const cpapHours = cpapUsed && typeof input.cpapHours === "number" && Number.isFinite(input.cpapHours)
    ? Math.round(Math.min(16, Math.max(0, input.cpapHours)) * 10) / 10
    : cpapUsed
      ? Math.round((durationMinutes / 60) * 10) / 10
      : null;
  const cpapMaskSeal: CpapMaskSeal | null = cpapUsed && input.cpapMaskSeal && VALID_MASK_SEALS.has(input.cpapMaskSeal)
    ? input.cpapMaskSeal
    : cpapUsed
      ? "Good"
      : null;

  const { score, band } = computeSleepScore({
    durationMinutes,
    bedtime: input.bedtime,
    cpapEnabled: input.cpapEnabled,
    cpapUsed,
    cpapHours,
    cpapMaskSeal,
    eveningRoutineCompleted: routineClean,
  });

  return {
    id: id?.trim() || `sleep-${input.localDate}`,
    localDate: input.localDate,
    bedtime: input.bedtime,
    wakeTime: input.wakeTime,
    durationMinutes,
    sleepScore: score,
    scoreBand: band,
    cpapEnabled: input.cpapEnabled,
    cpapUsed,
    cpapHours,
    cpapMaskSeal,
    eveningRoutineCompleted: routineClean,
    notes: input.notes?.trim() ? input.notes.trim().slice(0, 400) : undefined,
    updatedAt: updatedAt || new Date().toISOString(),
  };
}

export function validateSleepLogInput(
  raw: unknown,
): { ok: true; data: SleepLogInput } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "Invalid sleep log payload." };
  }
  const obj = raw as Record<string, unknown>;

  if (!isValidSleepDate(obj.localDate)) {
    return { ok: false, error: "localDate must be a valid YYYY-MM-DD date." };
  }
  if (!isValidClockTime(obj.bedtime)) {
    return { ok: false, error: "bedtime must be a valid 24-hour HH:MM time." };
  }
  if (!isValidClockTime(obj.wakeTime)) {
    return { ok: false, error: "wakeTime must be a valid 24-hour HH:MM time." };
  }

  const cpapEnabled = Boolean(obj.cpapEnabled);
  const cpapUsed = cpapEnabled && Boolean(obj.cpapUsed);

  let cpapHours: number | null = null;
  if (cpapUsed && obj.cpapHours !== undefined && obj.cpapHours !== null && obj.cpapHours !== "") {
    const parsedHours = Number(obj.cpapHours);
    if (!Number.isFinite(parsedHours) || parsedHours < 0 || parsedHours > 16) {
      return { ok: false, error: "cpapHours must be between 0 and 16." };
    }
    cpapHours = Math.round(parsedHours * 10) / 10;
  }

  let cpapMaskSeal: CpapMaskSeal | null = null;
  if (cpapUsed && obj.cpapMaskSeal !== undefined && obj.cpapMaskSeal !== null && obj.cpapMaskSeal !== "") {
    const sealStr = String(obj.cpapMaskSeal).trim();
    if (!VALID_MASK_SEALS.has(sealStr)) {
      return { ok: false, error: "cpapMaskSeal must be Great, Good, or Adjust." };
    }
    cpapMaskSeal = sealStr as CpapMaskSeal;
  } else if (cpapUsed) {
    cpapMaskSeal = "Good";
  }

  const rawRoutine = Array.isArray(obj.eveningRoutineCompleted) ? obj.eveningRoutineCompleted : [];
  const eveningRoutineCompleted = [
    ...new Set(
      rawRoutine
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter((item): item is EveningRoutineStepId => VALID_ROUTINE_IDS.has(item)),
    ),
  ];

  const notes = typeof obj.notes === "string" ? obj.notes.trim().slice(0, 400) : undefined;

  return {
    ok: true,
    data: {
      localDate: obj.localDate.trim(),
      bedtime: obj.bedtime.trim(),
      wakeTime: obj.wakeTime.trim(),
      cpapEnabled,
      cpapUsed,
      cpapHours,
      cpapMaskSeal,
      eveningRoutineCompleted,
      notes: notes || undefined,
    },
  };
}

export function normalizeSleepLogRecord(raw: unknown): SleepLogRecord | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const validated = validateSleepLogInput(obj);
  if (!validated.ok) return null;
  const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : `sleep-${validated.data.localDate}`;
  const updatedAt = typeof obj.updatedAt === "string" && obj.updatedAt.trim() ? obj.updatedAt.trim() : new Date().toISOString();
  return buildSleepLogRecord(validated.data, id, updatedAt);
}

export function deduplicateSleepLogs(logs: readonly SleepLogRecord[]): SleepLogRecord[] {
  const byDate = new Map<string, SleepLogRecord>();
  for (const raw of logs) {
    const item = normalizeSleepLogRecord(raw);
    if (!item) continue;
    const existing = byDate.get(item.localDate);
    if (!existing || item.updatedAt >= existing.updatedAt) {
      byDate.set(item.localDate, item);
    }
  }
  return [...byDate.values()].sort((a, b) => b.localDate.localeCompare(a.localDate));
}

export function computeSleepSummary(logs: readonly SleepLogRecord[], todayDateKey: string): SleepSummary {
  const sorted = deduplicateSleepLogs(logs);
  const todayLog = sorted.find((item) => item.localDate === todayDateKey) ?? null;
  const latestLog = todayLog ?? sorted[0] ?? null;
  const last7Nights = sorted.slice(0, 7);

  if (last7Nights.length === 0) {
    return {
      latestLog: null,
      todayLog: null,
      averageScore: 0,
      averageDurationMinutes: 0,
      cpapAdherencePercent: null,
      loggedNightsLast7: 0,
      last7Nights: [],
    };
  }

  const averageScore = Math.round(
    last7Nights.reduce((sum, item) => sum + item.sleepScore, 0) / last7Nights.length,
  );
  const averageDurationMinutes = Math.round(
    last7Nights.reduce((sum, item) => sum + item.durationMinutes, 0) / last7Nights.length,
  );

  const cpapEnabledNights = last7Nights.filter((item) => item.cpapEnabled);
  const cpapAdherencePercent = cpapEnabledNights.length > 0
    ? Math.round(
        (cpapEnabledNights.filter((item) => item.cpapUsed).length / cpapEnabledNights.length) * 100,
      )
    : null;

  return {
    latestLog,
    todayLog,
    averageScore,
    averageDurationMinutes,
    cpapAdherencePercent,
    loggedNightsLast7: last7Nights.length,
    last7Nights,
  };
}

export function sleepLogsStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${SLEEP_LOGS_STORAGE_KEY}:${trimmed}` : SLEEP_LOGS_STORAGE_KEY;
}

type SleepStorage = Pick<Storage, "getItem" | "setItem">;

export function loadLocalSleepLogs(storage: SleepStorage, scope?: string | null): SleepLogRecord[] {
  try {
    const raw = storage.getItem(sleepLogsStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? deduplicateSleepLogs(parsed as SleepLogRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalSleepLogs(
  logs: readonly SleepLogRecord[],
  storage: SleepStorage,
  scope?: string | null,
): SleepLogRecord[] {
  const deduped = deduplicateSleepLogs(logs).slice(0, 60);
  try {
    storage.setItem(sleepLogsStorageKey(scope), JSON.stringify(deduped));
  } catch {
    /* ignore storage quota failures */
  }
  return deduped;
}

export function dispatchSleepLogsUpdated(logs: readonly SleepLogRecord[]): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<SleepLogRecord[]>(SLEEP_LOGS_UPDATED_EVENT, { detail: [...logs] }));
}
