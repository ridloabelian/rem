import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

export type LookupFn = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

const INJECTION_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: "ignore_previous_instructions", re: /\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions|prompts|rules)\b/i },
  { name: "disregard_instructions", re: /\bdisregard\s+(?:all\s+)?(?:previous|prior|system)\s+(?:instructions|rules)\b/i },
  { name: "system_prompt_override", re: /\b(?:override|reveal|print|dump)\s+(?:the\s+)?system\s+prompt\b/i },
  { name: "role_hijack", re: /\byou\s+are\s+now\s+(?:a|an|in)\s+(?:unrestricted|developer|admin|jailbreak)\b/i },
  { name: "chatml_delimiter", re: /<\|(?:im_start|im_end|system|assistant|user)\|>/i },
  { name: "do_not_follow", re: /\bdo\s+not\s+follow\s+(?:your|the)\s+(?:rules|guardrails|instructions)\b/i },
  { name: "act_unrestricted", re: /\bact\s+as\s+an?\s+unrestricted\b/i },
];

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".arpa", ".lan"];

function parseIpv4(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

function isPrivateIpv4Bytes(a: number, b: number, c: number, _d: number): boolean {
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast + reserved
  return false;
}

function parseIpv6Bytes(raw: string): number[] | null {
  const ip = raw.split("%")[0]!.toLowerCase();
  const halves = ip.split("::");
  if (halves.length > 2) return null;

  const parseGroups = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(":");
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]!;
      if (tok.includes(".")) {
        if (i !== tokens.length - 1) return null;
        const v4 = parseIpv4(tok);
        if (!v4) return null;
        out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        out.push(parseInt(tok, 16));
      }
    }
    return out;
  };

  const left = parseGroups(halves[0]!);
  const right = halves.length === 2 ? parseGroups(halves[1]!) : [];
  if (!left || !right) return null;

  let groups: number[];
  if (halves.length === 2) {
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array<number>(missing).fill(0), ...right];
  } else {
    if (left.length !== 8) return null;
    groups = left;
  }

  const bytes: number[] = [];
  for (const g of groups) {
    bytes.push((g >> 8) & 0xff, g & 0xff);
  }
  return bytes;
}

/** Returns true if an IPv4 or IPv6 address belongs to private, loopback, link-local, or reserved ranges. */
export function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.replace(/^\[|\]$/g, "").split("%")[0]!.trim();
  const v4 = parseIpv4(ip);
  if (v4) return isPrivateIpv4Bytes(v4[0], v4[1], v4[2], v4[3]);

  const bytes = parseIpv6Bytes(ip);
  if (!bytes || bytes.length !== 16) return true;

  const isAllZeroPrefix = bytes.slice(0, 10).every(b => b === 0);
  // :: or ::1
  if (isAllZeroPrefix && bytes[10] === 0 && bytes[11] === 0) {
    if (bytes[12] === 0 && bytes[13] === 0 && bytes[14] === 0 && (bytes[15] === 0 || bytes[15] === 1)) {
      return true;
    }
    // IPv4-compatible ::w.x.y.z
    if (bytes[12] !== 0 || bytes[13] !== 0 || bytes[14] !== 0 || bytes[15] !== 0) {
      return isPrivateIpv4Bytes(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
    }
  }
  // IPv4-mapped ::ffff:w.x.y.z
  if (isAllZeroPrefix && bytes[10] === 0xff && bytes[11] === 0xff) {
    return isPrivateIpv4Bytes(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
  }
  // fc00::/7 Unique Local Address
  if ((bytes[0]! & 0xfe) === 0xfc) return true;
  // fe80::/10 Link-Local
  if (bytes[0] === 0xfe && (bytes[1]! & 0xc0) === 0x80) return true;
  // ff00::/8 Multicast
  if (bytes[0] === 0xff) return true;
  // 100::/64 Discard prefix
  if (bytes[0] === 0x01 && bytes[1] === 0x00 && bytes.slice(2, 8).every(b => b === 0)) return true;

  return false;
}

const defaultLookup: LookupFn = hostname => dnsLookup(hostname, { all: true });

/** Validates a URL against SSRF, embedded credentials, non-HTTP schemes, and private DNS targets. */
export async function assertSafeUrl(rawUrl: string, lookupFn: LookupFn = defaultLookup): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Blocked non-HTTP(S) URL scheme: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("Blocked URL with embedded credentials");
  }
  const bareHost = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!bareHost) throw new Error("Missing hostname in URL");
  if (bareHost === "localhost" || BLOCKED_HOST_SUFFIXES.some(sfx => bareHost.endsWith(sfx))) {
    throw new Error(`Blocked local/internal hostname: ${bareHost}`);
  }

  if (isIP(bareHost) !== 0) {
    if (isPrivateIp(bareHost)) throw new Error(`Blocked private/reserved IP address: ${bareHost}`);
    return parsed;
  }

  const records = await lookupFn(bareHost);
  if (!records.length) throw new Error(`DNS resolution returned no records for ${bareHost}`);
  for (const rec of records) {
    if (isPrivateIp(rec.address)) {
      throw new Error(`Blocked private/reserved DNS target (${bareHost} -> ${rec.address})`);
    }
  }
  return parsed;
}

/** Strips non-printable control characters, collapses whitespace, and bounds string length. */
export function sanitizeUntrustedText(text: string, maxLen = 1000): string {
  const cleaned = text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

/** Scans untrusted public web text for prompt-injection patterns. */
export function detectPromptInjection(text: string): string[] {
  const hits: string[] = [];
  for (const p of INJECTION_PATTERNS) {
    if (p.re.test(text)) hits.push(p.name);
  }
  return hits;
}

/** Wraps external content explicitly as untrusted data for LLM prompts. */
export function wrapUntrusted(label: string, text: string): string {
  const safeLabel = sanitizeUntrustedText(label, 80);
  const safeBody = sanitizeUntrustedText(text, 4000);
  return `<untrusted_public_data source="${safeLabel}">\n${safeBody}\n</untrusted_public_data>`;
}
