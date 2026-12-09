import { calculateDayVolume, type WorkoutDayPlan } from "./workouts";

export type WeightUnit = "lb" | "kg";
export type BmiCategory = "Underweight" | "Healthy" | "Overweight" | "Elevated";
export type BodyCompGoalStrategy =
  | "lean-hypertrophy"
  | "athletic-balance"
  | "body-recomposition"
  | "metabolic-conditioning";

export type BodyCompositionRecord = {
  localDate: string;
  weightLb: number;
  heightInches: number;
  bodyFatPercent: number;
  bmi: number;
  bmiCategory: BmiCategory;
  leanMassLb: number;
  fatMassLb: number;
  skeletalMusclePercent: number;
  updatedAt: string;
};

export type BodyCompositionTailoring = {
  strategy: BodyCompGoalStrategy;
  headline: string;
  rationale: string;
  prioritizedZones: string[];
  cardioMinutesDelta: number;
  strengthRepFocus: string;
  tone: "green" | "teal" | "honey" | "terracotta";
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const BODY_COMP_STORAGE_KEY = "collective-wellness:body-composition:v1";
export const BODY_COMP_UPDATED_EVENT = "collective-wellness:body-composition-updated";

export function lbToKg(lb: number): number {
  return Math.round(lb * 0.45359237 * 10) / 10;
}

export function kgToLb(kg: number): number {
  return Math.round((kg / 0.45359237) * 10) / 10;
}

export function computeBmi(weightLb: number, heightInches: number): number {
  const safeWeight = Math.max(50, Math.min(700, Number.isFinite(weightLb) ? weightLb : 165));
  const safeHeight = Math.max(48, Math.min(90, Number.isFinite(heightInches) ? heightInches : 68));
  return Math.round(((703 * safeWeight) / (safeHeight * safeHeight)) * 10) / 10;
}

export function resolveBmiCategory(bmi: number): BmiCategory {
  if (bmi < 18.5) return "Underweight";
  if (bmi < 25) return "Healthy";
  if (bmi < 30) return "Overweight";
  return "Elevated";
}

export function buildBodyCompositionRecord(input: {
  localDate: string;
  weightLb: number;
  heightInches: number;
  bodyFatPercent: number;
  updatedAt?: string;
}): BodyCompositionRecord {
  const weightLb = Math.round(Math.min(700, Math.max(55, input.weightLb)) * 10) / 10;
  const heightInches = Math.round(Math.min(90, Math.max(48, input.heightInches)) * 10) / 10;
  const bodyFatPercent = Math.round(Math.min(65, Math.max(4, input.bodyFatPercent)) * 10) / 10;
  const bmi = computeBmi(weightLb, heightInches);
  const bmiCategory = resolveBmiCategory(bmi);
  const fatMassLb = Math.round(weightLb * (bodyFatPercent / 100) * 10) / 10;
  const leanMassLb = Math.round((weightLb - fatMassLb) * 10) / 10;
  // Approximate skeletal muscle share of total mass (~52% of lean body mass)
  const skeletalMusclePercent = Math.round(Math.max(18, Math.min(62, (100 - bodyFatPercent) * 0.54)) * 10) / 10;

  return {
    localDate: input.localDate,
    weightLb,
    heightInches,
    bodyFatPercent,
    bmi,
    bmiCategory,
    leanMassLb,
    fatMassLb,
    skeletalMusclePercent,
    updatedAt: input.updatedAt || new Date().toISOString(),
  };
}

export function validateBodyCompositionInput(
  raw: unknown,
): { ok: true; data: BodyCompositionRecord } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "Invalid body composition payload." };
  }
  const obj = raw as Record<string, unknown>;

  const localDate = typeof obj.localDate === "string" ? obj.localDate.trim() : "";
  if (!DATE_PATTERN.test(localDate)) {
    return { ok: false, error: "localDate must be a valid YYYY-MM-DD date." };
  }
  const parsedDate = new Date(`${localDate}T00:00:00Z`);
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== localDate) {
    return { ok: false, error: "localDate must be a valid calendar date." };
  }

  let weightLb: number;
  if (obj.weightKg !== undefined && obj.weightKg !== null && obj.weightLb === undefined) {
    const kg = Number(obj.weightKg);
    if (!Number.isFinite(kg) || kg < 25 || kg > 320) {
      return { ok: false, error: "weightKg must be between 25 and 320." };
    }
    weightLb = kgToLb(kg);
  } else {
    weightLb = Number(obj.weightLb);
    if (!Number.isFinite(weightLb) || weightLb < 55 || weightLb > 700) {
      return { ok: false, error: "weightLb must be between 55 and 700." };
    }
  }

  const heightInches = Number(obj.heightInches ?? 68);
  if (!Number.isFinite(heightInches) || heightInches < 48 || heightInches > 90) {
    return { ok: false, error: "heightInches must be between 48 and 90." };
  }

  const bodyFatPercent = Number(obj.bodyFatPercent);
  if (!Number.isFinite(bodyFatPercent) || bodyFatPercent < 4 || bodyFatPercent > 65) {
    return { ok: false, error: "bodyFatPercent must be between 4 and 65." };
  }

  return {
    ok: true,
    data: buildBodyCompositionRecord({
      localDate,
      weightLb,
      heightInches,
      bodyFatPercent,
      updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : undefined,
    }),
  };
}

