import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { clip, type InjectionFlag } from "../core/evidence.js";
import { detectPromptInjection, sanitizeUntrustedText } from "../core/security.js";
import type { CollectorContext } from "./context.js";

const execFileAsync = promisify(execFile);

export interface NormalizedMetaAd {
  id: string;
  pageName: string;
  pageId?: string;
  isActive: boolean;
  startDate?: string;
  runningDays: number;
  variantCount: number;
  format: "video" | "image" | "text";
  hook: string;
  title?: string;
  ctaText?: string;
  landingUrl?: string;
  landingDomain?: string;
  snapshotUrl: string;
  query?: string;
}

export interface MetaAdsAdvertiserSummary {
  pageName: string;
  pageId?: string;
  adsCount: number;
  maxRunningDays: number;
  totalVariants: number;
  sampleHooks: string[];
  landingDomains: string[];
  sampleSnapshotUrl: string;
}

export interface MetaAdsAnalysis {
  totalSampled: number;
  activeCount: number;
  winners60dCount: number;
  contenders30dCount: number;
  longestRunningDays: number;
  topAds: NormalizedMetaAd[];
  topAdvertisers: MetaAdsAdvertiserSummary[];
  injectionFlags: Array<Omit<InjectionFlag, "collector">>;
}

export interface MetaAdsSearchOptions {
  country?: string;
  status?: "active" | "inactive" | "all";
  limit?: number;
  sortBy?: "impressions" | "relevancy";
  noProxy?: boolean;
  timeoutMs?: number;
}

export interface MetaAdsSearchResult {
  ok: boolean;
  query: string;
  country: string;
  rawCount: number;
  error?: string;
  analysis?: MetaAdsAnalysis;
  manualCheck: string;
}

function packageRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
}

