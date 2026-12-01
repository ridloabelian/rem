import { detectPromptInjection, sanitizeUntrustedText } from "./security.js";
import type { Target } from "./target.js";

export type CollectorName =
  | "website"
  | "stack"
  | "seo_geo"
  | "dns_infra"
  | "wayback"
  | "apps"
  | "apple_ads"
  | "hackernews"
  | "jobs"
  | "ad_intel"
  | "meta_ads";

export type ChannelName =
  | "paid_meta"
  | "paid_apple"
  | "paid_pixels"
  | "seo"
  | "geo"
  | "email_lifecycle"
  | "launches_hn"
  | "app_stores"
  | "sales_led"
  | "affiliate"
  | "abm_outbound"
  | "experimentation"
  | "hiring_growth"
  | "community"
  | "positioning_history";

export type EvidenceKind = "observation" | "derivation";

export interface Evidence {
  id: string;
  observedAt: string;
  collector: CollectorName;
  kind: EvidenceKind;
  title: string;
  url?: string;
  data: Record<string, unknown>;
}

export interface Unknown {
  channel: string;
  collector: CollectorName;
  reason: string;
  manualCheck?: string;
}

export interface ContentItem {
  collector: CollectorName;
  platform: string;
  title: string;
  text?: string;
  url: string;
  date?: string;
  metrics?: Record<string, number>;
}

export interface InjectionFlag {
  collector: CollectorName;
  url?: string;
  patterns: string[];
  snippet: string;
}

export interface CollectorRun {
  collector: CollectorName;
  status: "ok" | "partial" | "skipped" | "error";
  durationMs: number;
  evidenceCount: number;
  unknownCount: number;
  error?: string;
}

export interface ChannelScore {
  channel: ChannelName;
  status: "active" | "signal_only" | "none" | "unknown";
  strength: 0 | 1 | 2 | 3;
  signal: string;
  evidence: string[];
}

export interface DiscoveredContext {
  homepageHtml?: string;
  homepageUrl?: string;
  title?: string;
  h1?: string;
  ctas: string[];
  socials: Record<string, string>;
  appStoreIds: string[];
  playStoreIds: string[];
  atsUrls: string[];
  gtmIds: string[];
  outboundLinks: string[];
  hasPricingPage: boolean;
  hasDemoOrSales: boolean;
  hasAffiliatePage: boolean;
  hasFreePlanOrTrial: boolean;
  hasCommunityLinks: boolean;
  founderNames: string[];
  logos: string[];
}

export interface EvidenceBundle {
  tool: { name: "rem"; version: string };
  harness: { version: string; sha: string };
  target: Target;
  generatedAt: string;
  brand: string;
  discovered: Omit<DiscoveredContext, "homepageHtml">;
  scorecard: ChannelScore[];
  evidence: Evidence[];
  unknowns: Unknown[];
  content: ContentItem[];
  securityFlags: InjectionFlag[];
  collectors: CollectorRun[];
}

export function clip(text: string, max = 280): string {
  return sanitizeUntrustedText(text, max);
}

/** Deterministic evidence store enforcing sequential E1..En IDs and prompt-injection checks. */
export class EvidenceStore {
  readonly items: Evidence[] = [];
  readonly unknowns: Unknown[] = [];
  readonly contentItems: ContentItem[] = [];
  readonly securityFlags: InjectionFlag[] = [];
  private seq = 0;

  private add(kind: EvidenceKind, collector: CollectorName, title: string, data: Record<string, unknown>, url?: string): Evidence {
    this.seq += 1;
    const ev: Evidence = {
      id: `E${this.seq}`,
      observedAt: new Date().toISOString(),
      collector,
      kind,
      title: clip(title, 200),
      ...(url ? { url } : {}),
      data,
    };
    this.items.push(ev);
    return ev;
  }

  observe(collector: CollectorName, title: string, data: Record<string, unknown>, url?: string): Evidence {
    return this.add("observation", collector, title, data, url);
  }

  derive(collector: CollectorName, title: string, data: Record<string, unknown>, url?: string): Evidence {
    return this.add("derivation", collector, title, data, url);
  }

  unknown(collector: CollectorName, channel: string, reason: string, manualCheck?: string): void {
    this.unknowns.push({
      collector,
      channel,
      reason: clip(reason, 240),
      ...(manualCheck ? { manualCheck } : {}),
    });
  }

  content(item: ContentItem): void {
    this.scanText(item.collector, `${item.title} ${item.text ?? ""}`, item.url);
    this.contentItems.push({
      ...item,
      title: clip(item.title, 220),
      ...(item.text ? { text: clip(item.text, 500) } : {}),
    });
  }

  /** Scans untrusted public text for prompt-injection attempts and records flags cleanly. */
  scanText(collector: CollectorName, text: string, url?: string): string[] {
    if (!text) return [];
    const patterns = detectPromptInjection(text);
    if (patterns.length) {
      this.securityFlags.push({
        collector,
        ...(url ? { url } : {}),
        patterns,
        snippet: clip(text, 160),
      });
    }
    return patterns;
  }
}
