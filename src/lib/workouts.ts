import { generateWorkoutSplit, type WorkoutSplitInput } from "./engine";
import {
  normalizeTargetZone,
  type FitnessEquipment,
  type FitnessModality,
  type WorkoutRoutinePreset,
} from "./onboarding-profile";

export type ExerciseCategory = "dumbbell" | "bench" | "cardio" | "bodyweight";
export type LoadMode = "per_dumbbell" | "single_dumbbell" | "total_load" | "bodyweight" | "cardio";
export type CardioZone = "Zone 2" | "Tempo" | "HIIT";
export type ExperienceLevel = WorkoutSplitInput["experience"];

export type CatalogExercise = {
  id: string;
  name: string;
  category: ExerciseCategory;
  loadMode: LoadMode;
  targetZone: string;
  defaultSets: number;
  minReps: number;
  maxReps: number;
  baseWeightLb: number;
  baseDurationMinutes?: number;
  cardioZone?: CardioZone;
  substitutes: string[];
};

export type LoggedSet = {
  reps: number;
  weightLb: number;
  completed: boolean;
};

export type WorkoutExercise = {
  id: string;
  name: string;
  category: ExerciseCategory;
  loadMode: LoadMode;
  targetZone: string;
  sets: number;
  reps: number;
  minReps: number;
  maxReps: number;
  weightLb: number;
  durationMinutes: number;
  cardioZone?: CardioZone;
  completed: boolean;
  substitutedFrom?: string;
  loggedSets?: LoggedSet[];
};

export type WorkoutDayPlan = {
  day: number;
  dayKey: string;
  title: string;
  focusAreas: string[];
  experience: ExperienceLevel;
  week: number;
  exercises: WorkoutExercise[];
  volume: DayVolumeSummary;
};

export type CategoryVolumeBreakdown = {
  dumbbell: number;
  bench: number;
  bodyweight: number;
  cardioMinutes: number;
};

export type ExerciseVolumeSummary = {
  plannedVolumeLb: number;
  completedVolumeLb: number;
  plannedSets: number;
  completedSets: number;
  plannedReps: number;
  completedReps: number;
  plannedCardioMinutes: number;
  completedCardioMinutes: number;
  cardioLoadScore: number;
};

export type DayVolumeSummary = {
  plannedStrengthVolumeLb: number;
  completedStrengthVolumeLb: number;
  plannedSets: number;
  completedSets: number;
  plannedReps: number;
  completedReps: number;
  plannedCardioMinutes: number;
  completedCardioMinutes: number;
  cardioLoadScore: number;
  byCategory: CategoryVolumeBreakdown;
};

export type ProgressionRecommendation = {
  exerciseId: string;
  action: "increase_weight" | "increase_reps" | "increase_duration" | "deload" | "maintain";
  recommendedWeightLb: number;
  recommendedReps: number;
  recommendedDurationMinutes: number;
  rationale: string;
};

export const CARDIO_ZONE_MULTIPLIERS: Record<CardioZone, number> = {
  "Zone 2": 1.0,
  Tempo: 1.4,
  HIIT: 1.8,
};

