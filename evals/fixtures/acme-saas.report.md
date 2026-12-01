# How Acme Saas gets customers

**One-line verdict:** A hybrid PLG + enterprise growth engine anchored by 230 programmatic SEO pages, AI-search readiness (`llms.txt`), and ABM visitor de-anonymization [E1, E2, E3, E4, E5].

## TL;DR
- **Programmatic SEO + comparison wedge:** 420 sitemap URLs include 90 `/integrations/{slug}` pages, 140 `/templates/{slug}` pages, and 12 comparison pages driving bottom-of-funnel demand [E4].
- **AI Search (GEO) friendly:** Publishes `/llms.txt` while explicitly allowing 3 AI crawlers and blocking zero in `robots.txt` [E5, E6].
- **Hybrid PLG + ABM conversion:** Combines a self-serve free tier (`Start free`) with enterprise `Book a demo` flows backed by RB2B visitor identification [E1, E2, E3].
- **GTM hiring reinforcement:** 4 of 18 open Greenhouse roles focus on SEO/content (2) and sales GTM (2), aligning with the observed inbound-to-sales loop [E8].

## Channel scorecard

| Channel | Status | Strength | What we saw | Evidence |
|---|---|---|---|---|
| SEO | active | ●●● | 420 sitemap URLs, 2 programmatic families, 12 comparison URLs | [E4] |
| AI Search (GEO) | active | ●●● | llms.txt published; 3 AI crawlers allowed, 0 blocked | [E5] [E6] |
| Sales-Led Motion | active | ●●○ | Hybrid PLG + sales-led (`Start free` + `Book a demo`) | [E1] [E2] |
| Paid · Pixels & Attribution | signal_only | ●●○ | Meta Pixel, Google Ads, LinkedIn Insight via HTML + GTM | [E3] |
| Growth Hiring | active | ●●○ | 4/18 open roles in SEO/content & sales GTM | [E8] |

## The engine
Acme Saas likely acquires high-intent organic traffic via programmatic integration and template directories [E4], converts individuals on a free plan [E2], and routes high-intent company visitors identified by RB2B into demo pipelines [E3, E8].

## Paid
Meta Pixel, Google Ads, and LinkedIn Insight are installed across the site and `GTM-ABC1234` container, indicating multi-channel paid tracking readiness [E3]. Active ad creatives and budget levels remain unverified in zero-key mode and require manual inspection in Meta Ad Library.

## SEO
The XML sitemap indexes 420 URLs with 45 updated in the last 90 days [E4]. Two programmatic families (`/integrations/{slug}` with 90 pages and `/templates/{slug}` with 140 pages) plus 12 comparison URLs anchor search capture, supported by `/llms.txt` and open `robots.txt` crawler rules [E4, E5, E6].

## Tech stack
Frontend and GTM instrumentation includes Customer.io for lifecycle messaging, Rewardful for affiliate tracking, RB2B for B2B visitor identification, and three major paid ad pixels [E3].

## Funnel
Homepage positioning targets lean operations teams (`"Automate customer ops for lean teams"`) with dual CTAs (`Start free` and `Book a demo`), backed by dedicated pricing and affiliate pages [E1, E2].

## Hiring & community
Hacker News yielded 8 domain-matched stories including 2 Show HN launches peaking at 210 points [E7], while Greenhouse shows 4 active GTM hires split evenly between SEO/content and sales [E8].

## Steal this playbook
1. Launch a dual-CTA homepage pairing a zero-friction free plan with a `Book a demo` enterprise path [E1, E2].
2. Build at least 90 `/integrations/{slug}` pages covering your top ecosystem connectors [E4].
3. Ship 100+ `/templates/{slug}` workflow pages updated on a 90-day refresh cadence [E4].
4. Publish 10–15 competitor comparison pages to capture bottom-of-funnel switch intent [E4].
5. Publish `/llms.txt` and allow citation bots in `robots.txt` to capture AI-search visibility [E5, E6].
6. Instrument RB2B or equivalent visitor-ID + Rewardful affiliate tracking alongside core ad pixels [E3].

## Unknowns & how to check
- **paid_meta** (`ad_intel`): Meta Ad Library active creatives and longevity are unverified in zero-key mode → <https://www.facebook.com/ads/library/?q=Acme%20Saas>
