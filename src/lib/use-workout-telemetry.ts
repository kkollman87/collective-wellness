"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildZoneGuidance,
  classifyHeartRateZone,
  computeHeartRateZones,
  createInitialTelemetrySummary,
  DEFAULT_MAX_HR,
  TELEMETRY_PROTOCOL,
  type ActiveTelemetrySummary,
  type HeartRateZoneNumber,
  type HeartRateZoneSpec,
  type TelemetryClientMessage,
  type TelemetryServerMessage,
  type TelemetryZoneClassification,
  type TelemetryZoneGuidance,
} from "./telemetry";

export type TelemetryTransportMode = "idle" | "connecting" | "websocket" | "sse-duplex" | "local";

export function useWorkoutTelemetry(options?: {
  activityType?: string;
  maxHr?: number;
  targetZone?: HeartRateZoneNumber;
}) {
  const defaultActivity = options?.activityType ?? "Strength & Conditioning";
  const defaultMaxHr = options?.maxHr ?? DEFAULT_MAX_HR;
  const defaultTargetZone = options?.targetZone ?? 2;

  const [transport, setTransport] = useState<TelemetryTransportMode>("idle");
  const [summary, setSummary] = useState<ActiveTelemetrySummary | null>(null);
  const [zones, setZones] = useState<HeartRateZoneSpec[]>(() => computeHeartRateZones(defaultMaxHr));
  const [activeZone, setActiveZone] = useState<TelemetryZoneClassification | null>(null);
  const [guidance, setGuidance] = useState<TelemetryZoneGuidance | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>("");

  const wsRef = useRef<WebSocket | null>(null);
  const sseRef = useRef<EventSource | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const bpmSumRef = useRef<number>(0);

  const applyServerMessage = useCallback((msg: TelemetryServerMessage) => {
    if (msg.type === "session:ack") {
      setSummary(msg.summary);
      setZones(msg.zones);
      setTransport(msg.transport);
      setErrorMessage("");
      return;
    }
    if (msg.type === "telemetry:frame") {
      setSummary(msg.summary);
      setActiveZone(msg.zone);
      setGuidance(msg.guidance);
      setLatencyMs(msg.latencyMs);
      setErrorMessage("");
      return;
    }
    if (msg.type === "zone:guidance") {
      setSummary(msg.summary);
      setGuidance(msg.guidance);
      return;
    }
    if (msg.type === "session:summary") {
      setSummary(msg.summary);
      return;
    }
    if (msg.type === "pong") {
      setLatencyMs(msg.rttHintMs);
      return;
    }
    if (msg.type === "error") {
      setErrorMessage(msg.message);
    }
  }, []);

  const disconnect = useCallback(() => {
    if (wsRef.current) {
      try {
        wsRef.current.close(1000, "Client disconnect");
      } catch {
        /* ignore close errors */
      }
      wsRef.current = null;
    }
    if (sseRef.current) {
      sseRef.current.close();
      sseRef.current = null;
    }
    setTransport("idle");
  }, []);

  useEffect(() => () => disconnect(), [disconnect]);

  const sendUpstreamHttp = useCallback(
    async (msg: TelemetryClientMessage): Promise<boolean> => {
      try {
        const res = await fetch("/api/telemetry", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(msg),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as { frames?: TelemetryServerMessage[] };
        if (Array.isArray(data.frames)) {
          for (const frame of data.frames) applyServerMessage(frame);
        }
        return true;
      } catch {
        return false;
      }
    },
    [applyServerMessage],
  );

  const openSseFallback = useCallback(
    (sessionId: string, startMsg: TelemetryClientMessage) => {
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
      if (typeof EventSource !== "undefined") {
        const es = new EventSource(`/api/telemetry?stream=1&sessionId=${encodeURIComponent(sessionId)}`);
        sseRef.current = es;
        const bind = (eventName: string) => {
          es.addEventListener(eventName, (ev) => {
            try {
              const parsed = JSON.parse((ev as MessageEvent<string>).data) as TelemetryServerMessage;
              applyServerMessage(parsed);
            } catch {
              /* ignore malformed frame */
            }
          });
        };
        bind("session:ack");
        bind("telemetry:frame");
        bind("zone:guidance");
        bind("session:summary");
        es.onerror = () => {
          es.close();
          if (sseRef.current === es) sseRef.current = null;
        };
      }

      void sendUpstreamHttp(startMsg).then((ok) => {
        if (ok) {
          setTransport("sse-duplex");
        } else {
          // Offline / unauthenticated local streaming fallback
          setTransport("local");
          const initial = createInitialTelemetrySummary({
            sessionId,
            activityType: defaultActivity,
            maxHr: defaultMaxHr,
            targetZone: defaultTargetZone,
          });
          bpmSumRef.current = 0;
          setSummary(initial);
          setZones(computeHeartRateZones(initial.maxHr));
        }
      });
    },
    [applyServerMessage, defaultActivity, defaultMaxHr, defaultTargetZone, sendUpstreamHttp],
  );

  const startSession = useCallback(
    (overrides?: { activityType?: string; maxHr?: number; targetZone?: HeartRateZoneNumber }) => {
      disconnect();
      setErrorMessage("");
      const sessionId = `wk-${Date.now().toString(36)}`;
      sessionIdRef.current = sessionId;
      setTransport("connecting");

      const startMsg: TelemetryClientMessage = {
        type: "session:start",
        sessionId,
        activityType: overrides?.activityType ?? defaultActivity,
        maxHr: overrides?.maxHr ?? defaultMaxHr,
        targetZone: overrides?.targetZone ?? defaultTargetZone,
      };

      if (typeof window !== "undefined" && typeof WebSocket !== "undefined") {
        const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
        const wsUrl = `${proto}//${window.location.host}/api/telemetry?sessionId=${encodeURIComponent(sessionId)}`;
        let settled = false;
        try {
          const ws = new WebSocket(wsUrl, [TELEMETRY_PROTOCOL]);
          wsRef.current = ws;

          const fallbackTimer = window.setTimeout(() => {
            if (!settled) {
              settled = true;
              ws.close();
              if (wsRef.current === ws) wsRef.current = null;
              openSseFallback(sessionId, startMsg);
            }
          }, 1500);

          ws.onopen = () => {
            settled = true;
            window.clearTimeout(fallbackTimer);
            setTransport("websocket");
            ws.send(JSON.stringify(startMsg));
          };
          ws.onmessage = (event) => {
            try {
              const parsed = JSON.parse(String(event.data)) as TelemetryServerMessage;
              applyServerMessage(parsed);
            } catch {
              /* ignore malformed frame */
            }
          };
          ws.onerror = () => {
            if (!settled) {
              settled = true;
              window.clearTimeout(fallbackTimer);
              if (wsRef.current === ws) wsRef.current = null;
              openSseFallback(sessionId, startMsg);
            }
          };
          ws.onclose = () => {
            if (wsRef.current === ws) wsRef.current = null;
            if (!settled) {
              settled = true;
              window.clearTimeout(fallbackTimer);
              openSseFallback(sessionId, startMsg);
            }
          };
          return;
        } catch {
          /* fall through to SSE duplex */
        }
      }

      openSseFallback(sessionId, startMsg);
    },
    [applyServerMessage, defaultActivity, defaultMaxHr, defaultTargetZone, disconnect, openSseFallback],
  );

  const sendClientMessage = useCallback(
    async (msg: TelemetryClientMessage) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify(msg));
        return;
      }
      if (transport === "sse-duplex") {
        const ok = await sendUpstreamHttp(msg);
        if (ok) return;
      }

      // Local deterministic update when signed out / offline
      setSummary((current) => {
        const base =
          current ??
          createInitialTelemetrySummary({
            sessionId: sessionIdRef.current ?? "local-session",
            activityType: defaultActivity,
            maxHr: defaultMaxHr,
            targetZone: defaultTargetZone,
          });

        if (msg.type === "command:set-target-zone") {
          const next = { ...base, targetZone: msg.targetZone };
          setGuidance(buildZoneGuidance(base.currentZone ?? msg.targetZone, msg.targetZone, base.maxHr));
          return next;
        }
        if (msg.type === "session:pause") return { ...base, status: "paused" };
        if (msg.type === "session:resume") return { ...base, status: "active" };
        if (msg.type === "session:end") return { ...base, status: "ended" };
        if (msg.type === "metric:sample") {
          const z = classifyHeartRateZone(msg.bpm, base.maxHr);
          bpmSumRef.current += msg.bpm;
          const nextCount = base.sampleCount + 1;
          const nextZoneSec = { ...base.zoneSeconds, [z.zone]: base.zoneSeconds[z.zone] + 2 };
          const nextSummary: ActiveTelemetrySummary = {
            ...base,
            status: "active",
            sampleCount: nextCount,
            currentBpm: msg.bpm,
            avgBpm: Math.round(bpmSumRef.current / nextCount),
            peakBpm: base.peakBpm === null ? msg.bpm : Math.max(base.peakBpm, msg.bpm),
            currentZone: z.zone,
            zoneSeconds: nextZoneSec,
            elapsedSeconds: base.elapsedSeconds + 2,
            totalCalories: Math.round((base.totalCalories + 0.35) * 10) / 10,
            latestCadenceRpm: msg.cadenceRpm ?? base.latestCadenceRpm,
            latestPowerWatts: msg.powerWatts ?? base.latestPowerWatts,
            lastSampleAtMs: msg.timestampMs ?? Date.now(),
          };
          setActiveZone(z);
          setGuidance(buildZoneGuidance(z.zone, base.targetZone, base.maxHr));
          setLatencyMs(1);
          return nextSummary;
        }
        return base;
      });
    },
    [defaultActivity, defaultMaxHr, defaultTargetZone, sendUpstreamHttp, transport],
  );

  const sendSample = useCallback(
    (sample: { bpm: number; cadenceRpm?: number; powerWatts?: number; reps?: number }) => {
      const sessionId = sessionIdRef.current;
      if (!sessionId) return;
      void sendClientMessage({
        type: "metric:sample",
        sessionId,
        bpm: sample.bpm,
        cadenceRpm: sample.cadenceRpm,
        powerWatts: sample.powerWatts,
        reps: sample.reps,
        timestampMs: Date.now(),
      });
    },
    [sendClientMessage],
  );

  const setTargetZone = useCallback(
    (targetZone: HeartRateZoneNumber) => {
      const sessionId = sessionIdRef.current;
      if (!sessionId) return;
      void sendClientMessage({ type: "command:set-target-zone", sessionId, targetZone });
    },
    [sendClientMessage],
  );

  const togglePause = useCallback(() => {
    const sessionId = sessionIdRef.current;
    if (!sessionId || !summary) return;
    void sendClientMessage({
      type: summary.status === "paused" ? "session:resume" : "session:pause",
      sessionId,
    });
  }, [sendClientMessage, summary]);

  const endSession = useCallback(() => {
    const sessionId = sessionIdRef.current;
    if (sessionId) {
      void sendClientMessage({ type: "session:end", sessionId });
    }
    disconnect();
  }, [disconnect, sendClientMessage]);

  return {
    transport,
    connected: transport === "websocket" || transport === "sse-duplex" || transport === "local",
    summary,
    zones,
    activeZone,
    guidance,
    latencyMs,
    errorMessage,
    startSession,
    sendSample,
    setTargetZone,
    togglePause,
    endSession,
  };
}
