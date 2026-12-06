#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runCanary } from "./canary.js";
import { COLLECTORS, collectAll, TOOL_VERSION } from "./collectors/index.js";
import { resolveMetaPython, searchMetaAdsBatch } from "./collectors/meta-ads.js";
import { diffRuns, renderDiff } from "./core/diff.js";
import type { CollectorName } from "./core/evidence.js";
import { getPlaybook, listPlaybooks, loadHarness } from "./core/harness.js";
import { buildPlaybookSpec } from "./core/playbook-spec.js";
import { loadRun, resolveRun, runsForDomain, saveReport, saveRun } from "./core/runs.js";
import { startMcpServer } from "./mcp.js";
import { renderMarkdown } from "./report/markdown.js";
import { validateReport } from "./report/validate.js";

const HELP = `@ridloabelian/rem v${TOOL_VERSION}

Free-first, hardened Reverse Engineering Marketing toolkit (CLI + MCP + SKILL.md).

Usage:
  rem <url>                                    Collect 11 zero-key sources & write report.md + evidence.json
  rem meta-ads <queries>                       Scan Meta Ad Library keywords/footprints (zero-key)
  rem diff <domain_or_runA> [runB]             Compare two saved runs of a target
  rem validate <run_id_or_json> <report.md>    Validate a synthesized report against evidence rules
  rem save-report <run_id_or_json> <report.md> Validate and save a synthesized narrative report
  rem playbook [name]                          Print the analyst harness or a channel playbook
  rem doctor                                   Show local toolchain & collector readiness
  rem canary [--targets a,b] [--out file]      Run live smoke check across all 11 collectors
  rem mcp                                      Start the stdio MCP server

Options:
  --only <collectors>   Comma list: ${COLLECTORS.join(",")}
  --out <dir|file>      Output directory (scan) or output file (canary / meta-ads)
  --country <code>      Meta Ad Library 2-letter ISO country code (default: ID)
  --status <filter>     Meta Ad Library status: active, inactive, all (default: active)
  --limit <n>           Max ads per Meta query (default: 25)
  --sort <mode>         Meta Ad Library sort: impressions, relevancy (default: impressions)
  --no-proxy            Pass --no-proxy to meta-ads-collector
  --json                Print structured JSON output to stdout
  --spec                Also write playbook.json alongside report.md & evidence.json
  --targets <list>      Canary domains (default: linear.app,stripe.com)
  -q, --quiet           Suppress progress logs on stderr
  -h, --help            Show this help
  -v, --version         Print version`;

export interface ParsedArgs {
  _: string[];
  flags: Record<string, string | boolean>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const pos: string[] = [];
  const flags: Record<string, string | boolean> = {};
  const boolFlags = new Set(["json", "spec", "quiet", "help", "version", "no-proxy"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "-q") flags.quiet = true;
    else if (a === "-h") flags.help = true;
    else if (a === "-v") flags.version = true;
    else if (a.startsWith("--")) {
      const [k, inline] = a.slice(2).split(/=(.*)/s) as [string, string | undefined];
      if (boolFlags.has(k)) {
        flags[k] = true;
      } else {
        const val = inline ?? argv[++i];
        if (val === undefined) throw new Error(`--${k} requires a value`);
        flags[k] = val;
      }
    } else {
      pos.push(a);
    }
  }
  return { _: pos, flags };
}

async function cmdDoctor(): Promise<number> {
  const h = loadHarness();
  const metaPython = resolveMetaPython();
  console.log(`@ridloabelian/rem v${TOOL_VERSION} · node ${process.version}`);
  console.log(`✓ harness                  v${h.version} (${h.sha}) · ${listPlaybooks(h).length} playbooks`);
  console.log(`✓ zero-key collectors (${COLLECTORS.length}) ${COLLECTORS.join(", ")}`);
  console.log(
    metaPython
      ? `✓ meta_ads helper          active via ${metaPython}`
      : `· meta_ads helper          optional — install via python3 -m venv .venv-meta && .venv-meta/bin/pip install meta-ads-collector`,
  );
  console.log(`✓ SSRF & injection guard   active (private IP + DNS checks, untrusted data scan)`);
  console.log(`· paid API keys            none required (100% zero-key mode active)`);
  return 0;
}