export const EXERCISE_CATALOG: readonly CatalogExercise[] = [
  {
    id: "flat-bench-press",
    name: "Flat Bench Press",
    category: "bench",
    loadMode: "total_load",
    targetZone: "Chest",
    defaultSets: 4,
    minReps: 6,
    maxReps: 10,
    baseWeightLb: 115,
    substitutes: ["incline-db-bench-press", "flat-db-bench-press", "push-up-tempo"],
  },
  {
    id: "incline-db-bench-press",
    name: "Incline Dumbbell Bench Press",
    category: "bench",
    loadMode: "per_dumbbell",
    targetZone: "Chest",
    defaultSets: 3,
    minReps: 8,
    maxReps: 12,
    baseWeightLb: 35,
    substitutes: ["flat-bench-press", "flat-db-bench-press", "db-overhead-press"],
  },
  {
    id: "flat-db-bench-press",
    name: "Flat Dumbbell Bench Press",
    category: "dumbbell",
    loadMode: "per_dumbbell",
    targetZone: "Chest",
    defaultSets: 3,
    minReps: 8,
    maxReps: 12,
    baseWeightLb: 40,
    substitutes: ["flat-bench-press", "incline-db-bench-press", "push-up-tempo"],
  },
  {
    id: "push-up-tempo",
    name: "Tempo Push-Up",
    category: "bodyweight",
    loadMode: "bodyweight",
    targetZone: "Chest",
    defaultSets: 3,
    minReps: 10,
    maxReps: 15,
    baseWeightLb: 0,
    substitutes: ["flat-db-bench-press", "incline-db-bench-press", "flat-bench-press"],
  },
  {
    id: "db-overhead-press",
    name: "Seated Dumbbell Overhead Press",
    category: "dumbbell",
    loadMode: "per_dumbbell",
    targetZone: "Shoulders",
    defaultSets: 3,
    minReps: 8,
    maxReps: 12,
    baseWeightLb: 25,
    substitutes: ["db-lateral-raise", "incline-db-bench-press"],
  },
  {
    id: "db-lateral-raise",
    name: "Dumbbell Lateral Raise",
    category: "dumbbell",
    loadMode: "per_dumbbell",
    targetZone: "Shoulders",
    defaultSets: 3,
    minReps: 12,
    maxReps: 15,
    baseWeightLb: 15,
    substitutes: ["db-overhead-press", "db-renegade-row"],
  },
  {
    id: "db-bench-supported-row",
    name: "Bench-Supported Dumbbell Row",
    category: "bench",
    loadMode: "per_dumbbell",
    targetZone: "Back",
    defaultSets: 4,
    minReps: 8,
    maxReps: 12,
    baseWeightLb: 35,
    substitutes: ["db-bent-over-row", "db-renegade-row"],
  },
  {
    id: "db-bent-over-row",
    name: "Dumbbell Bent-Over Row",
    category: "dumbbell",
    loadMode: "per_dumbbell",
    targetZone: "Back",
    defaultSets: 3,
    minReps: 8,
    maxReps: 12,
    baseWeightLb: 30,
    substitutes: ["db-bench-supported-row", "db-renegade-row"],
  },
  {
    id: "db-renegade-row",
    name: "Dumbbell Renegade Row",
    category: "dumbbell",
    loadMode: "per_dumbbell",
    targetZone: "Underarms",
    defaultSets: 3,
    minReps: 8,
    maxReps: 12,
    baseWeightLb: 20,
    substitutes: ["db-bench-supported-row", "db-bent-over-row"],
  },
  {
    id: "db-bicep-curl",
    name: "Alternating Dumbbell Bicep Curl",
    category: "dumbbell",
    loadMode: "per_dumbbell",
    targetZone: "Upper arms",
    defaultSets: 3,
    minReps: 10,
    maxReps: 14,
    baseWeightLb: 20,
    substitutes: ["db-hammer-curl", "bench-tricep-dip"],
  },
  {
    id: "db-hammer-curl",
    name: "Dumbbell Hammer Curl",
    category: "dumbbell",
    loadMode: "per_dumbbell",
    targetZone: "Lower arms",
    defaultSets: 3,
    minReps: 10,
    maxReps: 14,
    baseWeightLb: 20,
    substitutes: ["db-bicep-curl", "db-farmer-carry"],
  },
  {
    id: "db-farmer-carry",
    name: "Dumbbell Farmer Carry",
    category: "dumbbell",
    loadMode: "per_dumbbell",
    targetZone: "Lower arms",
    defaultSets: 3,
    minReps: 12,
    maxReps: 16,
    baseWeightLb: 35,
    substitutes: ["db-hammer-curl", "db-deadbug-press"],
  },
  {
    id: "bench-tricep-dip",
    name: "Bench Tricep Dip",
    category: "bench",
    loadMode: "bodyweight",
    targetZone: "Upper arms",
    defaultSets: 3,
    minReps: 10,
    maxReps: 15,
    baseWeightLb: 0,
    substitutes: ["db-bicep-curl", "push-up-tempo"],
  },
  {
    id: "db-goblet-squat",
    name: "Dumbbell Goblet Squat",
    category: "dumbbell",
    loadMode: "single_dumbbell",
    targetZone: "Thighs",
    defaultSets: 4,
    minReps: 8,
    maxReps: 12,
    baseWeightLb: 45,
    substitutes: ["db-bulgarian-split-squat", "db-romanian-deadlift"],
  },
  {
    id: "db-bulgarian-split-squat",
    name: "Bench Bulgarian Split Squat",
    category: "bench",
    loadMode: "per_dumbbell",
    targetZone: "Glutes",
    defaultSets: 3,
    minReps: 8,
    maxReps: 12,
    baseWeightLb: 25,
    substitutes: ["db-goblet-squat", "db-romanian-deadlift", "bench-hip-thrust"],
  },
  {
    id: "bench-hip-thrust",
    name: "Bench Dumbbell Hip Thrust",
    category: "bench",
    loadMode: "single_dumbbell",
    targetZone: "Glutes",
    defaultSets: 4,
    minReps: 10,
    maxReps: 14,
    baseWeightLb: 50,
    substitutes: ["db-bulgarian-split-squat", "db-romanian-deadlift"],
  },
  {
    id: "db-romanian-deadlift",
    name: "Dumbbell Romanian Deadlift",
    category: "dumbbell",
    loadMode: "per_dumbbell",
    targetZone: "Thighs",
    defaultSets: 3,
    minReps: 8,
    maxReps: 12,
    baseWeightLb: 35,
    substitutes: ["db-goblet-squat", "bench-hip-thrust"],
  },
  {
    id: "db-standing-calf-raise",
    name: "Dumbbell Standing Calf Raise",
    category: "dumbbell",
    loadMode: "per_dumbbell",
    targetZone: "Calves",
    defaultSets: 3,
    minReps: 12,
    maxReps: 18,
    baseWeightLb: 25,
    substitutes: ["db-goblet-squat", "zone2-incline-walk"],
  },
  {
    id: "db-deadbug-press",
    name: "Dumbbell Deadbug Core Press",
    category: "dumbbell",
    loadMode: "single_dumbbell",
    targetZone: "Core",
    defaultSets: 3,
    minReps: 10,
    maxReps: 14,
    baseWeightLb: 20,
    substitutes: ["side-plank-oblique-reach", "db-renegade-row"],
  },
  {
    id: "side-plank-oblique-reach",
    name: "Side Plank Oblique Reach",
    category: "bodyweight",
    loadMode: "bodyweight",
    targetZone: "Waist",
    defaultSets: 3,
    minReps: 10,
    maxReps: 15,
    baseWeightLb: 0,
    substitutes: ["db-deadbug-press", "mobility-flow-circuit"],
  },
  {
    id: "mobility-flow-circuit",
    name: "Full-Body Mobility Flow",
    category: "bodyweight",
    loadMode: "bodyweight",
    targetZone: "Full-body mobility",
    defaultSets: 2,
    minReps: 10,
    maxReps: 12,
    baseWeightLb: 0,
    substitutes: ["zone2-incline-walk", "db-goblet-squat"],
  },
  {
    id: "zone2-incline-walk",
    name: "Zone 2 Incline Treadmill Walk",
    category: "cardio",
    loadMode: "cardio",
    targetZone: "Full-body mobility",
    defaultSets: 1,
    minReps: 1,
    maxReps: 1,
    baseWeightLb: 0,
    baseDurationMinutes: 20,
    cardioZone: "Zone 2",
    substitutes: ["tempo-cycling-ride", "hiit-rowing-intervals"],
  },
  {
    id: "tempo-cycling-ride",
    name: "Tempo Stationary Cycling",
    category: "cardio",
    loadMode: "cardio",
    targetZone: "Thighs",
    defaultSets: 1,
    minReps: 1,
    maxReps: 1,
    baseWeightLb: 0,
    baseDurationMinutes: 18,
    cardioZone: "Tempo",
    substitutes: ["zone2-incline-walk", "hiit-rowing-intervals"],
  },
  {
    id: "hiit-rowing-intervals",
    name: "HIIT Rowing Intervals",
    category: "cardio",
    loadMode: "cardio",
    targetZone: "Full-body mobility",
    defaultSets: 1,
    minReps: 1,
    maxReps: 1,
    baseWeightLb: 0,
    baseDurationMinutes: 14,
    cardioZone: "HIIT",
    substitutes: ["tempo-cycling-ride", "zone2-incline-walk"],
  },
];

