"use client";

import { useEffect, useMemo, useState } from "react";
import { getLocalCalendarDate } from "../../lib-date";
import { useAuth } from "../../lib/auth-provider";
import {
  CURATED_GGIA_MINDFULNESS_PROMPTS,
  GGIA_BASE_URL,
  loadLocalJournalEntries,
  saveLocalJournalEntries,
  selectDailyGgiaPrompts,
  type GgiaPrompt,
  type JournalEntry,
} from "../../lib/mindfulness-journal";

type PromptsApiResponse = {
  dateKey?: string;
  source?: "ggia-live" | "ggia-curated";
  prompts?: GgiaPrompt[];
};

type JournalListApiResponse = {
  entries?: JournalEntry[];
};

type JournalItemApiResponse = {
  ok?: boolean;
  entry?: JournalEntry;
  error?: string;
};

export default function MindfulnessJournal() {
  const { user, ready } = useAuth();
  const userScope = user?.id ?? user?.email ?? null;

  const [todayKey, setTodayKey] = useState<string>("");
  const [prompts, setPrompts] = useState<GgiaPrompt[]>([]);
  const [promptSource, setPromptSource] = useState<"ggia-live" | "ggia-curated">("ggia-curated");
  const [shuffleNonce, setShuffleNonce] = useState<number>(0);
  const [loadingPrompts, setLoadingPrompts] = useState<boolean>(false);

  const [title, setTitle] = useState<string>("");
  const [body, setBody] = useState<string>("");
  const [entryDate, setEntryDate] = useState<string>("");
  const [activePrompt, setActivePrompt] = useState<{ title: string; url: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [selectedEntry, setSelectedEntry] = useState<JournalEntry | null>(null);
  const [searchTitle, setSearchTitle] = useState<string>("");
  const [filterDate, setFilterDate] = useState<string>("");

  const [busy, setBusy] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [statusWarning, setStatusWarning] = useState<boolean>(false);

  // Initialize local date key once mounted.
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const localDate = getLocalCalendarDate().dateKey;
      setTodayKey(localDate);
      setEntryDate(localDate);
    });
    return () => {
      active = false;
    };
  }, []);

  // Load 3 daily UC Berkeley GGIA mindfulness journaling prompts.
  useEffect(() => {
    if (!todayKey) return;
    let active = true;
    const controller = new AbortController();

    async function loadPrompts() {
      setLoadingPrompts(true);
      const fallback = selectDailyGgiaPrompts(
        CURATED_GGIA_MINDFULNESS_PROMPTS,
        todayKey,
        shuffleNonce > 0 ? String(shuffleNonce) : "",
        3,
      );
      try {
        const params = new URLSearchParams({ date: todayKey });
        if (shuffleNonce > 0) params.set("shuffle", String(shuffleNonce));
        const res = await fetch(`/api/mindfulness/prompts?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as PromptsApiResponse;
          if (active && Array.isArray(data.prompts) && data.prompts.length > 0) {
            setPrompts(data.prompts.slice(0, 3));
            setPromptSource(data.source === "ggia-live" ? "ggia-live" : "ggia-curated");
            setLoadingPrompts(false);
            return;
          }
        }
      } catch {
        /* use deterministic curated GGIA fallback */
      }
      if (active && !controller.signal.aborted) {
        setPrompts(fallback);
        setPromptSource("ggia-curated");
        setLoadingPrompts(false);
      }
    }

    void loadPrompts();
    return () => {
      active = false;
      controller.abort();
    };
  }, [shuffleNonce, todayKey]);

  // Hydrate saved encrypted journal entries from Neon Postgres (and local fallback).
  useEffect(() => {
    if (!ready) return;
    let active = true;
    const controller = new AbortController();

    async function hydrateEntries() {
      const localEntries = loadLocalJournalEntries(window.localStorage, userScope);
      let resolved = localEntries;

      if (userScope) {
        try {
          const res = await fetch("/api/mindfulness/journal", {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (res.ok) {
            const data = (await res.json()) as JournalListApiResponse;
            if (Array.isArray(data.entries)) {
              resolved = saveLocalJournalEntries(data.entries, window.localStorage, userScope);
            }
          }
        } catch {
          /* fall back to local entries */
        }
      }

      if (!active || controller.signal.aborted) return;
      setEntries(resolved);
    }

    void hydrateEntries();
    return () => {
      active = false;
      controller.abort();
    };
  }, [ready, userScope]);

  const filteredEntries = useMemo(() => {
    const q = searchTitle.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filterDate && entry.entryDate !== filterDate) return false;
      if (q && !entry.title.toLowerCase().includes(q) && !entry.body.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [entries, filterDate, searchTitle]);

  function handleSelectPrompt(prompt: GgiaPrompt) {
    setActivePrompt({ title: prompt.title, url: prompt.sourceUrl });
    setTitle((current) => (current.trim() ? current : prompt.title));
    setStatusWarning(false);
    setStatusMessage(`Loaded GGIA prompt "${prompt.title}".`);
  }

  async function handleSaveEntry(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    const cleanDate = entryDate || todayKey || getLocalCalendarDate().dateKey;

    if (!cleanTitle || !cleanBody) {
      setStatusWarning(true);
      setStatusMessage("Please enter both a Title and Body for your journal entry.");
      return;
    }

    setBusy(true);
    setStatusWarning(false);

    if (!userScope) {
      const nowIso = new Date().toISOString();
      const localEntry: JournalEntry = {
        id: editingId ?? `local-${Date.now()}`,
        title: cleanTitle,
        body: cleanBody,
        entryDate: cleanDate,
        promptTitle: activePrompt?.title ?? null,
        promptUrl: activePrompt?.url ?? null,
        encrypted: false,
        createdAt: editingId
          ? (entries.find((e) => e.id === editingId)?.createdAt ?? nowIso)
          : nowIso,
        updatedAt: nowIso,
      };
      const next = saveLocalJournalEntries(
        [localEntry, ...entries.filter((item) => item.id !== localEntry.id)],
        window.localStorage,
        null,
      );
      setEntries(next);
      setSelectedEntry(localEntry);
      setTitle("");
      setBody("");
      setEditingId(null);
      setActivePrompt(null);
      setStatusMessage("Saved on this device. Sign in to encrypt and sync in Neon PostgreSQL.");
      setBusy(false);
      return;
    }

    try {
      const isEdit = Boolean(editingId);
      const endpoint = isEdit
        ? `/api/mindfulness/journal/${encodeURIComponent(editingId!)}`
        : "/api/mindfulness/journal";
      const response = await fetch(endpoint, {
        method: isEdit ? "PATCH" : "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: cleanTitle,
          body: cleanBody,
          entryDate: cleanDate,
          promptTitle: activePrompt?.title ?? null,
          promptUrl: activePrompt?.url ?? null,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as JournalItemApiResponse;
      if (!response.ok || !data.entry) {
        setStatusWarning(true);
        setStatusMessage(data.error ?? "Unable to save encrypted journal entry. Please try again.");
        setBusy(false);
        return;
      }

      const savedEntry = data.entry;
      const next = saveLocalJournalEntries(
        [savedEntry, ...entries.filter((item) => item.id !== savedEntry.id)],
        window.localStorage,
        userScope,
      );
      setEntries(next);
      setSelectedEntry(savedEntry);
      setTitle("");
      setBody("");
      setEditingId(null);
      setActivePrompt(null);
      setStatusMessage(
        isEdit
          ? `Updated & re-encrypted "${savedEntry.title}" in Neon PostgreSQL ✓`
          : `Saved & encrypted "${savedEntry.title}" in Neon PostgreSQL ✓`,
      );
    } catch {
      setStatusWarning(true);
      setStatusMessage("Network error while saving journal entry. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenEntry(entry: JournalEntry) {
    setSelectedEntry(entry);
    if (!userScope) return;
    try {
      const res = await fetch(`/api/mindfulness/journal/${encodeURIComponent(entry.id)}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as JournalItemApiResponse;
        if (data.entry) {
          setSelectedEntry(data.entry);
        }
      }
    } catch {
      /* display cached decrypted entry */
    }
  }

  function handleStartEdit(entry: JournalEntry) {
    setEditingId(entry.id);
    setTitle(entry.title);
    setBody(entry.body);
    setEntryDate(entry.entryDate);
    setActivePrompt(
      entry.promptTitle && entry.promptUrl ? { title: entry.promptTitle, url: entry.promptUrl } : null,
    );
    setStatusWarning(false);
    setStatusMessage(`Editing "${entry.title}".`);
  }

  async function handleDeleteEntry(entry: JournalEntry) {
    setBusy(true);
    setStatusWarning(false);
    if (userScope) {
      try {
        await fetch(`/api/mindfulness/journal/${encodeURIComponent(entry.id)}`, {
          method: "DELETE",
          credentials: "same-origin",
        });
      } catch {
        /* still remove locally */
      }
    }
    const next = saveLocalJournalEntries(
      entries.filter((item) => item.id !== entry.id),
      window.localStorage,
      userScope,
    );
    setEntries(next);
    if (selectedEntry?.id === entry.id) {
      setSelectedEntry(null);
    }
    if (editingId === entry.id) {
      setEditingId(null);
      setTitle("");
      setBody("");
    }
    setStatusMessage(`Deleted "${entry.title}".`);
    setBusy(false);
  }

  return (
    <section
      className="onboarding-group mindfulness-journal-section"
      aria-label="Mindfulness Journal and UC Berkeley GGIA daily prompts"
      data-testid="mindfulness-journal-section"
    >
      <div className="journal-section-head">
        <div>
          <p className="eyebrow">MINDFULNESS JOURNAL · AES-256-GCM ENCRYPTED</p>
          <h2>Reflect with 3 daily UC Berkeley Greater Good prompts</h2>
          <p className="group-hint">
            Fresh daily mindfulness prompts sourced from{" "}
            <a
              href={`${GGIA_BASE_URL}/`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-link journal-inline-link"
            >
              UC Berkeley Greater Good in Action ↗
            </a>
            . Entries are encrypted before saving to Neon PostgreSQL.
          </p>
        </div>
        <button
          type="button"
          className="secondary-button"
          data-testid="ggia-shuffle-prompts"
          disabled={loadingPrompts}
          onClick={() => setShuffleNonce((n) => n + 1)}
        >
          {loadingPrompts ? "Refreshing..." : "Shuffle 3 prompts ↻"}
        </button>
      </div>

      {/* 3 Daily GGIA Prompts */}
      <div className="ggia-prompts-grid" data-testid="ggia-prompts-section" data-source={promptSource}>
        {prompts.map((item, idx) => (
          <article
            key={item.id}
            className="ggia-prompt-card"
            data-testid={`ggia-prompt-card-${idx}`}
          >
            <div className="ggia-prompt-card-top">
              <span className="module-tag">{item.category.toUpperCase()}</span>
              <h3>{item.title}</h3>
              <p>{item.prompt}</p>
            </div>
            <div className="ggia-prompt-card-actions">
              <button
                type="button"
                className="secondary-button compact-log-btn"
                data-testid={`ggia-use-prompt-${idx}`}
                onClick={() => handleSelectPrompt(item)}
              >
                Use this prompt
              </button>
              <a
                href={item.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-link profile-partner-portal-link"
                data-testid={`ggia-prompt-link-${idx}`}
              >
                GGIA guide ↗
              </a>
            </div>
          </article>
        ))}
      </div>

      {/* Entry Form + Saved Entries Browser */}
      <div className="journal-workspace-grid">
        <form
          className="journal-entry-form"
          data-testid="journal-entry-form"
          onSubmit={(e) => void handleSaveEntry(e)}
        >
          <div className="journal-form-head">
            <h3>{editingId ? "Edit journal entry" : "New encrypted entry"}</h3>
            <span className="sh-status-badge tone-green" data-testid="journal-encryption-badge">
              Encrypted at rest
            </span>
          </div>

          {activePrompt && (
            <div className="journal-active-prompt-pill" data-testid="journal-active-prompt">
              <span>Prompt: {activePrompt.title}</span>
              <button
                type="button"
                className="chip-remove-btn"
                aria-label="Clear selected GGIA prompt"
                onClick={() => setActivePrompt(null)}
              >
                ×
              </button>
            </div>
          )}

          <div className="journal-form-meta-row">
            <label className="fasting-picker journal-title-field">
              Title
              <input
                type="text"
                required
                maxLength={160}
                placeholder="e.g. Morning breathwork & three good things"
                aria-label="Journal entry title"
                data-testid="journal-title-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className="fasting-picker journal-date-field">
              Date
              <input
                type="date"
                aria-label="Journal entry date"
                data-testid="journal-date-input"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
              />
            </label>
          </div>

          <label className="fasting-picker">
            Journal Body
            <textarea
              required
              rows={6}
              maxLength={10000}
              placeholder="Write freely about what you noticed today..."
              aria-label="Journal entry body"
              data-testid="journal-body-input"
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>

          <div className="journal-form-actions">
            <button
              type="submit"
              className="primary-link"
              disabled={busy}
              data-testid="journal-save-button"
            >
              {busy ? "Encrypting & saving..." : editingId ? "Update entry ✓" : "Save encrypted entry ✓"}
            </button>
            {editingId && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setEditingId(null);
                  setTitle("");
                  setBody("");
                  setActivePrompt(null);
                }}
              >
                Cancel edit
              </button>
            )}
          </div>

          {statusMessage && (
            <p
              className={statusWarning ? "save-warning" : "save-confirmation"}
              aria-live="polite"
              data-testid="journal-status-message"
            >
              {statusMessage}
            </p>
          )}
        </form>

        {/* Browse & Retrieve Saved Entries by Title & Date */}
        <div className="journal-browser-panel" data-testid="journal-entries-browser">
          <div className="journal-browser-head">
            <h3>Saved entries ({filteredEntries.length})</h3>
            <div className="journal-filter-row">
              <input
                type="search"
                placeholder="Search by title..."
                aria-label="Search journal entries by title"
                data-testid="journal-search-input"
                value={searchTitle}
                onChange={(e) => setSearchTitle(e.target.value)}
              />
              <input
                type="date"
                aria-label="Filter journal entries by date"
                data-testid="journal-filter-date"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
              />
              {(searchTitle || filterDate) && (
                <button
                  type="button"
                  className="secondary-button compact-log-btn"
                  data-testid="journal-clear-filters"
                  onClick={() => {
                    setSearchTitle("");
                    setFilterDate("");
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {filteredEntries.length === 0 ? (
            <p className="group-hint" data-testid="journal-empty-state">
              {entries.length === 0
                ? "No journal entries saved yet. Pick a GGIA prompt above or write your first reflection."
                : "No entries match your title or date filter."}
            </p>
          ) : (
            <ul className="journal-entry-list" data-testid="journal-entries-list">
              {filteredEntries.map((entry) => {
                const isSelected = selectedEntry?.id === entry.id;
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      className={isSelected ? "journal-entry-row selected" : "journal-entry-row"}
                      data-testid={`journal-entry-item-${entry.id}`}
                      onClick={() => void handleOpenEntry(entry)}
                    >
                      <strong>{entry.title}</strong>
                      <small>{entry.entryDate}</small>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {selectedEntry && (
            <article className="journal-entry-reader" data-testid="journal-entry-reader">
              <div className="journal-reader-head">
                <div>
                  <span className="eyebrow">
                    {selectedEntry.entryDate} · {selectedEntry.encrypted ? "ENCRYPTED" : "LOCAL"}
                  </span>
                  <h4 data-testid="journal-reader-title">{selectedEntry.title}</h4>
                </div>
                <div className="journal-reader-actions">
                  <button
                    type="button"
                    className="secondary-button compact-log-btn"
                    data-testid="journal-reader-edit"
                    onClick={() => handleStartEdit(selectedEntry)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="secondary-button compact-log-btn"
                    data-testid="journal-reader-delete"
                    disabled={busy}
                    onClick={() => void handleDeleteEntry(selectedEntry)}
                  >
                    Delete
                  </button>
                </div>
              </div>
              {selectedEntry.promptTitle && (
                <small className="journal-reader-prompt">
                  Prompt:{" "}
                  {selectedEntry.promptUrl ? (
                    <a href={selectedEntry.promptUrl} target="_blank" rel="noopener noreferrer">
                      {selectedEntry.promptTitle} ↗
                    </a>
                  ) : (
                    selectedEntry.promptTitle
                  )}
                </small>
              )}
              <p className="journal-reader-body" data-testid="journal-reader-body">
                {selectedEntry.body}
              </p>
            </article>
          )}
        </div>
      </div>
    </section>
  );
}
