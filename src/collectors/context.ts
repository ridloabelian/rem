import { type DiscoveredContext, type EvidenceStore } from "../core/evidence.js";
import type { Target } from "../core/target.js";

export interface CollectorContext {
  target: Target;
  store: EvidenceStore;
  discovered: DiscoveredContext;
  log: (msg: string) => void;
}

export function createEmptyDiscovered(): DiscoveredContext {
  return {
    ctas: [],
    socials: {},
    appStoreIds: [],
    playStoreIds: [],
    atsUrls: [],
    gtmIds: [],
    outboundLinks: [],
    hasPricingPage: false,
    hasDemoOrSales: false,
    hasAffiliatePage: false,
    hasFreePlanOrTrial: false,
    hasCommunityLinks: false,
    founderNames: [],
    logos: [],
  };
}
