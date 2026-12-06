import type { WorkoutDayPlan, WorkoutExercise } from "./workouts";

export type MovementDiagramType =
  | "bench-press"
  | "overhead-press"
  | "row-pull"
  | "squat-lunge"
  | "hinge-thrust"
  | "curl-arms"
  | "core-plank"
  | "cardio-zone"
  | "mobility-flow";

export type ExerciseFormGuide = {
  exerciseId: string;
  youtubeUrl: string;
  diagramType: MovementDiagramType;
  primaryMuscles: string[];
  tempo: string;
  cues: [string, string, string];
  commonMistake: string;
};

export type CompletedWorkoutSession = {
  id: string;
  dayKey: string;
  title: string;
  localDate: string;
  week: number;
  completedAtIso: string;
  completedStrengthVolumeLb: number;
  completedSets: number;
  completedReps: number;
  completedCardioMinutes: number;
  cardioLoadScore: number;
};

export type UserWorkoutAnalytics = {
  totalSessionsCompleted: number;
  totalVolumeLb: number;
  totalSetsCompleted: number;
  totalRepsCompleted: number;
  totalCardioMinutes: number;
  lastCompletedDate: string | null;
  sessions: CompletedWorkoutSession[];
};

export type WeeklyWorkoutProgress = {
  totalWorkouts: number;
  completedWorkouts: number;
  remainingWorkouts: number;
  percentComplete: number;
  completedDayKeys: string[];
  remainingTypes: Array<{ day: number; dayKey: string; title: string }>;
};

export const WORKOUT_ANALYTICS_STORAGE_KEY = "collective-wellness:workout-analytics";
export const WORKOUT_STATE_STORAGE_KEY = "collective-wellness:workout-session-state";

export function buildExerciseYouTubeUrl(exerciseName: string): string {
  const query = encodeURIComponent(`how to do ${exerciseName} proper form tutorial`);
  return `https://www.youtube.com/results?search_query=${query}`;
}

