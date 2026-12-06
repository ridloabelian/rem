<div align="center">

# REM — Reverse Engineering Marketing

[![ridloabelian/rem MCP server](https://glama.ai/mcp/servers/ridloabelian/rem/badges/score.svg)](https://glama.ai/mcp/servers/ridloabelian/rem)

**Free-first, hardened marketing intelligence from one link.**

**Website & Funnel · GTM & Martech Stack · SEO & AI Search (GEO) · DNS/CT Logs · Wayback History · App Stores · Apple Search Ads (EU) · Meta Ad Library · Hacker News · ATS Growth Hiring · Structured `playbook.json`**

[Quick Start](#quick-start) · [11 Zero-Key Collectors](#11-zero-key-collectors) · [MCP & Agent Skill](#mcp--agent-skill) · [Security & Evidence Contract](#security--evidence-contract) · [Daily Canary Status](COLLECTOR_STATUS.md) · [Panduan Bahasa Indonesia](README.id.md)

</div>

---

`@ridloabelian/rem` is a clean-room TypeScript toolkit (CLI + stdio MCP server + portable `SKILL.md`) that collects verified public marketing intelligence from a single URL or domain—with **zero required API keys**—and compiles a deterministic scorecard plus a machine-readable `playbook.json` Growth Spec.

Your own AI coding agent (Antigravity, Claude Code, Codex, Cursor, Gemini CLI) reads the versioned analyst `harness/` and synthesizes the strategy report directly—no separate LLM API key required.

## Quick Start

Requires **Node.js 22+**.

```bash
git clone https://github.com/ridloabelian/rem.git
cd rem
npm install
npm run build
```

Verify local readiness:

```bash
node dist/cli.js doctor
```

Run a full zero-key scan and export `report.md`, `evidence.json`, and `playbook.json`:

```bash
node dist/cli.js linear.app --spec
```

Outputs are written to `./rem-reports/linear.app-<YYYY-MM-DD>/`:
- `report.md` — deterministic channel scorecard + structured evidence report
- `evidence.json` — full evidence bundle (`E1..En`, unknowns, security flags, collector timings)
- `playbook.json` — machine-readable Growth Spec ready for downstream execution pipelines

Compare two snapshots over time:

```bash
node dist/cli.js diff linear.app
```

Optional zero-key Meta Ad Library helper (`meta-ads-collector`, MIT):

```bash
python3 -m venv .venv-meta
.venv-meta/bin/pip install meta-ads-collector
node dist/cli.js meta-ads "lynk.id,mayar.id,scalev" --country ID --limit 25
```

## 11 Zero-Key Collectors

Every collector runs out of the box with `$0` API cost:

| # | Collector | What It Collects (Public, Zero API Key) |
|---|---|---|
| 1 | `website` | Homepage + up to 6 key internal pages (`/pricing`, `/about`, `/demo`, `/affiliates`, `/careers`), H1/CTAs, JSON-LD founders, social handles, store links, pricing models |
| 2 | `stack` | 50+ martech/pixel signatures across ads, analytics, mobile MMPs, A/B testing, ABM visitor-ID (`RB2B`, `Warmly`, `Koala`), lifecycle, affiliate — **including recursive `gtm.js` container parsing** |
| 3 | `seo_geo` | `robots.txt` stance across 10 AI crawlers (`GPTBot`, `OAI-SearchBot`, `ClaudeBot`, `PerplexityBot`, etc.), `/llms.txt` & `/llms-full.txt`, XML sitemap & `.xml.gz` programmatic page families (`/integrations/{slug}`), comparison pages, freshness |
| 4 | `dns_infra` | DNS `TXT` / `MX` / `SPF` email & CRM providers (`Customer.io`, `HubSpot`, `Klaviyo`, `Resend`, `SendGrid`), domain verification tokens, and Certificate Transparency (`crt.sh`) marketing subdomains (`blog.`, `docs.`, `community.`) |
| 5 | `wayback` | Wayback CDX spaced homepage snapshots showing historical headline & CTA pivots |
| 6 | `apps` | Apple iTunes Lookup/Search (App Store ratings count, average rating, release/update cadence) and Google Play metadata |
| 7 | `apple_ads` | Apple's public EU DSA Ad Repository check (always flags non-EU regions honestly as `Unknown`) |
| 8 | `hackernews` | Algolia Hacker News domain-matched stories, `Show HN` launches, and peak scores |
| 9 | `jobs` | Public ATS job boards (Greenhouse, Ashby, Lever) classified into `paid_acquisition`, `seo_content`, `sales_gtm`, and `community_devrel` |
| 10 | `ad_intel` | Outbound UTM & Apple `ppid`/`ct`/`pt` attribution token forensics + pre-filled `manualCheck` links for Google, LinkedIn, and Reddit |
| 11 | `meta_ads` | Zero-key Meta Ad Library collector via optional `meta-ads-collector` (active ads, longevity 60d+ winners, collation variants, hooks, landing URLs) with honest `Unknown` fallback when rate-limited or uninstalled |

## MCP & Agent Skill

REM ships with an official `@modelcontextprotocol/sdk` stdio MCP server (`rem mcp`) and a portable agent skill ([`skills/rem/SKILL.md`](skills/rem/SKILL.md)).

### Connect via MCP

```json
{
  "mcpServers": {
    "rem": {
      "command": "node",
      "args": ["/path/to/rem/dist/cli.js", "mcp"]
    }
  }
}
```

**Available MCP Tools (8):**
- `rem_collect` — run the 11 collectors, compute scorecard, return `run_id` + `[E#]` index
- `rem_search_meta_ads` — search Meta Ad Library across keywords/domains (`country`, `status`, `limit`) and rank longest-running creatives
- `rem_get_evidence` — inspect raw evidence items filtered by `[E#]` IDs or collector
- `rem_get_playbook` — load the versioned `harness/` rules, template, lessons, and channel playbooks
- `rem_validate_report` — enforce citations, required headings, grounded playbook steps, zero invented spend
- `rem_save_report` — validate and save the agent-written report with the deterministic appendix
- `rem_compare_runs` — diff two saved runs of a target
- `rem_export_spec` — export `playbook.json`

**Guided MCP Prompts (4):** `investigate_company`, `compare_competitors`, `what_changed`, `steal_the_playbook`.

## Security & Evidence Contract

1. **SSRF & DNS-Rebinding Guard (`src/core/security.ts`, `src/core/http.ts`)**: Blocks `localhost`, `.internal`/`.local`, embedded credentials, non-HTTP(S) schemes, literal and DNS-resolved private/loopback/CGNAT/metadata IPs (`169.254.169.254`, `10.0.0.0/8`, `fe80::/10`, `::ffff:127.0.0.1`, etc.) across every manual redirect hop, with bounded response streaming.
2. **Untrusted Data Sanitization**: Strips control characters and detects prompt-injection phrases inside scraped external content, logging hits in `securityFlags`.
3. **Strict Evidence Contract**:
   - Every factual sentence cites `[E#]`; inferences are prefixed with `Likely` or `Probably`.
   - Unverified or gated channels are explicitly recorded as `Unknown` with `manualCheck` URLs—never falsely labeled `"none"`.
   - Dollar ad spend figures are never invented.
4. **Versioned Harness & Offline Evals**: Every run hashes `harness/` into the bundle SHA; `npm run eval` validates fixture compliance via `validateReport`.

## Daily Canary & Development

A scheduled GitHub Actions workflow runs [`src/canary.ts`](src/canary.ts) daily against benchmark targets and updates [`COLLECTOR_STATUS.md`](COLLECTOR_STATUS.md) so upstream markup or API changes are caught immediately.

```bash
npm run typecheck   # TypeScript strict check
npm test            # Vitest unit tests (SSRF, parsers, scorecard, validator, diff)
npm run eval        # Offline fixture validation gate
npm run build       # Compile dist/
npm run canary      # Run live collector smoke test
```

## Inspirations & Credits

Built clean-room in TypeScript, drawing inspiration from open-source work across the agentic reverse-engineering ecosystem:
- **[morluto/rea](https://github.com/morluto/rea)** — Reverse Engineer Anything workflow (`investigate -> spec -> build -> verify`)
- **[dansugc/reverse-engineer-marketing](https://github.com/dansugc/reverse-engineer-marketing)** (MIT) — Pioneered evidence-cited marketing teardowns, GTM inspection, and `Unknown != none` discipline
- **[coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills)** — Modular marketing skill patterns, timeline tracking, and zero-dep collector architecture
- **[promisingcoder/MetaAdsCollector](https://github.com/promisingcoder/MetaAdsCollector)** — Demonstrating zero-key transparency collection approaches

## License

MIT © 2026 [Ridlo Abelian](https://github.com/ridloabelian)
