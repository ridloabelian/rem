# Repository Guidelines (`@ridloabelian/rem`)

REM is a clean-room, free-first Reverse Engineering Marketing toolkit exposing a CLI, stdio MCP server, and portable `SKILL.md` backed by 11 zero-API-key collectors and a versioned analyst harness.

## Evidence & Security Contract

- Collectors (`src/collectors/*`) emit **observations** (directly seen in HTML, XML, DNS, or public APIs) or **derivations** (deterministic computations like sitemap families or role breakdowns). They never write subjective strategy conclusions.
- Any blocked, rate-limited, login-gated, or unverified channel must be recorded as an **Unknown** with a reason and `manualCheck` URL. `Unknown` is never `"none"`.
- Every HTTP fetch must go through `safeFetch` (`src/core/http.ts`) which enforces SSRF + DNS private-IP checks (`assertSafeUrl`) across every redirect hop and bounds response body size.
- External text must pass through `EvidenceStore.scanText()` / `sanitizeUntrustedText()` so prompt-injection patterns are logged in `securityFlags` and stripped of control chars.

## Architecture

- `src/core/`: `security.ts`, `http.ts`, `target.ts`, `evidence.ts`, `harness.ts`, `scorecard.ts`, `runs.ts`, `diff.ts`, `playbook-spec.ts`.
- `src/collectors/`: 11 modular zero-key collectors (`website`, `stack`, `seo-geo`, `dns-infra`, `wayback`, `apps`, `apple-ads`, `hackernews`, `jobs`, `ad-intel`, `meta-ads`) + `index.ts`.
- `src/report/`: deterministic `markdown.ts` renderer + `validate.ts` eval gate.
- `src/canary.ts`: live multi-target smoke check generating `COLLECTOR_STATUS.md`.
- `src/mcp.ts` & `src/cli.ts`: official `@modelcontextprotocol/sdk` stdio MCP server & Node CLI.
- `harness/`: versioned analyst instructions (`manifest.json`, `system.md`, `guardrails.md`, `report-template.md`, `lessons.md`, `playbooks/*.md`).
- `skills/rem/SKILL.md`: portable skill for AI coding agents.

## Checks Before Commit

```bash
npm run typecheck && npm test && npm run eval && npm run build
```

Never commit `node_modules/`, `dist/`, `rem-reports/`, `.agents/`, or `.env*`.