/** Resolves the Python executable containing meta-ads-collector, or null if absent. */
export function resolveMetaPython(): string | null {
  const candidates = [
    process.env.REM_META_PYTHON,
    join(packageRoot(), ".venv-meta", "bin", "python"),
    join(packageRoot(), ".venv-meta", "Scripts", "python.exe"),
  ].filter((p): p is string => Boolean(p));

  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

export function metaAdLibrarySearchUrl(query: string, country = "ALL"): string {
  return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${encodeURIComponent(country)}&q=${encodeURIComponent(query)}`;
}

function parseStartMs(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === "string" && raw.trim()) {
    const ms = Date.parse(raw.trim());
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

function safeDomain(rawUrl?: string | null): string | undefined {
  if (!rawUrl) return undefined;
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return undefined;
  }
}

/** Pure analyzer normalizing meta-ads-collector JSON payloads into longevity-ranked winners & advertiser groups. */
export function analyzeMetaAds(rawAds: unknown[], opts: { nowMs?: number; query?: string } = {}): MetaAdsAnalysis {
  const nowMs = opts.nowMs ?? Date.now();
  const seenIds = new Set<string>();
  const normalized: NormalizedMetaAd[] = [];
  const injectionFlags: Array<Omit<InjectionFlag, "collector">> = [];

  for (const item of rawAds) {
    if (!item || typeof item !== "object") continue;
    const ad = item as Record<string, unknown>;
    const id = String(ad.ad_library_id ?? ad.id ?? ad.ad_id ?? "").trim();
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);

    const page = (ad.page && typeof ad.page === "object" ? ad.page : {}) as Record<string, unknown>;
    const pageName = sanitizeUntrustedText(String(page.name ?? ad.page_name ?? "Unknown Advertiser"), 100);
    const pageId = page.id ? String(page.id) : undefined;

    const creatives = Array.isArray(ad.creatives) ? (ad.creatives as Array<Record<string, unknown>>) : [];
    const primary = creatives[0] ?? {};

    const rawBody = String(primary.body ?? primary.title ?? primary.caption ?? "");
    const rawTitle = primary.title ? String(primary.title) : undefined;
    const patterns = detectPromptInjection(`${pageName} ${rawBody} ${rawTitle ?? ""}`);
    if (patterns.length) {
      injectionFlags.push({
        url: `https://www.facebook.com/ads/library/?id=${id}`,
        patterns,
        snippet: clip(rawBody || pageName, 160),
      });
    }

    const hook = sanitizeUntrustedText(rawBody, 180);
    const title = rawTitle ? sanitizeUntrustedText(rawTitle, 120) : undefined;
    const ctaText = primary.cta_text ? sanitizeUntrustedText(String(primary.cta_text), 50) : undefined;
    const landingUrl = typeof primary.link_url === "string" && primary.link_url.trim() ? primary.link_url.trim() : undefined;
    const landingDomain = safeDomain(landingUrl);

    const hasVideo = Boolean(primary.video_url || primary.video_hd_url || primary.video_sd_url) || String(ad.display_format ?? "").toUpperCase() === "VIDEO";
    const hasImage = Boolean(primary.image_url || primary.original_image_url || primary.resized_image_url);
    const format: NormalizedMetaAd["format"] = hasVideo ? "video" : hasImage ? "image" : "text";

    const startMs = parseStartMs(ad.delivery_start_time);
    const runningDays = startMs !== null && nowMs >= startMs ? Math.floor((nowMs - startMs) / 86_400_000) : 0;
    const startDate = startMs !== null ? new Date(startMs).toISOString().slice(0, 10) : undefined;

    const isActive =
      typeof ad.is_active === "boolean"
        ? ad.is_active
        : String(ad.ad_status ?? "").toUpperCase() === "ACTIVE";

    const apiFields = (ad.api_fields && typeof ad.api_fields === "object" ? ad.api_fields : {}) as Record<string, unknown>;
    const rawCollation = Number(ad.collation_count ?? apiFields.collation_count ?? 1);
    const variantCount = Number.isFinite(rawCollation) && rawCollation >= 1 ? Math.floor(rawCollation) : 1;

    const snapshotUrl =
      typeof ad.snapshot_url === "string" && ad.snapshot_url.startsWith("http")
        ? ad.snapshot_url
        : `https://www.facebook.com/ads/library/?id=${encodeURIComponent(id)}`;

    normalized.push({
      id,
      pageName,
      ...(pageId ? { pageId } : {}),
      isActive,
      ...(startDate ? { startDate } : {}),
      runningDays,
      variantCount,
      format,
      hook,
      ...(title ? { title } : {}),
      ...(ctaText ? { ctaText } : {}),
      ...(landingUrl ? { landingUrl } : {}),
      ...(landingDomain ? { landingDomain } : {}),
      snapshotUrl,
      ...(typeof ad.__query === "string" ? { query: ad.__query } : opts.query ? { query: opts.query } : {}),
    });
  }

  const sorted = [...normalized].sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    if (b.runningDays !== a.runningDays) return b.runningDays - a.runningDays;
    return b.variantCount - a.variantCount;
  });

  const activeAds = sorted.filter(a => a.isActive);
  const winners60dCount = activeAds.filter(a => a.runningDays >= 60).length;
  const contenders30dCount = activeAds.filter(a => a.runningDays >= 30).length;
  const longestRunningDays = sorted.reduce((m, a) => Math.max(m, a.runningDays), 0);

  const byAdv = new Map<string, NormalizedMetaAd[]>();
  for (const ad of sorted) {
    const key = ad.pageId ? `${ad.pageName}::${ad.pageId}` : ad.pageName;
    const list = byAdv.get(key) ?? [];
    list.push(ad);
    byAdv.set(key, list);
  }

  const topAdvertisers: MetaAdsAdvertiserSummary[] = [...byAdv.values()]
    .map(list => {
      const first = list[0]!;
      const maxRunningDays = list.reduce((m, x) => Math.max(m, x.runningDays), 0);
      const totalVariants = list.reduce((m, x) => m + x.variantCount, 0);
      const sampleHooks = [...new Set(list.map(x => x.hook).filter(Boolean))].slice(0, 3);
      const landingDomains = [...new Set(list.map(x => x.landingDomain).filter((x): x is string => Boolean(x)))].slice(0, 5);
      return {
        pageName: first.pageName,
        ...(first.pageId ? { pageId: first.pageId } : {}),
        adsCount: list.length,
        maxRunningDays,
        totalVariants,
        sampleHooks,
        landingDomains,
        sampleSnapshotUrl: first.snapshotUrl,
      };
    })
    .sort((a, b) => b.maxRunningDays - a.maxRunningDays || b.totalVariants - a.totalVariants || b.adsCount - a.adsCount)
    .slice(0, 20);

  return {
    totalSampled: sorted.length,
    activeCount: activeAds.length,
    winners60dCount,
    contenders30dCount,
    longestRunningDays,
    topAds: sorted.slice(0, 30),
    topAdvertisers,
    injectionFlags,
  };
}