const catalogById = new Map<string, CatalogExercise>(EXERCISE_CATALOG.map((item) => [item.id, item]));

const defaultExerciseForZone: Record<string, string> = {
  Chest: "flat-bench-press",
  Shoulders: "db-overhead-press",
  Back: "db-bench-supported-row",
  "Upper arms": "db-bicep-curl",
  "Lower arms": "db-hammer-curl",
  Core: "db-deadbug-press",
  Waist: "side-plank-oblique-reach",
  Underarms: "db-renegade-row",
  Glutes: "bench-hip-thrust",
  Thighs: "db-goblet-squat",
  Calves: "db-standing-calf-raise",
  "Full-body mobility": "mobility-flow-circuit",
};

const SPLIT_TEMPLATES: Record<number, readonly string[]> = {
  2: ["Full-Body Strength + Bench", "Full-Body Dumbbell + Cardio"],
  3: ["Upper Push & Bench Strength", "Lower Body & Dumbbell Power", "Pull, Core & Cardio Conditioning"],
  4: ["Upper Push (Bench Focus)", "Lower Strength (Dumbbell)", "Upper Pull & Core Stability", "Full-Body Conditioning & Cardio"],
  5: [
    "Upper Push (Bench Strength)",
    "Lower Quads & Glutes (Dumbbell)",
    "Upper Pull & Arms",
    "Cardio Intervals & Core",
    "Posterior Chain & Full-Body Mobility",
  ],
};

