import type { ChannelScore, EvidenceBundle } from "./evidence.js";

export interface PlaybookSpec {
  schemaVersion: "1.0";
  brand: string;
  domain: string;
  generatedAt: string;
  harness: { version: string; sha: string };
  primaryEngines: ChannelScore[];
  entryOffer: {
    headline?: string;
    ctas: string[];
    hasPricingPage: boolean;
    hasFreePlanOrTrial: boolean;
    hasDemoOrSales: boolean;
    hasAffiliatePage: boolean;
  };
  detectedStackByCategory: Record<string, string[]>;
  seo: {
    totalUrls: number;
    programmaticFamilies: Array<{ pattern: string; count: number; sample: string[] }>;
    comparisonPages: number;
    marketingSubdomains: string[];
  };
  geo: {
    hasLlmsTxt: boolean;
    blockedBots: string[];
    allowedBots: string[];
  };
  hiringFocus: {
    provider?: string;
    totalOpenRoles: number;
    marketingRolesCount: number;
    breakdown: Record<string, number>;
  };
  topContentLinks: Array<{ platform: string; title: string; url: string }>;
  paidTransparency: {
    metaAds: {
      activeCount: number;
      winners60dCount: number;
      longestRunningDays: number;
      topHooks: string[];
      landingDomains: string[];
    } | null;
    appleEuAds: {
      totalAds: number;
      activeAds: number;
      countries: string[];
    } | null;
  };
  recommendedActions: Array<{
    priority: number;
    channel: string;
    action: string;
    evidenceIds: string[];
  }>;
  unknownsCount: number;
}

