import { randomUUID } from "node:crypto";
import { createSchemaHealer } from "./api-error";
import { sql } from "./db";
import { decryptJournalField, encryptJournalField } from "./journal-crypto";
import type { JournalEntry } from "./mindfulness-journal";

type JournalDbRow = {
  id: string;
  user_id: string;
  entry_date: string;
  title_ciphertext: string;
  body_ciphertext: string;
  prompt_title: string | null;
  prompt_url: string | null;
  created_at: string;
  updated_at: string;
};

export const withJournalSchemaHeal = createSchemaHealer(async () => {
  await sql`CREATE TABLE IF NOT EXISTS mindfulness_journal_entries (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    entry_date DATE NOT NULL,
    title_ciphertext TEXT NOT NULL,
    body_ciphertext TEXT NOT NULL,
    prompt_title TEXT,
    prompt_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`ALTER TABLE mindfulness_journal_entries ADD COLUMN IF NOT EXISTS prompt_title TEXT`;
  await sql`ALTER TABLE mindfulness_journal_entries ADD COLUMN IF NOT EXISTS prompt_url TEXT`;
  await sql`CREATE INDEX IF NOT EXISTS idx_mindfulness_journal_user_date
    ON mindfulness_journal_entries (user_id, entry_date DESC, created_at DESC)`;
});

function rowToJournalEntry(row: JournalDbRow): JournalEntry {
  return {
    id: row.id,
    title: decryptJournalField(row.title_ciphertext),
    body: decryptJournalField(row.body_ciphertext),
    entryDate: typeof row.entry_date === "string" ? row.entry_date.slice(0, 10) : "",
    promptTitle: row.prompt_title ?? null,
    promptUrl: row.prompt_url ?? null,
    encrypted: true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listJournalEntries(
  userId: string,
  filters?: { date?: string | null; query?: string | null },
): Promise<JournalEntry[]> {
  const rows = (await withJournalSchemaHeal(
    () => sql`SELECT
        id,
        user_id,
        entry_date::text AS entry_date,
        title_ciphertext,
        body_ciphertext,
        prompt_title,
        prompt_url,
        created_at::text AS created_at,
        updated_at::text AS updated_at
      FROM mindfulness_journal_entries
      WHERE user_id = ${userId}
      ORDER BY entry_date DESC, created_at DESC
      LIMIT 200`,
  )) as JournalDbRow[];

  let entries = rows.map(rowToJournalEntry);
  const dateFilter = filters?.date?.trim();
  if (dateFilter && /^\d{4}-\d{2}-\d{2}$/.test(dateFilter)) {
    entries = entries.filter((item) => item.entryDate === dateFilter);
  }
  const q = filters?.query?.trim().toLowerCase();
  if (q) {
    entries = entries.filter(
      (item) => item.title.toLowerCase().includes(q) || item.body.toLowerCase().includes(q),
    );
  }
  return entries;
}

export async function getJournalEntryById(userId: string, id: string): Promise<JournalEntry | null> {
  const rows = (await withJournalSchemaHeal(
    () => sql`SELECT
        id,
        user_id,
        entry_date::text AS entry_date,
        title_ciphertext,
        body_ciphertext,
        prompt_title,
        prompt_url,
        created_at::text AS created_at,
        updated_at::text AS updated_at
      FROM mindfulness_journal_entries
      WHERE user_id = ${userId} AND id = ${id}
      LIMIT 1`,
  )) as JournalDbRow[];
  return rows[0] ? rowToJournalEntry(rows[0]) : null;
}

export async function createJournalEntry(
  userId: string,
  input: {
    title: string;
    body: string;
    entryDate: string;
    promptTitle: string | null;
    promptUrl: string | null;
  },
): Promise<JournalEntry> {
  const id = randomUUID();
  const titleCipher = encryptJournalField(input.title);
  const bodyCipher = encryptJournalField(input.body);

  const rows = (await withJournalSchemaHeal(
    () => sql`INSERT INTO mindfulness_journal_entries (
        id,
        user_id,
        entry_date,
        title_ciphertext,
        body_ciphertext,
        prompt_title,
        prompt_url,
        created_at,
        updated_at
      )
      VALUES (
        ${id},
        ${userId},
        ${input.entryDate}::date,
        ${titleCipher},
        ${bodyCipher},
        ${input.promptTitle},
        ${input.promptUrl},
        NOW(),
        NOW()
      )
      RETURNING
        id,
        user_id,
        entry_date::text AS entry_date,
        title_ciphertext,
        body_ciphertext,
        prompt_title,
        prompt_url,
        created_at::text AS created_at,
        updated_at::text AS updated_at`,
  )) as JournalDbRow[];

  if (rows[0]) return rowToJournalEntry(rows[0]);
  const nowIso = new Date().toISOString();
  return {
    id,
    title: input.title,
    body: input.body,
    entryDate: input.entryDate,
    promptTitle: input.promptTitle,
    promptUrl: input.promptUrl,
    encrypted: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function updateJournalEntry(
  userId: string,
  id: string,
  input: {
    title: string;
    body: string;
    entryDate: string;
    promptTitle?: string | null;
    promptUrl?: string | null;
  },
): Promise<JournalEntry | null> {
  const titleCipher = encryptJournalField(input.title);
  const bodyCipher = encryptJournalField(input.body);

  const rows = (await withJournalSchemaHeal(
    () => sql`UPDATE mindfulness_journal_entries
      SET
        entry_date = ${input.entryDate}::date,
        title_ciphertext = ${titleCipher},
        body_ciphertext = ${bodyCipher},
        prompt_title = COALESCE(${input.promptTitle ?? null}, prompt_title),
        prompt_url = COALESCE(${input.promptUrl ?? null}, prompt_url),
        updated_at = NOW()
      WHERE user_id = ${userId} AND id = ${id}
      RETURNING
        id,
        user_id,
        entry_date::text AS entry_date,
        title_ciphertext,
        body_ciphertext,
        prompt_title,
        prompt_url,
        created_at::text AS created_at,
        updated_at::text AS updated_at`,
  )) as JournalDbRow[];

  return rows[0] ? rowToJournalEntry(rows[0]) : null;
}

export async function deleteJournalEntry(userId: string, id: string): Promise<boolean> {
  const rows = (await withJournalSchemaHeal(
    () => sql`DELETE FROM mindfulness_journal_entries
      WHERE user_id = ${userId} AND id = ${id}
      RETURNING id`,
  )) as Array<{ id: string }>;
  return rows.length > 0;
}