export function normalizeBodyCompositionRecord(raw: unknown): BodyCompositionRecord | null {
  const validated = validateBodyCompositionInput(raw);
  return validated.ok ? validated.data : null;
}

export function deduplicateBodyCompLogs(
  logs: readonly BodyCompositionRecord[],
): BodyCompositionRecord[] {
  const byDate = new Map<string, BodyCompositionRecord>();
  for (const raw of logs) {
    const item = normalizeBodyCompositionRecord(raw);
    if (!item) continue;
    const existing = byDate.get(item.localDate);
    if (!existing || item.updatedAt >= existing.updatedAt) {
      byDate.set(item.localDate, item);
    }
  }
  return [...byDate.values()].sort((a, b) => b.localDate.localeCompare(a.localDate));
}

/**
 * Translates Weight, Body Fat %, and BMI into actionable targeted body-part
 * workout recommendations that directly adapt the workout split.
 */
export function deriveBodyCompositionWorkoutTailoring(
  record: BodyCompositionRecord,
): BodyCompositionTailoring {
  if (record.bmi < 19.5 || record.bodyFatPercent < 14) {
    return {
      strategy: "lean-hypertrophy",
      headline: "Lean Hypertrophy & Compound Strength",
      rationale:
        "Lower body fat / lean BMI detected — prioritizing major upper & lower compound muscle groups (Chest, Back, Shoulders, Thighs, Glutes, Upper arms) with controlled hypertrophy volume and lighter cardio load.",
      prioritizedZones: ["Chest", "Back", "Shoulders", "Thighs", "Glutes", "Upper arms"],
      cardioMinutesDelta: -5,
      strengthRepFocus: "8–10 reps · progressive load",
      tone: "teal",
    };
  }

  if (record.bodyFatPercent >= 27 || record.bmi >= 28) {
    return {
      strategy: "metabolic-conditioning",
      headline: "Metabolic Conditioning & Core / Lower-Body Engine",
      rationale:
        "Higher body fat / BMI detected — emphasizing high-output lower-body, back, and core/waist circuits (Core, Waist, Thighs, Glutes, Back, Full-body mobility) plus extended Zone 2 & Tempo conditioning.",
      prioritizedZones: ["Core", "Waist", "Thighs", "Glutes", "Back", "Full-body mobility"],
      cardioMinutesDelta: 8,
      strengthRepFocus: "10–14 reps · metabolic density",
      tone: "terracotta",
    };
  }

  if (record.bodyFatPercent >= 21 || record.bmi >= 25) {
    return {
      strategy: "body-recomposition",
      headline: "Body Recomposition & Posterior Chain Focus",
      rationale:
        "Recomposition zone detected — pairing lean-mass preservation on Back, Glutes, Thighs, and Shoulders with Core stability and steady Zone 2 conditioning.",
      prioritizedZones: ["Back", "Glutes", "Core", "Shoulders", "Thighs"],
      cardioMinutesDelta: 4,
      strengthRepFocus: "8–12 reps · steady progressive tension",
      tone: "honey",
    };
  }

  return {
    strategy: "athletic-balance",
    headline: "Athletic Balance & Strength Progression",
    rationale:
      "Healthy balanced body composition — maintaining well-rounded push, pull, lower-body, core, and mobility progression across your selected target zones.",
    prioritizedZones: ["Chest", "Back", "Core", "Thighs", "Shoulders", "Full-body mobility"],
    cardioMinutesDelta: 0,
    strengthRepFocus: "8–12 reps · balanced progression",
    tone: "green",
  };
}

