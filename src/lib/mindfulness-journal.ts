export type GgiaPrompt = {
  id: string;
  title: string;
  prompt: string;
  sourceUrl: string;
  category: string;
  source: "ggia-live" | "ggia-curated";
};

export type JournalEntry = {
  id: string;
  title: string;
  body: string;
  entryDate: string; // YYYY-MM-DD
  promptTitle: string | null;
  promptUrl: string | null;
  encrypted: boolean;
  createdAt: string;
  updatedAt: string;
};

export const GGIA_BASE_URL = "https://ggia.berkeley.edu";
export const JOURNAL_STORAGE_KEY = "collective-wellness:mindfulness-journal:v1";

/**
 * Curated fallback catalog of real UC Berkeley Greater Good in Action (ggia.berkeley.edu)
 * mindfulness & reflective journaling practices used when live scraping is unavailable.
 */
export const CURATED_GGIA_MINDFULNESS_PROMPTS: readonly GgiaPrompt[] = [
  {
    id: "ggia-three-good-things",
    title: "Three Good Things",
    prompt: "Write down three good things that happened today—big or small—and reflect on why each one went well and what role you or others played.",
    sourceUrl: "https://ggia.berkeley.edu/practice/three-good-things",
    category: "Gratitude & Reflection",
    source: "ggia-curated",
  },
  {
    id: "ggia-self-compassionate-letter",
    title: "Self-Compassionate Letter",
    prompt: "Think of something you are struggling with or feeling critical about. Write yourself a supportive letter from the perspective of a deeply caring, wise friend.",
    sourceUrl: "https://ggia.berkeley.edu/practice/self_compassionate_letter",
    category: "Self-Compassion",
    source: "ggia-curated",
  },
  {
    id: "ggia-mindful-breathing",
    title: "Mindful Breathing Reflection",
    prompt: "After 3–5 minutes of observing your breath without changing it, describe what sensations, thoughts, or tensions you noticed and how your body feels now.",
    sourceUrl: "https://ggia.berkeley.edu/practice/mindful_breathing",
    category: "Mindfulness",
    source: "ggia-curated",
  },
  {
    id: "ggia-body-scan",
    title: "Body Scan Awareness",
    prompt: "Slowly scan from your feet to the crown of your head. Write about where you discovered tightness, warmth, or ease, and what your body is asking for today.",
    sourceUrl: "https://ggia.berkeley.edu/practice/body_scan_meditation",
    category: "Mindfulness",
    source: "ggia-curated",
  },
  {
    id: "ggia-awe-walk",
    title: "Awe Walk Notes",
    prompt: "Recall a moment today—outdoors or indoors—when you paused to notice something vast, intricate, or surprising. Describe every sensory detail that drew your attention.",
    sourceUrl: "https://ggia.berkeley.edu/practice/awe_walk",
    category: "Awe & Presence",
    source: "ggia-curated",
  },
  {
    id: "ggia-savoring-walk",
    title: "Savoring Walk",
    prompt: "Notice as many positive sights, sounds, smells, and textures as you can on a short walk. Write about which moment felt easiest to savor and why.",
    sourceUrl: "https://ggia.berkeley.edu/practice/savoring_walk",
    category: "Mindfulness",
    source: "ggia-curated",
  },
  {
    id: "ggia-best-possible-self",
    title: "Best Possible Self",
    prompt: "Imagine your life five years from now when your mindful habits and relationships have flourished. Write freely about what an ordinary fulfilling day looks like.",
    sourceUrl: "https://ggia.berkeley.edu/practice/best_possible_self",
    category: "Purpose & Optimism",
    source: "ggia-curated",
  },
  {
    id: "ggia-gratitude-journal",
    title: "Gratitude Journal",
    prompt: "Reflect on up to five people, experiences, or quiet comforts you feel grateful for this week, focusing on specific details rather than generalities.",
    sourceUrl: "https://ggia.berkeley.edu/practice/gratitude_journal",
    category: "Gratitude",
    source: "ggia-curated",
  },
  {
    id: "ggia-loving-kindness",
    title: "Loving-Kindness Reflection",
    prompt: "Silently offer wishes of safety, health, and ease to yourself, a loved one, and someone you find challenging. Write about what shifted in your mindset.",
    sourceUrl: "https://ggia.berkeley.edu/practice/loving_kindness_meditation",
    category: "Compassion",
    source: "ggia-curated",
  },
  {
    id: "ggia-expressive-writing",
    title: "Expressive Writing",
    prompt: "Spend 10 uninterrupted minutes writing honestly about a stressful or emotional experience you have been carrying, exploring both your feelings and what matters most to you.",
    sourceUrl: "https://ggia.berkeley.edu/practice/expressive_writing",
    category: "Resilience",
    source: "ggia-curated",
  },
  {
    id: "ggia-finding-silver-linings",
    title: "Finding Silver Linings",
    prompt: "Recall an upsetting or frustrating moment from recent days. Without minimizing the difficulty, note three unexpected lessons, strengths, or insights that emerged.",
    sourceUrl: "https://ggia.berkeley.edu/practice/finding_silver_linings",
    category: "Resilience",
    source: "ggia-curated",
  },
  {
    id: "ggia-walking-meditation",
    title: "Walking Meditation Check-In",
    prompt: "Take a slow, phone-free walk focusing on the contact of each footstep with the ground. Journal about how your pace of thought changed from start to finish.",
    sourceUrl: "https://ggia.berkeley.edu/practice/walking_meditation",
    category: "Mindfulness",
    source: "ggia-curated",
  },
  {
    id: "ggia-raisin-meditation",
    title: "Mindful Eating & Senses",
    prompt: "Eat one snack or meal with undivided attention to color, aroma, texture, and flavor. Write about what you noticed that you usually rush past.",
    sourceUrl: "https://ggia.berkeley.edu/practice/raisin_meditation",
    category: "Mindfulness",
    source: "ggia-curated",
  },
  {
    id: "ggia-letting-go-of-anger",
    title: "Letting Go of Anger Through Compassion",
    prompt: "Think of a lingering irritation. Explore what boundary or value it points to, and write one compassionate step that frees your energy for today.",
    sourceUrl: "https://ggia.berkeley.edu/practice/letting_go_of_anger_through_compassion",
    category: "Emotional Balance",
    source: "ggia-curated",
  },
  {
    id: "ggia-meaningful-photos",
    title: "Meaningful Moments",
    prompt: "Picture a moment from the past week that made life feel grounded and meaningful. Describe what made that moment worth remembering.",
    sourceUrl: "https://ggia.berkeley.edu/practice/meaningful_photos",
    category: "Meaning & Purpose",
    source: "ggia-curated",
  },
  {
    id: "ggia-shared-identity",
    title: "Shared Humanity",
    prompt: "Think of someone whose daily routine differs from yours. Reflect on three hopes, stresses, or joys you both share simply as human beings.",
    sourceUrl: "https://ggia.berkeley.edu/practice/shared_identity",
    category: "Connection",
    source: "ggia-curated",
  },
  {
    id: "ggia-mental-subtraction",
    title: "Mental Subtraction of Positive Events",
    prompt: "Choose a relationship or milestone you value and briefly imagine how different life would be had it never occurred. Write down what appreciation arises.",
    sourceUrl: "https://ggia.berkeley.edu/practice/mental_subtraction_of_positive_events",
    category: "Gratitude",
    source: "ggia-curated",
  },
  {
    id: "ggia-active-listening",
    title: "Mindful Listening Reflection",
    prompt: "Recall a recent conversation where you listened with full presence. Note what you heard beneath the words and how listening attentively shaped the connection.",
    sourceUrl: "https://ggia.berkeley.edu/practice/active_listening",
    category: "Connection & Presence",
    source: "ggia-curated",
  },
] as const;

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&ndash;|&mdash;/g, "—")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extracts mindfulness practice prompts directly from scraped UC Berkeley GGIA HTML.
 */
