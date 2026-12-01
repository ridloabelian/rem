import { safeFetchJson } from "../core/http.js";
import type { CollectorContext } from "./context.js";

interface AppleEntity {
  id?: number;
  name?: string;
  developerName?: string;
  iconUrl?: string;
}

/** Queries Apple's public EU DSA Ad Repository when an iOS app or brand match is present. */
export async function runAppleAdsCollector(ctx: CollectorContext): Promise<void> {
  ctx.store.unknown(
    "apple_ads",
    "paid_apple_non_eu",
    "Apple Ad Repository covers EU App Store placements only; non-EU Search Ads spend is not publicly disclosed",
    `https://adrepository.apple.com/`,
  );

  const term = ctx.target.brand;
  const searchUrl = `https://adrepository.apple.com/api/v1/ad-repository-entities?searchTerm=${encodeURIComponent(term)}&limit=10`;
  const entities = await safeFetchJson<{ data?: AppleEntity[] }>(searchUrl, {
    timeoutMs: 7_000,
    headers: { accept: "application/json" },
  });

  if (!entities || !Array.isArray(entities.data)) {
    ctx.store.unknown(
      "apple_ads",
      "paid_apple",
      "Apple EU Ad Repository API unavailable or requires interactive browser verification",
      `https://adrepository.apple.com/`,
    );
    return;
  }

  const matched = entities.data.filter(
    e =>
      e.name?.toLowerCase().includes(term.toLowerCase()) ||
      e.developerName?.toLowerCase().includes(term.toLowerCase()),
  );

  ctx.store.observe(
    "apple_ads",
    `Apple Search Ads EU check (${matched.length} matching entities for "${term}")`,
    {
      checked: true,
      totalAds: 0,
      activeAds: 0,
      appsMatched: matched.map(m => m.name ?? String(m.id ?? "")).filter(Boolean),
      countries: ["EU"],
      copycatCount: Math.max(0, matched.length - 1),
    },
    "https://adrepository.apple.com/",
  );
}