/**
 * Merges body-composition-prioritized zones ahead of user defaults so buildWorkoutProgram
 * dynamically reflects the user's current Weight, Body Fat %, and BMI.
 */
export function tailorTargetZonesForBodyComp(
  baseTargetZones: readonly string[],
  record: BodyCompositionRecord | null,
): string[] {
  if (!record) return [...baseTargetZones];
  const tailoring = deriveBodyCompositionWorkoutTailoring(record);
  const merged: string[] = [];
  for (const zone of [...tailoring.prioritizedZones, ...baseTargetZones]) {
    if (zone && !merged.includes(zone)) {
      merged.push(zone);
    }
  }
  return merged.slice(0, 8);
}

/**
 * Applies body-composition cardio & rep emphasis adjustments to generated workout days
 * while preserving exact day count, exercise IDs, and deterministic volume calculation.
 */
export function applyBodyCompTailoringToProgram(
  days: readonly WorkoutDayPlan[],
  record: BodyCompositionRecord | null,
): WorkoutDayPlan[] {
  if (!record) return [...days];
  const tailoring = deriveBodyCompositionWorkoutTailoring(record);

  return days.map((day) => {
    const adjustedExercises = day.exercises.map((exercise) => {
      if (exercise.category === "cardio" && tailoring.cardioMinutesDelta !== 0) {
        const nextDuration = Math.min(60, Math.max(10, exercise.durationMinutes + tailoring.cardioMinutesDelta));
        return {
          ...exercise,
          durationMinutes: nextDuration,
        };
      }
      if (exercise.category !== "cardio") {
        if (tailoring.strategy === "metabolic-conditioning") {
          const nextReps = Math.min(exercise.maxReps, exercise.reps + 2);
          return { ...exercise, reps: nextReps };
        }
        if (tailoring.strategy === "lean-hypertrophy" && exercise.loadMode !== "bodyweight" && exercise.weightLb > 0) {
          const nextWeight = Math.round((exercise.weightLb * 1.05) / 2.5) * 2.5;
          return { ...exercise, weightLb: Math.max(exercise.weightLb, nextWeight) };
        }
      }
      return exercise;
    });

    return {
      ...day,
      exercises: adjustedExercises,
      volume: calculateDayVolume(adjustedExercises),
    };
  });
}

export function bodyCompStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${BODY_COMP_STORAGE_KEY}:${trimmed}` : BODY_COMP_STORAGE_KEY;
}

type BodyCompStorage = Pick<Storage, "getItem" | "setItem">;

export function loadLocalBodyCompLogs(
  storage: BodyCompStorage,
  scope?: string | null,
): BodyCompositionRecord[] {
  try {
    const raw = storage.getItem(bodyCompStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? deduplicateBodyCompLogs(parsed as BodyCompositionRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalBodyCompLogs(
  logs: readonly BodyCompositionRecord[],
  storage: BodyCompStorage,
  scope?: string | null,
): BodyCompositionRecord[] {
  const deduped = deduplicateBodyCompLogs(logs).slice(0, 60);
  try {
    storage.setItem(bodyCompStorageKey(scope), JSON.stringify(deduped));
  } catch {
    /* ignore quota errors */
  }
  return deduped;
}

export function dispatchBodyCompUpdated(logs: readonly BodyCompositionRecord[]): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<BodyCompositionRecord[]>(BODY_COMP_UPDATED_EVENT, { detail: [...logs] }),
  );
}
