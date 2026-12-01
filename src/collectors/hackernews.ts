import { clip } from "../core/evidence.js";
import { safeFetchJson } from "../core/http.js";
import { registrableDomain } from "../core/target.js";
import type { CollectorContext } from "./context.js";

interface HnHit {
  objectID: string;
  title?: string;
  url?: string;
  points?: number;
  num_comments?: number;
  created_at?: string;
}

/** Queries Algolia Hacker News public search API for domain-matched launches & traction. */
export async function runHackerNewsCollector(ctx: CollectorContext): Promise<void> {
  if (ctx.target.appStoreId || ctx.target.playStoreId) return;

  const domain = ctx.target.domain.toLowerCase();
  const apiUrl = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(domain)}&tags=story&hitsPerPage=30`;
  const data = await safeFetchJson<{ hits?: HnHit[] }>(apiUrl, { timeoutMs: 8_000 });

  if (!data || !Array.isArray(data.hits)) {
    ctx.store.unknown(
      "hackernews",
      "launches_hn",
      "Algolia Hacker News API did not respond",
      `https://hn.algolia.com/?q=${encodeURIComponent(domain)}`,
    );
    return;
  }

  const matched = data.hits.filter(hit => {
    if (hit.url) {
      try {
        const host = registrableDomain(new URL(hit.url).hostname);
        if (host === domain) return true;
      } catch {
        // fall through
      }
    }
    const title = (hit.title ?? "").toLowerCase();
    return title.includes(domain);
  });

  const sorted = [...matched].sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
  const showHnCount = sorted.filter(h => /^show hn:/i.test(h.title ?? "")).length;
  const bestPoints = sorted[0]?.points ?? 0;

  for (const h of sorted.slice(0, 8)) {
    ctx.store.content({
      collector: "hackernews",
      platform: "hackernews",
      title: clip(h.title ?? domain, 180),
      url: `https://news.ycombinator.com/item?id=${h.objectID}`,
      date: h.created_at?.slice(0, 10),
      metrics: {
        points: h.points ?? 0,
        comments: h.num_comments ?? 0,
      },
    });
  }

  ctx.store.derive(
    "hackernews",
    `Hacker News traction (${sorted.length} stories, best ${bestPoints} points)`,
    {
      totalHits: sorted.length,
      showHnCount,
      bestPoints,
      topStoryTitle: sorted[0]?.title ?? null,
      topStoryUrl: sorted[0] ? `https://news.ycombinator.com/item?id=${sorted[0].objectID}` : null,
    },
    `https://hn.algolia.com/?q=${encodeURIComponent(domain)}`,
  );
}
