export type BreathingPatternId = "4-7-8" | "box";

export type BreathingPhaseKey = "inhale" | "hold-in" | "exhale" | "hold-out";

export type BreathingPhaseDef = {
  readonly key: BreathingPhaseKey;
  readonly label: "Inhale" | "Hold" | "Exhale";
  readonly instruction: string;
  readonly durationSeconds: number;
  readonly targetScale: number;
};

export type BreathingPatternDef = {
  readonly id: BreathingPatternId;
  readonly name: string;
  readonly shortName: string;
  readonly cadenceLabel: string;
  readonly benefit: string;
  readonly defaultCycles: number;
  readonly phases: readonly BreathingPhaseDef[];
};

export const BREATHING_PATTERNS: readonly BreathingPatternDef[] = [
  {
    id: "4-7-8",
    name: "4-7-8 Calming Breath",
    shortName: "4-7-8",
    cadenceLabel: "4s inhale · 7s hold · 8s exhale",
    benefit: "Down-regulates stress and prepares the nervous system for calm rest.",
    defaultCycles: 4,
    phases: [
      {
        key: "inhale",
        label: "Inhale",
        instruction: "Breathe in gently through your nose",
        durationSeconds: 4,
        targetScale: 1.0,
      },
      {
        key: "hold-in",
        label: "Hold",
        instruction: "Hold softly without tension",
        durationSeconds: 7,
        targetScale: 1.0,
      },
      {
        key: "exhale",
        label: "Exhale",
        instruction: "Release slowly and evenly through your mouth",
        durationSeconds: 8,
        targetScale: 0.56,
      },
    ],
  },
  {
    id: "box",
    name: "Box Breathing",
    shortName: "Box 4-4-4-4",
    cadenceLabel: "4s inhale · 4s hold · 4s exhale · 4s hold",
    benefit: "Balances focus, steadies rhythm, and restores grounded clarity.",
    defaultCycles: 4,
    phases: [
      {
        key: "inhale",
        label: "Inhale",
        instruction: "Draw a slow, steady breath in",
        durationSeconds: 4,
        targetScale: 1.0,
      },
      {
        key: "hold-in",
        label: "Hold",
        instruction: "Pause gently at the top of your breath",
        durationSeconds: 4,
        targetScale: 1.0,
      },
      {
        key: "exhale",
        label: "Exhale",
        instruction: "Exhale smoothly and release your shoulders",
        durationSeconds: 4,
        targetScale: 0.56,
      },
      {
        key: "hold-out",
        label: "Hold",
        instruction: "Rest calmly at the bottom before the next round",
        durationSeconds: 4,
        targetScale: 0.56,
      },
    ],
  },
] as const;

export const BREATHING_CYCLE_OPTIONS = [3, 4, 6] as const;

export function getBreathingPattern(id: BreathingPatternId): BreathingPatternDef {
  return BREATHING_PATTERNS.find((pattern) => pattern.id === id) ?? BREATHING_PATTERNS[0];
}

export function getPatternCycleDurationSeconds(pattern: BreathingPatternDef): number {
  return pattern.phases.reduce((sum, phase) => sum + phase.durationSeconds, 0);
}

export type BreathingTickState = {
  pattern: BreathingPatternDef;
  phase: BreathingPhaseDef;
  phaseIndex: number;
  phaseElapsedSeconds: number;
  phaseSecondsRemaining: number;
  phaseProgressPercent: number;
  currentCycle: number;
  totalCycles: number;
  totalElapsedSeconds: number;
  totalSessionSeconds: number;
  sessionProgressPercent: number;
  isComplete: boolean;
  orbScale: number;
};

/**
 * Pure deterministic calculator mapping elapsed session seconds to the active
 * Inhale / Hold / Exhale phase, countdown, orb scale, and completion state.
 */
export function resolveBreathingTick(
  patternId: BreathingPatternId,
  elapsedSeconds: number,
  totalCycles?: number,
): BreathingTickState {
  const pattern = getBreathingPattern(patternId);
  const cycles = Math.max(1, Math.min(12, Math.round(totalCycles ?? pattern.defaultCycles)));
  const cycleDuration = getPatternCycleDurationSeconds(pattern);
  const totalSessionSeconds = cycleDuration * cycles;
  const clampedElapsed = Math.max(0, Math.min(totalSessionSeconds, Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0));

  if (clampedElapsed >= totalSessionSeconds) {
    const lastPhase = pattern.phases[pattern.phases.length - 1];
    return {
      pattern,
      phase: lastPhase,
      phaseIndex: pattern.phases.length - 1,
      phaseElapsedSeconds: lastPhase.durationSeconds,
      phaseSecondsRemaining: 0,
      phaseProgressPercent: 100,
      currentCycle: cycles,
      totalCycles: cycles,
      totalElapsedSeconds: totalSessionSeconds,
      totalSessionSeconds,
      sessionProgressPercent: 100,
      isComplete: true,
      orbScale: 0.72,
    };
  }

  const currentCycle = Math.min(cycles, Math.floor(clampedElapsed / cycleDuration) + 1);
  let remainderInCycle = clampedElapsed % cycleDuration;

  let phaseIndex = 0;
  for (let i = 0; i < pattern.phases.length; i += 1) {
    const phase = pattern.phases[i];
    if (remainderInCycle < phase.durationSeconds || i === pattern.phases.length - 1) {
      phaseIndex = i;
      break;
    }
    remainderInCycle -= phase.durationSeconds;
  }

  const activePhase = pattern.phases[phaseIndex];
  const prevScale = phaseIndex === 0
    ? 0.56
    : pattern.phases[phaseIndex - 1].targetScale;
  const ratio = Math.min(1, Math.max(0, remainderInCycle / activePhase.durationSeconds));
  const orbScale = prevScale + (activePhase.targetScale - prevScale) * ratio;
  const phaseSecondsRemaining = Math.max(1, Math.ceil(activePhase.durationSeconds - remainderInCycle));

  return {
    pattern,
    phase: activePhase,
    phaseIndex,
    phaseElapsedSeconds: remainderInCycle,
    phaseSecondsRemaining,
    phaseProgressPercent: Math.min(100, Math.round(ratio * 100)),
    currentCycle,
    totalCycles: cycles,
    totalElapsedSeconds: clampedElapsed,
    totalSessionSeconds,
    sessionProgressPercent: Math.min(100, Math.round((clampedElapsed / totalSessionSeconds) * 100)),
    isComplete: false,
    orbScale: Math.round(orbScale * 1000) / 1000,
  };
}