async function cmdPlaybook(name?: string): Promise<number> {
  const h = loadHarness();
  if (name) {
    const body = getPlaybook(h, name);
    if (!body) throw new Error(`Unknown playbook "${name}". Available: ${listPlaybooks(h).join(", ")}`);
    console.log(body);
    return 0;
  }
  console.log([h.files["system.md"], h.files["guardrails.md"], h.files["report-template.md"], h.files["lessons.md"]].join("\n\n---\n\n"));
  return 0;
}

async function cmdDiff(refs: string[], asJson: boolean): Promise<number> {
  let a;
  let b;
  if (refs.length === 1) {
    const history = await runsForDomain(refs[0]!);
    if (history.length < 2) {
      throw new Error(`Need at least 2 saved runs for ${refs[0]} (found ${history.length}). Run rem ${refs[0]} again later.`);
    }
    [a, b] = [await loadRun(history[1]!.id), await loadRun(history[0]!.id)];
  } else if (refs.length === 2) {
    [a, b] = [await resolveRun(refs[0]!), await resolveRun(refs[1]!)];
  } else {
    throw new Error("Usage: rem diff <domain>  |  rem diff <runA> <runB>");
  }
  const diff = diffRuns(a, b);
  console.log(asJson ? JSON.stringify(diff, null, 2) : renderDiff(diff));
  return 0;
}

async function cmdValidate(refs: string[]): Promise<number> {
  const [runRef, mdPath] = refs;
  if (!runRef || !mdPath) throw new Error("Usage: rem validate <run_id_or_json> <report.md>");
  const bundle = await resolveRun(runRef);
  const md = await readFile(mdPath, "utf8");
  const result = validateReport(md, bundle);
  console.log(JSON.stringify(result, null, 2));
  return result.ok ? 0 : 1;
}

async function cmdSaveReport(refs: string[], outFlag?: string | boolean): Promise<number> {
  const [runRef, mdPath] = refs;
  if (!runRef || !mdPath) throw new Error("Usage: rem save-report <run_id_or_json> <report.md>");
  const bundle = await resolveRun(runRef);
  const narrative = await readFile(mdPath, "utf8");
  const result = validateReport(narrative, bundle);
  if (!result.ok) {
    console.error(JSON.stringify(result, null, 2));
    return 1;
  }
  const { id } = await saveRun(bundle);
  const rendered = renderMarkdown(bundle, { narrative });
  await saveReport(id, rendered, { engine: "cli-agent" });
  const outDir = resolve(
    typeof outFlag === "string"
      ? outFlag
      : join("rem-reports", `${bundle.target.domain.replace(/[^a-z0-9.-]/gi, "_")}-${bundle.generatedAt.slice(0, 10)}`),
  );
  await mkdir(outDir, { recursive: true });
  const finalPath = join(outDir, "report.md");
  await writeFile(join(outDir, "evidence.json"), JSON.stringify(bundle, null, 2));
  await writeFile(finalPath, rendered);
  console.log(JSON.stringify({ saved: true, run_id: id, path: finalPath, validation: result }, null, 2));
  return 0;
}

async function cmdCanary(flags: Record<string, string | boolean>): Promise<number> {
  const targets = typeof flags.targets === "string" ? flags.targets.split(",").map(s => s.trim()).filter(Boolean) : ["linear.app", "stripe.com"];
  const report = await runCanary(targets);
  if (typeof flags.out === "string") {
    await mkdir(dirname(resolve(flags.out)), { recursive: true });
    await writeFile(resolve(flags.out), report.markdown);
  }
  console.log(flags.json ? JSON.stringify(report, null, 2) : report.markdown);
  return report.ok ? 0 : 1;
}

