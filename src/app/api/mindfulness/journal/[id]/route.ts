import { cookies } from "next/headers";
import { handleApiError, NO_STORE_HEADERS, parseJsonObject } from "../../../../../lib/api-error";
import {
  deleteJournalEntry,
  getJournalEntryById,
  updateJournalEntry,
} from "../../../../../lib/journal-db";
import { validateJournalEntryInput } from "../../../../../lib/mindfulness-journal";
import { SESSION_COOKIE, verifySessionToken } from "../../../../../lib/session";

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to read your journal entry." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }
    const { id } = await context.params;
    const entry = await getJournalEntryById(userId, id);
    if (!entry) {
      return Response.json({ error: "Journal entry not found." }, { status: 404, headers: NO_STORE_HEADERS });
    }
    return Response.json({ ok: true, entry }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleApiError(error, "mindfulness/journal/id/GET", "Unable to load journal entry right now.");
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to update your journal entry." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }
    const { id } = await context.params;
    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;

    const validated = validateJournalEntryInput(parsed.body);
    if (!validated.ok) {
      return Response.json({ error: validated.error }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const updated = await updateJournalEntry(userId, id, validated.data);
    if (!updated) {
      return Response.json({ error: "Journal entry not found." }, { status: 404, headers: NO_STORE_HEADERS });
    }
    return Response.json({ ok: true, entry: updated }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleApiError(error, "mindfulness/journal/id/PATCH", "Unable to update journal entry right now.");
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to delete your journal entry." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }
    const { id } = await context.params;
    const deleted = await deleteJournalEntry(userId, id);
    if (!deleted) {
      return Response.json({ error: "Journal entry not found." }, { status: 404, headers: NO_STORE_HEADERS });
    }
    return Response.json({ ok: true, deletedId: id }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleApiError(error, "mindfulness/journal/id/DELETE", "Unable to delete journal entry right now.");
  }
}
