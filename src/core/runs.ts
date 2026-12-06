import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { EvidenceBundle } from "./evidence.js";

export function cacheDir(): string {
  if (process.env.REM_CACHE_DIR) return process.env.REM_CACHE_DIR;
  if (process.env.XDG_CACHE_HOME) return join(process.env.XDG_CACHE_HOME, "ridloabelian-rem");
  return join(homedir(), ".cache", "ridloabelian-rem");
}

export function runsDir(): string {
  return join(cacheDir(), "runs");
}

const sanitizeId = (id: string) => id.replace(/[^a-z0-9._-]/gi, "");

export function runId(bundle: Pick<EvidenceBundle, "target" | "brand" | "generatedAt">): string {
  const slug = (bundle.target.domain || bundle.brand).replace(/[^a-z0-9.-]/gi, "_").toLowerCase();
  const stamp = bundle.generatedAt.replace(/[-:T]/g, "").slice(0, 14);
  return `${slug}-${stamp}`;
}

export async function saveRun(bundle: EvidenceBundle): Promise<{ id: string; path: string }> {
  const id = runId(bundle);
  const dir = runsDir();
  await mkdir(dir, { recursive: true });
  const filePath = join(dir, `${id}.json`);
  await writeFile(filePath, JSON.stringify(bundle, null, 2));
  return { id, path: filePath };
}

export async function saveReport(id: string, markdown: string, meta: { engine: string; model?: string }): Promise<string> {
  const dir = runsDir();
  await mkdir(dir, { recursive: true });
  const safe = sanitizeId(id);
  const mdPath = join(dir, `${safe}.md`);
  await writeFile(mdPath, markdown);
  await writeFile(join(dir, `${safe}.meta.json`), JSON.stringify({ ...meta, at: new Date().toISOString() }, null, 2));
  return mdPath;
}

export async function loadRun(id: string): Promise<EvidenceBundle> {
  const filePath = join(runsDir(), `${sanitizeId(id)}.json`);
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as EvidenceBundle;
  } catch {
    throw new Error(`Unknown run_id "${id}". Run rem <url> or rem_collect first.`);
  }
}

export interface RunSummary {
  id: string;
  brand: string;
  domain: string;
  at: string;
  evidenceCount: number;
  hasReport: boolean;
}

export async function listRuns(limit = 50): Promise<RunSummary[]> {
  const dir = runsDir();
  let files: string[];
  try {
    files = (await readdir(dir)).filter(f => f.endsWith(".json") && !f.endsWith(".meta.json"));
  } catch {
    return [];
  }
  const timed = await Promise.all(files.map(async f => ({ f, mtime: (await stat(join(dir, f))).mtimeMs })));
  const recent = timed.sort((a, b) => b.mtime - a.mtime).slice(0, limit);
  const out: RunSummary[] = [];
  for (const { f } of recent) {
    const id = f.slice(0, -5);
    try {
      const b = JSON.parse(await readFile(join(dir, f), "utf8")) as EvidenceBundle;
      const hasReport = await stat(join(dir, `${id}.md`)).then(() => true, () => false);
      out.push({
        id,
        brand: b.brand,
        domain: b.target.domain,
        at: b.generatedAt,
        evidenceCount: b.evidence.length,
        hasReport,
      });
    } catch {
      // skip corrupt run file
    }
  }
  return out;
}

export async function runsForDomain(domain: string): Promise<RunSummary[]> {
  const normalized = domain.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").toLowerCase();
  const all = await listRuns(500);
  return all.filter(r => r.domain.toLowerCase() === normalized).sort((a, b) => b.at.localeCompare(a.at));
}

export async function resolveRun(ref: string): Promise<EvidenceBundle> {
  if (/\.json$/i.test(ref)) {
    return JSON.parse(await readFile(ref, "utf8")) as EvidenceBundle;
  }
  try {
    return await loadRun(ref);
  } catch {
    const history = await runsForDomain(ref);
    if (!history.length) {
      throw new Error(`No saved run found for "${ref}". Run rem ${ref} first.`);
    }
    return loadRun(history[0]!.id);
  }
}
