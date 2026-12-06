import { gunzipSync } from "node:zlib";
import { clip } from "../core/evidence.js";
import { safeFetch } from "../core/http.js";
import type { CollectorContext } from "./context.js";

export const AI_BOTS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-Web",
  "PerplexityBot",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
  "Bytespider",
] as const;

export type BotStance = "allowed" | "blocked" | "unspecified";

export interface RobotsAiStance {
  bots: Record<string, BotStance>;
  allowedCount: number;
  blockedCount: number;
  sitemaps: string[];
}

export interface SitemapAnalysis {
  totalUrls: number;
  topFolders: Array<{ folder: string; count: number }>;
  programmaticFamilies: Array<{ pattern: string; count: number; sample: string[] }>;
  comparisonPages: number;
  locales: string[];
  updatedLast30d: number;
  updatedLast90d: number;
}

/** Pure robots.txt parser evaluating stance toward 10 major AI crawlers + extracting Sitemap URLs. */
export function parseRobotsAiStance(robotsTxt: string): RobotsAiStance {
  const sitemaps: string[] = [];
  const rules = new Map<string, Array<{ allow: boolean; path: string }>>();
  let activeAgents: string[] = [];

  for (const rawLine of robotsTxt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) {
      activeAgents = [];
      continue;
    }
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();

    if (key === "sitemap" && val) {
      sitemaps.push(val);
    } else if (key === "user-agent") {
      activeAgents.push(val.toLowerCase());
    } else if ((key === "disallow" || key === "allow") && activeAgents.length) {
      for (const ua of activeAgents) {
        const list = rules.get(ua) ?? [];
        list.push({ allow: key === "allow", path: val });
        rules.set(ua, list);
      }
    }
  }

  const bots: Record<string, BotStance> = {};
  let allowedCount = 0;
  let blockedCount = 0;

  for (const bot of AI_BOTS) {
    const specific = rules.get(bot.toLowerCase()) ?? [];
    const wildcard = rules.get("*") ?? [];

    let stance: BotStance = "unspecified";
    if (specific.length > 0) {
      const blocksRoot = specific.some(r => !r.allow && r.path === "/");
      const allowsRoot = specific.some(r => r.allow && (r.path === "/" || r.path === ""));
      const emptyDisallow = specific.some(r => !r.allow && r.path === "");
      if (blocksRoot && !allowsRoot) stance = "blocked";
      else if (allowsRoot || emptyDisallow) stance = "allowed";
    } else if (wildcard.length > 0) {
      if (wildcard.some(r => !r.allow && r.path === "/")) stance = "blocked";
    }

    bots[bot] = stance;
    if (stance === "allowed") allowedCount++;
    else if (stance === "blocked") blockedCount++;
  }

  return { bots, allowedCount, blockedCount, sitemaps: [...new Set(sitemaps)] };
}

export interface ParsedSitemap {
  isIndex: boolean;
  childSitemaps: string[];
  urls: Array<{ loc: string; lastmod?: string }>;
}

/** Pure XML sitemap & sitemap-index parser. */
export function parseSitemapUrls(xml: string): ParsedSitemap {
  const isIndex = /<sitemapindex\b/i.test(xml);
  const childSitemaps: string[] = [];
  const urls: Array<{ loc: string; lastmod?: string }> = [];

  if (isIndex) {
    for (const m of xml.matchAll(/<sitemap\b[^>]*>[\s\S]*?<loc>([^<]+)<\/loc>[\s\S]*?<\/sitemap>/gi)) {
      if (m[1]) childSitemaps.push(m[1].trim());
    }
  } else {
    for (const m of xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)) {
      const block = m[1] ?? "";
      const locM = block.match(/<loc>([^<]+)<\/loc>/i);
      if (!locM?.[1]) continue;
      const lmM = block.match(/<lastmod>([^<]+)<\/lastmod>/i);
      urls.push({ loc: locM[1].trim(), lastmod: lmM?.[1]?.trim() });
    }
  }

  return { isIndex, childSitemaps, urls };
}

/** Analyzes sitemap URLs for pSEO families, comparison pages, locales, and freshness. */
export function analyzeSitemapUrls(entries: Array<{ loc: string; lastmod?: string }>, nowMs = Date.now()): SitemapAnalysis {
  const folderCounts = new Map<string, number>();
  const familyBuckets = new Map<string, string[]>();
  const locales = new Set<string>();
  let comparisonPages = 0;
  let updatedLast30d = 0;
  let updatedLast90d = 0;

  const ms30 = 30 * 86_400_000;
  const ms90 = 90 * 86_400_000;

  for (const e of entries) {
    let path = "/";
    try {
      path = new URL(e.loc).pathname;
    } catch {
      continue;
    }

    const segs = path.split("/").filter(Boolean);
    const first = segs[0] ?? "";
    if (/^[a-z]{2}(?:-[a-z]{2})?$/i.test(first)) locales.add(first.toLowerCase());

    const top = first ? `/${first}/` : "/";
    folderCounts.set(top, (folderCounts.get(top) ?? 0) + 1);

    if (/(?:-vs-|-alternative|\/compare\/|\/alternatives\/)/i.test(path)) {
      comparisonPages++;
    }

    if (segs.length >= 2) {
      const pattern = `/${segs.slice(0, -1).join("/")}/{slug}`;
      const list = familyBuckets.get(pattern) ?? [];
      list.push(path);
      familyBuckets.set(pattern, list);
    }

    if (e.lastmod) {
      const ts = Date.parse(e.lastmod);
      if (!Number.isNaN(ts)) {
        const age = nowMs - ts;
        if (age >= 0 && age <= ms30) updatedLast30d++;
        if (age >= 0 && age <= ms90) updatedLast90d++;
      }
    }
  }

  const topFolders = [...folderCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([folder, count]) => ({ folder, count }));

  const programmaticFamilies = [...familyBuckets.entries()]
    .filter(([, paths]) => paths.length >= 5)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 10)
    .map(([pattern, paths]) => ({ pattern, count: paths.length, sample: paths.slice(0, 3) }));

  return {
    totalUrls: entries.length,
    topFolders,
    programmaticFamilies,
    comparisonPages,
    locales: [...locales].sort().slice(0, 20),
    updatedLast30d,
    updatedLast90d,
  };
}

