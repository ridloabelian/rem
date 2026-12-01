import { describe, expect, it } from "vitest";
import { extractUtmAndAppleTokens } from "../src/collectors/ad-intel.js";
import { analyzeDnsRecords } from "../src/collectors/dns-infra.js";
import { classifyJobTitles } from "../src/collectors/jobs.js";
import { analyzeSitemapUrls, parseRobotsAiStance, parseSitemapUrls } from "../src/collectors/seo-geo.js";
import { detectStack } from "../src/collectors/stack.js";
import { extractWebsiteFacts } from "../src/collectors/website.js";
import { parseTarget } from "../src/core/target.js";

describe("target parser", () => {
  it("handles bare domains, multi-part TLDs, App Store, and Google Play links", () => {
    const t1 = parseTarget("linear.app");
    expect(t1.domain).toBe("linear.app");
    expect(t1.brand).toBe("Linear");

    const t2 = parseTarget("https://app.company.co.id/pricing");
    expect(t2.domain).toBe("company.co.id");

    const t3 = parseTarget("https://apps.apple.com/us/app/cal-ai/id6480417616");
    expect(t3.appStoreId).toBe("6480417616");
    expect(t3.brand).toBe("Cal Ai");

    const t4 = parseTarget("https://play.google.com/store/apps/details?id=com.example.tracker");
    expect(t4.playStoreId).toBe("com.example.tracker");
  });
});

describe("website & stack parsers", () => {
  it("extracts positioning, JSON-LD founders, socials, ATS links, and funnel signals", () => {
    const html = `
      <html>
        <head>
          <title>Acme Flow — Modern Analytics</title>
          <meta name="description" content="Product analytics for fast teams." />
          <script type="application/ld+json">{"@type":"Organization","founder":{"name":"Ada Lovelace"}}</script>
          <script>fbq('init', '123456789012');</script>
        </head>
        <body>
          <h1><span>Ship faster with real-time funnels</span><span>Ship faster with real-time funnels</span></h1>
          <a href="#main">Skip to content →</a>
          <a href="/pricing">Pricing</a>
          <a href="/affiliates">Partners</a>
          <a href="https://x.com/acmeflow">X</a>
          <a href="https://boards.greenhouse.io/acmeflow">Careers</a>
          <a href="https://apps.apple.com/us/app/acme/id987654321?ppid=abc123&ct=homepage">iOS App</a>
          <button>Start free trial</button>
          <button>Book a demo</button>
          <p>Per seat pricing starts at $15.</p>
        </body>
      </html>
    `;
    const facts = extractWebsiteFacts(html, "https://acmeflow.io");
    expect(facts.h1).toEqual(["Ship faster with real-time funnels"]);
    expect(facts.founderNames).toEqual(["Ada Lovelace"]);
    expect(facts.socials.x).toBe("acmeflow");
    expect(facts.appStoreIds).toEqual(["987654321"]);
    expect(facts.atsUrls).toEqual(["https://boards.greenhouse.io/acmeflow"]);
    expect(facts.hasFreePlanOrTrial).toBe(true);
    expect(facts.hasDemoOrSales).toBe(true);
    expect(facts.hasAffiliateLink).toBe(true);
    expect(facts.pricingModels).toContain("per_seat");

    const gtmPayload = `var x = "AW-987654321"; var rb = "cdn.getkoala.com";`;
    const stack = detectStack(html, [gtmPayload]);
    const names = stack.tools.map(t => t.name);
    expect(names).toContain("Meta Pixel");
    expect(names).toContain("Google Ads");
    expect(names).toContain("Koala");
    const googleAds = stack.tools.find(t => t.name === "Google Ads");
    expect(googleAds?.source).toBe("gtm");
    expect(googleAds?.ids).toContain("AW-987654321");
  });
});

describe("seo & geo parsers", () => {
  it("parses AI bot rules in robots.txt and programmatic URL families in sitemaps", () => {
    const robots = `
      User-agent: GPTBot
      Disallow: /

      User-agent: PerplexityBot
      Allow: /

      Sitemap: https://acmeflow.io/sitemap.xml
    `;
    const stance = parseRobotsAiStance(robots);
    expect(stance.bots.GPTBot).toBe("blocked");
    expect(stance.bots.PerplexityBot).toBe("allowed");
    expect(stance.sitemaps).toEqual(["https://acmeflow.io/sitemap.xml"]);

    const now = Date.parse("2026-12-01T00:00:00Z");
    const xml = `
      <urlset>
        <url><loc>https://acmeflow.io/integrations/slack</loc><lastmod>2026-11-20</lastmod></url>
        <url><loc>https://acmeflow.io/integrations/github</loc><lastmod>2026-11-21</lastmod></url>
        <url><loc>https://acmeflow.io/integrations/jira</loc></url>
        <url><loc>https://acmeflow.io/integrations/linear</loc></url>
        <url><loc>https://acmeflow.io/integrations/notion</loc></url>
        <url><loc>https://acmeflow.io/compare/acmeflow-vs-mixpanel</loc></url>
      </urlset>
    `;
    const parsed = parseSitemapUrls(xml);
    expect(parsed.isIndex).toBe(false);
    expect(parsed.urls).toHaveLength(6);

    const analysis = analyzeSitemapUrls(parsed.urls, now);
    expect(analysis.totalUrls).toBe(6);
    expect(analysis.programmaticFamilies[0]?.pattern).toBe("/integrations/{slug}");
    expect(analysis.programmaticFamilies[0]?.count).toBe(5);
    expect(analysis.comparisonPages).toBe(1);
    expect(analysis.updatedLast30d).toBe(2);
  });
});

describe("dns, jobs & attribution parsers", () => {
  it("identifies email providers, job buckets, and attribution tokens", () => {
    const dns = analyzeDnsRecords(
      [["v=spf1 include:_spf.google.com include:customeriomail.com ~all"], ["google-site-verification=abc"]],
      [{ exchange: "aspmx.l.google.com", priority: 1 }],
    );
    expect(dns.emailProviders).toContain("Google Workspace");
    expect(dns.emailProviders).toContain("Customer.io");
    expect(dns.verifications).toContain("google-site-verification");

    const jobs = classifyJobTitles([
      "Senior Performance Marketing Manager",
      "Technical SEO Lead",
      "Enterprise Account Executive",
      "Staff Backend Engineer",
    ]);
    expect(jobs.marketingRolesCount).toBe(3);
    expect(jobs.breakdown.paid_acquisition).toBe(1);
    expect(jobs.breakdown.seo_content).toBe(1);
    expect(jobs.breakdown.sales_gtm).toBe(1);
    expect(jobs.breakdown.product_eng).toBe(1);

    const forensics = extractUtmAndAppleTokens([
      "https://acmeflow.io/?utm_source=meta&utm_campaign=retargeting",
      "https://apps.apple.com/us/app/acme/id123456?ppid=cpp1&ct=hero",
    ]);
    expect(forensics.utmLinks).toHaveLength(1);
    expect(forensics.appleTokens[0]?.ppid).toBe("cpp1");
  });
});