function clampFinite(value: number, min = 0, max = 10000): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function roundToIncrement(value: number, increment: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (!Number.isFinite(increment) || increment <= 0) return Math.round(value);
  return Math.max(0, Math.round(value / increment) * increment);
}

export function getLoadMultiplier(loadMode: LoadMode): number {
  if (loadMode === "per_dumbbell") return 2;
  if (loadMode === "single_dumbbell" || loadMode === "total_load") return 1;
  return 0;
}

export function getCatalogExercise(id: string): CatalogExercise | undefined {
  return catalogById.get(id);
}

export function getSubstitutesForExercise(exerciseId: string): CatalogExercise[] {
  const source = catalogById.get(exerciseId);
  if (!source) return [];
  return source.substitutes
    .map((id) => catalogById.get(id))
    .filter((item): item is CatalogExercise => Boolean(item));
}

function experienceMultiplier(experience: ExperienceLevel): number {
  if (experience === "Beginner") return 0.75;
  if (experience === "Advanced") return 1.25;
  return 1.0;
}

export function applyCycleProgression(
  catalog: CatalogExercise,
  weekInput: number,
  experience: ExperienceLevel,
): WorkoutExercise {
  const week = Math.min(5, Math.max(1, Math.round(Number.isFinite(weekInput) ? weekInput : 1)));
  const expScale = experienceMultiplier(experience);
  const isDeload = week === 5;

  if (catalog.category === "cardio") {
    const baseMin = catalog.baseDurationMinutes ?? 18;
    const scaledBase = Math.max(10, Math.round(baseMin * (experience === "Beginner" ? 0.85 : experience === "Advanced" ? 1.15 : 1)));
    const progressedDuration = isDeload
      ? Math.max(10, Math.round(scaledBase * 0.85))
      : scaledBase + (week - 1) * (catalog.cardioZone === "HIIT" ? 1 : 2);
    return {
      id: catalog.id,
      name: catalog.name,
      category: catalog.category,
      loadMode: catalog.loadMode,
      targetZone: catalog.targetZone,
      sets: 1,
      reps: 1,
      minReps: 1,
      maxReps: 1,
      weightLb: 0,
      durationMinutes: progressedDuration,
      cardioZone: catalog.cardioZone ?? "Zone 2",
      completed: false,
    };
  }

  const increment = catalog.loadMode === "total_load" ? 5 : 2.5;
  const baseLoad = catalog.loadMode === "bodyweight" ? 0 : roundToIncrement(catalog.baseWeightLb * expScale, increment);
  let sets = catalog.defaultSets;
  let reps = catalog.minReps;
  let weightLb = baseLoad;

  if (isDeload) {
    sets = Math.max(2, catalog.defaultSets - 1);
    reps = catalog.minReps;
    weightLb = catalog.loadMode === "bodyweight" ? 0 : roundToIncrement(baseLoad * 0.85, increment);
  } else if (catalog.loadMode === "total_load") {
    // Bench / barbell linear progression: +5 lb per week across weeks 1-4 (beginners add reps on week 4).
    const stepCount = experience === "Beginner" ? Math.min(2, week - 1) : week - 1;
    weightLb = roundToIncrement(baseLoad + stepCount * 5, 5);
    reps = experience === "Beginner" && week === 4 ? Math.min(catalog.maxReps, catalog.minReps + 1) : catalog.minReps;
  } else if (catalog.loadMode === "per_dumbbell" || catalog.loadMode === "single_dumbbell") {
    // Dumbbell double progression: week 2 adds +1 rep, week 3 increases dumbbell load, week 4 adds +1 rep at new load.
    const loadStep = baseLoad > 25 ? 5 : 2.5;
    if (week === 2) {
      reps = Math.min(catalog.maxReps, catalog.minReps + 1);
    } else if (week === 3) {
      weightLb = roundToIncrement(baseLoad + loadStep, 2.5);
    } else if (week === 4) {
      weightLb = roundToIncrement(baseLoad + loadStep, 2.5);
      reps = Math.min(catalog.maxReps, catalog.minReps + 1);
    }
  } else {
    // Bodyweight progression: +1 rep per week up to maxReps.
    reps = Math.min(catalog.maxReps, catalog.minReps + (week - 1));
  }

  return {
    id: catalog.id,
    name: catalog.name,
    category: catalog.category,
    loadMode: catalog.loadMode,
    targetZone: catalog.targetZone,
    sets,
    reps,
    minReps: catalog.minReps,
    maxReps: catalog.maxReps,
    weightLb,
    durationMinutes: 0,
    completed: false,
  };
}

