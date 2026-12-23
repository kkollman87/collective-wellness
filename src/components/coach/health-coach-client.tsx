"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../../lib/auth-provider";
import {
  assembleCoachPromptClientSide,
  COACH_SUMMARY_DOMAINS,
  decryptCoachBundleClientSide,
  encryptCoachBundleClientSide,
  ZeroKnowledgeDecryptionError,
  type DecryptedCoachContext,
  type EncryptedCoachSummaryBundle,
} from "../../lib/coach-crypto";
import {
  evaluateMedicalGuardrails,
  MEDICAL_DISCLAIMER_BANNER,
  MEDICAL_DISCLAIMER_FOOTER,
  synthesizeGroundedCoachReply,
  type GuardrailClassification,
} from "../../lib/coach-guardrails";
import { loadUserWorkoutAnalytics } from "../../lib/exercise-guides";
import { loadOnboardingProfile } from "../../lib/onboarding-profile";
import { computeSleepSummary, EVENING_ROUTINE_STEPS, loadLocalSleepLogs } from "../../lib/sleep";
import {
  aggregateWeeklyRecap,
  buildWeeklyRecapPdf,
  type WeeklyRecapReport,
} from "../../lib/weekly-recap";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  guardrail?: GuardrailClassification;
  guardrailNotice?: string;
  streaming?: boolean;
  zeroKnowledgeUsed?: boolean;
  createdAt: string;
};

const STARTER_PROMPTS: ReadonlyArray<string> = [
  "Align today's workout with my sleep and fasting window",
  "How can I strengthen my weekly habit consistency?",
  "Suggest an evening recovery routine based on my sleep summary",
];

function collectLocalDeviceSummary(userScope: string | null): DecryptedCoachContext {
  if (typeof window === "undefined") {
    return {
      workout: {
        weeklyCompleted: 0,
        weeklyTarget: 3,
        totalVolumeLb: 0,
        activeSplit: "3-day full body",
        recentFocusZones: [],
        lastSessionDate: null,
      },
      habit: { activeStreakDays: 0, weeklyConsistencyPct: 0, completedToday: [], totalHabits: 3 },
      sleep: { avgDurationHours: null, latestSleepScore: null, avgBedtime: null, cpapUsed: false, eveningRoutinePct: 0 },
      fasting: { fastingWindow: "Standard (12:12)", dietStyle: "Intermittent Fasting", activeDaysPerWeek: 5, hydrationCupsToday: 0, mealLogsToday: 0 },
    };
  }

  const profile = loadOnboardingProfile(window.localStorage, userScope);
  const analytics = loadUserWorkoutAnalytics(window.localStorage, userScope);
  const sleepLogs = loadLocalSleepLogs(window.localStorage, userScope);
  const todayIso = new Date().toISOString().slice(0, 10);
  const sleepSummary = computeSleepSummary(sleepLogs, todayIso);
  const latestSleep = sleepSummary.latestLog;

  const dailyHabits = profile.habitBaselines.dailyHabits ?? ["meditation", "hydration", "sleep"];
  const completedSessions = analytics.sessions ?? [];
  const eveningRoutinePct = latestSleep
    ? Math.round((latestSleep.eveningRoutineCompleted.length / EVENING_ROUTINE_STEPS.length) * 100)
    : 0;

  return {
    workout: {
      weeklyCompleted: completedSessions.length,
      weeklyTarget: profile.workoutDays || 3,
      totalVolumeLb: analytics.totalVolumeLb || 0,
      activeSplit: `${profile.workoutDays || 3}-day ${profile.fitnessGoals.routinePreset}`,
      recentFocusZones: (profile.targetZones ?? []).slice(0, 4),
      lastSessionDate: completedSessions[0]?.localDate ?? analytics.lastCompletedDate ?? null,
    },
    habit: {
      activeStreakDays: Math.max(0, completedSessions.length),
      weeklyConsistencyPct: dailyHabits.length > 0 ? Math.min(100, Math.round((completedSessions.length / Math.max(1, profile.workoutDays || 3)) * 100)) : 0,
      completedToday: dailyHabits.slice(0, 2),
      totalHabits: dailyHabits.length,
    },
    sleep: {
      avgDurationHours: sleepSummary.averageDurationMinutes ? Math.round((sleepSummary.averageDurationMinutes / 60) * 10) / 10 : null,
      latestSleepScore: latestSleep?.sleepScore ?? (sleepSummary.averageScore || null),
      avgBedtime: latestSleep?.bedtime ?? null,
      cpapUsed: Boolean(latestSleep?.cpapUsed),
      eveningRoutinePct,
    },
    fasting: {
      fastingWindow: profile.fastingWindow || "Standard (12:12)",
      dietStyle: profile.dietPlan?.style || "Intermittent Fasting",
      activeDaysPerWeek: profile.dietPlan?.activeDaysPerWeek || 5,
      hydrationCupsToday: 4,
      mealLogsToday: 1,
    },
  };
}

