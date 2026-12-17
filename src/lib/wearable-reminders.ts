import type { WearableConnectionRecord } from "./wearable-partners";

export const WEARABLE_REMINDER_CADENCE = 5;
export const WEARABLE_REMINDER_STORAGE_KEY = "collective-wellness:wearable-reminder-state:v1";
export const WEARABLE_REMINDER_UPDATED_EVENT = "collective-wellness:wearable-reminder-updated";

export type WearableReminderState = {
  appOpenCount: number;
  wearablePromptShownFirst: boolean;
  wearableRemindersDisabled: boolean;
  lastPromptOpenCount: number;
  updatedAt: string | null;
};

export const DEFAULT_WEARABLE_REMINDER_STATE: WearableReminderState = {
  appOpenCount: 0,
  wearablePromptShownFirst: false,
  wearableRemindersDisabled: false,
  lastPromptOpenCount: 0,
  updatedAt: null,
};

export function normalizeWearableReminderState(
  input?: Partial<WearableReminderState> | null,
): WearableReminderState {
  const openCount = Number(input?.appOpenCount);
  const lastPrompt = Number(input?.lastPromptOpenCount);
  return {
    appOpenCount: Number.isFinite(openCount) && openCount >= 0 ? Math.floor(openCount) : 0,
    wearablePromptShownFirst: Boolean(input?.wearablePromptShownFirst),
    wearableRemindersDisabled: Boolean(input?.wearableRemindersDisabled),
    lastPromptOpenCount: Number.isFinite(lastPrompt) && lastPrompt >= 0 ? Math.floor(lastPrompt) : 0,
    updatedAt: typeof input?.updatedAt === "string" ? input.updatedAt : null,
  };
}

export function filterUnconnectedWearables(
  connections: readonly WearableConnectionRecord[],
): WearableConnectionRecord[] {
  return connections.filter((item) => item.status !== "connected");
}

/**
 * Evaluates whether to show the wearable connection prompt on a new dashboard opening.
 * Rules:
 *  - Stop immediately when all chosen wearables are Connected (or none are chosen).
 *  - Never prompt when wearableRemindersDisabled === true.
 *  - Prompt on first dashboard entry with any Not Connected wearable (wearablePromptShownFirst === false).
 *  - Re-prompt every 5 app openings after the previous prompt (nextOpenCount - lastPromptOpenCount >= 5).
 */
export function evaluateWearableReminderOnAppOpen(
  currentState: WearableReminderState,
  connections: readonly WearableConnectionRecord[],
  nowIso = new Date().toISOString(),
): {
  shouldPrompt: boolean;
  nextState: WearableReminderState;
  unconnectedWearables: WearableConnectionRecord[];
} {
  const unconnectedWearables = filterUnconnectedWearables(connections);
  const nextOpenCount = currentState.appOpenCount + 1;

  if (unconnectedWearables.length === 0 || currentState.wearableRemindersDisabled) {
    return {
      shouldPrompt: false,
      unconnectedWearables,
      nextState: {
        ...currentState,
        appOpenCount: nextOpenCount,
        updatedAt: nowIso,
      },
    };
  }

  const isFirstPrompt = !currentState.wearablePromptShownFirst;
  const isCadenceDue =
    currentState.wearablePromptShownFirst &&
    nextOpenCount - currentState.lastPromptOpenCount >= WEARABLE_REMINDER_CADENCE;

  const shouldPrompt = isFirstPrompt || isCadenceDue;

  return {
    shouldPrompt,
    unconnectedWearables,
    nextState: {
      appOpenCount: nextOpenCount,
      wearablePromptShownFirst: currentState.wearablePromptShownFirst || shouldPrompt,
      wearableRemindersDisabled: currentState.wearableRemindersDisabled,
      lastPromptOpenCount: shouldPrompt ? nextOpenCount : currentState.lastPromptOpenCount,
      updatedAt: nowIso,
    },
  };
}

export function wearableReminderStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${WEARABLE_REMINDER_STORAGE_KEY}:${trimmed}` : WEARABLE_REMINDER_STORAGE_KEY;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export function loadLocalWearableReminderState(
  storage: StorageLike,
  scope?: string | null,
): WearableReminderState {
  try {
    const raw = storage.getItem(wearableReminderStorageKey(scope));
    if (!raw) return { ...DEFAULT_WEARABLE_REMINDER_STATE };
    return normalizeWearableReminderState(JSON.parse(raw) as Partial<WearableReminderState>);
  } catch {
    return { ...DEFAULT_WEARABLE_REMINDER_STATE };
  }
}

export function saveLocalWearableReminderState(
  state: WearableReminderState,
  storage: StorageLike,
  scope?: string | null,
): WearableReminderState {
  const normalized = normalizeWearableReminderState(state);
  try {
    storage.setItem(wearableReminderStorageKey(scope), JSON.stringify(normalized));
  } catch {
    /* ignore storage quota failures */
  }
  return normalized;
}

export function dispatchWearableReminderUpdated(state: WearableReminderState): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<WearableReminderState>(WEARABLE_REMINDER_UPDATED_EVENT, { detail: state }),
  );
}