/** Converts an EvidenceBundle into a structured machine-readable Growth Spec (playbook.json). */
export function buildPlaybookSpec(bundle: EvidenceBundle): PlaybookSpec {
  const stackEv = bundle.evidence.find(e => e.collector === "stack");
  const sitemapEv = bundle.evidence.find(e => e.collector === "seo_geo" && e.title.startsWith("Sitemap structure"));
  const llmsEv = bundle.evidence.find(e => e.collector === "seo_geo" && e.title.startsWith("llms.txt"));
  const robotsEv = bundle.evidence.find(e => e.collector === "seo_geo" && e.title.startsWith("AI crawler stance"));
  const ctEv = bundle.evidence.find(e => e.collector === "dns_infra" && e.title.startsWith("Marketing subdomains"));
  const jobsEv = bundle.evidence.find(e => e.collector === "jobs");
  const metaAdsEv = bundle.evidence.find(e => e.collector === "meta_ads");
  const appleAdsEv = bundle.evidence.find(e => e.collector === "apple_ads");

  const metaTopAds = Array.isArray(metaAdsEv?.data.topAds)
    ? (metaAdsEv.data.topAds as Array<{ hook?: unknown; landingDomain?: unknown }>)
    : [];
  const metaTopAdvs = Array.isArray(metaAdsEv?.data.topAdvertisers)
    ? (metaAdsEv.data.topAdvertisers as Array<{ sampleHooks?: unknown[]; landingDomains?: unknown[] }>)
    : [];
  const metaTopHooks = [
    ...new Set([
      ...metaTopAds.map(a => (typeof a.hook === "string" ? a.hook.trim() : "")),
      ...metaTopAdvs.flatMap(a => (Array.isArray(a.sampleHooks) ? a.sampleHooks.map(h => (typeof h === "string" ? h.trim() : "")) : [])),
    ].filter(Boolean)),
  ].slice(0, 5);
  const metaLandingDomains = [
    ...new Set([
      ...metaTopAds.map(a => (typeof a.landingDomain === "string" ? a.landingDomain.trim() : "")),
      ...metaTopAdvs.flatMap(a => (Array.isArray(a.landingDomains) ? a.landingDomains.map(d => (typeof d === "string" ? d.trim() : "")) : [])),
    ].filter(Boolean)),
  ].slice(0, 10);

  const bots = (robotsEv?.data.bots as Record<string, string> | undefined) ?? {};
  const blockedBots = Object.entries(bots).filter(([, v]) => v === "blocked").map(([k]) => k);
  const allowedBots = Object.entries(bots).filter(([, v]) => v === "allowed").map(([k]) => k);

  const primaryEngines = bundle.scorecard
    .filter(c => c.status === "active" && c.strength >= 2)
    .sort((a, b) => b.strength - a.strength)
    .slice(0, 4);

  const actions: PlaybookSpec["recommendedActions"] = [];
  let prio = 1;
  for (const engine of primaryEngines) {
    actions.push({
      priority: prio++,
      channel: engine.channel,
      action: `Replicate or counter observed motion: ${engine.signal}`,
      evidenceIds: engine.evidence,
    });
  }
  if (!llmsEv?.data.hasLlmsTxt) {
    actions.push({
      priority: prio++,
      channel: "geo",
      action: "Publish /llms.txt and allow citation bots to capture an uncontested AI search wedge.",
      evidenceIds: llmsEv ? [llmsEv.id] : [],
    });
  }

  return {
    schemaVersion: "1.0",
    brand: bundle.brand,
    domain: bundle.target.domain,
    generatedAt: bundle.generatedAt,
    harness: bundle.harness,
    primaryEngines,
    entryOffer: {
      headline: bundle.discovered.h1,
      ctas: bundle.discovered.ctas,
      hasPricingPage: bundle.discovered.hasPricingPage,
      hasFreePlanOrTrial: bundle.discovered.hasFreePlanOrTrial,
      hasDemoOrSales: bundle.discovered.hasDemoOrSales,
      hasAffiliatePage: bundle.discovered.hasAffiliatePage,
    },
    detectedStackByCategory: (stackEv?.data.byCategory as Record<string, string[]> | undefined) ?? {},
    seo: {
      totalUrls: Number(sitemapEv?.data.totalUrls ?? 0),
      programmaticFamilies: (sitemapEv?.data.programmaticFamilies as Array<{ pattern: string; count: number; sample: string[] }> | undefined) ?? [],
      comparisonPages: Number(sitemapEv?.data.comparisonPages ?? 0),
      marketingSubdomains: (ctEv?.data.marketingSubdomains as string[] | undefined) ?? [],
    },
    geo: {
      hasLlmsTxt: Boolean(llmsEv?.data.hasLlmsTxt || llmsEv?.data.hasLlmsFullTxt),
      blockedBots,
      allowedBots,
    },
    hiringFocus: {
      provider: jobsEv?.data.provider ? String(jobsEv.data.provider) : undefined,
      totalOpenRoles: Number(jobsEv?.data.totalOpenRoles ?? 0),
      marketingRolesCount: Number(jobsEv?.data.marketingRolesCount ?? 0),
      breakdown: (jobsEv?.data.breakdown as Record<string, number> | undefined) ?? {},
    },
    topContentLinks: bundle.content.slice(0, 15).map(c => ({ platform: c.platform, title: c.title, url: c.url })),
    paidTransparency: {
      metaAds: metaAdsEv
        ? {
            activeCount: Number(metaAdsEv.data.activeCount ?? 0),
            winners60dCount: Number(metaAdsEv.data.winners60dCount ?? 0),
            longestRunningDays: Number(metaAdsEv.data.longestRunningDays ?? 0),
            topHooks: metaTopHooks,
            landingDomains: metaLandingDomains,
          }
        : null,
      appleEuAds:
        appleAdsEv && appleAdsEv.data.adsChecked !== false
          ? {
              totalAds: Number(appleAdsEv.data.totalAds ?? 0),
              activeAds: Number(appleAdsEv.data.activeAds ?? 0),
              countries: Array.isArray(appleAdsEv.data.countries)
                ? appleAdsEv.data.countries.filter((c): c is string => typeof c === "string")
                : [],
            }
          : null,
    },
    recommendedActions: actions,
    unknownsCount: bundle.unknowns.length,
  };
}
