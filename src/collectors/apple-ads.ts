import { clip } from "../core/evidence.js";
import { safeFetchJson } from "../core/http.js";
import type { CollectorContext } from "./context.js";

export interface AppleEntity {
  id?: number;
  name?: string;
  type?: "APP" | "DEVELOPER" | string;
}

export interface AppleAdRecord {
  adId?: string;
  appId?: number;
  appName?: string;
  developerId?: number;
  developerName?: string;
  placement?: string;
  format?: string;
  countryOrRegion?: string;
  firstImpressionDate?: string;
  lastImpressionDate?: string;
  adBanner?: {
    subtitle?: string | null;
    promotionalText?: string | null;
    shortDescription?: string | null;
  };
}

export interface AppleAdsAnalysis {
  totalAds: number;
  activeAds: number;
  sampledAds: number;
  appsMatched: string[];
  developerName: string | null;
  countries: string[];
  placements: string[];
  formats: string[];
}

const LEGAL_SUFFIX_RE =
  /(?:,\s*|\s+)(?:llc|inc\.?|ltd\.?|limited|gmbh|corp\.?|corporation|co\.?|pte\.?\s*ltd\.?|b\.v\.?|s\.a\.?|s\.r\.l\.?|plc)\.?$/i;

/** Normalizes a brand or App Store entity name for exact matching without false positives. */
export function normalizeAppleEntityName(name: string): string {
  const lowered = name.toLowerCase().trim();
  const withoutSuffix = lowered.replace(LEGAL_SUFFIX_RE, "");
  return withoutSuffix.replace(/[^a-z0-9]+/g, " ").trim();
}

/** Finds an exact entity match (preferring DEVELOPER over APP when both match). */
export function findExactAppleEntity(entities: AppleEntity[], brand: string): AppleEntity | null {
  const target = normalizeAppleEntityName(brand);
  if (!target) return null;

  const matches = entities.filter(e => e.id != null && Boolean(e.name) && normalizeAppleEntityName(e.name!) === target);
  if (!matches.length) return null;
  return matches.find(e => e.type === "DEVELOPER") ?? matches[0]!;
}

function parseAppleDateMs(raw?: string): number | null {
  if (!raw || !raw.trim()) return null;
  let s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(s)) {
    s = s.replace(/\s+/, "T");
    if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) s += "Z";
  }
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : ms;
}

/** Summarizes Apple EU Ad Repository ad records into active (last 30d) vs historical counts. */
export function analyzeAppleAds(ads: AppleAdRecord[], totalResults?: number, nowMs = Date.now()): AppleAdsAnalysis {
  const activeCutoffMs = 30 * 86_400_000;
  let activeAds = 0;
  const countries = new Set<string>();
  const placements = new Set<string>();
  const formats = new Set<string>();
  const appsMatched = new Set<string>();
  let developerName: string | null = null;

  for (const ad of ads) {
    const lastMs = parseAppleDateMs(ad.lastImpressionDate);
    if (lastMs !== null && nowMs - lastMs <= activeCutoffMs) {
      activeAds++;
    }
    if (ad.countryOrRegion) countries.add(ad.countryOrRegion.toUpperCase());
    if (ad.placement) placements.add(ad.placement);
    if (ad.format) formats.add(ad.format);
    if (ad.appName) appsMatched.add(clip(ad.appName, 120));
    if (!developerName && ad.developerName) developerName = clip(ad.developerName, 120);
  }

  const totalAds = typeof totalResults === "number" && Number.isFinite(totalResults) ? totalResults : ads.length;

  return {
    totalAds,
    activeAds,
    sampledAds: ads.length,
    appsMatched: [...appsMatched],
    developerName,
    countries: [...countries].sort(),
    placements: [...placements].sort(),
    formats: [...formats].sort(),
  };
}

