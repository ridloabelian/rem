import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface Harness {
  version: string;
  sha: string;
  dir: string;
  files: Record<string, string>;
}

/** Resolves the versioned harness directory relative to src/ or dist/. */
export function harnessDir(): string {
  if (process.env.REM_HARNESS_DIR) return process.env.REM_HARNESS_DIR;
  // Both src/core/harness.ts and dist/core/harness.js sit two levels below the package root.
  return join(dirname(fileURLToPath(import.meta.url)), "..", "..", "harness");
}

/** Loads harness/manifest.json and all referenced markdown files with a deterministic SHA-256 fingerprint. */
export function loadHarness(dir = harnessDir()): Harness {
  const manifestPath = join(dir, "manifest.json");
  if (!existsSync(manifestPath)) {
    throw new Error(`Harness manifest not found at ${manifestPath}`);
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { version: string; files: string[] };
  const files: Record<string, string> = {};
  const missing: string[] = [];
  const hash = createHash("sha256");

  for (const f of [...manifest.files].sort()) {
    const full = join(dir, f);
    if (!existsSync(full)) {
      missing.push(f);
      continue;
    }
    const content = readFileSync(full, "utf8");
    files[f] = content;
    hash.update(`${f}\0${content}\0`);
  }
  if (missing.length) {
    throw new Error(`Harness is missing files: ${missing.join(", ")}`);
  }
  return {
    version: manifest.version,
    sha: hash.digest("hex").slice(0, 12),
    dir,
    files,
  };
}

/** Retrieves a specific channel playbook markdown from a loaded harness. */
export function getPlaybook(h: Harness, name: string): string | null {
  const normalized = name.replace(/^playbooks\//, "").replace(/\.md$/, "");
  const key = `playbooks/${normalized}.md`;
  return h.files[key] ?? null;
}

/** Lists available channel playbook slugs. */
export function listPlaybooks(h: Harness): string[] {
  return Object.keys(h.files)
    .filter(f => f.startsWith("playbooks/") && f.endsWith(".md"))
    .map(f => f.slice("playbooks/".length, -".md".length))
    .sort();
}

/** Builds the complete analyst system prompt from the loaded harness bundle. */
export function buildSystemPrompt(h: Harness): string {
  const playbooks = listPlaybooks(h)
    .map(name => h.files[`playbooks/${name}.md`]!.trim())
    .join("\n\n");
  return [
    h.files["system.md"] ?? "",
    h.files["guardrails.md"] ?? "",
    h.files["report-template.md"] ?? "",
    h.files["lessons.md"] ?? "",
    `# Channel Playbooks\n\n${playbooks}`,
  ]
    .map(s => s.trim())
    .filter(Boolean)
    .join("\n\n---\n\n");
}
