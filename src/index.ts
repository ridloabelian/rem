export { COLLECTORS, TOOL_VERSION as VERSION, collectAll as reverseEngineer, type CollectOptions } from "./collectors/index.js";
export {
  analyzeMetaAds,
  resolveMetaPython,
  searchMetaAds,
  searchMetaAdsBatch,
  type MetaAdsAdvertiserSummary,
  type MetaAdsAnalysis,
  type MetaAdsBatchResult,
  type MetaAdsSearchOptions,
  type MetaAdsSearchResult,
  type NormalizedMetaAd,
} from "./collectors/meta-ads.js";
export type {
  ChannelName,
  ChannelScore,
  CollectorName,
  CollectorRun,
  ContentItem,
  DiscoveredContext,
  Evidence,
  EvidenceBundle,
  EvidenceKind,
  InjectionFlag,
  Unknown,
} from "./core/evidence.js";
export { diffRuns, renderDiff, type RunDiff } from "./core/diff.js";
export { buildSystemPrompt, getPlaybook, listPlaybooks, loadHarness, type Harness } from "./core/harness.js";
export { buildPlaybookSpec, type PlaybookSpec } from "./core/playbook-spec.js";
export { buildScorecard } from "./core/scorecard.js";
export { assertSafeUrl, detectPromptInjection, isPrivateIp, sanitizeUntrustedText, wrapUntrusted } from "./core/security.js";
export { parseTarget, registrableDomain, type Target } from "./core/target.js";
export { channelLabel, evidenceAppendix, renderMarkdown, scorecardTable, unknownsSection } from "./report/markdown.js";
export { validateReport, type ValidationCheck, type ValidationResult } from "./report/validate.js";
export { runCanary, type CanaryReport } from "./canary.js";