/** Runs meta-ads-collector safely via execFile (no shell interpolation) and parses results. */
export async function searchMetaAds(query: string, opts: MetaAdsSearchOptions = {}): Promise<MetaAdsSearchResult> {
  const cleanQuery = query.trim();
  const country = (opts.country ?? process.env.REM_META_COUNTRY ?? "US").toUpperCase();
  const status = opts.status ?? "active";
  const limit = Math.min(100, Math.max(1, Math.floor(opts.limit ?? 25)));
  const sortBy = opts.sortBy ?? "impressions";
  const manualCheck = metaAdLibrarySearchUrl(cleanQuery, country);

  if (!/^[A-Z]{2}$/.test(country)) {
    throw new Error(`Invalid country code "${country}". Use a 2-letter ISO code (e.g. ID, US).`);
  }
  if (!["active", "inactive", "all"].includes(status)) {
    throw new Error(`Invalid Meta Ad status "${status}".`);
  }

  const pythonBin = resolveMetaPython();
  if (!pythonBin) {
    return {
      ok: false,
      query: cleanQuery,
      country,
      rawCount: 0,
      error: "meta-ads-collector Python helper not installed locally (.venv-meta/bin/python or REM_META_PYTHON missing)",
      manualCheck,
    };
  }

  const dir = await mkdtemp(join(tmpdir(), "rem-meta-"));
  const outFile = join(dir, "ads.json");
  try {
    const args = [
      "-m",
      "meta_ads_collector",
      "-q",
      cleanQuery,
      "-c",
      country,
      "-n",
      String(limit),
      "--status",
      status,
      "--ad-type",
      "all",
      "--sort-by",
      sortBy,
      ...(opts.noProxy ? ["--no-proxy"] : []),
      "-o",
      outFile,
    ];
    await execFileAsync(pythonBin, args, {
      timeout: opts.timeoutMs ?? 45_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const raw = JSON.parse(await readFile(outFile, "utf8")) as unknown;
    const rawAds = Array.isArray(raw) ? raw : ((raw as { ads?: unknown[] }).ads ?? []);
    const tagged = rawAds.map(a => (a && typeof a === "object" ? { ...(a as object), __query: cleanQuery } : a));
    const analysis = analyzeMetaAds(tagged, { query: cleanQuery });
    return {
      ok: true,
      query: cleanQuery,
      country,
      rawCount: rawAds.length,
      analysis,
      manualCheck,
    };
  } catch (err) {
    const e = err as { stderr?: string; message?: string; killed?: boolean };
    const stderrTail = String(e.stderr ?? "").trim().split("\n").slice(-3).join(" | ");
    const reason = e.killed
      ? "Meta Ad Library request timed out (likely rate-limited or blocked from this IP)"
      : stderrTail || e.message || "Meta Ad Library query failed";
    return {
      ok: false,
      query: cleanQuery,
      country,
      rawCount: 0,
      error: clip(reason, 220),
      manualCheck,
    };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export interface MetaAdsBatchResult {
  country: string;
  status: string;
  queries: Array<{ query: string; ok: boolean; rawCount: number; error?: string; manualCheck: string }>;
  analysis: MetaAdsAnalysis;
  markdown: string;
}

/** Searches multiple comma-separated keywords/footprints sequentially with polite pacing and merges winning ads. */
export async function searchMetaAdsBatch(
  queries: string[],
  opts: MetaAdsSearchOptions = {},
): Promise<MetaAdsBatchResult> {
  const country = (opts.country ?? "ID").toUpperCase();
  const status = opts.status ?? "active";
  const allRawAds: unknown[] = [];
  const queryReports: MetaAdsBatchResult["queries"] = [];

  for (let i = 0; i < queries.length; i++) {
    const q = queries[i]!.trim();
    if (!q) continue;
    if (i > 0) await new Promise(r => setTimeout(r, 1500));

    const pythonBin = resolveMetaPython();
    const manualCheck = metaAdLibrarySearchUrl(q, country);
    if (!pythonBin) {
      queryReports.push({
        query: q,
        ok: false,
        rawCount: 0,
        error: "meta-ads-collector Python helper not installed locally",
        manualCheck,
      });
      continue;
    }

    const dir = await mkdtemp(join(tmpdir(), "rem-meta-batch-"));
    const outFile = join(dir, "ads.json");
    try {
      const args = [
        "-m",
        "meta_ads_collector",
        "-q",
        q,
        "-c",
        country,
        "-n",
        String(Math.min(100, Math.max(1, opts.limit ?? 25))),
        "--status",
        status,
        "--ad-type",
        "all",
        "--sort-by",
        opts.sortBy ?? "impressions",
        ...(opts.noProxy ? ["--no-proxy"] : []),
        "-o",
        outFile,
      ];
      await execFileAsync(pythonBin, args, { timeout: opts.timeoutMs ?? 45_000, maxBuffer: 4 * 1024 * 1024 });
      const raw = JSON.parse(await readFile(outFile, "utf8")) as unknown;
      const arr = Array.isArray(raw) ? raw : ((raw as { ads?: unknown[] }).ads ?? []);
      for (const item of arr) {
        if (item && typeof item === "object") allRawAds.push({ ...(item as object), __query: q });
      }
      queryReports.push({ query: q, ok: true, rawCount: arr.length, manualCheck });
    } catch (err) {
      const e = err as { stderr?: string; message?: string; killed?: boolean };
      const tail = String(e.stderr ?? "").trim().split("\n").slice(-3).join(" | ");
      queryReports.push({
        query: q,
        ok: false,
        rawCount: 0,
        error: clip(e.killed ? "Timed out (rate limit / network block)" : tail || e.message || "Failed", 220),
        manualCheck,
      });
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  const analysis = analyzeMetaAds(allRawAds);
  const mdLines = [
    `# Meta Ad Library Market Scan (${country} · ${status})`,
    `Queries: ${queries.join(", ")} · Sampled: **${analysis.totalSampled}** unique ads (${analysis.winners60dCount} running 60d+, ${analysis.contenders30dCount} running 30d+)`,
    "",
    "## Query Status",
    ...queryReports.map(q => `- \`${q.query}\`: ${q.ok ? `${q.rawCount} ads fetched` : `FAILED (${q.error})`} → <${q.manualCheck}>`),
  ];

  if (analysis.topAdvertisers.length) {
    mdLines.push(
      "",
      "## Top Advertisers by Longevity & Variants",
      "| Advertiser | Max Days | Ads | Variants | Landing Domains | Snapshot |",
      "|---|---:|---:|---:|---|---|",
      ...analysis.topAdvertisers.slice(0, 15).map(
        a =>
          `| ${a.pageName.replace(/\|/g, "\\|")} | ${a.maxRunningDays}d | ${a.adsCount} | ${a.totalVariants} | ${a.landingDomains.join(", ") || "—"} | [view](${a.sampleSnapshotUrl}) |`,
      ),
    );
  }
  if (analysis.topAds.length) {
    mdLines.push(
      "",
      "## Longest-Running Ad Hooks",
      ...analysis.topAds.slice(0, 15).map(
        (ad, idx) =>
          `${idx + 1}. **${ad.pageName}** (${ad.runningDays}d, ${ad.variantCount}x variants, ${ad.format}) — "${ad.hook}"${ad.landingDomain ? ` → ${ad.landingDomain}` : ""} ([ad](${ad.snapshotUrl}))`,
      ),
    );
  }

  return {
    country,
    status,
    queries: queryReports,
    analysis,
    markdown: mdLines.join("\n"),
  };
}

/** Collector #11: queries Meta Ad Library via zero-key meta-ads-collector when installed, or records an honest Unknown. */
export async function runMetaAdsCollector(ctx: CollectorContext): Promise<void> {
  const pythonBin = resolveMetaPython();
  const manualUrl = metaAdLibrarySearchUrl(ctx.target.brand, "ALL");

  if (!pythonBin) {
    ctx.store.unknown(
      "meta_ads",
      "paid_meta",
      "Zero-key Meta Ad Library helper (meta-ads-collector) not installed locally; check Meta Ad Library manually",
      manualUrl,
    );
    return;
  }

  const res = await searchMetaAds(ctx.target.brand, {
    country: (process.env.REM_META_COUNTRY ?? "US").toUpperCase(),
    status: "active",
    limit: 20,
    timeoutMs: 12_000,
  });

  if (!res.ok || !res.analysis) {
    ctx.store.unknown(
      "meta_ads",
      "paid_meta",
      `Meta Ad Library zero-key query unavailable (${res.error ?? "unknown error"})`,
      res.manualCheck,
    );
    return;
  }

  const a = res.analysis;
  for (const flag of a.injectionFlags) {
    ctx.store.securityFlags.push({ collector: "meta_ads", ...flag });
  }
  for (const ad of a.topAds.slice(0, 10)) {
    ctx.store.content({
      collector: "meta_ads",
      platform: "meta_ads",
      title: `${ad.pageName}: ${ad.hook || ad.title || ad.id}`,
      text: ad.hook,
      url: ad.snapshotUrl,
      date: ad.startDate,
      metrics: { runningDays: ad.runningDays, variants: ad.variantCount },
    });
  }

  ctx.store.observe(
    "meta_ads",
    `Meta Ad Library sample (${a.activeCount} active in ${a.totalSampled} sampled, ${a.winners60dCount} running 60d+, longest ${a.longestRunningDays}d)`,
    {
      query: ctx.target.brand,
      ...a,
    },
    res.manualCheck,
  );
}
