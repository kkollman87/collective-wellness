import { NO_STORE_HEADERS } from "../../../../lib/api-error";
import { getLocalCalendarDate } from "../../../../lib-date";
import {
  CURATED_GGIA_MINDFULNESS_PROMPTS,
  GGIA_BASE_URL,
  isValidJournalDate,
  parseGgiaHtmlToPrompts,
  selectDailyGgiaPrompts,
  type GgiaPrompt,
} from "../../../../lib/mindfulness-journal";

const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
let cachedPool: { fetchedAt: number; prompts: GgiaPrompt[]; source: "ggia-live" | "ggia-curated" } | null = null;

async function fetchLiveGgiaPool(): Promise<{ prompts: GgiaPrompt[]; source: "ggia-live" | "ggia-curated" }> {
  const now = Date.now();
  if (cachedPool && now - cachedPool.fetchedAt < CACHE_TTL_MS) {
    return { prompts: cachedPool.prompts, source: cachedPool.source };
  }

  try {
    const response = await fetch(`${GGIA_BASE_URL}/practice`, {
      headers: {
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
        "User-Agent": "CollectiveWellness-MindfulnessPrompts/1.0",
      },
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });

    if (response.ok) {
      const html = await response.text();
      const scraped = parseGgiaHtmlToPrompts(html);
      if (scraped.length >= 3) {
        cachedPool = { fetchedAt: now, prompts: scraped, source: "ggia-live" };
        return { prompts: scraped, source: "ggia-live" };
      }
    }
  } catch {
    /* fall back cleanly to curated GGIA catalog when offline or unreachable */
  }

  const fallback = [...CURATED_GGIA_MINDFULNESS_PROMPTS];
  cachedPool = { fetchedAt: now, prompts: fallback, source: "ggia-curated" };
  return { prompts: fallback, source: "ggia-curated" };
}

export async function GET(request: Request) {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return Response.json({ error: "Invalid request URL." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const rawDate = url.searchParams.get("date");
  const dateKey = isValidJournalDate(rawDate) ? rawDate.trim() : getLocalCalendarDate().dateKey;
  const shuffleSeed = (url.searchParams.get("shuffle") ?? "").trim().slice(0, 32);

  const { prompts: pool, source } = await fetchLiveGgiaPool();
  const dailyThree = selectDailyGgiaPrompts(pool, dateKey, shuffleSeed, 3);

  return Response.json(
    {
      dateKey,
      source,
      sourceName: "UC Berkeley Greater Good in Action",
      sourceUrl: `${GGIA_BASE_URL}/`,
      prompts: dailyThree,
    },
    { headers: NO_STORE_HEADERS },
  );
}
