import { clip } from "../core/evidence.js";
import { safeFetchJson } from "../core/http.js";
import type { CollectorContext } from "./context.js";

export interface JobClassification {
  totalOpenRoles: number;
  marketingRolesCount: number;
  breakdown: Record<string, number>;
  sampleMarketingTitles: string[];
}

const ROLE_RULES: Array<[string, RegExp]> = [
  ["paid_acquisition", /\b(paid|performance marketing|growth marketing|demand gen|media buyer|user acquisition|sem|ppc)\b/i],
  ["seo_content", /\b(seo|content|editorial|copywriter|social media|brand marketing|creative strategist|video producer)\b/i],
  ["sales_gtm", /\b(account executive|sdr|bdr|sales|solutions engineer|revenue operations|revops|partnerships|channel manager|gtm)\b/i],
  ["community_devrel", /\b(community|devrel|developer advocate|developer relations|evangelist|events|field marketing)\b/i],
  ["product_eng", /\b(engineer|developer|designer|product manager|data scientist|security|sre|devops)\b/i],
];

/** Pure job-title classifier surfacing growth/GTM hiring priorities without LLM inference. */
export function classifyJobTitles(titles: string[]): JobClassification {
  const breakdown: Record<string, number> = {
    paid_acquisition: 0,
    seo_content: 0,
    sales_gtm: 0,
    community_devrel: 0,
    product_eng: 0,
    other: 0,
  };
  const sampleMarketingTitles: string[] = [];

  for (const raw of titles) {
    const title = clip(raw, 120);
    if (!title) continue;
    let bucket = "other";
    for (const [name, re] of ROLE_RULES) {
      if (re.test(title)) {
        bucket = name;
        break;
      }
    }
    breakdown[bucket] = (breakdown[bucket] ?? 0) + 1;
    if (["paid_acquisition", "seo_content", "sales_gtm", "community_devrel"].includes(bucket) && sampleMarketingTitles.length < 15) {
      sampleMarketingTitles.push(title);
    }
  }

  const marketingRolesCount =
    (breakdown.paid_acquisition ?? 0) +
    (breakdown.seo_content ?? 0) +
    (breakdown.sales_gtm ?? 0) +
    (breakdown.community_devrel ?? 0);

  return {
    totalOpenRoles: titles.length,
    marketingRolesCount,
    breakdown,
    sampleMarketingTitles,
  };
}

interface AtsCandidate {
  provider: "greenhouse" | "ashby" | "lever";
  slug: string;
}

function parseAtsUrl(url: string): AtsCandidate | null {
  const gh = url.match(/boards\.greenhouse\.io\/([a-z0-9_-]+)/i);
  if (gh?.[1]) return { provider: "greenhouse", slug: gh[1] };
  const ashby = url.match(/jobs\.ashbyhq\.com\/([a-z0-9_-]+)/i);
  if (ashby?.[1]) return { provider: "ashby", slug: ashby[1] };
  const lever = url.match(/jobs\.lever\.co\/([a-z0-9_-]+)/i);
  if (lever?.[1]) return { provider: "lever", slug: lever[1] };
  return null;
}

async function fetchAtsTitles(c: AtsCandidate): Promise<{ boardUrl: string; titles: string[] } | null> {
  if (c.provider === "greenhouse") {
    const data = await safeFetchJson<{ jobs?: Array<{ title?: string }> }>(
      `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(c.slug)}/jobs`,
      { timeoutMs: 5_000 },
    );
    if (!data?.jobs) return null;
    return {
      boardUrl: `https://boards.greenhouse.io/${c.slug}`,
      titles: data.jobs.map(j => j.title ?? "").filter(Boolean),
    };
  }
  if (c.provider === "ashby") {
    const data = await safeFetchJson<{ jobs?: Array<{ title?: string }> }>(
      `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(c.slug)}`,
      { timeoutMs: 5_000 },
    );
    if (!data?.jobs) return null;
    return {
      boardUrl: `https://jobs.ashbyhq.com/${c.slug}`,
      titles: data.jobs.map(j => j.title ?? "").filter(Boolean),
    };
  }
  const data = await safeFetchJson<Array<{ text?: string }>>(
    `https://api.lever.co/v0/postings/${encodeURIComponent(c.slug)}?mode=json`,
    { timeoutMs: 5_000 },
  );
  if (!Array.isArray(data)) return null;
  return {
    boardUrl: `https://jobs.lever.co/${c.slug}`,
    titles: data.map(j => j.text ?? "").filter(Boolean),
  };
}

/** Collects public ATS job postings (Greenhouse, Ashby, Lever) to detect hiring-based growth motion. */
export async function runJobsCollector(ctx: CollectorContext): Promise<void> {
  if (ctx.target.appStoreId || ctx.target.playStoreId) return;

  const candidates: AtsCandidate[] = [];
  for (const url of ctx.discovered.atsUrls) {
    const parsed = parseAtsUrl(url);
    if (parsed) candidates.push(parsed);
  }
  if (!candidates.length && ctx.target.slug) {
    candidates.push(
      { provider: "ashby", slug: ctx.target.slug },
      { provider: "greenhouse", slug: ctx.target.slug },
      { provider: "lever", slug: ctx.target.slug },
    );
  }

  for (const cand of candidates) {
    const res = await fetchAtsTitles(cand);
    if (!res) continue;
    const summary = classifyJobTitles(res.titles);
    ctx.store.derive(
      "jobs",
      `Open growth & marketing roles (${summary.marketingRolesCount}/${summary.totalOpenRoles} via ${cand.provider})`,
      {
        provider: cand.provider,
        boardUrl: res.boardUrl,
        totalOpenRoles: summary.totalOpenRoles,
        marketingRolesCount: summary.marketingRolesCount,
        breakdown: summary.breakdown,
        sampleTitles: summary.sampleMarketingTitles,
      },
      res.boardUrl,
    );
    return;
  }

  ctx.store.unknown(
    "jobs",
    "hiring_growth",
    "No public Greenhouse, Ashby, or Lever job board discovered",
    `https://${ctx.target.domain}/careers`,
  );
}
