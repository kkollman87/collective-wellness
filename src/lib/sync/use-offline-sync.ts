"use client";

import { useCallback, useEffect, useState } from "react";
import { getOfflineSyncEngine } from "./offline-sync-engine";
import type { OfflineSyncStats, SyncFlushResult } from "./schema";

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

export function useOfflineSync() {
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [stats, setStats] = useState<OfflineSyncStats>(INITIAL_STATS);

  useEffect(() => {
    const engine = getOfflineSyncEngine();
    const stopAuto = engine.startAutoSync();
    const unsubscribe = engine.subscribe((snapshot) => {
      setOnline(snapshot.online);
      setSyncing(snapshot.syncing);
      setStats(snapshot.stats);
    });
    return () => {
      unsubscribe();
      stopAuto();
    };
  }, []);

  const flushNow = useCallback(async (): Promise<SyncFlushResult> => {
    const engine = getOfflineSyncEngine();
    return engine.flush();
  }, []);

  const retryFailed = useCallback(async (): Promise<SyncFlushResult> => {
    const engine = getOfflineSyncEngine();
    return engine.retryFailed();
  }, []);

  return {
    online,
    syncing,
    stats,
    flushNow,
    retryFailed,
  };
}