export function convertLoadBetweenModes(weightLb: number, fromMode: LoadMode, toMode: LoadMode): number {
  const safeWeight = clampFinite(weightLb, 0, 2000);
  if (toMode === "bodyweight" || toMode === "cardio") return 0;
  if (fromMode === toMode) {
    return roundToIncrement(safeWeight, toMode === "total_load" ? 5 : 2.5);
  }
  if (fromMode === "total_load" && toMode === "per_dumbbell") {
    return roundToIncrement((safeWeight * 0.8) / 2, 2.5);
  }
  if (fromMode === "per_dumbbell" && toMode === "total_load") {
    return roundToIncrement(safeWeight * 2 * 1.15, 5);
  }
  if (fromMode === "per_dumbbell" && toMode === "single_dumbbell") {
    return roundToIncrement(safeWeight * 1.5, 2.5);
  }
  if (fromMode === "single_dumbbell" && toMode === "per_dumbbell") {
    return roundToIncrement(safeWeight * 0.6, 2.5);
  }
  if (fromMode === "total_load" && toMode === "single_dumbbell") {
    return roundToIncrement(safeWeight * 0.65, 2.5);
  }
  if (fromMode === "single_dumbbell" && toMode === "total_load") {
    return roundToIncrement(safeWeight * 1.4, 5);
  }
  return roundToIncrement(safeWeight, toMode === "total_load" ? 5 : 2.5);
}

export function substituteExercise(
  current: WorkoutExercise,
  substituteId: string,
  week = 1,
  experience: ExperienceLevel = "Intermediate",
): WorkoutExercise {
  const target = catalogById.get(substituteId);
  if (!target || target.id === current.id) return current;

  const baseTarget = applyCycleProgression(target, week, experience);
  const adaptedWeight =
    current.loadMode === "cardio" || current.loadMode === "bodyweight" || target.loadMode === "cardio" || target.loadMode === "bodyweight"
      ? baseTarget.weightLb
      : convertLoadBetweenModes(current.weightLb, current.loadMode, target.loadMode);

  const adaptedLoggedSets = current.loggedSets && target.loadMode !== "cardio"
    ? current.loggedSets.map((set) => ({
        reps: clampFinite(Math.round(set.reps), 0, 100),
        weightLb: target.loadMode === "bodyweight" ? 0 : convertLoadBetweenModes(set.weightLb, current.loadMode, target.loadMode),
        completed: Boolean(set.completed),
      }))
    : undefined;

  return {
    ...baseTarget,
    sets: target.loadMode === "cardio" ? 1 : current.loadMode === "cardio" ? baseTarget.sets : current.sets,
    reps: target.loadMode === "cardio"
      ? 1
      : current.loadMode === "cardio"
        ? baseTarget.reps
        : Math.min(target.maxReps, Math.max(target.minReps, current.reps)),
    weightLb: adaptedWeight,
    durationMinutes: target.loadMode === "cardio" ? (current.durationMinutes > 0 ? current.durationMinutes : baseTarget.durationMinutes) : 0,
    completed: current.completed,
    substitutedFrom: current.substitutedFrom ?? current.name,
    loggedSets: adaptedLoggedSets,
  };
}

export function calculateExerciseVolume(exercise: WorkoutExercise): ExerciseVolumeSummary {
  const safeSets = Math.round(clampFinite(exercise.sets, 0, 30));
  const safeReps = Math.round(clampFinite(exercise.reps, 0, 200));
  const safeWeight = clampFinite(exercise.weightLb, 0, 2000);
  const safeDuration = Math.round(clampFinite(exercise.durationMinutes, 0, 300));

  if (exercise.category === "cardio" || exercise.loadMode === "cardio") {
    const multiplier = CARDIO_ZONE_MULTIPLIERS[exercise.cardioZone ?? "Zone 2"] ?? 1.0;
    const completedMinutes = exercise.completed ? safeDuration : 0;
    return {
      plannedVolumeLb: 0,
      completedVolumeLb: 0,
      plannedSets: safeSets > 0 ? safeSets : 1,
      completedSets: exercise.completed ? (safeSets > 0 ? safeSets : 1) : 0,
      plannedReps: 0,
      completedReps: 0,
      plannedCardioMinutes: safeDuration,
      completedCardioMinutes: completedMinutes,
      cardioLoadScore: Math.round(safeDuration * multiplier),
    };
  }

  const multiplier = getLoadMultiplier(exercise.loadMode);
  const plannedVolumeLb = Math.round(safeSets * safeReps * safeWeight * multiplier);
  const plannedReps = safeSets * safeReps;

  if (Array.isArray(exercise.loggedSets) && exercise.loggedSets.length > 0) {
    let completedVolumeLb = 0;
    let completedSets = 0;
    let completedReps = 0;
    for (const set of exercise.loggedSets) {
      if (!set.completed) continue;
      const setReps = Math.round(clampFinite(set.reps, 0, 200));
      const setWeight = clampFinite(set.weightLb, 0, 2000);
      completedSets += 1;
      completedReps += setReps;
      completedVolumeLb += setReps * setWeight * multiplier;
    }
    return {
      plannedVolumeLb,
      completedVolumeLb: Math.round(completedVolumeLb),
      plannedSets: safeSets,
      completedSets,
      plannedReps,
      completedReps,
      plannedCardioMinutes: 0,
      completedCardioMinutes: 0,
      cardioLoadScore: 0,
    };
  }

  return {
    plannedVolumeLb,
    completedVolumeLb: exercise.completed ? plannedVolumeLb : 0,
    plannedSets: safeSets,
    completedSets: exercise.completed ? safeSets : 0,
    plannedReps,
    completedReps: exercise.completed ? plannedReps : 0,
    plannedCardioMinutes: 0,
    completedCardioMinutes: 0,
    cardioLoadScore: 0,
  };
}