const GUIDE_MAP: Record<string, Omit<ExerciseFormGuide, "exerciseId" | "youtubeUrl">> = {
  "flat-bench-press": {
    diagramType: "bench-press",
    primaryMuscles: ["Chest", "Triceps", "Front Delts"],
    tempo: "3-1-1-0",
    cues: [
      "Plant feet firmly, pinch shoulder blades into the bench, slight natural arch.",
      "Lower bar with control to mid-chest with elbows ~45° from torso.",
      "Drive evenly through chest and feet; exhale past the sticking point.",
    ],
    commonMistake: "Flaring elbows out to 90° or bouncing the bar off the chest.",
  },
  "incline-db-bench-press": {
    diagramType: "bench-press",
    primaryMuscles: ["Upper Chest", "Shoulders", "Triceps"],
    tempo: "3-1-1-0",
    cues: [
      "Set bench to 30° incline and retract shoulder blades before lifting.",
      "Lower dumbbells to outer upper chest while keeping wrists stacked over elbows.",
      "Press smoothly upward in a slight arc without clanging dumbbells.",
    ],
    commonMistake: "Setting the bench too steep (45°+), turning it into a shoulder press.",
  },
  "flat-db-bench-press": {
    diagramType: "bench-press",
    primaryMuscles: ["Chest", "Front Delts", "Triceps"],
    tempo: "3-1-1-0",
    cues: [
      "Lie flat with dumbbells stacked over shoulders and core braced.",
      "Lower slowly until elbows reach bench level with a deep chest stretch.",
      "Press symmetrically upward and exhale near lockout.",
    ],
    commonMistake: "Dropping shoulders forward at the top instead of keeping scapulae packed.",
  },
  "push-up-tempo": {
    diagramType: "core-plank",
    primaryMuscles: ["Chest", "Core", "Triceps"],
    tempo: "3-1-1-0",
    cues: [
      "Set hands slightly wider than shoulders and form a rigid head-to-heel plank.",
      "Lower for a full 3-second count until chest hovers just above the floor.",
      "Press cleanly back to full arm extension without letting hips sag.",
    ],
    commonMistake: "Letting the lower back arch or rushing the lowering tempo.",
  },
  "db-overhead-press": {
    diagramType: "overhead-press",
    primaryMuscles: ["Shoulders", "Triceps", "Upper Back"],
    tempo: "2-1-1-0",
    cues: [
      "Sit tall with ribcage stacked over pelvis and dumbbells at ear height.",
      "Press straight overhead until biceps align beside ears without leaning back.",
      "Lower under control back to shoulder level while keeping core braced.",
    ],
    commonMistake: "Excessively arching the lower back to heave weight overhead.",
  },
  "db-lateral-raise": {
    diagramType: "overhead-press",
    primaryMuscles: ["Lateral Delts", "Upper Traps"],
    tempo: "2-1-2-0",
    cues: [
      "Stand tall with slight elbow bend and dumbbells slightly in front of thighs.",
      "Raise arms out in the scapular plane (~20° forward) to shoulder height.",
      "Pause briefly at the top, then lower slowly for 2 seconds.",
    ],
    commonMistake: "Swinging torso momentum or shrugging traps toward ears.",
  },
  "db-bench-supported-row": {
    diagramType: "row-pull",
    primaryMuscles: ["Lats", "Rhomboids", "Rear Delts"],
    tempo: "2-1-2-0",
    cues: [
      "Brace one hand and knee on the bench with a flat, neutral spine.",
      "Drive elbow back toward your hip pocket rather than straight up.",
      "Squeeze mid-back for 1 second, then lower to a full lat stretch.",
    ],
    commonMistake: "Rotating the torso open to yank the dumbbell upward.",
  },
  "db-bent-over-row": {
    diagramType: "row-pull",
    primaryMuscles: ["Lats", "Mid-Back", "Core"],
    tempo: "2-1-2-0",
    cues: [
      "Hinge hips back ~45° with soft knees and neutral neck.",
      "Pull both dumbbells toward lower ribs while squeezing shoulder blades.",
      "Control the descent without rounding the lumbar spine.",
    ],
    commonMistake: "Standing too upright or letting the lower back round under fatigue.",
  },
  "db-renegade-row": {
    diagramType: "row-pull",
    primaryMuscles: ["Lats", "Underarms", "Anti-Rotation Core"],
    tempo: "2-1-2-0",
    cues: [
      "Start in a wide-stance high plank gripping hex dumbbells firmly.",
      "Press the grounded hand into the floor and row the opposite dumbbell to hip.",
      "Keep hips square to the floor throughout every alternating rep.",
    ],
    commonMistake: "Twisting hips side-to-side with each pull.",
  },
  "db-bicep-curl": {
    diagramType: "curl-arms",
    primaryMuscles: ["Biceps", "Brachialis"],
    tempo: "2-1-2-0",
    cues: [
      "Pin elbows gently at your sides with palms rotating supinated upward.",
      "Curl one dumbbell toward shoulder while keeping upper arm stationary.",
      "Lower slowly to full arm extension before alternating.",
    ],
    commonMistake: "Swinging elbows forward or rocking back with the hips.",
  },
  "db-hammer-curl": {
    diagramType: "curl-arms",
    primaryMuscles: ["Brachioradialis", "Forearms", "Biceps"],
    tempo: "2-1-2-0",
    cues: [
      "Hold dumbbells with neutral thumbs-up grip and tall posture.",
      "Curl smoothly toward shoulders keeping wrists neutral and elbows tucked.",
      "Lower with full control to maintain forearm tension.",
    ],
    commonMistake: "Bending wrists inward or using shoulder momentum.",
  },
  "db-farmer-carry": {
    diagramType: "curl-arms",
    primaryMuscles: ["Forearms", "Grip", "Core", "Traps"],
    tempo: "Steady walk",
    cues: [
      "Pick up heavy dumbbells with a tall chest and shoulders pulled down/back.",
      "Walk brisk, controlled steps keeping ribcage stacked and gaze forward.",
      "Avoid leaning side-to-side as grip fatigues.",
    ],
    commonMistake: "Letting shoulders slump forward or taking uneven strides.",
  },
  "bench-tricep-dip": {
    diagramType: "curl-arms",
    primaryMuscles: ["Triceps", "Anterior Delts"],
    tempo: "2-1-1-0",
    cues: [
      "Grip bench edge behind hips with chest proud and elbows pointing straight back.",
      "Lower hips close to the bench until upper arms approach parallel.",
      "Press through palms to lock out triceps cleanly.",
    ],
    commonMistake: "Dropping too deep with rounded shoulders, straining the front capsule.",
  },
  "db-goblet-squat": {
    diagramType: "squat-lunge",
    primaryMuscles: ["Quads", "Glutes", "Core"],
    tempo: "3-1-1-0",
    cues: [
      "Hold one dumbbell vertically at chest height with elbows tucked down.",
      "Sit hips between knees while keeping heels flat and chest upright.",
      "Drive through mid-foot to stand tall and squeeze glutes at the top.",
    ],
    commonMistake: "Letting knees cave inward or heels lift off the floor.",
  },
  "db-bulgarian-split-squat": {
    diagramType: "squat-lunge",
    primaryMuscles: ["Glutes", "Quads", "Hip Stabilizers"],
    tempo: "3-1-1-0",
    cues: [
      "Rest rear laces lightly on the bench and lean torso slightly forward.",
      "Lower front hip straight down until front thigh is parallel to the ground.",
      "Drive firmly through the front heel to rise back up.",
    ],
    commonMistake: "Standing too close to the bench or pushing off the back foot.",
  },
  "bench-hip-thrust": {
    diagramType: "hinge-thrust",
    primaryMuscles: ["Glutes", "Hamstrings"],
    tempo: "2-2-1-0",
    cues: [
      "Anchor lower shoulder blades on bench edge with shins vertical at top.",
      "Keep chin tucked and ribs down as you drive hips to full extension.",
      "Hold peak glute squeeze for 2 seconds before lowering with control.",
    ],
    commonMistake: "Hyperextending the lower back instead of posteriorly tilting the pelvis.",
  },
  "db-romanian-deadlift": {
    diagramType: "hinge-thrust",
    primaryMuscles: ["Hamstrings", "Glutes", "Posterior Chain"],
    tempo: "3-1-1-0",
    cues: [
      "Keep slight knee bend and slide dumbbells close along thighs/shins.",
      "Push hips straight back until you feel a deep hamstring stretch.",
      "Drive hips forward powerfully to stand tall without leaning back.",
    ],
    commonMistake: "Turning the hinge into a squat or letting dumbbells drift away from legs.",
  },
  "db-standing-calf-raise": {
    diagramType: "squat-lunge",
    primaryMuscles: ["Calves", "Ankle Stabilizers"],
    tempo: "2-2-2-0",
    cues: [
      "Stand tall with weight evenly distributed over the balls of both feet.",
      "Rise as high as possible onto big-toe mound and pause 2 seconds.",
      "Lower slowly all the way down for a full Achilles stretch.",
    ],
    commonMistake: "Bouncing rapidly at the bottom without pausing at peak contraction.",
  },
  "db-deadbug-press": {
    diagramType: "core-plank",
    primaryMuscles: ["Deep Core", "Transverse Abdominis"],
    tempo: "3-1-2-0",
    cues: [
      "Press lower back flat into the floor while holding dumbbell over chest.",
      "Extend opposite leg slowly while exhaling to keep ribs locked down.",
      "Return leg smoothly before switching sides.",
    ],
    commonMistake: "Letting the lower back peel off the mat as the leg lowers.",
  },
  "side-plank-oblique-reach": {
    diagramType: "core-plank",
    primaryMuscles: ["Obliques", "Waist", "Glute Medius"],
    tempo: "2-1-2-0",
    cues: [
      "Stack elbow directly under shoulder and lift hips into a straight line.",
      "Reach top arm overhead or thread smoothly under torso with control.",
      "Maintain steady breathing without letting bottom hip drop.",
    ],
    commonMistake: "Collapsing into the bottom shoulder or rolling hips backward.",
  },
  "mobility-flow-circuit": {
    diagramType: "mobility-flow",
    primaryMuscles: ["Thoracic Spine", "Hips", "Shoulders"],
    tempo: "Slow & controlled",
    cues: [
      "Move deliberately through World's Greatest Stretch, cat-cow, and hip openers.",
      "Pair each transition with a full nasal inhale and long exhale.",
      "Explore end-range positions smoothly without forcing sharp discomfort.",
    ],
    commonMistake: "Rushing through transitions or holding your breath.",
  },
  "zone2-incline-walk": {
    diagramType: "cardio-zone",
    primaryMuscles: ["Aerobic Base", "Glutes", "Calves"],
    tempo: "Conversational Zone 2",
    cues: [
      "Set a steady brisk pace and 4–8% incline where you can speak full sentences.",
      "Stand tall and swing arms naturally without gripping treadmill rails.",
      "Maintain smooth nasal breathing for the full prescribed duration.",
    ],
    commonMistake: "Leaning heavily onto handrails, which cuts aerobic & glute load.",
  },
  "tempo-cycling-ride": {
    diagramType: "cardio-zone",
    primaryMuscles: ["Quads", "Lactate Threshold", "Cardio"],
    tempo: "80–90 RPM Tempo",
    cues: [
      "Adjust saddle so knee has a slight 25° bend at bottom of pedal stroke.",
      "Hold comfortably hard tempo effort (RPE 7/10) with smooth circular cadence.",
      "Keep shoulders relaxed and core lightly engaged.",
    ],
    commonMistake: "Grinding too heavy a resistance at low cadence or bouncing on the saddle.",
  },
  "hiit-rowing-intervals": {
    diagramType: "cardio-zone",
    primaryMuscles: ["Full-Body Power", "VO2 Max", "Back & Legs"],
    tempo: "Legs → Hinge → Pull",
    cues: [
      "Push forcefully with legs first, hinge torso slightly back, then pull handle to ribs.",
      "Recover in exact reverse order: arms → hinge → bend knees.",
      "Alternate hard 30–45s bursts with calm 60s active recovery strokes.",
    ],
    commonMistake: "Pulling with arms too early before legs finish driving.",
  },
};

