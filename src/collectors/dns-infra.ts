import { resolveMx, resolveTxt } from "node:dns/promises";
import { safeFetchJson } from "../core/http.js";
import type { CollectorContext } from "./context.js";

export interface DnsAnalysis {
  mxHosts: string[];
  emailProviders: string[];
  verifications: string[];
  spfIncludes: string[];
}

const PROVIDER_PATTERNS: Array<[string, RegExp]> = [
  ["Google Workspace", /aspmx\.l\.google\.com|googlemail\.com|_spf\.google\.com/i],
  ["Microsoft 365", /mail\.protection\.outlook\.com|spf\.protection\.outlook\.com/i],
  ["HubSpot", /hubspotemail\.net|hubspot\.net/i],
  ["Klaviyo", /klaviyomail\.com|klaviyo/i],
  ["Customer.io", /customeriomail\.com|customer\.io/i],
  ["SendGrid", /sendgrid\.net/i],
  ["Postmark", /mtasv\.net|postmarkapp\.com/i],
  ["Mailgun", /mailgun\.org/i],
  ["Resend", /resend\.com/i],
  ["Brevo", /sendinblue\.com|brevo\.com/i],
  ["Amazon SES", /amazonses\.com/i],
  ["Salesforce / Pardot", /pardot\.com|salesforce\.com/i],
  ["Intercom", /intercom-mail\.com/i],
  ["Marketo", /mktomail\.com/i],
];

const VERIFICATION_PREFIXES: Array<[string, RegExp]> = [
  ["google-site-verification", /^google-site-verification=/i],
  ["facebook-domain-verification", /^facebook-domain-verification=/i],
  ["ahrefs-site-verification", /^ahrefs-site-verification_/i],
  ["apple-domain-verification", /^apple-domain-verification=/i],
  ["stripe-verification", /^stripe-verification=/i],
  ["hubspot-verification", /^hubspot-developer-verification=/i],
  ["openai-domain-verification", /^openai-domain-verification=/i],
];

const MARKETING_SUBDOMAIN_PREFIXES = [
  "blog",
  "docs",
  "community",
  "forum",
  "academy",
  "learn",
  "partners",
  "affiliates",
  "developers",
  "status",
  "changelog",
  "help",
  "support",
];

/** Pure DNS record analyzer extracting ESPs, CRM mailers, SPF includes, and site verification tokens. */
export function analyzeDnsRecords(txtChunks: string[][], mxRecords: Array<{ exchange: string; priority: number }>): DnsAnalysis {
  const flatTxt = txtChunks.map(c => c.join("")).filter(Boolean);
  const mxHosts = [...new Set(mxRecords.map(m => m.exchange.toLowerCase()))].sort();

  const spfIncludes: string[] = [];
  for (const t of flatTxt) {
    if (/^v=spf1\b/i.test(t)) {
      for (const m of t.matchAll(/include:([^\s]+)/gi)) {
        if (m[1]) spfIncludes.push(m[1].toLowerCase());
      }
    }
  }

  const combined = [...mxHosts, ...flatTxt, ...spfIncludes].join(" \n ");
  const emailProviders: string[] = [];
  for (const [label, re] of PROVIDER_PATTERNS) {
    if (re.test(combined)) emailProviders.push(label);
  }

  const verifications: string[] = [];
  for (const t of flatTxt) {
    for (const [label, re] of VERIFICATION_PREFIXES) {
      if (re.test(t)) verifications.push(label);
    }
  }

  return {
    mxHosts: mxHosts.slice(0, 10),
    emailProviders: [...new Set(emailProviders)],
    verifications: [...new Set(verifications)],
    spfIncludes: [...new Set(spfIncludes)].slice(0, 15),
  };
}

/** Inspects TXT/MX DNS records and public Certificate Transparency logs (crt.sh) for marketing surface area. */
export async function runDnsInfraCollector(ctx: CollectorContext): Promise<void> {
  if (ctx.target.appStoreId || ctx.target.playStoreId) return;
  const domain = ctx.target.domain;

  const [txtRes, mxRes, crtRes] = await Promise.allSettled([
    resolveTxt(domain),
    resolveMx(domain),
    safeFetchJson<Array<{ name_value?: string }>>(`https://crt.sh/?q=%25.${encodeURIComponent(domain)}&output=json`, {
      timeoutMs: 6_000,
      maxBytes: 2 * 1024 * 1024,
    }),
  ]);

  const txt = txtRes.status === "fulfilled" ? txtRes.value : [];
  const mx = mxRes.status === "fulfilled" ? mxRes.value : [];

  if (txt.length || mx.length) {
    const dnsData = analyzeDnsRecords(txt, mx);
    ctx.store.observe(
      "dns_infra",
      `DNS email & verification stack (${dnsData.emailProviders.length} providers, ${dnsData.verifications.length} verifications)`,
      { ...dnsData },
    );
  } else {
    ctx.store.unknown("dns_infra", "email_lifecycle", `DNS TXT/MX lookup returned no records for ${domain}`);
  }

  if (crtRes.status === "fulfilled" && Array.isArray(crtRes.value)) {
    const subs = new Set<string>();
    for (const row of crtRes.value.slice(0, 500)) {
      const names = String(row.name_value ?? "").split(/\s+/);
      for (const n of names) {
        const clean = n.toLowerCase().replace(/^\*\./, "");
        if (clean.endsWith(`.${domain}`) && clean !== domain) subs.add(clean);
      }
    }
    const allSubs = [...subs].sort();
    const marketingSubdomains = allSubs.filter(s => {
      const label = s.slice(0, s.length - domain.length - 1).split(".").pop() ?? "";
      return MARKETING_SUBDOMAIN_PREFIXES.includes(label);
    });
    if (allSubs.length) {
      ctx.store.observe(
        "dns_infra",
        `Marketing subdomains (${marketingSubdomains.length} marketing out of ${allSubs.length} CT-logged subdomains)`,
        {
          totalSubdomains: allSubs.length,
          marketingSubdomains: marketingSubdomains.slice(0, 25),
          sampleSubdomains: allSubs.slice(0, 25),
        },
        `https://crt.sh/?q=%25.${encodeURIComponent(domain)}`,
      );
    }
  }
}