export function calculateDayVolume(exercises: readonly WorkoutExercise[]): DayVolumeSummary {
  const byCategory: CategoryVolumeBreakdown = { dumbbell: 0, bench: 0, bodyweight: 0, cardioMinutes: 0 };
  let plannedStrengthVolumeLb = 0;
  let completedStrengthVolumeLb = 0;
  let plannedSets = 0;
  let completedSets = 0;
  let plannedReps = 0;
  let completedReps = 0;
  let plannedCardioMinutes = 0;
  let completedCardioMinutes = 0;
  let cardioLoadScore = 0;

  for (const exercise of exercises) {
    const vol = calculateExerciseVolume(exercise);
    plannedStrengthVolumeLb += vol.plannedVolumeLb;
    completedStrengthVolumeLb += vol.completedVolumeLb;
    plannedSets += vol.plannedSets;
    completedSets += vol.completedSets;
    plannedReps += vol.plannedReps;
    completedReps += vol.completedReps;
    plannedCardioMinutes += vol.plannedCardioMinutes;
    completedCardioMinutes += vol.completedCardioMinutes;
    cardioLoadScore += vol.cardioLoadScore;

    if (exercise.category === "cardio") {
      byCategory.cardioMinutes += vol.plannedCardioMinutes;
    } else if (exercise.category === "dumbbell") {
      byCategory.dumbbell += vol.plannedVolumeLb;
    } else if (exercise.category === "bench") {
      byCategory.bench += vol.plannedVolumeLb;
    } else {
      byCategory.bodyweight += vol.plannedVolumeLb;
    }
  }

  return {
    plannedStrengthVolumeLb,
    completedStrengthVolumeLb,
    plannedSets,
    completedSets,
    plannedReps,
    completedReps,
    plannedCardioMinutes,
    completedCardioMinutes,
    cardioLoadScore,
    byCategory,
  };
}

export function calculateProgramVolume(days: readonly Pick<WorkoutDayPlan, "exercises">[]): DayVolumeSummary {
  return calculateDayVolume(days.flatMap((day) => day.exercises));
}