export function getExerciseFormGuide(exercise: Pick<WorkoutExercise, "id" | "name" | "category" | "targetZone">): ExerciseFormGuide {
  const mapped = GUIDE_MAP[exercise.id];
  if (mapped) {
    return {
      exerciseId: exercise.id,
      youtubeUrl: buildExerciseYouTubeUrl(exercise.name),
      ...mapped,
    };
  }
  const fallbackDiagram: MovementDiagramType =
    exercise.category === "cardio"
      ? "cardio-zone"
      : exercise.category === "bench"
        ? "bench-press"
        : exercise.category === "bodyweight"
          ? "core-plank"
          : "row-pull";
  return {
    exerciseId: exercise.id,
    youtubeUrl: buildExerciseYouTubeUrl(exercise.name),
    diagramType: fallbackDiagram,
    primaryMuscles: [exercise.targetZone || "Full Body"],
    tempo: "2-1-2-0",
    cues: [
      "Brace core and align joints cleanly before initiating the first rep.",
      "Control the lowering phase smoothly through a comfortable full range of motion.",
      "Drive steadily through the working muscle and exhale on effort.",
    ],
    commonMistake: "Using momentum instead of controlled tempo.",
  };
}

export function isDayCompleted(day: WorkoutDayPlan): boolean {
  if (day.exercises.length === 0) return false;
  return day.exercises.every((exercise) => {
    if (Array.isArray(exercise.loggedSets) && exercise.loggedSets.length > 0) {
      return exercise.loggedSets.every((set) => set.completed);
    }
    return Boolean(exercise.completed);
  });
}