export function parseGgiaHtmlToPrompts(html: string): GgiaPrompt[] {
  if (typeof html !== "string" || !html.trim()) return [];
  const seen = new Set<string>();
  const prompts: GgiaPrompt[] = [];

  // Match links to /practice/<slug> with inner title text and optional nearby description paragraph.
  const anchorRegex =
    /<a\b[^>]*href=["']((?:https:\/\/ggia\.berkeley\.edu)?\/practice\/([a-z0-9_-]+))["'][^>]*>([\s\S]*?)<\/a>(?:[\s\S]{0,420}?<p[^>]*>([\s\S]*?)<\/p>)?/gi;

  let match: RegExpExecArray | null;
  while ((match = anchorRegex.exec(html)) !== null) {
    const rawHref = match[1];
    const slug = match[2].toLowerCase();
    const rawTitle = stripHtmlTags(match[3] ?? "");
    const rawDesc = stripHtmlTags(match[4] ?? "");

    if (!rawTitle || rawTitle.length < 3 || rawTitle.length > 90) continue;
    if (/^(read more|learn more|view all|practice|practices)$/i.test(rawTitle)) continue;
    if (seen.has(slug)) continue;
    seen.add(slug);

    const sourceUrl = rawHref.startsWith("http") ? rawHref : `${GGIA_BASE_URL}${rawHref}`;
    const promptText =
      rawDesc && rawDesc.length >= 20
        ? `${rawDesc.slice(0, 260)} Reflect in your journal on how this practice shows up in your day.`
        : `Spend a few mindful minutes practicing "${rawTitle}" from UC Berkeley's Greater Good in Action, then write about what you observed in your thoughts, emotions, and body.`;

    prompts.push({
      id: `ggia-${slug}`,
      title: rawTitle,
      prompt: promptText,
      sourceUrl,
      category: "UC Berkeley GGIA",
      source: "ggia-live",
    });

    if (prompts.length >= 40) break;
  }

  return prompts;
}

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministically selects `count` (default 3) distinct GGIA prompts for a given dateKey
 * (and optional shuffle seed), guaranteeing daily rotation across dates.
 */
export function selectDailyGgiaPrompts(
  pool: readonly GgiaPrompt[],
  dateKey: string,
  shuffleSeed = "",
  count = 3,
): GgiaPrompt[] {
  const source = pool.length >= count ? [...pool] : [...CURATED_GGIA_MINDFULNESS_PROMPTS];
  let rngState = hashSeed(`${dateKey}:${shuffleSeed}`) || 1;

  // Mulberry32 deterministic PRNG + Fisher-Yates shuffle
  const nextRand = () => {
    rngState = (rngState + 0x6d2b79f5) >>> 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = source.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [source[i], source[j]] = [source[j], source[i]];
  }

  return source.slice(0, Math.min(count, source.length));
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isValidJournalDate(value: unknown): value is string {
  return typeof value === "string" && DATE_PATTERN.test(value.trim());
}

export function validateJournalEntryInput(input: unknown): {
  ok: true;
  data: { title: string; body: string; entryDate: string; promptTitle: string | null; promptUrl: string | null };
} | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Invalid journal entry payload." };
  }
  const obj = input as Record<string, unknown>;
  const title = typeof obj.title === "string" ? obj.title.trim() : "";
  const body = typeof obj.body === "string" ? obj.body.trim() : "";
  if (!title || title.length > 160) {
    return { ok: false, error: "Title is required (1–160 characters)." };
  }
  if (!body || body.length > 10_000) {
    return { ok: false, error: "Journal body is required (1–10,000 characters)." };
  }
  const rawDate = typeof obj.entryDate === "string" ? obj.entryDate.trim() : "";
  const entryDate = isValidJournalDate(rawDate) ? rawDate : new Date().toISOString().slice(0, 10);
  const promptTitle =
    typeof obj.promptTitle === "string" && obj.promptTitle.trim()
      ? obj.promptTitle.trim().slice(0, 140)
      : null;
  const rawPromptUrl = typeof obj.promptUrl === "string" ? obj.promptUrl.trim() : "";
  const promptUrl =
    rawPromptUrl && /^https:\/\/[a-z0-9.-]+/i.test(rawPromptUrl) ? rawPromptUrl.slice(0, 260) : null;

  return { ok: true, data: { title, body, entryDate, promptTitle, promptUrl } };
}

export function journalStorageKey(scope?: string | null): string {
  const trimmed = typeof scope === "string" ? scope.trim().toLowerCase() : "";
  return trimmed ? `${JOURNAL_STORAGE_KEY}:${trimmed}` : JOURNAL_STORAGE_KEY;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export function loadLocalJournalEntries(storage: StorageLike, scope?: string | null): JournalEntry[] {
  try {
    const raw = storage.getItem(journalStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is JournalEntry =>
        Boolean(
          item &&
            typeof item === "object" &&
            typeof (item as JournalEntry).id === "string" &&
            typeof (item as JournalEntry).title === "string" &&
            typeof (item as JournalEntry).body === "string",
        ),
    );
  } catch {
    return [];
  }
}

export function saveLocalJournalEntries(
  entries: readonly JournalEntry[],
  storage: StorageLike,
  scope?: string | null,
): JournalEntry[] {
  const sorted = [...entries].sort((a, b) =>
    a.entryDate === b.entryDate
      ? b.createdAt.localeCompare(a.createdAt)
      : b.entryDate.localeCompare(a.entryDate),
  );
  try {
    storage.setItem(journalStorageKey(scope), JSON.stringify(sorted));
  } catch {
    /* ignore storage quota errors */
  }
  return sorted;
}