async function fetchXmlText(url: string): Promise<string | null> {
  try {
    const res = await safeFetch(url, { timeoutMs: 8_000, maxBytes: 4 * 1024 * 1024 });
    if (!res.ok) return null;
    if (url.endsWith(".gz") || res.contentType.includes("gzip")) {
      return gunzipSync(res.buffer).toString("utf8");
    }
    return res.text;
  } catch {
    return null;
  }
}

/** Collects robots.txt AI stance, llms.txt / llms-full.txt, and sitemap pSEO structure. */
export async function runSeoGeoCollector(ctx: CollectorContext): Promise<void> {
  if (ctx.target.appStoreId || ctx.target.playStoreId) return;
  const origin = ctx.discovered.homepageUrl ? new URL(ctx.discovered.homepageUrl).origin : ctx.target.url;

  const [robotsRes, llmsRes, llmsFullRes] = await Promise.allSettled([
    safeFetch(`${origin}/robots.txt`, { timeoutMs: 6_000, maxBytes: 256 * 1024 }),
    safeFetch(`${origin}/llms.txt`, { timeoutMs: 6_000, maxBytes: 256 * 1024 }),
    safeFetch(`${origin}/llms-full.txt`, { timeoutMs: 6_000, maxBytes: 512 * 1024 }),
  ]);

  let sitemapHints: string[] = [];
  if (robotsRes.status === "fulfilled" && robotsRes.value.ok) {
    const stance = parseRobotsAiStance(robotsRes.value.text);
    sitemapHints = stance.sitemaps;
    ctx.store.observe(
      "seo_geo",
      `AI crawler stance (robots.txt: ${stance.allowedCount} allowed, ${stance.blockedCount} blocked)`,
      {
        hasRobotsTxt: true,
        bots: stance.bots,
        allowedCount: stance.allowedCount,
        blockedCount: stance.blockedCount,
      },
      robotsRes.value.url,
    );
  } else {
    ctx.store.observe(
      "seo_geo",
      "AI crawler stance (no robots.txt found)",
      { hasRobotsTxt: false, bots: {}, allowedCount: 0, blockedCount: 0 },
      `${origin}/robots.txt`,
    );
  }

  const hasLlmsTxt = llmsRes.status === "fulfilled" && llmsRes.value.ok && llmsRes.value.text.trim().length > 20;
  const hasLlmsFullTxt = llmsFullRes.status === "fulfilled" && llmsFullRes.value.ok && llmsFullRes.value.text.trim().length > 20;
  if (hasLlmsTxt && llmsRes.status === "fulfilled") ctx.store.scanText("seo_geo", llmsRes.value.text, llmsRes.value.url);
  if (hasLlmsFullTxt && llmsFullRes.status === "fulfilled") ctx.store.scanText("seo_geo", llmsFullRes.value.text, llmsFullRes.value.url);
  ctx.store.observe(
    "seo_geo",
    hasLlmsTxt || hasLlmsFullTxt ? "llms.txt published for AI search" : "llms.txt not found",
    {
      hasLlmsTxt,
      hasLlmsFullTxt,
      ...(hasLlmsTxt && llmsRes.status === "fulfilled" ? { llmsTxtPreview: clip(llmsRes.value.text, 300) } : {}),
    },
    `${origin}/llms.txt`,
  );

  // Sitemap discovery & bounded crawl (up to 5 child sitemaps)
  const rootSitemaps = sitemapHints.length ? sitemapHints.slice(0, 3) : [`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`];
  const allEntries: Array<{ loc: string; lastmod?: string }> = [];
  let childCount = 0;
  let foundUrl = "";

  for (const smUrl of rootSitemaps) {
    const xml = await fetchXmlText(smUrl);
    if (!xml || !/<(?:urlset|sitemapindex)\b/i.test(xml)) continue;
    foundUrl ||= smUrl;
    const parsed = parseSitemapUrls(xml);
    if (parsed.isIndex) {
      const children = parsed.childSitemaps.slice(0, 5);
      childCount += parsed.childSitemaps.length;
      const childXmls = await Promise.all(children.map(c => fetchXmlText(c)));
      for (const cx of childXmls) {
        if (!cx) continue;
        allEntries.push(...parseSitemapUrls(cx).urls);
      }
    } else {
      allEntries.push(...parsed.urls);
    }
    if (allEntries.length > 0) break;
  }

  if (allEntries.length > 0) {
    const analysis = analyzeSitemapUrls(allEntries);
    ctx.store.derive(
      "seo_geo",
      `Sitemap structure (${analysis.totalUrls} URLs, ${analysis.programmaticFamilies.length} programmatic families)`,
      {
        sitemapFound: true,
        childSitemaps: childCount,
        ...analysis,
      },
      foundUrl,
    );
  } else {
    ctx.store.unknown(
      "seo_geo",
      "seo",
      "No readable XML sitemap found at /sitemap.xml or robots.txt hints",
      `https://www.google.com/search?q=site:${encodeURIComponent(ctx.target.domain)}`,
    );
  }
}
