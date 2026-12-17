"use client";

import { useCallback, useEffect, useState } from "react";
import { getBackgroundSyncWorker, type BackgroundSyncFlushReport } from "./background-sync-worker";
import { getOfflineSyncEngine } from "./offline-sync-engine";
import type { OfflineSyncStats, SyncFlushResult } from "./schema";
import type { BackgroundSyncSnapshot } from "./worker-protocol";

const INITIAL_STATS: OfflineSyncStats = {
  driverKind: "browser-sqlite-idb",
  pending: 0,
  syncing: 0,
  failed: 0,
  synced: 0,
  deadLetter: 0,
  totalQueued: 0,
  lastFlushAtMs: null,
};

const INITIAL_WORKER: BackgroundSyncSnapshot = {
  state: "idle",
  mode: "background-loop",
  online: true,
  running: false,
  lastRecoveryAtMs: null,
  lastSyncedAtMs: null,
  totalBatchesFlushed: 0,
  totalMutationsSynced: 0,
  lastError: null,
};

export function useOfflineSync() {
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [stats, setStats] = useState<OfflineSyncStats>(INITIAL_STATS);
  const [workerSnapshot, setWorkerSnapshot] = useState<BackgroundSyncSnapshot>(INITIAL_WORKER);

  useEffect(() => {
    const engine = getOfflineSyncEngine();
    const worker = getBackgroundSyncWorker();
    worker.start();

    const unsubEngine = engine.subscribe((snapshot) => {
      setOnline(snapshot.online);
      setSyncing(snapshot.syncing || worker.getSnapshot().running);
      setStats(snapshot.stats);
    });

    const unsubWorker = worker.subscribe((snap) => {
      setWorkerSnapshot(snap);
      setOnline(snap.online);
      setSyncing(snap.running || engine.isSyncing());
    });

    return () => {
      unsubWorker();
      unsubEngine();
    };
  }, []);

  const flushNow = useCallback(async (): Promise<BackgroundSyncFlushReport> => {
    const worker = getBackgroundSyncWorker();
    return worker.triggerSync({ reason: "manual-flush" });
  }, []);

  const retryFailed = useCallback(async (): Promise<SyncFlushResult> => {
    const engine = getOfflineSyncEngine();
    const driver = await engine.ready();
    await driver.resetFailedToPending(Date.now());
    const report = await getBackgroundSyncWorker().triggerSync({ reason: "manual-retry" });
    return {
      skippedOffline: report.skippedOffline,
      attempted: report.synced + report.duplicates + report.failed + report.deadLettered,
      synced: report.synced + report.duplicates,
      failed: report.failed,
      deadLettered: report.deadLettered,
      remaining: report.remaining,
    };
  }, []);

  return {
    online,
    syncing,
    stats,
    worker: workerSnapshot,
    flushNow,
    retryFailed,
  };
}