export function recommendNextProgression(exercise: WorkoutExercise, nextWeek = 2): ProgressionRecommendation {
  if (nextWeek === 5) {
    if (exercise.category === "cardio") {
      const deloadMin = Math.max(10, Math.round(exercise.durationMinutes * 0.85));
      return {
        exerciseId: exercise.id,
        action: "deload",
        recommendedWeightLb: 0,
        recommendedReps: 1,
        recommendedDurationMinutes: deloadMin,
        rationale: "Week 5 deload: trim cardio volume by ~15% to recover.",
      };
    }
    const increment = exercise.loadMode === "total_load" ? 5 : 2.5;
    const deloadWeight = exercise.loadMode === "bodyweight" ? 0 : roundToIncrement(exercise.weightLb * 0.85, increment);
    return {
      exerciseId: exercise.id,
      action: "deload",
      recommendedWeightLb: deloadWeight,
      recommendedReps: exercise.minReps,
      recommendedDurationMinutes: 0,
      rationale: "Week 5 deload: reduce load to ~85% and drop 1 set.",
    };
  }

  if (exercise.category === "cardio") {
    const step = exercise.cardioZone === "HIIT" ? 1 : 2;
    const nextMin = Math.min(60, Math.max(10, Math.round(exercise.durationMinutes) + (exercise.completed ? step : 0)));
    return {
      exerciseId: exercise.id,
      action: exercise.completed ? "increase_duration" : "maintain",
      recommendedWeightLb: 0,
      recommendedReps: 1,
      recommendedDurationMinutes: nextMin,
      rationale: exercise.completed
        ? `Add ${step} min in ${exercise.cardioZone ?? "Zone 2"} next session.`
        : "Repeat current duration until completed cleanly.",
    };
  }

  const effectiveSets = Array.isArray(exercise.loggedSets) && exercise.loggedSets.length > 0
    ? exercise.loggedSets.filter((set) => set.completed)
    : exercise.completed
      ? [{ reps: exercise.reps, weightLb: exercise.weightLb, completed: true }]
      : [];

  if (effectiveSets.length === 0) {
    return {
      exerciseId: exercise.id,
      action: "maintain",
      recommendedWeightLb: exercise.weightLb,
      recommendedReps: exercise.reps,
      recommendedDurationMinutes: 0,
      rationale: "Complete prescribed sets at current load before progressing.",
    };
  }

  const hitTopReps = effectiveSets.every((set) => set.reps >= exercise.maxReps);
  if (exercise.loadMode === "bodyweight") {
    const nextReps = hitTopReps ? exercise.maxReps + 2 : Math.min(exercise.maxReps, exercise.reps + 1);
    return {
      exerciseId: exercise.id,
      action: "increase_reps",
      recommendedWeightLb: 0,
      recommendedReps: nextReps,
      recommendedDurationMinutes: 0,
      rationale: hitTopReps ? "Top rep range reached: add +2 reps or tempo pause." : "Add +1 rep per set next session.",
    };
  }

  if (hitTopReps) {
    const step = exercise.loadMode === "total_load" ? 5 : exercise.weightLb > 25 ? 5 : 2.5;
    const nextWeight = roundToIncrement(exercise.weightLb + step, exercise.loadMode === "total_load" ? 5 : 2.5);
    return {
      exerciseId: exercise.id,
      action: "increase_weight",
      recommendedWeightLb: nextWeight,
      recommendedReps: exercise.minReps,
      recommendedDurationMinutes: 0,
      rationale: `Hit top of rep range (${exercise.maxReps}): increase by +${step} lb and reset to ${exercise.minReps} reps.`,
    };
  }

  const nextReps = Math.min(exercise.maxReps, exercise.reps + 1);
  return {
    exerciseId: exercise.id,
    action: "increase_reps",
    recommendedWeightLb: exercise.weightLb,
    recommendedReps: nextReps,
    recommendedDurationMinutes: 0,
    rationale: `Hold ${exercise.weightLb} lb and build to ${nextReps} reps per set.`,
  };
}

const ROUTINE_PRESET_TITLES: Record<WorkoutRoutinePreset, readonly string[]> = {
  "Balanced Split": [],
  "Push / Pull / Legs": [
    "Push Strength (Chest, Shoulders & Triceps)",
    "Pull Strength (Back, Rear Delts & Biceps)",
    "Legs & Core Power",
    "Upper Push / Pull Hypertrophy",
    "Lower Posterior Chain & Conditioning",
  ],
  "Upper / Lower": [
    "Upper Body Strength",
    "Lower Body Power & Glutes",
    "Upper Body Hypertrophy & Core",
    "Lower Body Posterior Chain & Mobility",
    "Full-Body Athletic Finisher",
  ],
  "Full Body Circuit": [
    "Full-Body Compound Circuit A",
    "Full-Body Metabolic Circuit B",
    "Full-Body Strength & Core Circuit C",
    "Full-Body Conditioning & Mobility D",
    "Full-Body Endurance Finisher E",
  ],
  "Athletic Conditioning": [
    "Explosive Strength & Zone 2 Engine",
    "Lower-Body Power & Tempo Conditioning",
    "Upper Pull, Core & HIIT Intervals",
    "Hybrid Strength & Aerobic Capacity",
    "Active Mobility & Recovery Conditioning",
  ],
};

function resolveEquipmentAwareCatalog(
  catalog: CatalogExercise,
  bodyweightOnly: boolean,
): CatalogExercise {
  if (!bodyweightOnly || catalog.category === "bodyweight" || catalog.category === "cardio") {
    return catalog;
  }
  for (const subId of catalog.substitutes) {
    const sub = catalogById.get(subId);
    if (sub && (sub.category === "bodyweight" || sub.category === "cardio")) {
      return sub;
    }
  }
  if (catalog.targetZone === "Chest" || catalog.targetZone === "Shoulders" || catalog.targetZone === "Upper arms") {
    return catalogById.get("push-up-tempo") ?? catalog;
  }
  if (catalog.targetZone === "Core" || catalog.targetZone === "Waist") {
    return catalogById.get("plank-reach-core") ?? catalog;
  }
  return catalogById.get("mobility-flow-circuit") ?? catalog;
}

