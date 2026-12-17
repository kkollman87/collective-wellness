import { cookies } from "next/headers";
import { handleApiError, NO_STORE_HEADERS, parseJsonObject } from "../../../../lib/api-error";
import { createJournalEntry, listJournalEntries } from "../../../../lib/journal-db";
import { validateJournalEntryInput } from "../../../../lib/mindfulness-journal";
import { SESSION_COOKIE, verifySessionToken } from "../../../../lib/session";

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

export async function GET(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to access your encrypted mindfulness journal." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const url = new URL(request.url);
    const date = url.searchParams.get("date");
    const query = url.searchParams.get("q");
    const entries = await listJournalEntries(userId, { date, query });

    return Response.json(
      {
        encryptedAtRest: true,
        algorithm: "AES-256-GCM",
        entries,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "mindfulness/journal/GET", "Unable to load journal entries right now.");
  }
}

export async function POST(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to save encrypted mindfulness journal entries." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;

    const validated = validateJournalEntryInput(parsed.body);
    if (!validated.ok) {
      return Response.json({ error: validated.error }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const entry = await createJournalEntry(userId, validated.data);
    return Response.json(
      {
        ok: true,
        encryptedAtRest: true,
        entry,
      },
      { status: 201, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "mindfulness/journal/POST", "Unable to save journal entry right now.");
  }
}
