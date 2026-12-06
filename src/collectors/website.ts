import { parse as parseHtml } from "node-html-parser";
import { clip } from "../core/evidence.js";
import { safeFetch } from "../core/http.js";
import type { CollectorContext } from "./context.js";

export interface ExtractedWebsiteFacts {
  title: string;
  metaDescription: string;
  h1: string[];
  h2: string[];
  ctas: string[];
  wordCount: number;
  jsonLdTypes: string[];
  founderNames: string[];
  socials: Record<string, string>;
  appStoreIds: string[];
  playStoreIds: string[];
  atsUrls: string[];
  gtmIds: string[];
  outboundLinks: string[];
  internalPaths: string[];
  logos: string[];
  hasPricingLink: boolean;
  hasDemoOrSales: boolean;
  hasAffiliateLink: boolean;
  hasFreePlanOrTrial: boolean;
  hasCommunityLink: boolean;
  pricingModels: string[];
  salesSignals: string[];
}

const SOCIAL_PATTERNS: Array<[string, RegExp]> = [
  ["x", /^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/([a-zA-Z0-9_]{1,30})(?:[/?#]|$)/i],
  ["tiktok", /^https?:\/\/(?:www\.)?tiktok\.com\/@([a-zA-Z0-9_.]{1,40})(?:[/?#]|$)/i],
  ["instagram", /^https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9_.]{1,40})(?:[/?#]|$)/i],
  ["youtube", /^https?:\/\/(?:www\.)?youtube\.com\/(@[a-zA-Z0-9_.-]+|channel\/[a-zA-Z0-9_-]+|c\/[a-zA-Z0-9_.-]+)/i],
  ["linkedin", /^https?:\/\/(?:www\.)?linkedin\.com\/company\/([a-zA-Z0-9_-]+)/i],
  ["github", /^https?:\/\/(?:www\.)?github\.com\/([a-zA-Z0-9_-]+)(?:[/?#]|$)/i],
];

const KEY_PAGE_CANDIDATES = [
  "/pricing",
  "/about",
  "/customers",
  "/affiliates",
  "/partners",
  "/demo",
  "/integrations",
  "/alternatives",
  "/careers",
  "/jobs",
  "/changelog",
];

function uniqueStrings(arr: string[], limit = 30): string[] {
  return [...new Set(arr.map(s => s.trim()).filter(Boolean))].slice(0, limit);
}

function collapseRepeatedText(text: string): string {
  const s = clip(text, 300);
  const m = s.match(/^(.{8,}?)\1+$/);
  return m?.[1] ? m[1].trim() : s;
}

/** Pure HTML parser extracting positioning, CTAs, JSON-LD entities, socials, app links, and funnel signals. */
export function extractWebsiteFacts(html: string, baseUrl: string): ExtractedWebsiteFacts {
  const root = parseHtml(html);
  const title = clip(root.querySelector("title")?.text ?? "", 160);
  const metaDescription = clip(
    root.querySelector('meta[name="description"]')?.getAttribute("content") ??
      root.querySelector('meta[property="og:description"]')?.getAttribute("content") ??
      "",
    280,
  );
  const h1 = uniqueStrings(root.querySelectorAll("h1").map(el => collapseRepeatedText(el.text)), 5);
  const h2 = uniqueStrings(root.querySelectorAll("h2").map(el => collapseRepeatedText(el.text)), 12);

  const ctaTexts = root
    .querySelectorAll("a, button")
    .map(el => clip(el.text, 60))
    .filter(t => t.length >= 2 && t.length <= 45 && !/^https?:\/\//i.test(t) && !/^skip to (?:main )?content/i.test(t));
  const ctas = uniqueStrings(ctaTexts, 20);

  const bodyText = clip(root.querySelector("body")?.text ?? root.text, 20000);
  const wordCount = bodyText ? bodyText.split(/\s+/).filter(Boolean).length : 0;

  const jsonLdTypes: string[] = [];
  const founderNames: string[] = [];
  for (const s of root.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const parsed = JSON.parse(s.text) as unknown;
      const walk = (node: unknown) => {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) {
          node.forEach(walk);
          return;
        }
        const obj = node as Record<string, unknown>;
        if (typeof obj["@type"] === "string") jsonLdTypes.push(obj["@type"]);
        if (Array.isArray(obj["@type"])) {
          for (const t of obj["@type"]) if (typeof t === "string") jsonLdTypes.push(t);
        }
        const founder = obj.founder ?? obj.founders;
        if (founder) {
          const arr = Array.isArray(founder) ? founder : [founder];
          for (const f of arr) {
            if (typeof f === "string") founderNames.push(f);
            else if (f && typeof f === "object" && typeof (f as Record<string, unknown>).name === "string") {
              founderNames.push(String((f as Record<string, unknown>).name));
            }
          }
        }
        for (const v of Object.values(obj)) walk(v);
      };
      walk(parsed);
    } catch {
      // ignore invalid JSON-LD
    }
  }

  const socials: Record<string, string> = {};
  const appStoreIds: string[] = [];
  const playStoreIds: string[] = [];
  const atsUrls: string[] = [];
  const outboundLinks: string[] = [];
  const internalPaths: string[] = [];

  let baseHost = "";
  try {
    baseHost = new URL(baseUrl).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    // ignore
  }

  let hasPricingLink = false;
  let hasAffiliateLink = false;
  let hasCommunityLink = false;

  for (const a of root.querySelectorAll("a[href]")) {
    const href = (a.getAttribute("href") ?? "").trim();
    if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) continue;
    let abs = href;
    try {
      abs = new URL(href, baseUrl).toString();
    } catch {
      continue;
    }

    const low = abs.toLowerCase();
    for (const [platform, re] of SOCIAL_PATTERNS) {
      const m = abs.match(re);
      if (m && m[1] && !["share", "intent", "home", "search", "watch"].includes(m[1].toLowerCase())) {
        socials[platform] ??= m[1];
      }
    }

    const appM = low.match(/apps\.apple\.com\/[^"']*\/id(\d{5,})/);
    if (appM?.[1]) appStoreIds.push(appM[1]);

    const playM = abs.match(/play\.google\.com\/store\/apps\/details\?[^#]*id=([a-zA-Z0-9._]+)/i);
    if (playM?.[1]) playStoreIds.push(playM[1]);

    if (/boards\.greenhouse\.io\/|jobs\.ashbyhq\.com\/|jobs\.lever\.co\//i.test(low)) {
      atsUrls.push(abs);
    }
    if (/discord\.gg\/|discord\.com\/invite\/|slack\.com\/|\/community\b|\/forum\b/i.test(low)) {
      hasCommunityLink = true;
    }
    if (/\/pricing\b/i.test(low)) hasPricingLink = true;
    if (/\/affiliates?\b|\/partners?\b|\/referral\b/i.test(low)) hasAffiliateLink = true;

    try {
      const linkUrl = new URL(abs);
      const linkHost = linkUrl.hostname.replace(/^www\./, "").toLowerCase();
      if (baseHost && (linkHost === baseHost || linkHost.endsWith(`.${baseHost}`))) {
        internalPaths.push(linkUrl.pathname);
      } else {
        outboundLinks.push(abs);
      }
    } catch {
      // ignore
    }
  }

  const logos: string[] = [];
  for (const sel of ['link[rel="apple-touch-icon"]', 'link[rel="icon"]', 'meta[property="og:image"]']) {
    const el = root.querySelector(sel);
    const val = el?.getAttribute("href") ?? el?.getAttribute("content");
    if (val) {
      try {
        logos.push(new URL(val, baseUrl).toString());
      } catch {
        // ignore
      }
    }
  }

  const gtmIds = uniqueStrings(
    [...html.matchAll(/['"](GTM-[A-Z0-9]{4,})['"]|googletagmanager\.com\/gtm\.js\?id=(GTM-[A-Z0-9]{4,})/g)].map(
      m => m[1] ?? m[2] ?? "",
    ),
    10,
  );

  const lowerText = bodyText.toLowerCase();
  const hasFreePlanOrTrial = /\b(free plan|start free|get started free|free tier|free forever|14-day free trial|7-day free trial|free trial|sign up free)\b/i.test(
    lowerText,
  );
  const salesSignals: string[] = [];
  if (/\b(book a demo|request a demo|schedule a demo)\b/i.test(lowerText)) salesSignals.push("book_demo");
  if (/\b(contact sales|talk to sales)\b/i.test(lowerText)) salesSignals.push("contact_sales");
  if (/\b(enterprise plan|custom pricing|request pricing)\b/i.test(lowerText)) salesSignals.push("enterprise_custom");
  const hasDemoOrSales = salesSignals.length > 0;

  const pricingModels: string[] = [];
  if (/\bper\s+(?:user|seat|member)\b|\/\s*(?:user|seat)\b/i.test(lowerText)) pricingModels.push("per_seat");
  if (/\b(usage[- ]based|pay as you go|per\s+1,?000|credits?)\b/i.test(lowerText)) pricingModels.push("usage_or_credits");
  if (/\b(freemium|free plan|free tier)\b/i.test(lowerText)) pricingModels.push("freemium");

  return {
    title,
    metaDescription,
    h1,
    h2,
    ctas,
    wordCount,
    jsonLdTypes: uniqueStrings(jsonLdTypes, 15),
    founderNames: uniqueStrings(founderNames, 10),
    socials,
    appStoreIds: uniqueStrings(appStoreIds, 5),
    playStoreIds: uniqueStrings(playStoreIds, 5),
    atsUrls: uniqueStrings(atsUrls, 5),
    gtmIds,
    outboundLinks: uniqueStrings(outboundLinks, 40),
    internalPaths: uniqueStrings(internalPaths, 80),
    logos: uniqueStrings(logos, 6),
    hasPricingLink,
    hasDemoOrSales,
    hasAffiliateLink,
    hasFreePlanOrTrial,
    hasCommunityLink,
    pricingModels,
    salesSignals,
  };
}

/** Collects homepage + up to 6 key internal pages and populates ctx.discovered. */
export async function runWebsiteCollector(ctx: CollectorContext): Promise<void> {
  if (ctx.target.appStoreId || ctx.target.playStoreId) {
    if (ctx.target.appStoreId) ctx.discovered.appStoreIds.push(ctx.target.appStoreId);
    if (ctx.target.playStoreId) ctx.discovered.playStoreIds.push(ctx.target.playStoreId);
    ctx.store.unknown(
      "website",
      "website",
      "Input is an app store link; website scan skipped unless brand domain is provided directly",
      ctx.target.url,
    );
    return;
  }

  const res = await safeFetch(ctx.target.url, { timeoutMs: 12_000 });
  if (!res.ok) {
    ctx.store.unknown("website", "website", `Homepage returned HTTP ${res.status}`, ctx.target.url);
    return;
  }

  ctx.store.scanText("website", res.text, res.url);
  ctx.discovered.homepageHtml = res.text;
  ctx.discovered.homepageUrl = res.url;

  const facts = extractWebsiteFacts(res.text, res.url);
  ctx.discovered.title = facts.title;
  ctx.discovered.h1 = facts.h1[0];
  ctx.discovered.ctas = facts.ctas;
  ctx.discovered.socials = { ...facts.socials, ...ctx.discovered.socials };
  ctx.discovered.appStoreIds.push(...facts.appStoreIds);
  ctx.discovered.playStoreIds.push(...facts.playStoreIds);
  ctx.discovered.atsUrls.push(...facts.atsUrls);
  ctx.discovered.gtmIds.push(...facts.gtmIds);
  ctx.discovered.outboundLinks.push(...facts.outboundLinks);
  ctx.discovered.founderNames.push(...facts.founderNames);
  ctx.discovered.logos.push(...facts.logos);

  ctx.store.observe(
    "website",
    `Homepage positioning: "${facts.h1[0] || facts.title || ctx.target.domain}"`,
    {
      title: facts.title,
      metaDescription: facts.metaDescription,
      h1: facts.h1,
      h2: facts.h2,
      ctas: facts.ctas,
      wordCount: facts.wordCount,
      jsonLdTypes: facts.jsonLdTypes,
      socials: facts.socials,
      appStoreIds: facts.appStoreIds,
      playStoreIds: facts.playStoreIds,
      founderNames: facts.founderNames,
      logos: facts.logos,
    },
    res.url,
  );

  // Fetch up to 6 key internal pages in parallel for deeper pricing, affiliate, community, and hiring signals
  const origin = new URL(res.url).origin;
  const candidatePaths = KEY_PAGE_CANDIDATES.filter(
    p => facts.internalPaths.some(ip => ip.toLowerCase().startsWith(p)) || ["/pricing", "/about", "/demo"].includes(p),
  ).slice(0, 6);

  let hasPricingPage = facts.hasPricingLink;
  let hasFreePlanOrTrial = facts.hasFreePlanOrTrial;
  let hasDemoOrSales = facts.hasDemoOrSales;
  let hasAffiliatePage = facts.hasAffiliateLink;
  let hasCommunityLinks = facts.hasCommunityLink;
  const salesSignals = new Set(facts.salesSignals);
  const pricingModels = new Set(facts.pricingModels);
  const pagesChecked: string[] = [];

  const subResults = await Promise.allSettled(
    candidatePaths.map(p => safeFetch(`${origin}${p}`, { timeoutMs: 7_000, maxBytes: 1024 * 1024 })),
  );
  for (let i = 0; i < subResults.length; i++) {
    const r = subResults[i]!;
    if (r.status !== "fulfilled" || !r.value.ok) continue;
    const subUrl = r.value.url;
    pagesChecked.push(subUrl);
    ctx.store.scanText("website", r.value.text, subUrl);
    const subFacts = extractWebsiteFacts(r.value.text, subUrl);
    const lowPath = new URL(subUrl).pathname.toLowerCase();
    if (lowPath.includes("pricing")) hasPricingPage = true;
    if (lowPath.includes("affiliate") || lowPath.includes("partner")) hasAffiliatePage = true;
    if (subFacts.hasFreePlanOrTrial) hasFreePlanOrTrial = true;
    if (subFacts.hasDemoOrSales) hasDemoOrSales = true;
    if (subFacts.hasAffiliateLink) hasAffiliatePage = true;
    if (subFacts.hasCommunityLink) hasCommunityLinks = true;
    for (const s of subFacts.salesSignals) salesSignals.add(s);
    for (const pm of subFacts.pricingModels) pricingModels.add(pm);
    for (const ats of subFacts.atsUrls) if (!ctx.discovered.atsUrls.includes(ats)) ctx.discovered.atsUrls.push(ats);
    for (const fn of subFacts.founderNames) if (!ctx.discovered.founderNames.includes(fn)) ctx.discovered.founderNames.push(fn);
    for (const [k, v] of Object.entries(subFacts.socials)) ctx.discovered.socials[k] ??= v;
  }

  ctx.discovered.hasPricingPage = hasPricingPage;
  ctx.discovered.hasFreePlanOrTrial = hasFreePlanOrTrial;
  ctx.discovered.hasDemoOrSales = hasDemoOrSales;
  ctx.discovered.hasAffiliatePage = hasAffiliatePage;
  ctx.discovered.hasCommunityLinks = hasCommunityLinks;

  ctx.store.observe(
    "website",
    "Pricing & offer signals",
    {
      hasPricingPage,
      hasFreePlanOrTrial,
      hasDemoOrSales,
      hasAffiliatePage,
      hasCommunityLinks,
      salesSignals: [...salesSignals],
      pricingModels: [...pricingModels],
      pagesChecked,
    },
    res.url,
  );
}
