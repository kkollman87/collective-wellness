import { cookies } from "next/headers";
import {
  handleApiError,
  isSchemaDriftError,
  NO_STORE_HEADERS,
  parseJsonObject,
} from "../../../../lib/api-error";
import { sql } from "../../../../lib/db";
import { normalizeOnboardingProfile } from "../../../../lib/onboarding-profile";
import { SESSION_COOKIE, verifySessionToken } from "../../../../lib/session";
import { mergeWearablesWithConnections } from "../../../../lib/wearable-partners";
import {
  DEFAULT_WEARABLE_REMINDER_STATE,
  evaluateWearableReminderOnAppOpen,
  filterUnconnectedWearables,
} from "../../../../lib/wearable-reminders";
import {
  loadUserWearableConnections,
  loadUserWearableReminderState,
  saveUserWearableReminderState,
} from "../../../../lib/wearables-db";

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

async function loadProfileForUser(userId: string) {
  try {
    const rows = await sql`SELECT onboarding_profile FROM user_settings WHERE user_id = ${userId} LIMIT 1`;
    const raw = (rows[0] as { onboarding_profile?: Record<string, unknown> | null } | undefined)?.onboarding_profile;
    return normalizeOnboardingProfile(raw);
  } catch (error) {
    if (isSchemaDriftError(error)) return normalizeOnboardingProfile(undefined);
    throw error;
  }
}

export async function GET() {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        {
          authenticated: false,
          state: { ...DEFAULT_WEARABLE_REMINDER_STATE },
          unconnectedWearables: [],
          connections: [],
          shouldPrompt: false,
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    const [state, storedConnections, profile] = await Promise.all([
      loadUserWearableReminderState(userId),
      loadUserWearableConnections(userId),
      loadProfileForUser(userId),
    ]);
    const connections = mergeWearablesWithConnections({
      presetHardware: profile.hardware,
      customWearables: profile.customWearables,
      storedConnections,
    });
    const unconnectedWearables = filterUnconnectedWearables(connections);

    return Response.json(
      {
        authenticated: true,
        state,
        connections,
        unconnectedWearables,
        shouldPrompt: false,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "wearables/reminders/GET", "Unable to load wearable reminder settings right now.");
  }
}

async function handleReminderMutation(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to update wearable connection reminders." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;

    const action = typeof parsed.body.action === "string" ? parsed.body.action.trim().toLowerCase() : "";
    const hasDisabledFlag = typeof parsed.body.wearableRemindersDisabled === "boolean";

    const [currentState, storedConnections, profile] = await Promise.all([
      loadUserWearableReminderState(userId),
      loadUserWearableConnections(userId),
      loadProfileForUser(userId),
    ]);
    const connections = mergeWearablesWithConnections({
      presetHardware: profile.hardware,
      customWearables: profile.customWearables,
      storedConnections,
    });

    if (action === "app_open") {
      const evaluated = evaluateWearableReminderOnAppOpen(currentState, connections);
      const saved = await saveUserWearableReminderState(userId, evaluated.nextState);
      return Response.json(
        {
          ok: true,
          state: saved,
          shouldPrompt: evaluated.shouldPrompt,
          connections,
          unconnectedWearables: evaluated.unconnectedWearables,
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    if (action === "disable" || action === "enable" || hasDisabledFlag) {
      const nextDisabled = hasDisabledFlag
        ? Boolean(parsed.body.wearableRemindersDisabled)
        : action === "disable";

      const saved = await saveUserWearableReminderState(userId, {
        ...currentState,
        wearableRemindersDisabled: nextDisabled,
        updatedAt: new Date().toISOString(),
      });
      const unconnectedWearables = filterUnconnectedWearables(connections);
      return Response.json(
        {
          ok: true,
          state: saved,
          shouldPrompt: false,
          connections,
          unconnectedWearables,
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    return Response.json(
      { error: "action ('app_open', 'disable', 'enable') or boolean wearableRemindersDisabled is required." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "wearables/reminders/POST", "Unable to update wearable reminders right now.");
  }
}

export async function POST(request: Request) {
  return handleReminderMutation(request);
}

export async function PATCH(request: Request) {
  return handleReminderMutation(request);
}
