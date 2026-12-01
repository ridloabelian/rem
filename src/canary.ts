import { COLLECTORS, collectAll } from "./collectors/index.js";
import type { CollectorName, CollectorRun } from "./core/evidence.js";

export interface CanaryTargetResult {
  target: string;
  durationMs: number;
  evidenceCount: number;
  unknownCount: number;
  collectors: CollectorRun[];
}

export interface CanaryReport {
  generatedAt: string;
  targets: string[];
  ok: boolean;
  healthyCollectors: number;
  totalCollectors: number;
  results: CanaryTargetResult[];
  markdown: string;
}

/** Runs live smoke checks for all 10 zero-key collectors against benchmark domains and renders COLLECTOR_STATUS.md. */
export async function runCanary(targets: string[] = ["linear.app", "stripe.com"]): Promise<CanaryReport> {
  const results: CanaryTargetResult[] = [];
  for (const t of targets) {
    const t0 = Date.now();
    const bundle = await collectAll(t);
    results.push({
      target: t,
      durationMs: Date.now() - t0,
      evidenceCount: bundle.evidence.length,
      unknownCount: bundle.unknowns.length,
      collectors: bundle.collectors,
    });
  }

  const byCollector = new Map<CollectorName, CollectorRun[]>();
  for (const name of COLLECTORS) byCollector.set(name, []);
  for (const r of results) {
    for (const c of r.collectors) {
      byCollector.get(c.collector)?.push(c);
    }
  }

  let healthyCollectors = 0;
  const rows: string[] = [];
  for (const name of COLLECTORS) {
    const runs = byCollector.get(name) ?? [];
    const errors = runs.filter(r => r.status === "error").length;
    const totalEv = runs.reduce((acc, r) => acc + r.evidenceCount, 0);
    const avgMs = runs.length ? Math.round(runs.reduce((acc, r) => acc + r.durationMs, 0) / runs.length) : 0;
    const statusLabel = errors === runs.length ? "ERROR" : errors > 0 ? "DEGRADED" : totalEv > 0 ? "PASS" : "PARTIAL";
    if (statusLabel !== "ERROR") healthyCollectors++;
    rows.push(`| \`${name}\` | ${statusLabel} | ${totalEv} | ${avgMs}ms | ${runs.map(r => `${r.status}`).join(" / ")} |`);
  }

  const generatedAt = new Date().toISOString();
  const ok = healthyCollectors >= Math.ceil(COLLECTORS.length * 0.7);
  const markdown = [
    "# Collector Canary Status",
    "",
    `Last verified: **${generatedAt}** · Healthy collectors: **${healthyCollectors}/${COLLECTORS.length}** · Targets: ${targets.map(t => `\`${t}\``).join(", ")}`,
    "",
    "## Collector Matrix",
    "",
    "| Collector | Status | Total Evidence | Avg Latency | Per-Target Run Status |",
    "|---|---|---:|---:|---|",
    ...rows,
    "",
    "## Target Summary",
    "",
    "| Target | Duration | Evidence | Unknowns |",
    "|---|---:|---:|---:|",
    ...results.map(r => `| \`${r.target}\` | ${(r.durationMs / 1000).toFixed(1)}s | ${r.evidenceCount} | ${r.unknownCount} |`),
    "",
  ].join("\n");

  return {
    generatedAt,
    targets,
    ok,
    healthyCollectors,
    totalCollectors: COLLECTORS.length,
    results,
    markdown,
  };
}
