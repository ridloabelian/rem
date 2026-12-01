import { describe, expect, it } from "vitest";
import { diffRuns } from "../src/core/diff.js";
import { type EvidenceBundle, EvidenceStore } from "../src/core/evidence.js";
import { loadHarness } from "../src/core/harness.js";
import { buildPlaybookSpec } from "../src/core/playbook-spec.js";
import { buildScorecard } from "../src/core/scorecard.js";
import { parseTarget } from "../src/core/target.js";
import { validateReport } from "../src/report/validate.js";

function makeSampleBundle(): EvidenceBundle {
  const store = new EvidenceStore();
  store.observe("website", 'Homepage positioning: "Build fast"', { h1: ["Build fast"], ctas: ["Start free"] }, "https://acme.io");
  store.observe("website", "Pricing & offer signals", { hasPricingPage: true, hasFreePlanOrTrial: true, hasDemoOrSales: false, hasAffiliatePage: false, hasCommunityLinks: false });
  store.observe("stack", "Detected martech & pixels (2 tools)", { tools: [{ name: "Meta Pixel", category: "ads", ids: ["111"], source: "html" }], byCategory: { ads: ["Meta Pixel"] } });
  store.derive("seo_geo", "Sitemap structure (120 URLs, 1 programmatic families)", { totalUrls: 120, programmaticFamilies: [{ pattern: "/templates/{slug}", count: 40, sample: ["/templates/a"] }], comparisonPages: 4, updatedLast90d: 12 });
  store.unknown("ad_intel", "paid_meta", "Meta Ad Library requires interactive check", "https://www.facebook.com/ads/library/?q=Acme");

  const h = loadHarness();
  const scorecard = buildScorecard(store.items, store.unknowns);
  return {
    tool: { name: "rem", version: "0.1.0" },
    harness: { version: h.version, sha: h.sha },
    target: parseTarget("acme.io"),
    generatedAt: "2026-12-01T00:00:00.000Z",
    brand: "Acme",
    discovered: {
      ctas: ["Start free"],
      socials: {},
      appStoreIds: [],
      playStoreIds: [],
      atsUrls: [],
      gtmIds: [],
      outboundLinks: [],
      hasPricingPage: true,
      hasDemoOrSales: false,
      hasAffiliatePage: false,
      hasFreePlanOrTrial: true,
      hasCommunityLinks: false,
      founderNames: [],
      logos: [],
    },
    scorecard,
    evidence: store.items,
    unknowns: store.unknowns,
    content: [],
    securityFlags: [],
    collectors: [],
  };
}

describe("scorecard, validator, diff & playbook spec", () => {
  it("never marks missing sources as 'none' and preserves cited evidence IDs", () => {
    const bundle = makeSampleBundle();
    const meta = bundle.scorecard.find(c => c.channel === "paid_meta");
    expect(meta?.status).toBe("unknown");
    const apple = bundle.scorecard.find(c => c.channel === "paid_apple");
    expect(apple?.status).toBe("unknown");
    const seo = bundle.scorecard.find(c => c.channel === "seo");
    expect(seo?.status).toBe("active");
    expect(seo?.evidence).toEqual(["E4"]);
  });

  it("marks paid_meta active when meta_ads evidence is present", () => {
    const bundle = makeSampleBundle();
    bundle.evidence.push({
      id: "E6",
      observedAt: "2026-12-01T00:00:00.000Z",
      collector: "meta_ads",
      kind: "observation",
      title: "Meta Ad Library sample (5 active in 5 sampled)",
      data: { totalSampled: 5, activeCount: 5, winners60dCount: 2, longestRunningDays: 75 },
    });
    const card = buildScorecard(bundle.evidence, bundle.unknowns);
    const meta = card.find(c => c.channel === "paid_meta");
    expect(meta?.status).toBe("active");
    expect(meta?.strength).toBe(3);
    expect(meta?.evidence).toEqual(["E6"]);
  });

  it("flags dangling citations, invented spend, and missing required sections", () => {
    const bundle = makeSampleBundle();
    const badReport = `# How Acme gets customers\n\n## TL;DR\n- Bad claim [E99]\n\n## Paid\nThey spend $50k/mo ad spend on Meta [E3].`;
    const res = validateReport(badReport, bundle);
    expect(res.ok).toBe(false);
    expect(res.checks.find(c => c.name === "citations resolve")?.ok).toBe(false);
    expect(res.checks.find(c => c.name === "no invented spend")?.ok).toBe(false);
    expect(res.checks.find(c => c.name === "required sections")?.ok).toBe(false);
  });

  it("passes a strictly grounded report and exports playbook spec & diffs", () => {
    const bundle = makeSampleBundle();
    const goodReport = [
      "# How Acme gets customers",
      "**One-line verdict:** PLG funnel powered by programmatic template SEO [E1, E4].",
      "## TL;DR",
      "- Self-serve free trial offer leads on homepage [E1, E2].",
      "- Sitemap holds 120 URLs with 40 template pages [E4].",
      "- Meta Pixel installed indicating retargeting readiness [E3].",
      "## Channel scorecard",
      "See bundle scorecard [E4].",
      "## The engine",
      "Template SEO captures intent and feeds a self-serve trial [E2, E4].",
      "## Paid",
      "Meta Pixel is present; active ad spend is unknown without checking the library [E3].",
      "## SEO",
      "120 indexed URLs anchored by `/templates/{slug}` and 4 comparison pages [E4].",
      "## Tech stack",
      "Client-side Meta Pixel observed [E3].",
      "## Funnel",
      "Self-serve free plan/trial on pricing page [E2].",
      "## Steal this playbook",
      "1. Launch a free self-serve trial CTA above the fold [E1, E2].",
      "2. Ship 40+ programmatic `/templates/{slug}` landing pages [E4].",
      "3. Build 4+ comparison pages targeting competitor switches [E4].",
      "4. Install Meta Pixel to build retargeting audiences [E3].",
      "5. Review the Meta Ad Library link manually before scaling paid creatives [E3].",
      "## Unknowns & how to check",
      "- Meta Ad Library active campaigns are unknown; check manually.",
    ].join("\n\n");

    const validation = validateReport(goodReport, bundle);
    expect(validation.ok).toBe(true);
    expect(validation.score).toBe(1);

    const spec = buildPlaybookSpec(bundle);
    expect(spec.seo.totalUrls).toBe(120);
    expect(spec.entryOffer.hasFreePlanOrTrial).toBe(true);

    const newer = makeSampleBundle();
    newer.generatedAt = "2026-12-08T00:00:00.000Z";
    newer.evidence[3]!.data.totalUrls = 180;
    const diff = diffRuns(bundle, newer);
    expect(diff.metrics.find(m => m.name === "Sitemap URLs")?.delta).toBe(60);
  });
});