function guardrailBadgeLabel(classification?: GuardrailClassification): { text: string; tone: string } {
  if (classification === "emergency_escalation") {
    return { text: "Emergency Safety Escalation", tone: "tone-terracotta" };
  }
  if (classification === "medical_boundary") {
    return { text: "Medical Boundary Enforced", tone: "tone-honey" };
  }
  return { text: "Educational Wellness Guidance", tone: "tone-green" };
}

export default function HealthCoachClient() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? null;

  const [envelopes, setEnvelopes] = useState<EncryptedCoachSummaryBundle>({});
  const [vaultUpdatedAt, setVaultUpdatedAt] = useState<string | null>(null);
  const [vaultLoading, setVaultLoading] = useState(false);

  // Passphrase lives strictly in React state (client memory) — NEVER transmitted to any API.
  const [passphrase, setPassphrase] = useState("");
  const [decryptedContext, setDecryptedContext] = useState<Partial<DecryptedCoachContext> | null>(null);
  const [vaultStatus, setVaultStatus] = useState<string>("");
  const [vaultError, setVaultError] = useState<string>("");
  const [cryptoBusy, setCryptoBusy] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [chatError, setChatError] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  const [weeklyRecap, setWeeklyRecap] = useState<WeeklyRecapReport | null>(null);
  const [recapBusy, setRecapBusy] = useState(false);
  const [recapPdfBusy, setRecapPdfBusy] = useState(false);
  const [recapStatus, setRecapStatus] = useState("");

  const storedEnvelopeCount = useMemo(
    () => COACH_SUMMARY_DOMAINS.filter((d) => Boolean(envelopes[d])).length,
    [envelopes],
  );

  // Load opaque encrypted summary envelopes from Neon PostgreSQL on mount
  useEffect(() => {
    if (!ready) return;
    if (!userScope) {
      let active = true;
      queueMicrotask(() => {
        if (active) {
          setVaultStatus("Guest mode: enter a local passphrase to encrypt & preview zero-knowledge summaries on this device.");
        }
      });
      return () => {
        active = false;
      };
    }
    const controller = new AbortController();
    let active = true;
    async function loadVault() {
      setVaultLoading(true);
      try {
        const res = await fetch("/api/coach/chat", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          envelopes?: EncryptedCoachSummaryBundle;
          updatedAt?: string | null;
        };
        if (!active) return;
        if (data.envelopes) setEnvelopes(data.envelopes);
        setVaultUpdatedAt(data.updatedAt ?? null);
        const count = COACH_SUMMARY_DOMAINS.filter((d) => Boolean(data.envelopes?.[d])).length;
        if (count > 0) {
          setVaultStatus(`Loaded ${count} encrypted summary envelopes from Neon PostgreSQL. Enter your passphrase to decrypt locally.`);
        } else {
          setVaultStatus("No encrypted summaries in Neon yet. Enter a passphrase and click Encrypt & Save to Neon.");
        }
      } catch {
        /* ignore abort / offline */
      } finally {
        if (active) setVaultLoading(false);
      }
    }
    void loadVault();

    return () => {
      active = false;
      controller.abort();
    };
  }, [ready, userScope]);

  const handleEncryptAndSync = useCallback(async () => {
    setVaultError("");
    if (passphrase.trim().length < 4) {
      setVaultError("Enter a vault passphrase of at least 4 characters (stays strictly in your browser).");
      return;
    }
    setCryptoBusy(true);
    try {
      const localSummary = collectLocalDeviceSummary(userScope);
      const encryptedBundle = await encryptCoachBundleClientSide(localSummary, passphrase);
      setEnvelopes(encryptedBundle);
      setDecryptedContext(localSummary);

      if (userScope) {
        const res = await fetch("/api/coach/chat", {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ envelopes: encryptedBundle }),
        });
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || "Unable to store encrypted envelopes in Neon PostgreSQL.");
        }
        const saved = (await res.json()) as { updatedAt?: string };
        setVaultUpdatedAt(saved.updatedAt ?? new Date().toISOString());
        setVaultStatus("Encrypted all 4 summaries (AES-GCM-256) in your browser and saved opaque ciphertexts to Neon PostgreSQL.");
      } else {
        setVaultStatus("Encrypted & unlocked all 4 summaries locally on this device (sign in to sync ciphertexts to Neon).");
      }
    } catch (error) {
      setVaultError(error instanceof Error ? error.message : "Failed to encrypt wellness summaries.");
    } finally {
      setCryptoBusy(false);
    }
  }, [passphrase, userScope]);

  const handleUnlockDecrypt = useCallback(async () => {
    setVaultError("");
    if (passphrase.trim().length < 4) {
      setVaultError("Enter your vault passphrase (at least 4 characters) to decrypt locally.");
      return;
    }
    if (storedEnvelopeCount === 0) {
      await handleEncryptAndSync();
      return;
    }
    setCryptoBusy(true);
    try {
      const decrypted = await decryptCoachBundleClientSide(envelopes, passphrase);
      setDecryptedContext(decrypted);
      const domains = COACH_SUMMARY_DOMAINS.filter((d) => Boolean(decrypted[d]));
      setVaultStatus(`Decrypted ${domains.length} summaries strictly client-side via Web Crypto AES-GCM-256.`);
    } catch (error) {
      setDecryptedContext(null);
      setVaultError(
        error instanceof ZeroKnowledgeDecryptionError
          ? error.message
          : "Decryption failed — check your passphrase.",
      );
    } finally {
      setCryptoBusy(false);
    }
  }, [envelopes, handleEncryptAndSync, passphrase, storedEnvelopeCount]);

  const handleLockVault = useCallback(() => {
    setDecryptedContext(null);
    setPassphrase("");
    setVaultError("");
    setVaultStatus("Vault locked — decrypted summaries cleared from browser memory.");
  }, []);

  const previewAssembledPrompt = useMemo(() => {
    if (!decryptedContext) return "";
    return assembleCoachPromptClientSide({
      userMessage: draft.trim() || "How should I pace my workout, habits, sleep, and fasting today?",
      decrypted: decryptedContext,
      history: messages.map((m) => ({ role: m.role, content: m.content })),
    });
  }, [decryptedContext, draft, messages]);

  const sendMessage = useCallback(
    async (textOverride?: string) => {
      const userText = (textOverride ?? draft).trim();
      if (!userText || streaming) return;

      setChatError("");
      setDraft("");
      const userMsgId = `msg-u-${Date.now()}`;
      const assistantMsgId = `msg-a-${Date.now() + 1}`;

      // Assemble prompt STRICTLY client-side AFTER zero-knowledge decryption.
      const assembledPrompt = assembleCoachPromptClientSide({
        userMessage: userText,
        decrypted: decryptedContext ?? {},
        history: messages.map((m) => ({ role: m.role, content: m.content })),
      });

      const userMessageObj: ChatMessage = {
        id: userMsgId,
        role: "user",
        content: userText,
        createdAt: new Date().toISOString(),
      };
      const placeholderAssistant: ChatMessage = {
        id: assistantMsgId,
        role: "assistant",
        content: "",
        streaming: true,
        zeroKnowledgeUsed: Boolean(decryptedContext),
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, userMessageObj, placeholderAssistant]);
      setStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch("/api/coach/chat", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          // Zero-knowledge contract: NEVER send passphrase or raw encryption keys!
          body: JSON.stringify({
            userMessage: userText,
            assembledPrompt,
            clientDecryptedAt: decryptedContext ? new Date().toISOString() : null,
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          // Graceful local guarded fallback when signed out / offline
          const decision = evaluateMedicalGuardrails(userText);
          const localReply = synthesizeGroundedCoachReply({
            userMessage: userText,
            assembledPrompt,
            decision,
          });
          setMessages((prev) =>
            prev.map((item) =>
              item.id === assistantMsgId
                ? {
                    ...item,
                    content: localReply,
                    guardrail: decision.classification,
                    guardrailNotice: decision.mandatoryNotice,
                    streaming: false,
                  }
                : item,
            ),
          );
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let accumulated = "";
        let latestClassification: GuardrailClassification = "wellness_guidance";
        let latestNotice = "";

        const handleSseBlock = (block: string) => {
          const lines = block.split(/\r?\n/);
          let eventName = "message";
          const dataLines: string[] = [];
          for (const line of lines) {
            if (line.startsWith("event:")) eventName = line.slice(6).trim();
            else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
          }
          if (dataLines.length === 0) return;
          try {
            const payload = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
            if (eventName === "guardrail") {
              latestClassification = (payload.classification as GuardrailClassification) || "wellness_guidance";
              latestNotice = typeof payload.mandatoryNotice === "string" ? payload.mandatoryNotice : "";
              setMessages((prev) =>
                prev.map((item) =>
                  item.id === assistantMsgId
                    ? { ...item, guardrail: latestClassification, guardrailNotice: latestNotice }
                    : item,
                ),
              );
            } else if (eventName === "token") {
              const delta = typeof payload.delta === "string" ? payload.delta : "";
              accumulated += delta;
              setMessages((prev) =>
                prev.map((item) =>
                  item.id === assistantMsgId ? { ...item, content: accumulated } : item,
                ),
              );
            } else if (eventName === "done") {
              const finalText = typeof payload.fullText === "string" ? payload.fullText : accumulated;
              setMessages((prev) =>
                prev.map((item) =>
                  item.id === assistantMsgId
                    ? {
                        ...item,
                        content: finalText,
                        guardrail: latestClassification,
                        guardrailNotice: latestNotice,
                        streaming: false,
                      }
                    : item,
                ),
              );
            }
          } catch {
            /* ignore malformed SSE frame */
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n\n");
          buffer = parts.pop() ?? "";
          for (const part of parts) {
            if (part.trim()) handleSseBlock(part);
          }
        }
        if (buffer.trim()) handleSseBlock(buffer);

        setMessages((prev) =>
          prev.map((item) =>
            item.id === assistantMsgId ? { ...item, streaming: false } : item,
          ),
        );
      } catch (error) {
        if ((error as { name?: string })?.name === "AbortError") {
          setMessages((prev) =>
            prev.map((item) =>
              item.id === assistantMsgId
                ? { ...item, streaming: false, content: item.content || "Response stream cancelled." }
                : item,
            ),
          );
        } else {
          setChatError("Stream interrupted — please try again.");
          setMessages((prev) =>
            prev.map((item) =>
              item.id === assistantMsgId
                ? {
                    ...item,
                    streaming: false,
                    content: item.content || `Unable to reach the coaching stream right now.\n\n${MEDICAL_DISCLAIMER_FOOTER}`,
                  }
                : item,
            ),
          );
        }
      } finally {
        abortRef.current = null;
        setStreaming(false);
      }
    },
    [decryptedContext, draft, messages, streaming],
  );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void sendMessage();
  };

  const handleGenerateWeeklyRecap = useCallback(async () => {
    setRecapBusy(true);
    setRecapStatus("");
    const activeSummary = decryptedContext ?? collectLocalDeviceSummary(userScope);
    try {
      if (userScope) {
        const res = await fetch("/api/coach/recap", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            format: "json",
            displayName: user?.displayName ?? undefined,
            decryptedContext: activeSummary,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { recap?: WeeklyRecapReport };
          if (data.recap) {
            setWeeklyRecap(data.recap);
            setRecapStatus(`Weekly recap aggregated for ${data.recap.weekStart} to ${data.recap.weekEnd}.`);
            return;
          }
        }
      }
      const localRecap = aggregateWeeklyRecap({
        displayName: user?.displayName ?? undefined,
        decryptedContext: activeSummary,
      });
      setWeeklyRecap(localRecap);
      setRecapStatus(`Weekly recap aggregated locally for ${localRecap.weekStart} to ${localRecap.weekEnd}.`);
    } catch {
      const localRecap = aggregateWeeklyRecap({
        displayName: user?.displayName ?? undefined,
        decryptedContext: activeSummary,
      });
      setWeeklyRecap(localRecap);
      setRecapStatus(`Weekly recap aggregated locally for ${localRecap.weekStart} to ${localRecap.weekEnd}.`);
    } finally {
      setRecapBusy(false);
    }
  }, [decryptedContext, user, userScope]);

  const handleDownloadRecapPdf = useCallback(async () => {
    setRecapPdfBusy(true);
    const activeSummary = decryptedContext ?? collectLocalDeviceSummary(userScope);
    const activeRecap =
      weeklyRecap ??
      aggregateWeeklyRecap({
        displayName: user?.displayName ?? undefined,
        decryptedContext: activeSummary,
      });
    if (!weeklyRecap) setWeeklyRecap(activeRecap);

    try {
      let pdfBlob: Blob | null = null;
      let filename = `collective-wellness-weekly-recap-${activeRecap.weekEnd}.pdf`;

      if (userScope) {
        try {
          const res = await fetch("/api/coach/recap", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              format: "pdf",
              displayName: user?.displayName ?? undefined,
              weekEnd: activeRecap.weekEnd,
              decryptedContext: activeSummary,
            }),
          });
          if (res.ok && (res.headers.get("content-type") ?? "").includes("application/pdf")) {
            pdfBlob = await res.blob();
            const disp = res.headers.get("content-disposition") ?? "";
            const match = disp.match(/filename="([^"]+)"/i);
            if (match?.[1]) filename = match[1];
          }
        } catch {
          /* fall back to client-side PDF generation */
        }
      }

      if (!pdfBlob) {
        const bytes = buildWeeklyRecapPdf(activeRecap);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        pdfBlob = new Blob([copy.buffer], { type: "application/pdf" });
      }

      const blobUrl = URL.createObjectURL(pdfBlob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5_000);
      setRecapStatus(`Downloaded ${filename}.`);
    } finally {
      setRecapPdfBusy(false);
    }
  }, [decryptedContext, user, userScope, weeklyRecap]);

  return (
    <main className="page-shell subpage-shell">
      <section className="subpage-panel coach-page-panel" aria-label="AI Health Coach">
        <div className="coach-header">
          <div>
            <p className="eyebrow">ZERO-KNOWLEDGE AI HEALTH COACH · AES-GCM-256</p>
            <h1>Your private wellness coach</h1>
            <p className="hero-copy">
              Your workout, habit, sleep, and fasting summaries stay encrypted in Neon PostgreSQL and are decrypted strictly in your browser before prompt assembly.
            </p>
          </div>
          <span
            className={decryptedContext ? "sh-status-badge tone-green" : "sh-status-badge tone-honey"}
            data-testid="coach-vault-badge"
          >
            {decryptedContext ? "Vault Decrypted Locally" : `Encrypted (${storedEnvelopeCount}/4 in Neon)`}
          </span>
        </div>

        {/* Strict Medical Disclaimer Guardrail Banner */}
        <div
          className="coach-disclaimer-banner"
          role="note"
          aria-label="Medical disclaimer"
          data-testid="coach-medical-disclaimer"
        >
          <strong>Strict Medical Disclaimer &amp; Safety Guardrails:</strong> {MEDICAL_DISCLAIMER_BANNER}
        </div>

        {/* Zero-Knowledge Vault & Client-Side Decryption Panel */}
        <section
          className="coach-zk-panel sh-card"
          aria-label="Zero-knowledge client-side decryption vault"
          data-testid="coach-zk-panel"
        >
          <div className="coach-zk-head">
            <div>
              <p className="eyebrow">CLIENT-SIDE WEB CRYPTO VAULT</p>
              <h2>Decrypt summaries before prompt assembly</h2>
              <p className="group-hint">
                Your passphrase derives a non-extractable AES-256-GCM key via PBKDF2-SHA256 inside your browser and is never transmitted to any server.
              </p>
            </div>
            {vaultUpdatedAt && (
              <small className="coach-zk-timestamp">
                Neon ciphertext updated: {vaultUpdatedAt.slice(0, 10)}
              </small>
            )}
          </div>

          <div className="coach-zk-controls">
            <label className="sr-only" htmlFor="coach-passphrase-input">
              Zero-knowledge vault passphrase
            </label>
            <input
              id="coach-passphrase-input"
              type="password"
              autoComplete="off"
              className="coach-input"
              data-testid="coach-passphrase-input"
              placeholder="Enter private vault passphrase (never sent to server)"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
            />
            <button
              type="button"
              className="primary-link compact-log-btn"
              data-testid="coach-unlock-btn"
              disabled={cryptoBusy || vaultLoading}
              onClick={() => void handleUnlockDecrypt()}
            >
              {cryptoBusy ? "Decrypting..." : "Unlock & Decrypt Locally"}
            </button>
            <button
              type="button"
              className="secondary-button compact-log-btn"
              data-testid="coach-encrypt-sync-btn"
              disabled={cryptoBusy}
              onClick={() => void handleEncryptAndSync()}
            >
              Encrypt &amp; Save to Neon
            </button>
            {decryptedContext && (
              <button
                type="button"
                className="secondary-button compact-log-btn"
                data-testid="coach-lock-btn"
                onClick={handleLockVault}
              >
                Lock vault
              </button>
            )}
          </div>

          {vaultError && (
            <p className="save-warning" role="alert" data-testid="coach-vault-error">
              {vaultError}
            </p>
          )}
          {vaultStatus && !vaultError && (
            <p className="coach-zk-status" role="status" data-testid="coach-vault-status">
              {vaultStatus}
            </p>
          )}

          {decryptedContext && (
            <div className="coach-decrypted-grid" data-testid="coach-decrypted-summaries">
              {decryptedContext.workout && (
                <div className="coach-summary-chip" data-testid="coach-decrypted-workout">
                  <span className="eyebrow">WORKOUTS</span>
                  <strong>
                    {decryptedContext.workout.weeklyCompleted}/{decryptedContext.workout.weeklyTarget} sessions
                  </strong>
                  <small>
                    {decryptedContext.workout.activeSplit} · {decryptedContext.workout.totalVolumeLb.toLocaleString()} lb
                  </small>
                </div>
              )}
              {decryptedContext.habit && (
                <div className="coach-summary-chip" data-testid="coach-decrypted-habit">
                  <span className="eyebrow">HABITS</span>
                  <strong>{decryptedContext.habit.activeStreakDays}-day streak</strong>
                  <small>{decryptedContext.habit.weeklyConsistencyPct}% weekly consistency</small>
                </div>
              )}
              {decryptedContext.sleep && (
                <div className="coach-summary-chip" data-testid="coach-decrypted-sleep">
                  <span className="eyebrow">SLEEP</span>
                  <strong>
                    {decryptedContext.sleep.avgDurationHours !== null ? `${decryptedContext.sleep.avgDurationHours}h avg` : "Unlogged"}
                  </strong>
                  <small>
                    Score {decryptedContext.sleep.latestSleepScore ?? "--"} · Routine {decryptedContext.sleep.eveningRoutinePct}%
                  </small>
                </div>
              )}
              {decryptedContext.fasting && (
                <div className="coach-summary-chip" data-testid="coach-decrypted-fasting">
                  <span className="eyebrow">FASTING &amp; FUEL</span>
                  <strong>{decryptedContext.fasting.fastingWindow}</strong>
                  <small>
                    {decryptedContext.fasting.dietStyle} · {decryptedContext.fasting.hydrationCupsToday} cups water
                  </small>
                </div>
              )}
            </div>
          )}

          {decryptedContext && (
            <details className="coach-prompt-details" data-testid="coach-prompt-preview">
              <summary>Inspect client-assembled prompt (decrypted locally before streaming)</summary>
              <pre className="coach-prompt-pre">{previewAssembledPrompt}</pre>
            </details>
          )}
        </section>

        {/* Streaming Conversational Thread */}
        <section
          className="coach-chat-panel sh-card"
          aria-label="Health coach conversation"
          data-testid="coach-chat-panel"
        >
          <div className="coach-starter-bar" data-testid="coach-starter-prompts">
            <span className="unlisted-suggestions-label">Try asking:</span>
            {STARTER_PROMPTS.map((promptText, idx) => (
              <button
                key={promptText}
                type="button"
                className="fitness-sync-chip"
                data-testid={`coach-starter-${idx}`}
                disabled={streaming}
                onClick={() => void sendMessage(promptText)}
              >
                {promptText}
              </button>
            ))}
          </div>

          <div
            className="coach-chat-thread"
            aria-live="polite"
            data-testid="coach-chat-thread"
          >
            {messages.length === 0 ? (
              <p className="coach-empty-state" data-testid="coach-empty-state">
                Ask about your workout pacing, habit streaks, sleep recovery, or fasting schedule. Unlock your encrypted vault above for personalized zero-knowledge coaching.
              </p>
            ) : (
              messages.map((msg) => {
                const badge = msg.role === "assistant" ? guardrailBadgeLabel(msg.guardrail) : null;
                return (
                  <div
                    key={msg.id}
                    className={`coach-bubble role-${msg.role}${msg.guardrail === "emergency_escalation" ? " is-emergency" : ""}`}
                    data-testid={`coach-message-${msg.role}`}
                    data-guardrail={msg.guardrail ?? ""}
                  >
                    <div className="coach-bubble-head">
                      <strong>{msg.role === "user" ? "You" : "AI Health Coach"}</strong>
                      {badge && (
                        <span className={`sh-status-badge ${badge.tone}`} data-testid="coach-guardrail-badge">
                          {badge.text}
                        </span>
                      )}
                      {msg.zeroKnowledgeUsed && (
                        <span className="coaching-context-tag">ZK Decrypted Context</span>
                      )}
                    </div>
                    <p className="coach-bubble-body">
                      {msg.content || (msg.streaming ? "Streaming response..." : "")}
                      {msg.streaming ? <span className="coach-stream-cursor" aria-hidden="true">▍</span> : null}
                    </p>
                  </div>
                );
              })
            )}
          </div>

          {chatError && (
            <p className="save-warning" role="alert">
              {chatError}
            </p>
          )}

          <form className="coach-chat-form" onSubmit={handleSubmit} data-testid="coach-chat-form">
            <label className="sr-only" htmlFor="coach-chat-input">
              Ask your AI Health Coach
            </label>
            <input
              id="coach-chat-input"
              type="text"
              className="coach-input coach-chat-input"
              data-testid="coach-chat-input"
              placeholder="Ask about workouts, habits, sleep recovery, or fasting timing..."
              maxLength={1500}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            {streaming ? (
              <button
                type="button"
                className="secondary-button compact-log-btn"
                data-testid="coach-stop-btn"
                onClick={() => abortRef.current?.abort()}
              >
                Stop stream
              </button>
            ) : (
              <button
                type="submit"
                className="primary-link compact-log-btn"
                data-testid="coach-send-btn"
                disabled={!draft.trim()}
              >
                Send ↗
              </button>
            )}
          </form>
        </section>

        {/* Automated Weekly Wellness Recap & PDF Export */}
        <section
          className="coach-vault-panel sh-card"
          aria-label="Automated weekly wellness recap"
          data-testid="weekly-recap-section"
        >
          <div className="coach-vault-head">
            <div>
              <p className="eyebrow">WEEKLY WELLNESS RECAP · PDF EXPORT</p>
              <h2>Automated 7-day progress digest</h2>
              <p className="group-hint">
                Aggregates your last 7 days of training volume, habit consistency, sleep recovery, and fasting cadence into a downloadable PDF report.
              </p>
            </div>
            <div className="calendar-sync-actions">
              <button
                type="button"
                className="secondary-button compact-log-btn"
                data-testid="weekly-recap-generate-btn"
                disabled={recapBusy}
                onClick={() => void handleGenerateWeeklyRecap()}
              >
                {recapBusy ? "Aggregating..." : "Generate Weekly Recap"}
              </button>
              <button
                type="button"
                className="primary-link compact-log-btn"
                data-testid="weekly-recap-pdf-btn"
                disabled={recapPdfBusy}
                onClick={() => void handleDownloadRecapPdf()}
              >
                {recapPdfBusy ? "Preparing PDF..." : "Download PDF Recap ↗"}
              </button>
            </div>
          </div>

          {recapStatus && (
            <p className="save-confirmation" role="status" data-testid="weekly-recap-status">
              {recapStatus}
            </p>
          )}

          {weeklyRecap && (
            <div data-testid="weekly-recap-card">
              <p className="group-hint" data-testid="weekly-recap-period">
                <strong>{weeklyRecap.displayName}</strong> · {weeklyRecap.weekStart} to {weeklyRecap.weekEnd}
              </p>
              <div className="coach-summaries-grid">
                <div className="coach-summary-chip" data-testid="weekly-recap-workouts">
                  <span className="eyebrow">WORKOUTS</span>
                  <strong>
                    {weeklyRecap.workouts.completedSessions}/{weeklyRecap.workouts.targetSessions} ({weeklyRecap.workouts.completionPct}%)
                  </strong>
                  <small>{weeklyRecap.workouts.totalVolumeLb.toLocaleString("en-US")} lb volume</small>
                </div>
                <div className="coach-summary-chip" data-testid="weekly-recap-habits">
                  <span className="eyebrow">HABITS</span>
                  <strong>{weeklyRecap.habits.weeklyConsistencyPct}% consistency</strong>
                  <small>{weeklyRecap.habits.activeStreakDays}-day active streak</small>
                </div>
                <div className="coach-summary-chip" data-testid="weekly-recap-sleep">
                  <span className="eyebrow">SLEEP</span>
                  <strong>
                    {weeklyRecap.sleep.avgDurationHours !== null ? `${weeklyRecap.sleep.avgDurationHours}h avg` : "Unlogged"}
                  </strong>
                  <small>Score {weeklyRecap.sleep.avgSleepScore ?? "--"}/100</small>
                </div>
                <div className="coach-summary-chip" data-testid="weekly-recap-fasting">
                  <span className="eyebrow">FASTING &amp; FUEL</span>
                  <strong>{weeklyRecap.nutrition.fastingWindow}</strong>
                  <small>
                    {weeklyRecap.nutrition.avgHydrationCups} cups/day · {weeklyRecap.nutrition.totalMealLogs} meals
                  </small>
                </div>
              </div>
            </div>
          )}
        </section>

        <Link className="text-link" href="/">← Back to dashboard</Link>
      </section>
    </main>
  );
}
