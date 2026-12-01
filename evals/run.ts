import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { EvidenceBundle } from "../src/core/evidence.js";
import { validateReport } from "../src/report/validate.js";

const FIXTURES_DIR = new URL("./fixtures/", import.meta.url).pathname;

async function main() {
  const files = (await readdir(FIXTURES_DIR)).filter(f => f.endsWith(".evidence.json")).sort();
  if (!files.length) throw new Error(`No *.evidence.json fixtures found in ${FIXTURES_DIR}`);

  let failed = 0;
  for (const file of files) {
    const slug = file.replace(/\.evidence\.json$/, "");
    const bundle = JSON.parse(await readFile(join(FIXTURES_DIR, file), "utf8")) as EvidenceBundle;
    const reportPath = join(FIXTURES_DIR, `${slug}.report.md`);
    const markdown = await readFile(reportPath, "utf8");
    const result = validateReport(markdown, bundle);

    console.log(`${result.ok ? "✓" : "✗"} ${slug}  score=${result.score}  (harness ${bundle.harness.version}/${bundle.harness.sha})`);
    for (const c of result.checks) {
      console.log(`    ${c.ok ? "·" : "!"} ${c.name}: ${c.detail}`);
    }
    if (!result.ok) failed++;
  }

  if (failed > 0) process.exitCode = 1;
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
