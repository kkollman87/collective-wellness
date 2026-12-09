"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildBodyCompositionRecord,
  computeBmi,
  deduplicateBodyCompLogs,
  deriveBodyCompositionWorkoutTailoring,
  dispatchBodyCompUpdated,
  kgToLb,
  lbToKg,
  loadLocalBodyCompLogs,
  resolveBmiCategory,
  saveLocalBodyCompLogs,
  type BodyCompositionRecord,
  type WeightUnit,
} from "../../lib/body-composition";
import type { ExperienceLevel } from "../../lib/workouts";

type BodyCompositionCardProps = {
  userScope: string | null;
  todayDateKey: string;
  frequency: number;
  week: number;
  experience: ExperienceLevel;
  initialServerRecord?: BodyCompositionRecord | null;
  initialServerHistory?: readonly BodyCompositionRecord[];
  onBodyCompositionApplied: (record: BodyCompositionRecord) => void;
};

function bmiGaugePercent(bmi: number): number {
  // Maps BMI 15..38 cleanly onto 4%..96% along the Samsung Health-style BMI bar
  const clamped = Math.min(38, Math.max(15, bmi));
  return Math.round(((clamped - 15) / (38 - 15)) * 92 + 4);
}

export default function BodyCompositionCard({
  userScope,
  todayDateKey,
  frequency,
  week,
  experience,
  initialServerRecord = null,
  initialServerHistory = [],
  onBodyCompositionApplied,
}: BodyCompositionCardProps) {
  const [unit, setUnit] = useState<WeightUnit>("lb");
  const [weightInput, setWeightInput] = useState<string>("170");
  const [heightFeet, setHeightFeet] = useState<string>("5");
  const [heightInchesRem, setHeightInchesRem] = useState<string>("9");
  const [bodyFatInput, setBodyFatInput] = useState<string>("19.5");
  const [history, setHistory] = useState<BodyCompositionRecord[]>([]);
  const [saving, setSaving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [statusWarning, setStatusWarning] = useState<boolean>(false);

  const historyRef = useRef<BodyCompositionRecord[]>(history);
  const userEditedRef = useRef<boolean>(false);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  // Hydrate from scoped localStorage + server records from GET /api/workouts.
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      const local = loadLocalBodyCompLogs(window.localStorage, userScope);
      const serverCombined = initialServerRecord
        ? [initialServerRecord, ...initialServerHistory]
        : [...initialServerHistory];
      const merged = saveLocalBodyCompLogs(
        deduplicateBodyCompLogs([...serverCombined, ...local]),
        window.localStorage,
        userScope,
      );
      historyRef.current = merged;
      setHistory(merged);

      const latest = merged[0];
      if (latest && !userEditedRef.current) {
        setWeightInput(String(latest.weightLb));
        const totalIn = Math.round(latest.heightInches);
        setHeightFeet(String(Math.floor(totalIn / 12)));
        setHeightInchesRem(String(totalIn % 12));
        setBodyFatInput(String(latest.bodyFatPercent));
      }
    });
    return () => {
      active = false;
    };
  }, [initialServerHistory, initialServerRecord, userScope]);

  const parsedWeightLb = useMemo(() => {
    const raw = Number(weightInput);
    if (!Number.isFinite(raw) || raw <= 0) return 170;
    return unit === "kg" ? kgToLb(raw) : raw;
  }, [unit, weightInput]);

  const parsedHeightInches = useMemo(() => {
    const ft = Math.max(4, Math.min(7, Number(heightFeet) || 5));
    const rem = Math.max(0, Math.min(11, Number(heightInchesRem) || 0));
    return ft * 12 + rem;
  }, [heightFeet, heightInchesRem]);

  const parsedBodyFat = useMemo(() => {
    const raw = Number(bodyFatInput);
    return Number.isFinite(raw) ? Math.min(65, Math.max(4, raw)) : 19.5;
  }, [bodyFatInput]);

  const previewRecord = useMemo(
    () =>
      buildBodyCompositionRecord({
        localDate: todayDateKey,
        weightLb: parsedWeightLb,
        heightInches: parsedHeightInches,
        bodyFatPercent: parsedBodyFat,
      }),
    [parsedBodyFat, parsedHeightInches, parsedWeightLb, todayDateKey],
  );

  const activeRecord = history[0] ?? previewRecord;
  const activeTailoring = useMemo(
    () => deriveBodyCompositionWorkoutTailoring(activeRecord),
    [activeRecord],
  );
  const previewBmi = computeBmi(parsedWeightLb, parsedHeightInches);
  const previewBmiCategory = resolveBmiCategory(previewBmi);

  function handleUnitToggle(nextUnit: WeightUnit) {
    if (nextUnit === unit) return;
    const currentVal = Number(weightInput);
    if (Number.isFinite(currentVal) && currentVal > 0) {
      const converted = nextUnit === "kg" ? lbToKg(currentVal) : kgToLb(currentVal);
      setWeightInput(String(converted));
    }
    setUnit(nextUnit);
  }

  async function handleSaveComposition(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    userEditedRef.current = true;
    setSaving(true);
    setStatusWarning(false);

    const nextRecord = buildBodyCompositionRecord({
      localDate: todayDateKey,
      weightLb: parsedWeightLb,
      heightInches: parsedHeightInches,
      bodyFatPercent: parsedBodyFat,
      updatedAt: new Date().toISOString(),
    });

    const nextHistory = saveLocalBodyCompLogs(
      [nextRecord, ...historyRef.current],
      window.localStorage,
      userScope,
    );
    historyRef.current = nextHistory;
    setHistory(nextHistory);
    dispatchBodyCompUpdated(nextHistory);
    onBodyCompositionApplied(nextRecord);

    const tailoring = deriveBodyCompositionWorkoutTailoring(nextRecord);

    if (!userScope) {
      setStatusMessage(
        `Saved ${nextRecord.weightLb} lb · ${nextRecord.bodyFatPercent}% BF · BMI ${nextRecord.bmi}. Tailored split for ${tailoring.headline}.`,
      );
      setSaving(false);
      return;
    }

    try {
      const response = await fetch("/api/workouts", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "body_composition",
          localDate: nextRecord.localDate,
          weightLb: nextRecord.weightLb,
          heightInches: nextRecord.heightInches,
          bodyFatPercent: nextRecord.bodyFatPercent,
          frequency,
          week,
          experience,
        }),
      });
      if (!response.ok) {
        setStatusWarning(true);
        setStatusMessage("Body composition saved locally and applied to your split. Cloud sync failed.");
        return;
      }
      setStatusMessage(
        `Synced ${nextRecord.weightLb} lb · ${nextRecord.bodyFatPercent}% BF · BMI ${nextRecord.bmi} — workout split tailored for ${tailoring.headline}.`,
      );
    } catch {
      setStatusWarning(true);
      setStatusMessage("Body composition saved locally and applied to your split. Cloud sync unavailable.");
    } finally {
      setSaving(false);
    }
  }

  const displayedWeight = unit === "kg" ? `${lbToKg(activeRecord.weightLb)} kg` : `${activeRecord.weightLb} lb`;
  const leanPercent = Math.max(0, Math.min(100, Math.round((100 - activeRecord.bodyFatPercent) * 10) / 10));

  return (
    <section
      className="body-comp-card sh-card"
      aria-label="Body composition and targeted workout tailoring"
      data-testid="body-composition-card"
    >
      <div className="body-comp-head">
        <div>
          <p className="eyebrow">BODY COMPOSITION · DYNAMIC SPLIT TAILORING</p>
          <h2>Weight, Body Fat % &amp; BMI</h2>
          <p className="group-hint">
            Logging your composition directly adjusts prioritized body-part recommendations, rep density, and cardio load in your split below.
          </p>
        </div>
        <div className="body-comp-unit-toggle" role="group" aria-label="Weight display unit">
          <button
            type="button"
            aria-pressed={unit === "lb"}
            className={unit === "lb" ? "breathing-cycle-btn selected" : "breathing-cycle-btn"}
            data-testid="body-comp-unit-lb"
            onClick={() => handleUnitToggle("lb")}
          >
            lb
          </button>
          <button
            type="button"
            aria-pressed={unit === "kg"}
            className={unit === "kg" ? "breathing-cycle-btn selected" : "breathing-cycle-btn"}
            data-testid="body-comp-unit-kg"
            onClick={() => handleUnitToggle("kg")}
          >
            kg
          </button>
        </div>
      </div>

      {/* Samsung Health-style 3-Metric Summary Strip */}
      <div className="body-comp-metrics-grid">
        <div className="body-comp-metric-box" data-testid="body-comp-weight-value">
          <span className="eyebrow">WEIGHT</span>
          <strong>{displayedWeight}</strong>
          <small>
            Lean mass {unit === "kg" ? `${lbToKg(activeRecord.leanMassLb)} kg` : `${activeRecord.leanMassLb} lb`}
          </small>
        </div>

        <div className="body-comp-metric-box" data-testid="body-comp-bf-value">
          <span className="eyebrow">BODY FAT %</span>
          <strong>{activeRecord.bodyFatPercent}%</strong>
          <div className="body-comp-split-bar" aria-label={`Lean mass ${leanPercent}% vs body fat ${activeRecord.bodyFatPercent}%`}>
            <span className="body-comp-bar-lean" style={{ width: `${leanPercent}%` }} />
            <span className="body-comp-bar-fat" style={{ width: `${activeRecord.bodyFatPercent}%` }} />
          </div>
          <small>Est. skeletal muscle {activeRecord.skeletalMusclePercent}%</small>
        </div>

        <div className="body-comp-metric-box" data-testid="body-comp-bmi-value">
          <div className="body-comp-bmi-head">
            <span className="eyebrow">BMI</span>
            <span className={`sh-status-badge tone-${activeTailoring.tone}`} data-testid="body-comp-bmi-badge">
              {activeRecord.bmiCategory}
            </span>
          </div>
          <strong>{activeRecord.bmi}</strong>
          <div className="body-comp-bmi-gauge" aria-hidden="true">
            <span
              className="body-comp-bmi-pin"
              style={{ left: `${bmiGaugePercent(activeRecord.bmi)}%` }}
            />
          </div>
          <small>18.5 – 24.9 healthy range</small>
        </div>
      </div>

      {/* Dynamic Body-Part Workout Recommendation Callout */}
      <div
        className={`body-comp-recommendation tone-${activeTailoring.tone}`}
        data-testid="body-comp-recommendation"
        aria-live="polite"
      >
        <div className="body-comp-rec-head">
          <span className={`sh-status-badge tone-${activeTailoring.tone}`}>
            Active workout tailoring
          </span>
          <strong data-testid="body-comp-strategy-headline">{activeTailoring.headline}</strong>
          <span className="body-comp-rep-chip">{activeTailoring.strengthRepFocus}</span>
        </div>
        <p>{activeTailoring.rationale}</p>
        <div className="body-comp-zones-row" data-testid="body-comp-target-zones">
          <span className="body-comp-zones-label">Prioritized body parts:</span>
          {activeTailoring.prioritizedZones.map((zone) => (
            <span key={zone} className="body-comp-zone-pill">
              {zone}
            </span>
          ))}
        </div>
      </div>

      {/* Interactive Body Composition Entry Form */}
      <form className="body-comp-form" onSubmit={(e) => void handleSaveComposition(e)} data-testid="body-comp-form">
        <div className="body-comp-form-grid">
          <label className="fasting-picker">
            Weight ({unit})
            <input
              type="number"
              min={unit === "kg" ? 25 : 55}
              max={unit === "kg" ? 320 : 700}
              step="0.1"
              required
              aria-label={`Weight in ${unit}`}
              data-testid="body-comp-weight-input"
              value={weightInput}
              onChange={(e) => {
                userEditedRef.current = true;
                setWeightInput(e.target.value);
              }}
            />
          </label>

          <label className="fasting-picker">
            Height (ft / in)
            <div className="body-comp-height-row">
              <input
                type="number"
                min={4}
                max={7}
                required
                aria-label="Height feet"
                data-testid="body-comp-height-ft"
                value={heightFeet}
                onChange={(e) => {
                  userEditedRef.current = true;
                  setHeightFeet(e.target.value);
                }}
              />
              <input
                type="number"
                min={0}
                max={11}
                required
                aria-label="Height inches"
                data-testid="body-comp-height-in"
                value={heightInchesRem}
                onChange={(e) => {
                  userEditedRef.current = true;
                  setHeightInchesRem(e.target.value);
                }}
              />
            </div>
          </label>

          <label className="fasting-picker">
            Body fat (%)
            <input
              type="number"
              min={4}
              max={65}
              step="0.1"
              required
              aria-label="Body fat percentage"
              data-testid="body-comp-bf-input"
              value={bodyFatInput}
              onChange={(e) => {
                userEditedRef.current = true;
                setBodyFatInput(e.target.value);
              }}
            />
          </label>

          <div className="body-comp-submit-col">
            <small className="body-comp-live-bmi" data-testid="body-comp-bmi-preview">
              Live BMI: <strong>{previewBmi}</strong> ({previewBmiCategory})
            </small>
            <button
              type="submit"
              className="primary-link body-comp-save-btn"
              disabled={saving}
              data-testid="body-comp-save-btn"
            >
              {saving ? "Saving..." : "Save & tailor workouts"} <span aria-hidden="true">✓</span>
            </button>
          </div>
        </div>

        {statusMessage && (
          <p
            className={statusWarning ? "save-warning" : "save-confirmation"}
            role="status"
            aria-live="polite"
            data-testid="body-comp-status"
          >
            {statusMessage}
          </p>
        )}
      </form>
    </section>
  );
}
