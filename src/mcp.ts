import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { COLLECTORS, collectAll, TOOL_VERSION } from "./collectors/index.js";
import { searchMetaAdsBatch } from "./collectors/meta-ads.js";
import { diffRuns, renderDiff } from "./core/diff.js";
import type { CollectorName, EvidenceBundle } from "./core/evidence.js";
import { getPlaybook, listPlaybooks, loadHarness } from "./core/harness.js";
import { buildPlaybookSpec } from "./core/playbook-spec.js";
import { loadRun, resolveRun, runsForDomain, saveReport, saveRun } from "./core/runs.js";
import { renderMarkdown, scorecardTable } from "./report/markdown.js";
import { validateReport } from "./report/validate.js";

const textResult = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

/** Creates and configures the @ridloabelian/rem MCP server with 8 tools and 4 guided prompts. */
export function createMcpServer(): McpServer {
  const server = new McpServer({ name: "rem", version: TOOL_VERSION });

  server.registerTool(
    "rem_collect",
    {
      title: "Collect marketing intelligence (zero-key)",
      description:
        "Collects public evidence from 11 zero-key collectors (website, tech stack + GTM, SEO/GEO, DNS/CT logs, Wayback history, App Store/Play, Apple EU Search Ads, Hacker News, ATS growth jobs, outbound UTM forensics, Meta Ad Library). Returns run_id, deterministic scorecard, evidence index [E#], and unknowns.",
      inputSchema: {
        url: z.string().describe("Website domain, full URL, App Store URL, or Google Play URL"),
        only: z.array(z.enum(COLLECTORS as [CollectorName, ...CollectorName[]])).optional().describe("Limit run to specific collectors (website always runs)"),
        handles: z.record(z.string(), z.string()).optional().describe('Override discovered social handles, e.g. {"x":"linear"}'),
      },
    },
    async ({ url, only, handles }) => {
      const bundle = await collectAll(url, { only, handles });
      const { id, path } = await saveRun(bundle);
      return textResult(
        [
          `# ${bundle.brand} (${bundle.target.domain}) — evidence collected (run_id: ${id})`,
          `${bundle.evidence.length} evidence items · ${bundle.unknowns.length} unknowns · ${bundle.securityFlags.length} security flags · harness v${bundle.harness.version} (${bundle.harness.sha})`,
          `saved: ${path}`,
          "",
          "## Channel scorecard (deterministic)",
          scorecardTable(bundle.scorecard),
          "",
          "## Evidence index",
          ...bundle.evidence.map(e => `- [${e.id}] (${e.collector}) ${e.title}${e.url ? ` — ${e.url}` : ""}`),
          "",
          "## Unknowns",
          ...(bundle.unknowns.length ? bundle.unknowns.map(u => `- ${u.channel}: ${u.reason}${u.manualCheck ? ` → ${u.manualCheck}` : ""}`) : ["- none"]),
          "",
          "Next: call rem_get_playbook(), inspect items via rem_get_evidence(), write the cited report, validate with rem_validate_report(), and persist via rem_save_report().",
        ].join("\n"),
      );
    },
  );

  server.registerTool(
    "rem_get_evidence",
    {
      title: "Get full evidence items",
      description: "Returns raw structured evidence JSON from a run, filtered optionally by [E#] IDs or collector name.",
      inputSchema: {
        run_id: z.string(),
        ids: z.array(z.string()).optional().describe('Evidence IDs such as ["E1","E5"]'),
        collector: z.string().optional().describe("Filter by collector name (e.g. seo_geo, stack, jobs)"),
      },
    },
    async ({ run_id, ids, collector }) => {
      const bundle = await resolveRun(run_id);
      const items = bundle.evidence.filter(e => (!ids?.length || ids.includes(e.id)) && (!collector || e.collector === collector));
      return textResult(JSON.stringify(items, null, 2));
    },
  );

  server.registerTool(
    "rem_get_playbook",
    {
      title: "Get analyst harness & channel playbooks",
      description: "Returns the core REM analyst harness (system, guardrails, template, lessons) or a specific channel playbook.",
      inputSchema: {
        name: z.string().optional().describe("Optional playbook slug (e.g. seo-geo, stack-tracking, funnel-monetization, launches-apps, hiring-signals, paid-transparency)"),
      },
    },
    async ({ name }) => {
      const h = loadHarness();
      if (name) {
        const body = getPlaybook(h, name);
        if (!body) throw new Error(`Unknown playbook "${name}". Available: ${listPlaybooks(h).join(", ")}`);
        return textResult(body);
      }
      return textResult([h.files["system.md"], h.files["guardrails.md"], h.files["report-template.md"], h.files["lessons.md"]].join("\n\n---\n\n"));
    },
  );

  server.registerTool(
    "rem_validate_report",
    {
      title: "Validate a synthesized report",
      description: "Validates Markdown report against run evidence: verifies all [E#] citations resolve, required headings exist, TL;DR & playbook steps are grounded, no invented spend figures, and unknowns reported.",
      inputSchema: {
        run_id: z.string(),
        markdown: z.string(),
      },
    },
    async ({ run_id, markdown }) => {
      const bundle = await resolveRun(run_id);
      return textResult(JSON.stringify(validateReport(markdown, bundle), null, 2));
    },
  );

  server.registerTool(
    "rem_save_report",
    {
      title: "Validate and persist a report",
      description: "Validates a Markdown report (must pass all checks) and saves it to the run cache with the deterministic evidence appendix.",
      inputSchema: {
        run_id: z.string(),
        markdown: z.string(),
        engine: z.string().optional(),
      },
    },
    async ({ run_id, markdown, engine }) => {
      const bundle = await resolveRun(run_id);
      const validation = validateReport(markdown, bundle);
      if (!validation.ok) {
        return textResult(JSON.stringify({ saved: false, validation }, null, 2));
      }
      const rendered = renderMarkdown(bundle, { narrative: markdown });
      const savedPath = await saveReport(run_id, rendered, { engine: engine ?? "mcp-agent" });
      return textResult(JSON.stringify({ saved: true, path: savedPath, validation }, null, 2));
    },
  );

  server.registerTool(
    "rem_compare_runs",
    {
      title: "Compare two runs (competitive monitoring)",
      description: "Computes metric deltas, channel shifts, martech stack changes, and headline repositioning between two runs of the same domain or two explicit run IDs.",
      inputSchema: {
        domain: z.string().optional(),
        run_a: z.string().optional(),
        run_b: z.string().optional(),
      },
    },
    async ({ domain, run_a, run_b }) => {
      let a: EvidenceBundle;
      let b: EvidenceBundle;
      if (run_a && run_b) {
        [a, b] = [await resolveRun(run_a), await resolveRun(run_b)];
      } else if (domain) {
        const list = await runsForDomain(domain);
        if (list.length < 2) throw new Error(`Need at least 2 saved runs for ${domain} (found ${list.length}).`);
        [a, b] = [await loadRun(list[1]!.id), await loadRun(list[0]!.id)];
      } else {
        throw new Error("Provide either domain, or both run_a and run_b.");
      }
      return textResult(renderDiff(diffRuns(a, b)));
    },
  );

  server.registerTool(
    "rem_export_spec",
    {
      title: "Export structured playbook.json spec",
      description: "Exports a machine-readable Growth Spec (playbook.json) from a saved run for downstream automation pipelines.",
      inputSchema: {
        run_id: z.string(),
      },
    },
    async ({ run_id }) => {
      const bundle = await resolveRun(run_id);
      return textResult(JSON.stringify(buildPlaybookSpec(bundle), null, 2));
    },
  );

  server.registerTool(
    "rem_search_meta_ads",
    {
      title: "Search Meta Ad Library (zero-key)",
      description:
        "Searches Meta Ad Library across one or more comma-separated keywords or checkout footprints (e.g. \"lynk.id,mayar.id,scalev\") using the local zero-key meta-ads-collector Python helper, ranking winning ads by running days and creative variants.",
      inputSchema: {
        queries: z.string().describe('Comma-separated keywords or domains, e.g. "lynk.id,mayar.id,scalev"'),
        country: z.string().optional().describe('2-letter ISO country code (default "ID")'),
        status: z.enum(["active", "inactive", "all"]).optional().describe('Ad status filter (default "active")'),
        limit: z.number().int().min(1).max(100).optional().describe("Max ads per query (default 25)"),
      },
    },
    async ({ queries, country, status, limit }) => {
      const list = queries.split(",").map(s => s.trim()).filter(Boolean);
      const res = await searchMetaAdsBatch(list, { country, status, limit });
      return textResult(`${res.markdown}\n\n## Top Ads JSON\n\n\`\`\`json\n${JSON.stringify(res.analysis.topAds.slice(0, 15), null, 2)}\n\`\`\``);
    },
  );

  const regPrompt = (
    name: string,
    title: string,
    description: string,
    argsSchema: Record<string, z.ZodString | z.ZodOptional<z.ZodString>>,
    buildText: (args: Record<string, string | undefined>) => string,
  ) =>
    server.registerPrompt(name, { title, description, argsSchema }, args => ({
      messages: [{ role: "user" as const, content: { type: "text" as const, text: buildText(args as Record<string, string | undefined>) } }],
    }));

  regPrompt(
    "investigate_company",
    "Investigate a company",
    "Full teardown: collect evidence -> read harness -> write cited report -> validate & save.",
    { url: z.string() },
    ({ url }) =>
      `Reverse engineer how ${url} gets customers. 1) Call rem_collect({url: "${url}"}). 2) Call rem_get_playbook() and follow its template and guardrails. 3) Inspect key evidence with rem_get_evidence(). 4) Write the report citing [E#] on every factual sentence and prefixing inferences with "Likely". 5) Validate and save using rem_save_report().`,
  );

  regPrompt(
    "compare_competitors",
    "Compare competitors",
    "Side-by-side comparison across 2-4 competitor domains.",
    { urls: z.string().describe("Comma-separated competitor domains") },
    ({ urls }) =>
      `Compare the growth machines of ${urls}. Run rem_collect on each target, compare scorecards, SEO programmatic families, tech stacks, pricing offers, and ATS hiring mix, citing evidence as domain:E#.`,
  );

  regPrompt(
    "what_changed",
    "What changed since last run",
    "Re-run a tracked domain and diff against the previous snapshot.",
    { url: z.string() },
    ({ url }) =>
      `Run rem_collect({url: "${url}"}), then rem_compare_runs({domain: "${url}"}). Explain every metric delta, martech change, and positioning shift.`,
  );

  regPrompt(
    "steal_the_playbook",
    "Steal the playbook (spec -> 30-day execution)",
    "Turn a competitor teardown into a structured playbook.json spec and 30-day clean-room plan.",
    { url: z.string(), my_product: z.string().optional() },
    ({ url, my_product }) =>
      `Investigate ${url} with rem_collect + rem_get_playbook + rem_export_spec. Build a clean-room 30-day growth execution plan for ${my_product ?? "my product"} covering offer positioning, programmatic SEO template, tracking/GEO setup, and distribution loops.`,
  );

  return server;
}

export async function startMcpServer(): Promise<void> {
  const server = createMcpServer();
  await server.connect(new StdioServerTransport());
}
