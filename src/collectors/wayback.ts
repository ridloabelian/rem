import { clip } from "../core/evidence.js";
import { safeFetch, safeFetchJson } from "../core/http.js";
import type { CollectorContext } from "./context.js";
import { extractWebsiteFacts } from "./website.js";

export interface WaybackSnapshot {
  timestamp: string;
  date: string;
  title: string;
  h1: string;
  ctas: string[];
  archiveUrl: string;
}

function formatTs(ts: string): string {
  if (ts.length < 8) return ts;
  return `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`;
}

/** Collects up to 3 spaced Wayback Machine homepage snapshots to detect positioning pivots. */
export async function runWaybackCollector(ctx: CollectorContext): Promise<void> {
  if (ctx.target.appStoreId || ctx.target.playStoreId) return;
  const targetUrl = ctx.discovered.homepageUrl ?? `https://${ctx.target.domain}`;
  const cdxUrl =
    `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(targetUrl)}` +
    `&output=json&filter=statuscode:200&filter=mimetype:text/html&collapse=timestamp:6&limit=24`;

  const rows = await safeFetchJson<string[][]>(cdxUrl, { timeoutMs: 8_000, maxBytes: 512 * 1024 });
  if (!Array.isArray(rows) || rows.length <= 1) {
    ctx.store.unknown(
      "wayback",
      "positioning_history",
      "No archived HTML snapshots returned by Wayback CDX API",
      `https://web.archive.org/web/*/${encodeURIComponent(targetUrl)}`,
    );
    return;
  }

  const dataRows = rows.slice(1).filter(r => r.length >= 3 && r[1]);
  if (!dataRows.length) {
    ctx.store.unknown(
      "wayback",
      "positioning_history",
      "Wayback CDX returned empty snapshot list",
      `https://web.archive.org/web/*/${encodeURIComponent(targetUrl)}`,
    );
    return;
  }

  const indices =
    dataRows.length >= 3
      ? [0, Math.floor(dataRows.length / 2), dataRows.length - 1]
      : dataRows.length === 2
        ? [0, 1]
        : [0];
  const chosen = [...new Set(indices)].map(i => dataRows[i]!);

  const snapshots: WaybackSnapshot[] = [];
  for (const row of chosen) {
    const ts = row[1]!;
    const orig = row[2] || targetUrl;
    const archiveUrl = `https://web.archive.org/web/${ts}id_/${orig}`;
    try {
      const res = await safeFetch(archiveUrl, { timeoutMs: 8_000, maxBytes: 1024 * 1024 });
      if (!res.ok) continue;
      const facts = extractWebsiteFacts(res.text, orig);
      snapshots.push({
        timestamp: ts,
        date: formatTs(ts),
        title: clip(facts.title, 120),
        h1: clip(facts.h1[0] || facts.title, 140),
        ctas: facts.ctas.slice(0, 8),
        archiveUrl: `https://web.archive.org/web/${ts}/${orig}`,
      });
    } catch {
      // skip single failed archive fetch
    }
  }

  if (!snapshots.length) {
    ctx.store.unknown(
      "wayback",
      "positioning_history",
      "Wayback snapshots timed out during archive retrieval",
      `https://web.archive.org/web/*/${encodeURIComponent(targetUrl)}`,
    );
    return;
  }

  const earliest = snapshots[0]!;
  const latest = snapshots[snapshots.length - 1]!;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const pivoted = snapshots.length >= 2 && norm(earliest.h1) !== norm(latest.h1);

  ctx.store.observe(
    "wayback",
    `Homepage positioning history (${snapshots.length} Wayback snapshots${pivoted ? ", headline evolved" : ""})`,
    {
      snapshots,
      pivoted,
      earliestH1: earliest.h1,
      latestH1: latest.h1,
    },
    `https://web.archive.org/web/*/${encodeURIComponent(targetUrl)}`,
  );
}
