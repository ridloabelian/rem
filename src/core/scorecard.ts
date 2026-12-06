import type { ChannelScore, Evidence, Unknown } from "./evidence.js";

function findEvidence(evidence: Evidence[], collector: string, titlePrefix?: string): Evidence[] {
  return evidence.filter(e => e.collector === collector && (!titlePrefix || e.title.startsWith(titlePrefix)));
}

/** Computes a deterministic 15-channel marketing scorecard purely from collected evidence and unknowns. */
export function buildScorecard(evidence: Evidence[], unknowns: Unknown[]): ChannelScore[] {
  const rows: ChannelScore[] = [];
  const websitePricing = findEvidence(evidence, "website", "Pricing & offer signals")[0];
  const websiteHome = findEvidence(evidence, "website", "Homepage positioning:")[0];
  const stackEv = findEvidence(evidence, "stack")[0];
  const sitemapEv = findEvidence(evidence, "seo_geo", "Sitemap structure")[0];
  const robotsEv = findEvidence(evidence, "seo_geo", "AI crawler stance")[0];
  const llmsEv = findEvidence(evidence, "seo_geo", "llms.txt")[0];
  const dnsEv = findEvidence(evidence, "dns_infra", "DNS email")[0];
  const ctEv = findEvidence(evidence, "dns_infra", "Marketing subdomains")[0];
  const waybackEv = findEvidence(evidence, "wayback")[0];
  const appStoreEv = findEvidence(evidence, "apps", "App Store profile")[0];
  const playStoreEv = findEvidence(evidence, "apps", "Google Play profile")[0];
  const metaAdsEv = findEvidence(evidence, "meta_ads")[0];
  const appleAdsEv = findEvidence(evidence, "apple_ads")[0];
  const hnEv = findEvidence(evidence, "hackernews")[0];
  const jobsEv = findEvidence(evidence, "jobs")[0];
  const adIntelEv = findEvidence(evidence, "ad_intel")[0];

  const byCat = (stackEv?.data.byCategory as Record<string, string[]> | undefined) ?? {};

  // 0. Paid Meta Ads Library
  if (metaAdsEv) {
    const active = Number(metaAdsEv.data.activeCount ?? 0);
    const total = Number(metaAdsEv.data.totalSampled ?? 0);
    const winners60 = Number(metaAdsEv.data.winners60dCount ?? 0);
    const longest = Number(metaAdsEv.data.longestRunningDays ?? 0);
    rows.push({
      channel: "paid_meta",
      status: active > 0 ? "active" : "none",
      strength: winners60 > 0 || active >= 10 ? 3 : active > 0 ? 2 : 0,
      signal:
        active > 0
          ? `${active} active Meta ads in sample (${winners60} running 60d+, longest ${longest}d)`
          : `0 active Meta ads found in sample (${total} checked)`,
      evidence: [metaAdsEv.id],
    });
  } else {
    rows.push({
      channel: "paid_meta",
      status: "unknown",
      strength: 0,
      signal: unknowns.find(u => u.collector === "meta_ads")?.reason ?? "Meta Ad Library unverified in zero-key run",
      evidence: [],
    });
  }

  // 1. Paid Apple Search Ads
  if (appleAdsEv) {
    const adsChecked = appleAdsEv.data.adsChecked !== false;
    const total = Number(appleAdsEv.data.totalAds ?? 0);
    const active = Number(appleAdsEv.data.activeAds ?? 0);
    if (!adsChecked) {
      rows.push({
        channel: "paid_apple",
        status: "unknown",
        strength: 0,
        signal:
          unknowns.find(u => u.collector === "apple_ads" && u.channel === "paid_apple")?.reason ??
          "Apple Search Ads EU ads check unavailable",
        evidence: [appleAdsEv.id],
      });
    } else {
      const countries = Array.isArray(appleAdsEv.data.countries) ? (appleAdsEv.data.countries as string[]) : [];
      const countryNote = countries.length ? ` across ${countries.length} EU countries` : "";
      rows.push({
        channel: "paid_apple",
        status: active > 0 ? "active" : total > 0 ? "signal_only" : "none",
        strength: active >= 20 ? 3 : active > 0 ? 2 : total > 0 ? 1 : 0,
        signal:
          active > 0
            ? `${active} active EU App Store ads in last 30d (${total} total${countryNote}; non-EU unknown)`
            : total > 0
              ? `${total} historical EU App Store ads in repository (0 active in last 30d; non-EU unknown)`
              : "No App Store ads observed in EU Ad Repository (non-EU regions unknown)",
        evidence: [appleAdsEv.id],
      });
    }
  } else {
    rows.push({
      channel: "paid_apple",
      status: "unknown",
      strength: 0,
      signal:
        unknowns.find(u => u.collector === "apple_ads" && u.channel === "paid_apple")?.reason ??
        "Apple Search Ads EU check skipped or unavailable",
      evidence: [],
    });
  }

  // 2. Paid Ad Pixels & Attribution
  const adPixels = [...(byCat.ads ?? []), ...(byCat.attribution ?? [])];
  if (stackEv && adPixels.length > 0) {
    const evIds = [stackEv.id, ...(adIntelEv ? [adIntelEv.id] : [])];
    rows.push({
      channel: "paid_pixels",
      status: "signal_only",
      strength: adPixels.length >= 3 ? 2 : 1,
      signal: `Pixels/SDKs installed (${adPixels.join(", ")}); confirms tracking intent, check ad libraries for active spend`,
      evidence: evIds,
    });
  } else {
    rows.push({
      channel: "paid_pixels",
      status: "unknown",
      strength: 0,
      signal: stackEv
        ? "No client-side ad pixels observed (server-side tracking or ad libraries may still be active)"
        : "Tech stack not scanned",
      evidence: stackEv ? [stackEv.id] : [],
    });
  }

  // 3. SEO
  if (sitemapEv) {
    const urls = Number(sitemapEv.data.totalUrls ?? 0);
    const families = Array.isArray(sitemapEv.data.programmaticFamilies) ? sitemapEv.data.programmaticFamilies.length : 0;
    const recent90 = Number(sitemapEv.data.updatedLast90d ?? 0);
    const comp = Number(sitemapEv.data.comparisonPages ?? 0);
    const strength: 0 | 1 | 2 | 3 = urls >= 500 || families >= 2 || comp >= 5 ? 3 : urls >= 50 ? 2 : urls > 0 ? 1 : 0;
    const evIds = [sitemapEv.id, ...(ctEv ? [ctEv.id] : [])];
    rows.push({
      channel: "seo",
      status: urls > 0 ? "active" : "unknown",
      strength,
      signal:
        urls > 0
          ? `${urls} sitemap URLs, ${families} programmatic families, ${comp} comparison URLs, ${recent90} updated in 90d`
          : "No sitemap URLs discovered; check organic search manually",
      evidence: evIds,
    });
  } else {
    rows.push({ channel: "seo", status: "unknown", strength: 0, signal: "Sitemap unavailable", evidence: [] });
  }

  // 4. GEO (AI Search Readiness)
  if (llmsEv || robotsEv) {
    const hasLlms = Boolean(llmsEv?.data.hasLlmsTxt || llmsEv?.data.hasLlmsFullTxt);
    const allowed = Number(robotsEv?.data.allowedCount ?? 0);
    const blocked = Number(robotsEv?.data.blockedCount ?? 0);
    const evIds = [llmsEv?.id, robotsEv?.id].filter((x): x is string => Boolean(x));
    const strength: 0 | 1 | 2 | 3 = hasLlms && blocked === 0 ? 3 : hasLlms || allowed > 0 ? 2 : blocked > 0 ? 1 : 0;
    rows.push({
      channel: "geo",
      status: hasLlms || robotsEv ? "active" : "unknown",
      strength,
      signal: `${hasLlms ? "llms.txt published" : "no llms.txt"}; AI crawlers: ${allowed} explicitly allowed, ${blocked} blocked`,
      evidence: evIds,
    });
  } else {
    rows.push({ channel: "geo", status: "unknown", strength: 0, signal: "GEO signals unavailable", evidence: [] });
  }

  // 5. Email / Lifecycle
  const emailProviders = (dnsEv?.data.emailProviders as string[] | undefined) ?? [];
  const lifecycleTools = byCat.lifecycle ?? [];
  if (emailProviders.length > 0 || lifecycleTools.length > 0) {
    const evIds = [dnsEv?.id, stackEv?.id].filter((x): x is string => Boolean(x));
    const merged = [...new Set([...lifecycleTools, ...emailProviders])];
    rows.push({
      channel: "email_lifecycle",
      status: "active",
      strength: merged.length >= 2 ? 2 : 1,
      signal: `Email & lifecycle stack observed: ${merged.join(", ")}`,
      evidence: evIds,
    });
  } else {
    rows.push({
      channel: "email_lifecycle",
      status: "unknown",
      strength: 0,
      signal: "No client-side lifecycle scripts or marketing ESP records observed",
      evidence: [dnsEv?.id, stackEv?.id].filter((x): x is string => Boolean(x)),
    });
  }

  // 6. Hacker News Launches
  if (hnEv) {
    const hits = Number(hnEv.data.totalHits ?? 0);
    const best = Number(hnEv.data.bestPoints ?? 0);
    const showHn = Number(hnEv.data.showHnCount ?? 0);
    rows.push({
      channel: "launches_hn",
      status: hits > 0 ? "active" : "none",
      strength: best >= 150 || hits >= 20 ? 3 : best >= 30 || hits >= 5 ? 2 : hits > 0 ? 1 : 0,
      signal:
        hits > 0
          ? `${hits} HN stories (${showHn} Show HN), best ${best} points`
          : "No domain-matched Hacker News stories found",
      evidence: [hnEv.id],
    });
  } else {
    rows.push({ channel: "launches_hn", status: "unknown", strength: 0, signal: "Hacker News check failed", evidence: [] });
  }

  // 7. App Stores
  if (appStoreEv || playStoreEv) {
    const ratings = Number(appStoreEv?.data.ratingCount ?? 0);
    const avg = appStoreEv?.data.averageRating;
    const evIds = [appStoreEv?.id, playStoreEv?.id].filter((x): x is string => Boolean(x));
    rows.push({
      channel: "app_stores",
      status: "active",
      strength: ratings >= 1000 ? 3 : ratings >= 100 ? 2 : 1,
      signal: appStoreEv
        ? `App Store: ${String(appStoreEv.data.name ?? "")} (${ratings} ratings${avg ? `, ${avg}★` : ""})`
        : `Google Play listing detected (${String(playStoreEv?.data.playId ?? "")})`,
      evidence: evIds,
    });
  } else {
    rows.push({
      channel: "app_stores",
      status: "unknown",
      strength: 0,
      signal: "No mobile app listing confirmed on App Store or Google Play",
      evidence: [],
    });
  }

  // 8. Sales-Led Motion
  if (websitePricing) {
    const hasDemo = Boolean(websitePricing.data.hasDemoOrSales);
    const hasFree = Boolean(websitePricing.data.hasFreePlanOrTrial);
    rows.push({
      channel: "sales_led",
      status: hasDemo ? "active" : "none",
      strength: hasDemo && !hasFree ? 3 : hasDemo ? 2 : 0,
      signal: hasDemo
        ? hasFree
          ? "Hybrid PLG + sales-led (free plan/trial alongside demo/contact sales CTAs)"
          : "Sales-led motion (demo/contact sales CTAs without free self-serve plan)"
        : "Self-serve funnel detected without explicit sales/demo gates",
      evidence: [websitePricing.id],
    });
  } else {
    rows.push({ channel: "sales_led", status: "unknown", strength: 0, signal: "Website pricing/CTA scan unavailable", evidence: [] });
  }

  // 9. Affiliate / Referral
  const affTools = byCat.affiliate ?? [];
  const hasAffPage = Boolean(websitePricing?.data.hasAffiliatePage);
  if (affTools.length > 0 || hasAffPage) {
    const evIds = [websitePricing?.id, stackEv?.id].filter((x): x is string => Boolean(x));
    rows.push({
      channel: "affiliate",
      status: "active",
      strength: affTools.length > 0 && hasAffPage ? 3 : 2,
      signal: `Affiliate/partner presence observed (${[...affTools, ...(hasAffPage ? ["affiliate/partner page"] : [])].join(", ")})`,
      evidence: evIds,
    });
  } else {
    rows.push({
      channel: "affiliate",
      status: "unknown",
      strength: 0,
      signal: "No public affiliate link or affiliate SDK detected on scanned pages",
      evidence: [websitePricing?.id].filter((x): x is string => Boolean(x)),
    });
  }

  // 10. ABM / Outbound Visitor ID
  const abmTools = byCat.abm_sales ?? [];
  if (abmTools.length > 0) {
    rows.push({
      channel: "abm_outbound",
      status: "active",
      strength: abmTools.length >= 2 ? 3 : 2,
      signal: `Visitor-ID / ABM tooling detected: ${abmTools.join(", ")}`,
      evidence: [stackEv!.id],
    });
  } else {
    rows.push({
      channel: "abm_outbound",
      status: "unknown",
      strength: 0,
      signal: "No client-side visitor-ID / ABM scripts observed",
      evidence: stackEv ? [stackEv.id] : [],
    });
  }

  // 11. CRO / Experimentation
  const expTools = byCat.testing ?? [];
  if (expTools.length > 0) {
    rows.push({
      channel: "experimentation",
      status: "active",
      strength: 2,
      signal: `A/B testing & experimentation stack detected: ${expTools.join(", ")}`,
      evidence: [stackEv!.id],
    });
  } else {
    rows.push({
      channel: "experimentation",
      status: "unknown",
      strength: 0,
      signal: "No client-side A/B testing script detected",
      evidence: stackEv ? [stackEv.id] : [],
    });
  }

  // 12. Growth Hiring Signals
  if (jobsEv) {
    const mktCount = Number(jobsEv.data.marketingRolesCount ?? 0);
    const totalRoles = Number(jobsEv.data.totalOpenRoles ?? 0);
    rows.push({
      channel: "hiring_growth",
      status: mktCount > 0 ? "active" : totalRoles > 0 ? "none" : "unknown",
      strength: mktCount >= 5 ? 3 : mktCount >= 2 ? 2 : mktCount > 0 ? 1 : 0,
      signal: `${mktCount} open growth/GTM roles out of ${totalRoles} total (${String(jobsEv.data.provider ?? "ATS")})`,
      evidence: [jobsEv.id],
    });
  } else {
    rows.push({
      channel: "hiring_growth",
      status: "unknown",
      strength: 0,
      signal: "No public Greenhouse/Lever/Ashby board confirmed",
      evidence: [],
    });
  }

  // 13. Community
  const subs = (ctEv?.data.marketingSubdomains as string[] | undefined) ?? [];
  const hasCommSub = subs.some(s => /^(community|forum|discuss|discord)\./i.test(s));
  const hasCommLinks = Boolean(websitePricing?.data.hasCommunityLinks);
  if (hasCommSub || hasCommLinks) {
    const evIds = [websitePricing?.id, ctEv?.id].filter((x): x is string => Boolean(x));
    rows.push({
      channel: "community",
      status: "active",
      strength: hasCommSub && hasCommLinks ? 2 : 1,
      signal: `Community surface detected (${[...(hasCommLinks ? ["community/Discord/Slack links"] : []), ...(hasCommSub ? ["community subdomain"] : [])].join(", ")})`,
      evidence: evIds,
    });
  } else {
    rows.push({
      channel: "community",
      status: "unknown",
      strength: 0,
      signal: "No owned community link or subdomain detected",
      evidence: [],
    });
  }

  // 14. Positioning History
  if (waybackEv) {
    const snaps = Array.isArray(waybackEv.data.snapshots) ? waybackEv.data.snapshots.length : 0;
    const pivoted = Boolean(waybackEv.data.pivoted);
    const evIds = [waybackEv.id, ...(websiteHome ? [websiteHome.id] : [])];
    rows.push({
      channel: "positioning_history",
      status: snaps >= 2 ? "active" : "unknown",
      strength: pivoted ? 2 : snaps >= 2 ? 1 : 0,
      signal: pivoted
        ? `Positioning evolved across ${snaps} Wayback snapshots ("${String(waybackEv.data.earliestH1 ?? "")}" -> "${String(waybackEv.data.latestH1 ?? "")}")`
        : `${snaps} Wayback snapshots analyzed with consistent headline`,
      evidence: evIds,
    });
  } else {
    rows.push({ channel: "positioning_history", status: "unknown", strength: 0, signal: "Wayback snapshots unavailable", evidence: [] });
  }

  return rows;
}
