"use client";

import type { ExerciseFormGuide, MovementDiagramType } from "../../lib/exercise-guides";

function MovementIllustration({ type, exerciseName }: { type: MovementDiagramType; exerciseName: string }) {
  return (
    <svg
      className="form-diagram-svg"
      viewBox="0 0 280 130"
      role="img"
      aria-label={`Form diagram for ${exerciseName}`}
    >
      <defs>
        <marker id="cw-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#a9473d" />
        </marker>
      </defs>
      <rect x="2" y="2" width="276" height="126" rx="10" fill="#fbf4e8" stroke="#eadfce" strokeWidth="1.5" />
      <line x1="16" y1="108" x2="264" y2="108" stroke="#d9ccb8" strokeWidth="1.5" strokeDasharray="4 4" />

      {type === "bench-press" && (
        <g strokeLinecap="round" strokeLinejoin="round">
          {/* Bench */}
          <rect x="65" y="78" width="135" height="9" rx="3" fill="#536a50" />
          <line x1="82" y1="87" x2="82" y2="108" stroke="#536a50" strokeWidth="4" />
          <line x1="184" y1="87" x2="184" y2="108" stroke="#536a50" strokeWidth="4" />
          {/* Lifter torso + head + legs */}
          <circle cx="88" cy="68" r="8" fill="#302633" />
          <line x1="97" y1="73" x2="165" y2="73" stroke="#302633" strokeWidth="7" />
          <line x1="165" y1="73" x2="198" y2="75" stroke="#302633" strokeWidth="5" />
          <line x1="198" y1="75" x2="206" y2="107" stroke="#302633" strokeWidth="5" />
          {/* Primary chest highlight */}
          <ellipse cx="122" cy="70" rx="14" ry="5" fill="#a9473d" opacity="0.85" />
          {/* Arms + bar peak */}
          <line x1="120" y1="71" x2="120" y2="33" stroke="#302633" strokeWidth="4.5" />
          <rect x="108" y="26" width="24" height="7" rx="3" fill="#a9473d" />
          {/* Motion arrows */}
          <line x1="150" y1="60" x2="150" y2="28" stroke="#a9473d" strokeWidth="2" markerEnd="url(#cw-arrow)" />
          <text x="160" y="40" fontSize="9" fill="#536a50" fontWeight="700">Press up</text>
          <text x="160" y="54" fontSize="8" fill="#766b6b">Elbows 45°</text>
        </g>
      )}

      {type === "overhead-press" && (
        <g strokeLinecap="round" strokeLinejoin="round">
          {/* Seated / standing torso */}
          <circle cx="115" cy="48" r="8" fill="#302633" />
          <line x1="115" y1="58" x2="115" y2="92" stroke="#302633" strokeWidth="7" />
          <line x1="115" y1="92" x2="102" y2="108" stroke="#302633" strokeWidth="5" />
          <line x1="115" y1="92" x2="128" y2="108" stroke="#302633" strokeWidth="5" />
          {/* Delts highlight */}
          <circle cx="104" cy="61" r="5" fill="#a9473d" />
          <circle cx="126" cy="61" r="5" fill="#a9473d" />
          {/* Overhead arms + dumbbells */}
          <line x1="104" y1="61" x2="96" y2="24" stroke="#302633" strokeWidth="4" />
          <line x1="126" y1="61" x2="134" y2="24" stroke="#302633" strokeWidth="4" />
          <rect x="86" y="18" width="18" height="6" rx="2.5" fill="#536a50" />
          <rect x="126" y="18" width="18" height="6" rx="2.5" fill="#536a50" />
          <line x1="164" y1="62" x2="164" y2="24" stroke="#a9473d" strokeWidth="2" markerEnd="url(#cw-arrow)" />
          <text x="174" y="42" fontSize="9" fill="#536a50" fontWeight="700">Stack overhead</text>
          <text x="174" y="55" fontSize="8" fill="#766b6b">Ribs braced</text>
        </g>
      )}

      {type === "row-pull" && (
        <g strokeLinecap="round" strokeLinejoin="round">
          {/* Hinged torso */}
          <circle cx="88" cy="48" r="8" fill="#302633" />
          <line x1="95" y1="54" x2="152" y2="72" stroke="#302633" strokeWidth="7" />
          <line x1="152" y1="72" x2="144" y2="107" stroke="#302633" strokeWidth="5" />
          <line x1="152" y1="72" x2="168" y2="107" stroke="#302633" strokeWidth="5" />
          {/* Back/lat highlight */}
          <ellipse cx="124" cy="60" rx="15" ry="5" transform="rotate(17 124 60)" fill="#a9473d" opacity="0.85" />
          {/* Pulling arm + dumbbell */}
          <line x1="105" y1="58" x2="122" y2="80" stroke="#302633" strokeWidth="4.5" />
          <rect x="112" y="81" width="20" height="7" rx="3" fill="#536a50" />
          <line x1="122" y1="96" x2="136" y2="66" stroke="#a9473d" strokeWidth="2" markerEnd="url(#cw-arrow)" />
          <text x="180" y="50" fontSize="9" fill="#536a50" fontWeight="700">Row to hip</text>
          <text x="180" y="63" fontSize="8" fill="#766b6b">Neutral spine</text>
        </g>
      )}

      {type === "squat-lunge" && (
        <g strokeLinecap="round" strokeLinejoin="round">
          {/* Squatting silhouette */}
          <circle cx="106" cy="36" r="8" fill="#302633" />
          <line x1="108" y1="45" x2="122" y2="76" stroke="#302633" strokeWidth="7" />
          {/* Thighs + calves */}
          <line x1="122" y1="76" x2="90" y2="82" stroke="#a9473d" strokeWidth="6" />
          <line x1="90" y1="82" x2="98" y2="107" stroke="#302633" strokeWidth="5" />
          {/* Goblet dumbbell */}
          <line x1="108" y1="52" x2="92" y2="57" stroke="#302633" strokeWidth="4" />
          <rect x="84" y="50" width="9" height="16" rx="3" fill="#536a50" />
          <line x1="154" y1="44" x2="154" y2="84" stroke="#a9473d" strokeWidth="2" markerEnd="url(#cw-arrow)" />
          <text x="166" y="58" fontSize="9" fill="#536a50" fontWeight="700">Sit hips deep</text>
          <text x="166" y="71" fontSize="8" fill="#766b6b">Chest tall · Heels flat</text>
        </g>
      )}

      {type === "hinge-thrust" && (
        <g strokeLinecap="round" strokeLinejoin="round">
          {/* Hip hinge */}
          <circle cx="80" cy="52" r="8" fill="#302633" />
          <line x1="88" y1="56" x2="146" y2="66" stroke="#302633" strokeWidth="7" />
          <line x1="146" y1="66" x2="136" y2="107" stroke="#302633" strokeWidth="5.5" />
          {/* Glute/hamstring highlight */}
          <circle cx="145" cy="67" r="7" fill="#a9473d" opacity="0.88" />
          {/* Arms holding weight close to shins */}
          <line x1="96" y1="58" x2="112" y2="90" stroke="#302633" strokeWidth="4" />
          <rect x="103" y="89" width="20" height="7" rx="3" fill="#536a50" />
          <line x1="156" y1="66" x2="180" y2="66" stroke="#a9473d" strokeWidth="2" markerEnd="url(#cw-arrow)" />
          <text x="186" y="61" fontSize="9" fill="#536a50" fontWeight="700">Hinge back</text>
          <text x="186" y="74" fontSize="8" fill="#766b6b">Drive glutes</text>
        </g>
      )}

      {type === "curl-arms" && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <circle cx="110" cy="30" r="8" fill="#302633" />
          <line x1="110" y1="40" x2="110" y2="82" stroke="#302633" strokeWidth="7" />
          <line x1="110" y1="82" x2="102" y2="107" stroke="#302633" strokeWidth="5" />
          <line x1="110" y1="82" x2="118" y2="107" stroke="#302633" strokeWidth="5" />
          {/* Stationary upper arm + curling forearm */}
          <line x1="114" y1="46" x2="118" y2="68" stroke="#302633" strokeWidth="4.5" />
          <line x1="118" y1="68" x2="138" y2="54" stroke="#a9473d" strokeWidth="4.5" />
          <rect x="135" y="48" width="14" height="7" rx="3" fill="#536a50" />
          <path d="M 140 80 A 26 26 0 0 0 144 58" fill="none" stroke="#a9473d" strokeWidth="2" markerEnd="url(#cw-arrow)" />
          <text x="164" y="54" fontSize="9" fill="#536a50" fontWeight="700">Pin elbows</text>
          <text x="164" y="67" fontSize="8" fill="#766b6b">Slow 2s lower</text>
        </g>
      )}

      {type === "core-plank" && (
        <g strokeLinecap="round" strokeLinejoin="round">
          {/* Straight plank alignment */}
          <circle cx="74" cy="64" r="7.5" fill="#302633" />
          <line x1="82" y1="69" x2="196" y2="96" stroke="#302633" strokeWidth="6.5" />
          <line x1="92" y1="73" x2="92" y2="107" stroke="#302633" strokeWidth="4.5" />
          {/* Core highlight */}
          <ellipse cx="136" cy="82" rx="18" ry="5" transform="rotate(13 136 82)" fill="#a9473d" opacity="0.88" />
          <line x1="82" y1="54" x2="198" y2="82" stroke="#536a50" strokeWidth="1.5" strokeDasharray="4 3" />
          <text x="150" y="42" fontSize="9" fill="#536a50" fontWeight="700">Straight line</text>
          <text x="150" y="55" fontSize="8" fill="#766b6b">Brace core · No sag</text>
        </g>
      )}

      {type === "cardio-zone" && (
        <g strokeLinecap="round" strokeLinejoin="round">
          {/* Heart-rate / cadence zone curve */}
          <path d="M 28 96 L 68 78 L 104 62 L 154 62 L 188 44 L 220 68 L 250 86" fill="none" stroke="#536a50" strokeWidth="3.5" />
          <rect x="96" y="46" width="66" height="28" rx="6" fill="#e2e8d6" opacity="0.85" />
          <text x="106" y="63" fontSize="9" fill="#302633" fontWeight="700">Target Zone</text>
          <circle cx="188" cy="44" r="4.5" fill="#a9473d" />
          <text x="28" y="34" fontSize="9" fill="#536a50" fontWeight="700">Warm-up → Steady / Interval → Cool-down</text>
        </g>
      )}

      {type === "mobility-flow" && (
        <g strokeLinecap="round" strokeLinejoin="round">
          {/* Open thoracic rotation flow */}
          <circle cx="105" cy="46" r="8" fill="#302633" />
          <line x1="105" y1="56" x2="112" y2="82" stroke="#302633" strokeWidth="6" />
          <line x1="112" y1="82" x2="86" y2="107" stroke="#302633" strokeWidth="5" />
          <line x1="112" y1="82" x2="152" y2="107" stroke="#302633" strokeWidth="5" />
          <line x1="108" y1="62" x2="108" y2="107" stroke="#536a50" strokeWidth="4" />
          <line x1="108" y1="62" x2="144" y2="32" stroke="#a9473d" strokeWidth="4.5" />
          <path d="M 124 38 A 24 24 0 0 1 148 54" fill="none" stroke="#a9473d" strokeWidth="2" markerEnd="url(#cw-arrow)" />
          <text x="164" y="48" fontSize="9" fill="#536a50" fontWeight="700">Open &amp; breathe</text>
          <text x="164" y="61" fontSize="8" fill="#766b6b">Full end-range control</text>
        </g>
      )}
    </svg>
  );
}

export default function ExerciseFormDiagram({
  exerciseName,
  guide,
}: {
  exerciseName: string;
  guide: ExerciseFormGuide;
}) {
  return (
    <div className="form-diagram-panel" data-testid={`form-diagram-${guide.exerciseId}`}>
      <div className="form-diagram-visual">
        <MovementIllustration type={guide.diagramType} exerciseName={exerciseName} />
        <div className="form-diagram-pills">
          <span className="diagram-tempo-pill">Tempo: {guide.tempo}</span>
          {guide.primaryMuscles.map((muscle) => (
            <span key={muscle} className="diagram-muscle-pill">
              {muscle}
            </span>
          ))}
        </div>
      </div>

      <div className="form-diagram-cues">
        <span className="eyebrow">HOW TO PERFORM · 3-STEP FORM GUIDE</span>
        <ol className="form-cue-list">
          {guide.cues.map((cue, idx) => (
            <li key={idx}>{cue}</li>
          ))}
        </ol>
        <p className="form-mistake-note">
          <strong>Watch out:</strong> {guide.commonMistake}
        </p>
      </div>
    </div>
  );
}