async function cmdMetaAds(queriesArg: string | undefined, flags: Record<string, string | boolean>): Promise<number> {
  if (!queriesArg) throw new Error('Usage: rem meta-ads "lynk.id,mayar.id,scalev" [--country ID] [--limit 25]');
  const queries = queriesArg.split(",").map(s => s.trim()).filter(Boolean);
  const country = typeof flags.country === "string" ? flags.country : "ID";
  const status = typeof flags.status === "string" ? (flags.status as "active" | "inactive" | "all") : "active";
  const limit = typeof flags.limit === "string" ? Number(flags.limit) : 25;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error("--limit must be an integer between 1 and 100");
  }
  const sortBy = typeof flags.sort === "string" ? (flags.sort as "impressions" | "relevancy") : "impressions";
  const noProxy = Boolean(flags["no-proxy"]);

  const res = await searchMetaAdsBatch(queries, { country, status, limit, sortBy, noProxy });
  const output = flags.json ? JSON.stringify(res, null, 2) : res.markdown;
  if (typeof flags.out === "string") {
    const outPath = resolve(flags.out);
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, output);
  }
  console.log(output);
  return res.queries.some(q => q.ok) ? 0 : 1;
}

async function main(argv: string[]): Promise<number> {
  const { _: pos, flags } = parseArgs(argv);
  const cmd = pos[0];

  if (flags.help) {
    console.log(HELP);
    return 0;
  }
  if (flags.version) {
    console.log(TOOL_VERSION);
    return 0;
  }
  if (!cmd) {
    console.log(HELP);
    return 1;
  }
  if (cmd === "mcp") {
    await startMcpServer();
    return -1;
  }
  if (cmd === "doctor") return cmdDoctor();
  if (cmd === "meta-ads") return cmdMetaAds(pos[1], flags);
  if (cmd === "playbook") return cmdPlaybook(pos[1]);
  if (cmd === "diff") return cmdDiff(pos.slice(1), Boolean(flags.json));
  if (cmd === "validate") return cmdValidate(pos.slice(1));
  if (cmd === "save-report") return cmdSaveReport(pos.slice(1), flags.out);
  if (cmd === "canary") return cmdCanary(flags);

  const log = flags.quiet || flags.json ? () => {} : (m: string) => console.error(m);
  const only =
    typeof flags.only === "string"
      ? (flags.only.split(",").map(s => s.trim()) as CollectorName[])
      : undefined;
  if (only) {
    const invalid = only.filter(c => !COLLECTORS.includes(c));
    if (invalid.length) throw new Error(`Unknown collector(s): ${invalid.join(", ")}. Valid: ${COLLECTORS.join(", ")}`);
  }

  const t0 = Date.now();
  const bundle = await collectAll(cmd, { only, log });
  const saved = await saveRun(bundle);
  log(
    `✓ ${bundle.evidence.length} evidence items, ${bundle.unknowns.length} unknowns in ${((Date.now() - t0) / 1000).toFixed(1)}s (run_id: ${saved.id})`,
  );

  if (flags.json) {
    process.stdout.write(`${JSON.stringify(bundle, null, 2)}\n`);
    return 0;
  }

  const outDir = resolve(
    typeof flags.out === "string"
      ? flags.out
      : join("rem-reports", `${bundle.target.domain.replace(/[^a-z0-9.-]/gi, "_")}-${bundle.generatedAt.slice(0, 10)}`),
  );
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "evidence.json"), JSON.stringify(bundle, null, 2));
  const reportPath = join(outDir, "report.md");
  await writeFile(reportPath, renderMarkdown(bundle));
  if (flags.spec) {
    await writeFile(join(outDir, "playbook.json"), JSON.stringify(buildPlaybookSpec(bundle), null, 2));
  }
  console.log(reportPath);
  return 0;
}

const isMain = (() => {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMain) {
  main(process.argv.slice(2)).then(
    code => {
      if (code >= 0) process.exitCode = code;
    },
    err => {
      console.error(`error: ${err instanceof Error ? err.message : err}`);
      process.exitCode = 1;
    },
  );
}
