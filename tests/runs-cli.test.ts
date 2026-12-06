import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/core/http.js", async () => {
  const actual = await vi.importActual<typeof import("../src/core/http.js")>("../src/core/http.js");
  return {
    ...actual,
    safeFetch: vi.fn(async (url: string) => {
      if (url === "https://example.com" || url === "https://example.com/") {
        return {
          ok: true,
          status: 200,
          url: "https://example.com/",
          contentType: "text/html",
          buffer: Buffer.from(""),
          text: `
            <html>
              <head><title>Example</title></head>
              <body>
                <h1>Example Headline</h1>
                <a href="https://x.com/scraped_x">X</a>
                <a href="https://github.com/scraped_gh">GitHub</a>
              </body>
            </html>
          `,
        };
      }
      return {
        ok: false,
        status: 404,
        url,
        contentType: "text/html",
        buffer: Buffer.from(""),
        text: "",
      };
    }),
  };
});

import { parseArgs } from "../src/cli.js";
import { createEmptyDiscovered, type CollectorContext } from "../src/collectors/context.js";
import { runWebsiteCollector } from "../src/collectors/website.js";
import { type EvidenceBundle, EvidenceStore } from "../src/core/evidence.js";
import { loadHarness } from "../src/core/harness.js";
import { cacheDir, loadRun, resolveRun, runId, runsForDomain, saveRun } from "../src/core/runs.js";
import { buildScorecard } from "../src/core/scorecard.js";
import { parseTarget } from "../src/core/target.js";
import { TOOL_VERSION } from "../src/core/version.js";

const execFileAsync = promisify(execFile);

function makeBundle(generatedAt: string): EvidenceBundle {
  const store = new EvidenceStore();
  store.observe("website", 'Homepage positioning: "Fast ops"', { h1: ["Fast ops"] }, "https://acme.io");
  const h = loadHarness();
  return {
    tool: { name: "rem", version: TOOL_VERSION },
    harness: { version: h.version, sha: h.sha },
    target: parseTarget("acme.io"),
    generatedAt,
    brand: "Acme",
    discovered: { ...createEmptyDiscovered() },
    scorecard: buildScorecard(store.items, store.unknowns),
    evidence: store.items,
    unknowns: store.unknowns,
    content: [],
    securityFlags: [],
    collectors: [],
  };
}

describe("runs cache, runId & CLI args", () => {
  const origRemCache = process.env.REM_CACHE_DIR;
  const origXdgCache = process.env.XDG_CACHE_HOME;
  const tempDirs: string[] = [];

  afterEach(async () => {
    if (origRemCache === undefined) delete process.env.REM_CACHE_DIR;
    else process.env.REM_CACHE_DIR = origRemCache;
    if (origXdgCache === undefined) delete process.env.XDG_CACHE_HOME;
    else process.env.XDG_CACHE_HOME = origXdgCache;

    while (tempDirs.length) {
      const dir = tempDirs.pop()!;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("distinguishes runs within the same minute using second precision in runId", () => {
    const t1 = runId({ target: parseTarget("acme.io"), brand: "Acme", generatedAt: "2026-12-01T10:20:05.000Z" });
    const t2 = runId({ target: parseTarget("acme.io"), brand: "Acme", generatedAt: "2026-12-01T10:20:45.000Z" });
    expect(t1).toBe("acme.io-20261201102005");
    expect(t2).toBe("acme.io-20261201102045");
    expect(t1).not.toBe(t2);
  });

  it("honors REM_CACHE_DIR and XDG_CACHE_HOME and round-trips saved runs", async () => {
    const tmp = await mkdtemp(join(tmpdir(), "rem-runs-test-"));
    tempDirs.push(tmp);

    delete process.env.REM_CACHE_DIR;
    process.env.XDG_CACHE_HOME = join(tmp, "xdg");
    expect(cacheDir()).toBe(join(tmp, "xdg", "ridloabelian-rem"));

    const remCache = join(tmp, "rem-custom");
    process.env.REM_CACHE_DIR = remCache;
    expect(cacheDir()).toBe(remCache);

    const b1 = makeBundle("2026-12-01T10:20:05.000Z");
    const b2 = makeBundle("2026-12-01T10:20:45.000Z");
    const s1 = await saveRun(b1);
    const s2 = await saveRun(b2);
    expect(s1.id).not.toBe(s2.id);

    const loaded = await loadRun(s1.id);
    expect(loaded.generatedAt).toBe(b1.generatedAt);

    const list = await runsForDomain("acme.io");
    expect(list.map(r => r.id)).toEqual([s2.id, s1.id]);

    const latest = await resolveRun("acme.io");
    expect(latest.generatedAt).toBe(b2.generatedAt);
  });

  it("parses CLI flags and handles -v, --version, -h, --help exit codes cleanly", async () => {
    const parsed = parseArgs(["linear.app", "--only", "website,stack", "--limit=15", "--no-proxy", "--spec", "-q"]);
    expect(parsed._).toEqual(["linear.app"]);
    expect(parsed.flags).toEqual({
      only: "website,stack",
      limit: "15",
      "no-proxy": true,
      spec: true,
      quiet: true,
    });

    const v1 = await execFileAsync(process.execPath, ["--import", "tsx", "src/cli.ts", "-v"]);
    expect(v1.stdout.trim()).toBe(TOOL_VERSION);

    const v2 = await execFileAsync(process.execPath, ["--import", "tsx", "src/cli.ts", "--version"]);
    expect(v2.stdout.trim()).toBe(TOOL_VERSION);

    const h1 = await execFileAsync(process.execPath, ["--import", "tsx", "src/cli.ts", "--help"]);
    expect(h1.stdout).toContain(`@ridloabelian/rem v${TOOL_VERSION}`);
    expect(h1.stdout).toContain("Usage:");

    const h2 = await execFileAsync(process.execPath, ["--import", "tsx", "src/cli.ts", "-h"]);
    expect(h2.stdout).toContain("Usage:");

    let emptyExitCode = 0;
    try {
      await execFileAsync(process.execPath, ["--import", "tsx", "src/cli.ts"]);
    } catch (err) {
      emptyExitCode = Number((err as { code?: number }).code ?? 0);
    }
    expect(emptyExitCode).toBe(1);
  });

  it("preserves caller-supplied social handle overrides while adding scraped socials", async () => {
    const store = new EvidenceStore();
    const discovered = createEmptyDiscovered();
    discovered.socials = { x: "override_x" };
    const ctx: CollectorContext = {
      target: parseTarget("https://example.com"),
      store,
      discovered,
      log: () => {},
    };

    await runWebsiteCollector(ctx);
    expect(ctx.discovered.socials.x).toBe("override_x");
    expect(ctx.discovered.socials.github).toBe("scraped_gh");
  });
});
