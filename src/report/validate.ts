import type { EvidenceBundle } from "../core/evidence.js";

const REQUIRED_SECTIONS = [
  "TL;DR",
  "Channel scorecard",
  "The engine",
  "Paid",
  "SEO",
  "Tech stack",
  "Funnel",
  "Steal this playbook",
  "Unknowns",
] as const;

export interface ValidationCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface ValidationResult {
  ok: boolean;
  score: number;
  checks: ValidationCheck[];
}

function sectionBody(md: string, headingNeedle: string): string {
  const lines = md.split(/\r?\n/);
  const start = lines.findIndex(l => /^#{1,3}\s+/.test(l) && l.toLowerCase().includes(headingNeedle.toLowerCase()));
  if (start < 0) return "";
  const end = lines.findIndex((l, i) => i > start && /^#{1,2}\s+/.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
}

/** Evaluates a synthesized report against REM's strict evidence contract and template rules. */
export function validateReport(markdown: string, bundle: Pick<EvidenceBundle, "evidence" | "unknowns">): ValidationResult {
  const validIds = new Set(bundle.evidence.map(e => e.id));
  const citedIds = [...markdown.matchAll(/\[(E\d+(?:\s*,\s*E\d+)*)\]/g)].flatMap(m => m[1]!.split(/\s*,\s*/));
  const dangling = [...new Set(citedIds.filter(id => !validIds.has(id)))];

  const headings = [...markdown.matchAll(/^#{1,3}\s+(.+)$/gm)].map(m => m[1]!.trim().toLowerCase());
  const missingSections = REQUIRED_SECTIONS.filter(req => !headings.some(h => h.includes(req.toLowerCase())));

  const playbookLines = sectionBody(markdown, "steal this playbook")
    .split(/\r?\n/)
    .filter(l => /^\s*\d+\./.test(l));
  const groundedSteps = playbookLines.filter(l => /\[E\d+/.test(l));

  const tldrLines = sectionBody(markdown, "tl;dr")
    .split(/\r?\n/)
    .filter(l => /^\s*[-*]/.test(l));
  const groundedTldr = tldrLines.filter(l => /\[E\d+/.test(l));

  const fabricatedSpend = [
    ...markdown.matchAll(/\$\s?\d[\d,.]*\s?(?:k|m|b)?\s*(?:\/\s?(?:mo|month|wk|week|yr|year|day))?\s*(?:in|of|per)?\s*(?:monthly\s+)?(?:ad|paid|meta|google|tiktok)\s*spend/gi),
  ].map(m => m[0]);

  const hasUnknownsHeading = headings.some(h => h.includes("unknown"));

  const checks: ValidationCheck[] = [
    {
      name: "citations resolve",
      ok: dangling.length === 0 && citedIds.length > 0,
      detail: dangling.length
        ? `unknown citation ids: ${dangling.join(", ")}`
        : citedIds.length === 0
          ? "no [E#] citations found"
          : `${citedIds.length} citations valid`,
    },
    {
      name: "required sections",
      ok: missingSections.length === 0,
      detail: missingSections.length ? `missing: ${missingSections.join(", ")}` : "all required sections present",
    },
    {
      name: "playbook grounded",
      ok: playbookLines.length >= 5 && groundedSteps.length >= Math.ceil(playbookLines.length * 0.8),
      detail: `${groundedSteps.length}/${playbookLines.length} numbered steps cite evidence (min 5 steps, >=80% cited)`,
    },
    {
      name: "tl;dr grounded",
      ok: tldrLines.length >= 3 && groundedTldr.length === tldrLines.length,
      detail: `${groundedTldr.length}/${tldrLines.length} bullets cite evidence (min 3 bullets, 100% cited)`,
    },
    {
      name: "no invented spend",
      ok: fabricatedSpend.length === 0,
      detail: fabricatedSpend.length ? `unverified spend strings: ${fabricatedSpend.join("; ")}` : "none",
    },
    {
      name: "unknowns reported",
      ok: bundle.unknowns.length === 0 || hasUnknownsHeading,
      detail: `${bundle.unknowns.length} unknowns in bundle`,
    },
  ];

  const passed = checks.filter(c => c.ok).length;
  return {
    ok: passed === checks.length,
    score: Math.round((passed / checks.length) * 100) / 100,
    checks,
  };
}
