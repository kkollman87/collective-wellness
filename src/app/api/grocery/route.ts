import { cookies } from "next/headers";
import {
  createSchemaHealer,
  handleApiError,
  NO_STORE_HEADERS,
  parseJsonObject,
} from "../../../lib/api-error";
import { sql } from "../../../lib/db";
import { SESSION_COOKIE, verifySessionToken } from "../../../lib/session";

type GroceryStateRow = {
  checked_ids: string[] | null;
  extra_items: string[] | null;
  days_count: number | null;
  updated_at: string | null;
};

const VALID_DAY_COUNTS = new Set([1, 3, 5, 7]);

const withGrocerySchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS user_grocery_state (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    checked_ids TEXT[] NOT NULL DEFAULT '{}',
    extra_items TEXT[] NOT NULL DEFAULT '{}',
    days_count INTEGER NOT NULL DEFAULT 3,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
});

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

function cleanStringArray(value: unknown, maxLen: number, deduplicate = true): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim().slice(0, 120);
    if (!trimmed) continue;
    if (deduplicate && seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= maxLen) break;
  }
  return out;
}

export async function GET() {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json({ error: "Sign in to load grocery state." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const rows = await withGrocerySchemaHeal(
      () => sql`SELECT checked_ids, extra_items, days_count, updated_at::text AS updated_at
        FROM user_grocery_state
        WHERE user_id = ${userId}
        LIMIT 1`,
    ) as GroceryStateRow[];

    const row = rows[0];
    return Response.json(
      {
        checkedIds: row?.checked_ids ?? [],
        extraItems: row?.extra_items ?? [],
        daysCount: row?.days_count && VALID_DAY_COUNTS.has(row.days_count) ? row.days_count : 3,
        updatedAt: row?.updated_at ?? null,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "grocery/GET", "Unable to load grocery list state right now.");
  }
}

async function saveGroceryState(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json({ error: "Sign in to save grocery state." }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;

    const checkedIds = cleanStringArray(body.checkedIds, 200, true);
    const extraItems = cleanStringArray(body.extraItems, 80, false);
    const rawDays = Number(body.daysCount);
    const daysCount = VALID_DAY_COUNTS.has(rawDays) ? rawDays : 3;

    const rows = await withGrocerySchemaHeal(
      () => sql`INSERT INTO user_grocery_state (user_id, checked_ids, extra_items, days_count, updated_at)
        VALUES (${userId}, ${checkedIds}::text[], ${extraItems}::text[], ${daysCount}, NOW())
        ON CONFLICT (user_id) DO UPDATE SET
          checked_ids = EXCLUDED.checked_ids,
          extra_items = EXCLUDED.extra_items,
          days_count = EXCLUDED.days_count,
          updated_at = NOW()
        RETURNING checked_ids, extra_items, days_count, updated_at::text AS updated_at`,
    ) as GroceryStateRow[];

    const persisted = rows[0];
    return Response.json(
      {
        checkedIds: persisted?.checked_ids ?? checkedIds,
        extraItems: persisted?.extra_items ?? extraItems,
        daysCount: persisted?.days_count ?? daysCount,
        updatedAt: persisted?.updated_at ?? null,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return handleApiError(error, "grocery/save", "Unable to save grocery list state right now.");
  }
}

export async function POST(request: Request) {
  return saveGroceryState(request);
}

export async function PATCH(request: Request) {
  return saveGroceryState(request);
}
