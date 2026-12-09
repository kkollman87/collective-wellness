import { describe, expect, test } from "vitest";
import {
  BREATHING_PATTERNS,
  getBreathingPattern,
  getPatternCycleDurationSeconds,
  resolveBreathingTick,
} from "../../src/lib/breathing";

describe("guided breathing engine (4-7-8 and Box Breathing)", () => {
  test("defines 4-7-8 (19s) and Box Breathing (16s) patterns", () => {
    expect(BREATHING_PATTERNS.map((p) => p.id)).toEqual(["4-7-8", "box"]);
    expect(getPatternCycleDurationSeconds(getBreathingPattern("4-7-8"))).toBe(19);
    expect(getPatternCycleDurationSeconds(getBreathingPattern("box"))).toBe(16);
  });

  test("steps cleanly through Inhale -> Hold -> Exhale -> Completion for 4-7-8", () => {
    const start = resolveBreathingTick("4-7-8", 0, 2);
    expect(start.phase.label).toBe("Inhale");
    expect(start.phaseSecondsRemaining).toBe(4);
    expect(start.currentCycle).toBe(1);
    expect(start.orbScale).toBeCloseTo(0.56, 2);

    const midInhale = resolveBreathingTick("4-7-8", 2, 2);
    expect(midInhale.phase.label).toBe("Inhale");
    expect(midInhale.phaseSecondsRemaining).toBe(2);
    expect(midInhale.orbScale).toBeGreaterThan(0.75);

    const hold = resolveBreathingTick("4-7-8", 5, 2);
    expect(hold.phase.label).toBe("Hold");
    expect(hold.phaseSecondsRemaining).toBe(6);
    expect(hold.orbScale).toBe(1);

    const exhale = resolveBreathingTick("4-7-8", 12, 2);
    expect(exhale.phase.label).toBe("Exhale");
    expect(exhale.phaseSecondsRemaining).toBe(7);
    expect(exhale.orbScale).toBeLessThan(1);

    const round2 = resolveBreathingTick("4-7-8", 19.5, 2);
    expect(round2.currentCycle).toBe(2);
    expect(round2.phase.label).toBe("Inhale");

    const done = resolveBreathingTick("4-7-8", 38, 2);
    expect(done.isComplete).toBe(true);
    expect(done.sessionProgressPercent).toBe(100);
    expect(done.phaseSecondsRemaining).toBe(0);
  });

  test("steps cleanly through 4-4-4-4 Box Breathing phases", () => {
    expect(resolveBreathingTick("box", 1, 3).phase.key).toBe("inhale");
    expect(resolveBreathingTick("box", 5, 3).phase.key).toBe("hold-in");
    expect(resolveBreathingTick("box", 9, 3).phase.key).toBe("exhale");
    expect(resolveBreathingTick("box", 13, 3).phase.key).toBe("hold-out");
    expect(resolveBreathingTick("box", 48, 3).isComplete).toBe(true);
  });
});
