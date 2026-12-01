import type { CollectorContext } from "./context.js";

export interface UtmAndTokenReport {
  utmLinks: string[];
  appleTokens: Array<{ url: string; ppid?: string; ct?: string; pt?: string }>;
}

/** Pure link parser extracting UTM campaign parameters and Apple App Store campaign tokens (ppid/ct/pt). */
export function extractUtmAndAppleTokens(urls: string[]): UtmAndTokenReport {
  const utmLinks: string[] = [];
  const appleTokens: Array<{ url: string; ppid?: string; ct?: string; pt?: string }> = [];

  for (const raw of urls) {
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      continue;
    }
    const hasUtm = ["utm_source", "utm_medium", "utm_campaign", "utm_content"].some(k => u.searchParams.has(k));
    if (hasUtm) utmLinks.push(raw);

    if (u.hostname.toLowerCase().includes("apps.apple.com")) {
      const ppid = u.searchParams.get("ppid") ?? undefined;
      const ct = u.searchParams.get("ct") ?? undefined;
      const pt = u.searchParams.get("pt") ?? undefined;
      if (ppid || ct || pt) {
        appleTokens.push({ url: raw, ...(ppid ? { ppid } : {}), ...(ct ? { ct } : {}), ...(pt ? { pt } : {}) });
      }
    }
  }

  return {
    utmLinks: [...new Set(utmLinks)].slice(0, 20),
    appleTokens: appleTokens.slice(0, 10),
  };
}

/** Audits outbound attribution parameters and builds manual-check links for ad libraries & social channels. */
export async function runAdIntelCollector(ctx: CollectorContext): Promise<void> {
  const forensics = extractUtmAndAppleTokens(ctx.discovered.outboundLinks);
  if (forensics.utmLinks.length || forensics.appleTokens.length) {
    ctx.store.observe(
      "ad_intel",
      `Outbound UTM & App Store attribution forensics (${forensics.utmLinks.length} UTM links, ${forensics.appleTokens.length} Apple tokens)`,
      { ...forensics },
      ctx.discovered.homepageUrl ?? ctx.target.url,
    );
  }

  const q = encodeURIComponent(ctx.target.brand);
  const d = encodeURIComponent(ctx.target.domain);

  ctx.store.unknown(
    "ad_intel",
    "paid_meta",
    "Meta Ad Library requires interactive browser check or external collector in zero-key mode",
    `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&q=${q}`,
  );
  ctx.store.unknown(
    "ad_intel",
    "paid_google",
    "Google Ads Transparency Center requires interactive browser check in zero-key mode",
    `https://adstransparency.google.com/?domain=${d}`,
  );
  ctx.store.unknown(
    "ad_intel",
    "paid_linkedin",
    "LinkedIn Ad Library requires interactive browser check in zero-key mode",
    `https://www.linkedin.com/ad-library/search?keyword=${q}`,
  );
  ctx.store.unknown(
    "ad_intel",
    "reddit_community",
    "Reddit organic/affiliated brand mentions require manual or authenticated search",
    `https://www.reddit.com/search/?q=${q}`,
  );
  ctx.store.unknown(
    "ad_intel",
    "organic_social_metrics",
    "Follower counts and video view velocity require platform login or optional social adapter",
    ctx.discovered.socials.x
      ? `https://x.com/${ctx.discovered.socials.x}`
      : `https://www.google.com/search?q=${q}+site:tiktok.com+OR+site:x.com+OR+site:youtube.com`,
  );
}
