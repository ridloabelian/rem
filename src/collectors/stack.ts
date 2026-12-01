import { safeFetch } from "../core/http.js";
import type { CollectorContext } from "./context.js";

export type StackCategory =
  | "ads"
  | "analytics"
  | "attribution"
  | "testing"
  | "abm_sales"
  | "lifecycle"
  | "affiliate"
  | "commerce";

export interface StackSignature {
  name: string;
  category: StackCategory;
  patterns: RegExp[];
  idPattern?: RegExp;
}

export interface DetectedTool {
  name: string;
  category: StackCategory;
  ids: string[];
  source: "html" | "gtm" | "both";
}

export const STACK_SIGNATURES: StackSignature[] = [
  // Ads pixels
  { name: "Meta Pixel", category: "ads", patterns: [/connect\.facebook\.net\/[^"']*fbevents\.js/i, /\bfbq\(\s*['"]init['"]/i], idPattern: /fbq\(\s*['"]init['"]\s*,\s*['"](\d{8,20})['"]/gi },
  { name: "Google Ads", category: "ads", patterns: [/googleadservices\.com\/pagead\/conversion/i, /['"]AW-\d{6,}['"]/], idPattern: /(AW-\d{6,14})/g },
  { name: "TikTok Pixel", category: "ads", patterns: [/analytics\.tiktok\.com\/i18n\/pixel/i, /\bttq\.load\(/i], idPattern: /ttq\.load\(\s*['"]([A-Z0-9]{10,30})['"]/gi },
  { name: "LinkedIn Insight", category: "ads", patterns: [/snap\.licdn\.com\/li\.lms-analytics/i, /_linkedin_partner_id/i], idPattern: /_linkedin_partner_id\s*=\s*['"]?(\d{4,12})/gi },
  { name: "Reddit Pixel", category: "ads", patterns: [/redditstatic\.com\/ads\/pixel\.js/i, /\brdt\(\s*['"]init['"]/i] },
  { name: "X / Twitter Pixel", category: "ads", patterns: [/static\.ads-twitter\.com\/uwt\.js/i, /\btwq\(\s*['"]config['"]/i] },
  { name: "Microsoft Ads (UET)", category: "ads", patterns: [/bat\.bing\.com\/bat\.js/i] },
  { name: "Pinterest Tag", category: "ads", patterns: [/s\.pinimg\.com\/ct\/core\.js/i, /\bpintrk\(\s*['"]load['"]/i] },
  { name: "Snap Pixel", category: "ads", patterns: [/sc-static\.net\/scevent\.min\.js/i, /\bsnaptr\(\s*['"]init['"]/i] },
  { name: "Quora Pixel", category: "ads", patterns: [/a\.quora\.com\/qevents\.js/i] },

  // Analytics & Tag Management
  { name: "Google Tag Manager", category: "analytics", patterns: [/googletagmanager\.com\/gtm\.js/i, /['"]GTM-[A-Z0-9]{4,}['"]/], idPattern: /(GTM-[A-Z0-9]{4,12})/g },
  { name: "Google Analytics 4", category: "analytics", patterns: [/googletagmanager\.com\/gtag\/js\?id=G-/i, /['"]G-[A-Z0-9]{6,}['"]/], idPattern: /(G-[A-Z0-9]{6,14})/g },
  { name: "PostHog", category: "analytics", patterns: [/i\.posthog\.com/i, /us\.i\.posthog\.com/i, /app\.posthog\.com/i, /\bposthog\.init\(/i] },
  { name: "Segment", category: "analytics", patterns: [/cdn\.segment\.com\/analytics\.js/i] },
  { name: "Mixpanel", category: "analytics", patterns: [/cdn\.mxpnl\.com/i, /\bmixpanel\.init\(/i] },
  { name: "Amplitude", category: "analytics", patterns: [/cdn\.amplitude\.com/i, /\bamplitude\.getInstance/i] },
  { name: "Plausible", category: "analytics", patterns: [/plausible\.io\/js\/script/i] },
  { name: "Fathom", category: "analytics", patterns: [/cdn\.usefathom\.com/i] },
  { name: "Microsoft Clarity", category: "analytics", patterns: [/clarity\.ms\/tag/i] },
  { name: "Hotjar", category: "analytics", patterns: [/static\.hotjar\.com/i] },
  { name: "FullStory", category: "analytics", patterns: [/edge\.fullstory\.com/i, /fullstory\.com\/s\/fs\.js/i] },
  { name: "Heap", category: "analytics", patterns: [/cdn\.heapanalytics\.com/i] },
  { name: "RudderStack", category: "analytics", patterns: [/cdn\.rudderlabs\.com/i] },

  // Mobile Attribution
  { name: "AppsFlyer", category: "attribution", patterns: [/onelink\.me/i, /appsflyer\.com/i] },
  { name: "Adjust", category: "attribution", patterns: [/app\.adjust\.com/i, /adj\.st/i] },
  { name: "Branch", category: "attribution", patterns: [/cdn\.branch\.io/i, /app\.link\//i] },

  // A/B Testing & Experimentation
  { name: "Optimizely", category: "testing", patterns: [/cdn\.optimizely\.com/i] },
  { name: "VWO", category: "testing", patterns: [/dev\.visualwebsiteoptimizer\.com/i] },
  { name: "Statsig", category: "testing", patterns: [/statsigapi\.net/i, /cdn\.statsig\.com/i] },
  { name: "GrowthBook", category: "testing", patterns: [/cdn\.growthbook\.io/i] },
  { name: "LaunchDarkly", category: "testing", patterns: [/app\.launchdarkly\.com/i, /ldclient/i] },
  { name: "AB Tasty", category: "testing", patterns: [/try\.abtasty\.com/i] },
  { name: "Convert", category: "testing", patterns: [/cdn-\d+\.convertexperiments\.com/i] },

  // ABM / Visitor ID / Sales-Led
  { name: "RB2B", category: "abm_sales", patterns: [/ddwl4m2hdecbv\.cloudfront\.net/i, /rb2b\.com/i] },
  { name: "Warmly", category: "abm_sales", patterns: [/warmly\.ai/i, /getwarmly/i] },
  { name: "Koala", category: "abm_sales", patterns: [/cdn\.getkoala\.com/i] },
  { name: "Clearbit Reveal", category: "abm_sales", patterns: [/reveal\.clearbit\.com/i, /tag\.clearbitscripts\.com/i] },
  { name: "6sense", category: "abm_sales", patterns: [/j\.6sc\.co/i] },
  { name: "Demandbase", category: "abm_sales", patterns: [/tag\.demandbase\.com/i] },
  { name: "Chili Piper", category: "abm_sales", patterns: [/js\.chilipiper\.com/i] },
  { name: "Calendly", category: "abm_sales", patterns: [/assets\.calendly\.com/i] },

  // Lifecycle / Email / Support
  { name: "HubSpot", category: "lifecycle", patterns: [/js\.hs-scripts\.com/i, /js\.hsforms\.net/i] },
  { name: "Intercom", category: "lifecycle", patterns: [/widget\.intercom\.io/i, /js\.intercomcdn\.com/i] },
  { name: "Customer.io", category: "lifecycle", patterns: [/assets\.customer\.io/i] },
  { name: "Klaviyo", category: "lifecycle", patterns: [/static\.klaviyo\.com/i] },
  { name: "Braze", category: "lifecycle", patterns: [/js\.appboycdn\.com/i, /sdk\.iad-\d+\.braze\.com/i] },
  { name: "Crisp", category: "lifecycle", patterns: [/client\.crisp\.chat/i] },
  { name: "Zendesk", category: "lifecycle", patterns: [/static\.zdassets\.com/i] },

  // Affiliate / Referral
  { name: "Rewardful", category: "affiliate", patterns: [/r\.wdfl\.co/i] },
  { name: "PartnerStack", category: "affiliate", patterns: [/partnerstack\.com\/[^"']*\.js/i, /ps\.partnerstack\.com/i] },
  { name: "FirstPromoter", category: "affiliate", patterns: [/cdn\.firstpromoter\.com/i] },
  { name: "Tolt", category: "affiliate", patterns: [/cdn\.tolt\.io/i] },
  { name: "Dub", category: "affiliate", patterns: [/dubcdn\.com\/analytics/i] },
  { name: "Impact", category: "affiliate", patterns: [/d\.impactradius-event\.com/i] },

  // Commerce / Attribution
  { name: "Shopify", category: "commerce", patterns: [/cdn\.shopify\.com/i] },
  { name: "Stripe", category: "commerce", patterns: [/js\.stripe\.com/i] },
  { name: "Paddle", category: "commerce", patterns: [/cdn\.paddle\.com/i] },
  { name: "Lemon Squeezy", category: "commerce", patterns: [/assets\.lemonsqueezy\.com/i] },
  { name: "Triple Whale", category: "commerce", patterns: [/api\.triplewhale\.com/i] },
];

function extractIds(pattern: RegExp | undefined, text: string): string[] {
  if (!pattern) return [];
  const re = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`);
  const found = new Set<string>();
  for (const m of text.matchAll(re)) {
    const id = m[1] ?? m[0];
    if (id) found.add(id);
  }
  return [...found].slice(0, 8);
}

/** Pure detector scanning homepage HTML and optional fetched GTM container JS payloads. */
export function detectStack(html: string, gtmScripts: string[] = []): {
  tools: DetectedTool[];
  byCategory: Record<string, string[]>;
} {
  const combinedGtm = gtmScripts.join("\n");
  const tools: DetectedTool[] = [];
  const byCategory: Record<string, string[]> = {};

  for (const sig of STACK_SIGNATURES) {
    const inHtml = sig.patterns.some(re => re.test(html));
    const inGtm = combinedGtm.length > 0 && sig.patterns.some(re => re.test(combinedGtm));
    if (!inHtml && !inGtm) continue;

    const ids = [
      ...new Set([...extractIds(sig.idPattern, html), ...extractIds(sig.idPattern, combinedGtm)]),
    ];
    const source: DetectedTool["source"] = inHtml && inGtm ? "both" : inGtm ? "gtm" : "html";
    tools.push({ name: sig.name, category: sig.category, ids, source });
    byCategory[sig.category] ??= [];
    byCategory[sig.category]!.push(sig.name);
  }

  return { tools, byCategory };
}

/** Inspects homepage HTML and recursively fetches public GTM containers to uncover hidden pixels/SDKs. */
export async function runStackCollector(ctx: CollectorContext): Promise<void> {
  const html = ctx.discovered.homepageHtml;
  if (!html) {
    ctx.store.unknown("stack", "tech_stack", "Homepage HTML unavailable for pixel/martech scanning");
    return;
  }

  const gtmIds = [
    ...new Set([
      ...ctx.discovered.gtmIds,
      ...[...html.matchAll(/['"](GTM-[A-Z0-9]{4,12})['"]/g)].map(m => m[1]!),
    ]),
  ].slice(0, 3);

  const gtmPayloads: string[] = [];
  const gtmContainersFetched: string[] = [];

  for (const id of gtmIds) {
    try {
      const gtmRes = await safeFetch(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`, {
        timeoutMs: 6_000,
        maxBytes: 1500 * 1024,
      });
      if (gtmRes.ok && gtmRes.text.length > 50) {
        gtmPayloads.push(gtmRes.text);
        gtmContainersFetched.push(id);
      }
    } catch {
      // ignore unreachable GTM
    }
  }

  const { tools, byCategory } = detectStack(html, gtmPayloads);
  ctx.store.observe(
    "stack",
    `Detected martech & pixels (${tools.length} tools${gtmContainersFetched.length ? `, incl. GTM ${gtmContainersFetched.join(", ")}` : ""})`,
    {
      tools,
      byCategory,
      gtmContainersFetched,
    },
    ctx.discovered.homepageUrl ?? ctx.target.url,
  );
}