export function calculateWeeklyWorkoutProgress(days: readonly WorkoutDayPlan[]): WeeklyWorkoutProgress {
  const totalWorkouts = days.length;
  const completedDayKeys: string[] = [];
  const remainingTypes: Array<{ day: number; dayKey: string; title: string }> = [];

  for (const day of days) {
    if (isDayCompleted(day)) {
      completedDayKeys.push(day.dayKey);
    } else {
      remainingTypes.push({ day: day.day, dayKey: day.dayKey, title: day.title });
    }
  }

  const completedWorkouts = completedDayKeys.length;
  const remainingWorkouts = remainingTypes.length;
  const percentComplete = totalWorkouts > 0 ? Math.round((completedWorkouts / totalWorkouts) * 100) : 0;

  return {
    totalWorkouts,
    completedWorkouts,
    remainingWorkouts,
    percentComplete,
    completedDayKeys,
    remainingTypes,
  };
}

type AnalyticsStorage = Pick<Storage, "getItem" | "setItem">;

export function workoutAnalyticsStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${WORKOUT_ANALYTICS_STORAGE_KEY}:${trimmed}` : WORKOUT_ANALYTICS_STORAGE_KEY;
}

export function computeAnalyticsTotals(sessions: readonly CompletedWorkoutSession[]): UserWorkoutAnalytics {
  const deduped = new Map<string, CompletedWorkoutSession>();
  for (const session of sessions) {
    deduped.set(`${session.dayKey}:${session.localDate}`, session);
  }
  const list = [...deduped.values()].sort((a, b) => b.completedAtIso.localeCompare(a.completedAtIso));
  let totalVolumeLb = 0;
  let totalSetsCompleted = 0;
  let totalRepsCompleted = 0;
  let totalCardioMinutes = 0;
  for (const s of list) {
    totalVolumeLb += s.completedStrengthVolumeLb;
    totalSetsCompleted += s.completedSets;
    totalRepsCompleted += s.completedReps;
    totalCardioMinutes += s.completedCardioMinutes;
  }
  return {
    totalSessionsCompleted: list.length,
    totalVolumeLb,
    totalSetsCompleted,
    totalRepsCompleted,
    totalCardioMinutes,
    lastCompletedDate: list[0]?.localDate ?? null,
    sessions: list,
  };
}

export function loadUserWorkoutAnalytics(storage: AnalyticsStorage, scope?: string | null): UserWorkoutAnalytics {
  try {
    const raw = storage.getItem(workoutAnalyticsStorageKey(scope));
    if (!raw) return computeAnalyticsTotals([]);
    const parsed = JSON.parse(raw) as { sessions?: CompletedWorkoutSession[] };
    return computeAnalyticsTotals(Array.isArray(parsed.sessions) ? parsed.sessions : []);
  } catch {
    return computeAnalyticsTotals([]);
  }
}

export function recordCompletedWorkoutSession(
  day: WorkoutDayPlan,
  localDate: string,
  week: number,
  storage: AnalyticsStorage,
  scope?: string | null,
): UserWorkoutAnalytics {
  const current = loadUserWorkoutAnalytics(storage, scope);
  const entry: CompletedWorkoutSession = {
    id: `${day.dayKey}:${localDate}`,
    dayKey: day.dayKey,
    title: day.title,
    localDate,
    week,
    completedAtIso: new Date().toISOString(),
    completedStrengthVolumeLb: day.volume.completedStrengthVolumeLb,
    completedSets: day.volume.completedSets,
    completedReps: day.volume.completedReps,
    completedCardioMinutes: day.volume.completedCardioMinutes,
    cardioLoadScore: day.volume.cardioLoadScore,
  };
  const updated = computeAnalyticsTotals([...current.sessions, entry]);
  try {
    storage.setItem(workoutAnalyticsStorageKey(scope), JSON.stringify(updated));
  } catch {
    /* ignore storage quota failures */
  }
  return updated;
}