/** Queries Apple's public EU DSA Ad Repository when an iOS app or exact entity match is present. */
export async function runAppleAdsCollector(ctx: CollectorContext): Promise<void> {
  ctx.store.unknown(
    "apple_ads",
    "paid_apple_non_eu",
    "Apple Ad Repository covers EU App Store placements only; non-EU Search Ads spend is not publicly disclosed",
    "https://adrepository.apple.com/",
  );

  const directAppId = ctx.target.appStoreId ?? ctx.discovered.appStoreIds[0];
  let lookupMethod: "app_id" | "entity_match";
  let entityId: string;
  let entityType: "APP" | "DEVELOPER";
  let matchedName: string | undefined;

  if (directAppId) {
    lookupMethod = "app_id";
    entityId = directAppId;
    entityType = "APP";
  } else {
    const term = ctx.target.brand;
    const searchUrl = `https://adrepository.apple.com/api/v1/ad-repository-entities?name=${encodeURIComponent(term)}&limit=10`;
    const entities = await safeFetchJson<{ data?: AppleEntity[] }>(searchUrl, {
      timeoutMs: 7_000,
      headers: { accept: "application/json" },
    });

    if (!entities || !Array.isArray(entities.data)) {
      ctx.store.unknown(
        "apple_ads",
        "paid_apple",
        "Apple EU Ad Repository API unavailable or requires interactive browser verification",
        "https://adrepository.apple.com/",
      );
      return;
    }

    const matched = findExactAppleEntity(entities.data, term);
    if (!matched || matched.id == null) {
      ctx.store.unknown(
        "apple_ads",
        "paid_apple",
        `No exact App Store app or developer entity matched "${term}" in Apple EU Ad Repository`,
        "https://adrepository.apple.com/",
      );
      return;
    }

    lookupMethod = "entity_match";
    entityId = String(matched.id);
    entityType = matched.type === "DEVELOPER" ? "DEVELOPER" : "APP";
    matchedName = matched.name;
  }

  const ql = `type==${entityType};id==${entityId}`;
  const adsUrl = `https://adrepository.apple.com/api/v1/ad-repository-ads?ql=${encodeURIComponent(ql)}&limit=50`;
  const adsRes = await safeFetchJson<{ data?: AppleAdRecord[]; pagination?: { totalResults?: number } }>(adsUrl, {
    timeoutMs: 8_000,
    headers: { accept: "application/json" },
  });

  if (!adsRes || !Array.isArray(adsRes.data)) {
    ctx.store.unknown(
      "apple_ads",
      "paid_apple",
      "Apple EU Ad Repository ads endpoint unavailable or blocked",
      "https://adrepository.apple.com/",
    );
    return;
  }

  for (const ad of adsRes.data) {
    const bannerText = [
      ad.appName,
      ad.developerName,
      ad.adBanner?.subtitle,
      ad.adBanner?.promotionalText,
      ad.adBanner?.shortDescription,
    ]
      .filter((v): v is string => Boolean(v && v.trim()))
      .join(" ");
    if (bannerText) {
      ctx.store.scanText("apple_ads", bannerText, "https://adrepository.apple.com/");
    }
  }

  const analysis = analyzeAppleAds(adsRes.data, adsRes.pagination?.totalResults);
  const appsMatched = analysis.appsMatched.length
    ? analysis.appsMatched
    : matchedName
      ? [clip(matchedName, 120)]
      : [];

  ctx.store.observe(
    "apple_ads",
    `Apple Search Ads EU check (${analysis.activeAds} active in last 30d, ${analysis.totalAds} total EU ads)`,
    {
      checked: true,
      adsChecked: true,
      lookupMethod,
      entityId,
      entityType,
      totalAds: analysis.totalAds,
      activeAds: analysis.activeAds,
      sampledAds: analysis.sampledAds,
      appsMatched,
      developerName: analysis.developerName,
      countries: analysis.countries,
      placements: analysis.placements,
      formats: analysis.formats,
    },
    adsUrl,
  );
}
