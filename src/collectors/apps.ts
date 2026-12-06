import { clip } from "../core/evidence.js";
import { safeFetch, safeFetchJson } from "../core/http.js";
import { registrableDomain } from "../core/target.js";
import type { CollectorContext } from "./context.js";

interface ItunesApp {
  trackId: number;
  trackName: string;
  sellerName?: string;
  sellerUrl?: string;
  userRatingCount?: number;
  averageUserRating?: number;
  releaseDate?: string;
  currentVersionReleaseDate?: string;
  price?: number;
  bundleId?: string;
  trackViewUrl?: string;
}

/** Collects App Store (iTunes API) and Google Play listing signals without API keys. */
export async function runAppsCollector(ctx: CollectorContext): Promise<void> {
  let appId = ctx.target.appStoreId ?? ctx.discovered.appStoreIds[0];

  if (!appId && !ctx.target.playStoreId) {
    const searchData = await safeFetchJson<{ results?: ItunesApp[] }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(ctx.target.brand)}&entity=software&limit=5`,
      { timeoutMs: 7_000 },
    );
    const domain = ctx.target.domain.toLowerCase();
    const match = (searchData?.results ?? []).find(r => {
      if (r.sellerUrl) {
        try {
          return registrableDomain(new URL(r.sellerUrl).hostname) === domain;
        } catch {
          return false;
        }
      }
      return false;
    });
    if (match) appId = String(match.trackId);
  }

  if (appId) {
    const lookup = await safeFetchJson<{ results?: ItunesApp[] }>(
      `https://itunes.apple.com/lookup?id=${encodeURIComponent(appId)}`,
      { timeoutMs: 7_000 },
    );
    const app = lookup?.results?.[0];
    if (app) {
      const appUrl = app.trackViewUrl ?? `https://apps.apple.com/app/id${appId}`;
      const scanInput = [app.trackName, app.sellerName].filter(Boolean).join(" ");
      if (scanInput) ctx.store.scanText("apps", scanInput, appUrl);
      const safeName = clip(app.trackName, 160);
      ctx.store.observe(
        "apps",
        `App Store profile: ${safeName} (${app.userRatingCount ?? 0} ratings)`,
        {
          appId: String(app.trackId),
          name: safeName,
          ratingCount: app.userRatingCount ?? 0,
          averageRating: app.averageUserRating ? Math.round(app.averageUserRating * 100) / 100 : null,
          releaseDate: app.releaseDate ?? null,
          currentVersionReleaseDate: app.currentVersionReleaseDate ?? null,
          sellerName: app.sellerName ? clip(app.sellerName, 120) : null,
          price: app.price ?? 0,
          bundleId: app.bundleId ?? null,
        },
        appUrl,
      );
      if (!ctx.discovered.appStoreIds.includes(appId)) ctx.discovered.appStoreIds.push(appId);
    }
  }

  const playId = ctx.target.playStoreId ?? ctx.discovered.playStoreIds[0];
  if (playId) {
    const playUrl = `https://play.google.com/store/apps/details?id=${encodeURIComponent(playId)}&hl=en&gl=US`;
    try {
      const res = await safeFetch(playUrl, { timeoutMs: 7_000, maxBytes: 1024 * 1024 });
      if (res.ok) {
        const titleM = res.text.match(/<title>([^<]+)<\/title>/i);
        const installsM = res.text.match(/([\d,]+\+?)<\/div><div[^>]*>Downloads/i) ?? res.text.match(/(\d+(?:[.,]\d+)?[KMB]?\+)\s*Downloads/i);
        const ratingM = res.text.match(/Rated\s+([\d.]+)\s+stars/i);
        const rawTitle = titleM?.[1]?.replace(/\s*-\s*Apps on Google Play$/i, "").trim() ?? playId;
        ctx.store.scanText("apps", rawTitle, playUrl);
        ctx.store.observe(
          "apps",
          `Google Play profile: ${playId}`,
          {
            playId,
            title: clip(rawTitle, 160),
            installs: installsM?.[1] ?? "unknown",
            rating: ratingM?.[1] ? Number(ratingM[1]) : null,
          },
          playUrl,
        );
      }
    } catch {
      ctx.store.unknown("apps", "app_stores", `Google Play page fetch failed for ${playId}`, playUrl);
    }
  }

  if (!appId && !playId) {
    ctx.store.unknown(
      "apps",
      "app_stores",
      "No matching App Store or Google Play app confirmed via website links or iTunes domain match",
      `https://apps.apple.com/us/search?term=${encodeURIComponent(ctx.target.brand)}`,
    );
  }
}