export function buildWorkoutProgram(input: {
  frequency: number;
  targetMuscles: string[];
  experience?: ExperienceLevel;
  week?: number;
  primaryModality?: FitnessModality;
  equipment?: readonly FitnessEquipment[];
  routinePreset?: WorkoutRoutinePreset;
}): { days: WorkoutDayPlan[]; volume: DayVolumeSummary } {
  const experience: ExperienceLevel = input.experience ?? "Intermediate";
  const week = Math.min(5, Math.max(1, Math.round(Number.isFinite(input.week ?? 1) ? (input.week ?? 1) : 1)));
  const primaryModality = input.primaryModality ?? "Strength & Hypertrophy";
  const routinePreset = input.routinePreset ?? "Balanced Split";
  const equipmentList = input.equipment ?? [];
  const hasWeightedEquipment =
    equipmentList.length === 0 ||
    equipmentList.some((item) =>
      item === "Dumbbells" ||
      item === "Adjustable Bench" ||
      item === "Barbell & Rack" ||
      item === "Kettlebells",
    );
  const bodyweightOnly =
    primaryModality === "Calisthenics & Bodyweight" ||
    (equipmentList.length > 0 && !hasWeightedEquipment);

  const split = generateWorkoutSplit({
    frequency: input.frequency,
    targetMuscles: input.targetMuscles,
    experience,
  });
  const templates = SPLIT_TEMPLATES[split.days.length] ?? SPLIT_TEMPLATES[3];
  const presetTitles = ROUTINE_PRESET_TITLES[routinePreset] ?? [];
  const cardioRotation = ["zone2-incline-walk", "tempo-cycling-ride", "hiit-rowing-intervals"] as const;

  const days: WorkoutDayPlan[] = split.days.map((day, index) => {
    const selectedIds = new Set<string>();
    for (const area of day.focusAreas) {
      const canonicalZone = normalizeTargetZone(area) ?? "Full-body mobility";
      const mappedId = defaultExerciseForZone[canonicalZone] ?? "mobility-flow-circuit";
      selectedIds.add(mappedId);
    }

    // Ensure balanced dumbbell + bench + cardio structure across 2-to-5-day splits.
    if (index === 0 && !selectedIds.has("flat-bench-press") && !selectedIds.has("incline-db-bench-press")) {
      selectedIds.add(bodyweightOnly ? "push-up-tempo" : "incline-db-bench-press");
    }
    if (selectedIds.size < 2) {
      selectedIds.add(
        bodyweightOnly
          ? index % 2 === 0
            ? "plank-reach-core"
            : "mobility-flow-circuit"
          : index % 2 === 0
            ? "db-goblet-squat"
            : "db-bench-supported-row",
      );
    }

    if (primaryModality === "Mobility & Core Flow") {
      selectedIds.add("mobility-flow-circuit");
      selectedIds.add("plank-reach-core");
    }

    // Attach a cardio progression block on conditioning/finisher days (or every day for Endurance / Hybrid / 2-3 day splits).
    const includeCardio =
      primaryModality === "Endurance & Cardio" ||
      primaryModality === "Hybrid Strength & Conditioning" ||
      routinePreset === "Athletic Conditioning" ||
      split.days.length <= 3 ||
      index === split.days.length - 1 ||
      index === 3;
    if (includeCardio) {
      selectedIds.add(cardioRotation[index % cardioRotation.length]);
    }

    const seenExerciseIds = new Set<string>();
    const exercises = [...selectedIds]
      .map((id) => catalogById.get(id))
      .filter((item): item is CatalogExercise => Boolean(item))
      .map((catalog) => resolveEquipmentAwareCatalog(catalog, bodyweightOnly))
      .filter((catalog) => {
        if (seenExerciseIds.has(catalog.id)) return false;
        seenExerciseIds.add(catalog.id);
        return true;
      })
      .map((catalog) => {
        const progressed = applyCycleProgression(catalog, week, experience);
        if (progressed.category === "cardio" && primaryModality === "Endurance & Cardio") {
          return {
            ...progressed,
            durationMinutes: Math.min(60, progressed.durationMinutes + 8),
          };
        }
        return progressed;
      });

    return {
      day: day.day,
      dayKey: `day-${day.day}`,
      title: presetTitles[index] ?? templates[index] ?? day.title,
      focusAreas: day.focusAreas,
      experience,
      week,
      exercises,
      volume: calculateDayVolume(exercises),
    };
  });

  return {
    days,
    volume: calculateProgramVolume(days),
  };
}
