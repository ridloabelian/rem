import type { EvidenceBundle } from "./evidence.js";

export interface MetricDelta {
  name: string;
  before: number | null;
  after: number | null;
  delta: number | null;
}

export interface ChannelShift {
  channel: string;
  before: string;
  after: string;
}

export interface RunDiff {
  brand: string;
  domain: string;
  from: { generatedAt: string; harness: string };
  to: { generatedAt: string; harness: string };
  metrics: MetricDelta[];
  channels: ChannelShift[];
  toolsAdded: string[];
  toolsRemoved: string[];
  positioningChanged: { before?: string; after?: string } | null;
}

function findMetric(bundle: EvidenceBundle, collector: string, field: string, titlePrefix?: string): number | null {
  const ev = bundle.evidence.find(e => e.collector === collector && (!titlePrefix || e.title.startsWith(titlePrefix)));
  if (!ev) return null;
  const val = ev.data[field];
  return typeof val === "number" ? val : null;
}

function extractTools(bundle: EvidenceBundle): Set<string> {
  const ev = bundle.evidence.find(e => e.collector === "stack");
  const tools = (ev?.data.tools as Array<{ name: string }> | undefined) ?? [];
  return new Set(tools.map(t => t.name));
}

function extractHeadline(bundle: EvidenceBundle): string | undefined {
  const ev = bundle.evidence.find(e => e.collector === "website" && e.title.startsWith("Homepage positioning:"));
  const h1 = ev?.data.h1;
  if (Array.isArray(h1) && typeof h1[0] === "string") return h1[0];
  if (typeof h1 === "string") return h1;
  return undefined;
}

/** Compares two EvidenceBundles of the same target and computes structured deltas. */
export function diffRuns(older: EvidenceBundle, newer: EvidenceBundle): RunDiff {
  const metricSpecs: Array<[string, () => number | null, () => number | null]> = [
    ["Evidence items", () => older.evidence.length, () => newer.evidence.length],
    ["Sitemap URLs", () => findMetric(older, "seo_geo", "totalUrls", "Sitemap"), () => findMetric(newer, "seo_geo", "totalUrls", "Sitemap")],
    ["Comparison pages", () => findMetric(older, "seo_geo", "comparisonPages", "Sitemap"), () => findMetric(newer, "seo_geo", "comparisonPages", "Sitemap")],
    ["App Store ratings", () => findMetric(older, "apps", "ratingCount", "App Store"), () => findMetric(newer, "apps", "ratingCount", "App Store")],
    ["HN stories", () => findMetric(older, "hackernews", "totalHits"), () => findMetric(newer, "hackernews", "totalHits")],
    ["Open growth roles", () => findMetric(older, "jobs", "marketingRolesCount"), () => findMetric(newer, "jobs", "marketingRolesCount")],
    ["Meta active ads", () => findMetric(older, "meta_ads", "activeCount"), () => findMetric(newer, "meta_ads", "activeCount")],
    ["Meta 60d+ winners", () => findMetric(older, "meta_ads", "winners60dCount"), () => findMetric(newer, "meta_ads", "winners60dCount")],
    ["Apple EU active ads", () => findMetric(older, "apple_ads", "activeAds"), () => findMetric(newer, "apple_ads", "activeAds")],
  ];

  const metrics: MetricDelta[] = metricSpecs.map(([name, getA, getB]) => {
    const before = getA();
    const after = getB();
    return {
      name,
      before,
      after,
      delta: before !== null && after !== null ? after - before : null,
    };
  });

  const oldChannels = new Map(older.scorecard.map(c => [c.channel, `${c.status}(${c.strength})`]));
  const channels: ChannelShift[] = [];
  for (const c of newer.scorecard) {
    const prev = oldChannels.get(c.channel) ?? "unknown(0)";
    const curr = `${c.status}(${c.strength})`;
    if (prev !== curr) channels.push({ channel: c.channel, before: prev, after: curr });
  }

  const oldTools = extractTools(older);
  const newTools = extractTools(newer);
  const toolsAdded = [...newTools].filter(t => !oldTools.has(t)).sort();
  const toolsRemoved = [...oldTools].filter(t => !newTools.has(t)).sort();

  const oldH1 = extractHeadline(older);
  const newH1 = extractHeadline(newer);
  const positioningChanged = oldH1 !== newH1 ? { before: oldH1, after: newH1 } : null;

  return {
    brand: newer.brand,
    domain: newer.target.domain,
    from: { generatedAt: older.generatedAt, harness: `${older.harness.version}/${older.harness.sha}` },
    to: { generatedAt: newer.generatedAt, harness: `${newer.harness.version}/${newer.harness.sha}` },
    metrics,
    channels,
    toolsAdded,
    toolsRemoved,
    positioningChanged,
  };
}

/** Renders a concise Markdown diff report between two saved runs. */
export function renderDiff(d: RunDiff): string {
  const lines: string[] = [
    `# ${d.brand} (${d.domain}) — Run Diff`,
    `Comparing \`${d.from.generatedAt.slice(0, 10)}\` → \`${d.to.generatedAt.slice(0, 10)}\``,
    "",
    "## Metric Deltas",
    "| Metric | Before | After | Delta |",
    "|---|---:|---:|---:|",
  ];
  for (const m of d.metrics) {
    const deltaStr = m.delta === null ? "n/a" : m.delta > 0 ? `+${m.delta}` : String(m.delta);
    lines.push(`| ${m.name} | ${m.before ?? "—"} | ${m.after ?? "—"} | ${deltaStr} |`);
  }

  if (d.channels.length) {
    lines.push("", "## Channel Shifts", ...d.channels.map(c => `- **${c.channel}**: ${c.before} → ${c.after}`));
  }
  if (d.toolsAdded.length || d.toolsRemoved.length) {
    lines.push("", "## Martech Stack Changes");
    if (d.toolsAdded.length) lines.push(`- **Added:** ${d.toolsAdded.join(", ")}`);
    if (d.toolsRemoved.length) lines.push(`- **Removed:** ${d.toolsRemoved.join(", ")}`);
  }
  if (d.positioningChanged) {
    lines.push(
      "",
      "## Positioning Change",
      `- **Before:** ${d.positioningChanged.before ?? "—"}`,
      `- **After:** ${d.positioningChanged.after ?? "—"}`,
    );
  }
  return lines.join("\n");
}
