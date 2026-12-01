import {
  type CollectorName,
  type CollectorRun,
  type EvidenceBundle,
  EvidenceStore,
} from "../core/evidence.js";
import { loadHarness } from "../core/harness.js";
import { buildScorecard } from "../core/scorecard.js";
import { parseTarget } from "../core/target.js";
import { runAdIntelCollector } from "./ad-intel.js";
import { runAppleAdsCollector } from "./apple-ads.js";
import { runAppsCollector } from "./apps.js";
import { createEmptyDiscovered, type CollectorContext } from "./context.js";
import { runDnsInfraCollector } from "./dns-infra.js";
import { runHackerNewsCollector } from "./hackernews.js";
import { runJobsCollector } from "./jobs.js";
import { runMetaAdsCollector } from "./meta-ads.js";
import { runSeoGeoCollector } from "./seo-geo.js";
import { runStackCollector } from "./stack.js";
import { runWaybackCollector } from "./wayback.js";
import { runWebsiteCollector } from "./website.js";

export const COLLECTORS: CollectorName[] = [
  "website",
  "stack",
  "seo_geo",
  "dns_infra",
  "wayback",
  "apps",
  "apple_ads",
  "hackernews",
  "jobs",
  "ad_intel",
  "meta_ads",
];

export const TOOL_VERSION = "0.2.0";

export interface CollectOptions {
  only?: CollectorName[];
  handles?: Record<string, string>;
  log?: (msg: string) => void;
}

const RUNNERS: Record<CollectorName, (ctx: CollectorContext) => Promise<void>> = {
  website: runWebsiteCollector,
  stack: runStackCollector,
  seo_geo: runSeoGeoCollector,
  dns_infra: runDnsInfraCollector,
  wayback: runWaybackCollector,
  apps: runAppsCollector,
  apple_ads: runAppleAdsCollector,
  hackernews: runHackerNewsCollector,
  jobs: runJobsCollector,
  ad_intel: runAdIntelCollector,
  meta_ads: runMetaAdsCollector,
};

async function runOne(name: CollectorName, ctx: CollectorContext): Promise<CollectorRun> {
  const t0 = Date.now();
  try {
    await RUNNERS[name](ctx);
    const evCount = ctx.store.items.filter(e => e.collector === name).length;
    const unkCount = ctx.store.unknowns.filter(u => u.collector === name).length;
    return {
      collector: name,
      status: evCount > 0 ? "ok" : unkCount > 0 ? "partial" : "skipped",
      durationMs: Date.now() - t0,
      evidenceCount: evCount,
      unknownCount: unkCount,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    ctx.store.unknown(name, name, `Collector error: ${msg}`);
    return {
      collector: name,
      status: "error",
      durationMs: Date.now() - t0,
      evidenceCount: ctx.store.items.filter(e => e.collector === name).length,
      unknownCount: ctx.store.unknowns.filter(u => u.collector === name).length,
      error: msg,
    };
  }
}

/** Orchestrates website discovery followed by 9 parallel zero-key collectors. */
export async function collectAll(input: string, opts: CollectOptions = {}): Promise<EvidenceBundle> {
  const target = parseTarget(input);
  const store = new EvidenceStore();
  const discovered = createEmptyDiscovered();
  if (opts.handles) {
    for (const [k, v] of Object.entries(opts.handles)) discovered.socials[k] = v;
  }
  const log = opts.log ?? (() => {});
  const ctx: CollectorContext = { target, store, discovered, log };

  const selected = opts.only?.length ? new Set<CollectorName>(["website", ...opts.only]) : new Set<CollectorName>(COLLECTORS);
  const runs: CollectorRun[] = [];

  if (selected.has("website")) {
    log(`→ website (${target.url})`);
    runs.push(await runOne("website", ctx));
  }

  const parallel = COLLECTORS.filter(c => c !== "website" && selected.has(c));
  if (parallel.length) {
    log(`→ running ${parallel.length} collectors in parallel…`);
    const parallelRuns = await Promise.all(parallel.map(c => runOne(c, ctx)));
    runs.push(...parallelRuns);
  }

  const harness = loadHarness();
  const { homepageHtml: _omit, ...publicDiscovered } = discovered;
  const scorecard = buildScorecard(store.items, store.unknowns);

  return {
    tool: { name: "rem", version: TOOL_VERSION },
    harness: { version: harness.version, sha: harness.sha },
    target,
    generatedAt: new Date().toISOString(),
    brand: target.brand,
    discovered: publicDiscovered,
    scorecard,
    evidence: store.items,
    unknowns: store.unknowns,
    content: store.contentItems,
    securityFlags: store.securityFlags,
    collectors: runs,
  };
}
