export interface Target {
  input: string;
  url: string;
  domain: string;
  brand: string;
  slug: string;
  appStoreId?: string;
  playStoreId?: string;
}

const MULTI_PART_TLDS = new Set([
  "co.uk", "org.uk", "ac.uk", "co.id", "or.id", "ac.id", "web.id",
  "com.au", "net.au", "com.br", "co.jp", "co.kr", "co.in", "com.sg",
  "com.mx", "com.tr", "co.nz", "co.za", "com.my", "com.ph", "com.vn",
]);

/** Extracts the registrable domain (eTLD+1 heuristic) from a hostname. */
export function registrableDomain(hostname: string): string {
  const host = hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2) return host;
  const lastTwo = parts.slice(-2).join(".");
  if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return lastTwo;
}

/** Derives a human-readable brand name and slug from a domain or app slug. */
export function deriveBrand(domain: string): { brand: string; slug: string } {
  const reg = registrableDomain(domain);
  const label = reg.split(".")[0] || reg;
  const brand = label
    .split(/[-_]+/)
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
  return { brand: brand || reg, slug: label.toLowerCase() };
}

/** Normalizes a domain, website URL, App Store link, or Google Play link into a structured Target. */
export function parseTarget(rawInput: string): Target {
  const trimmed = rawInput.trim();
  if (!trimmed) throw new Error("Target URL or domain cannot be empty");

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    throw new Error(`Invalid target: ${rawInput}`);
  }

  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const appMatch = host === "apps.apple.com" ? u.pathname.match(/\/id(\d{5,})/) : null;
  const playId = host === "play.google.com" ? u.searchParams.get("id") ?? undefined : undefined;

  if (appMatch) {
    const slugMatch = u.pathname.match(/\/app\/([^/]+)\/id\d+/);
    const rawSlug = slugMatch?.[1] ?? `app-${appMatch[1]}`;
    const brand = rawSlug
      .split("-")
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
    return {
      input: rawInput,
      url: u.toString(),
      domain: host,
      brand,
      slug: rawSlug.toLowerCase(),
      appStoreId: appMatch[1],
    };
  }

  if (playId) {
    const segs = playId.split(".");
    const rawSlug = segs[segs.length - 1] || playId;
    const brand = rawSlug.charAt(0).toUpperCase() + rawSlug.slice(1);
    return {
      input: rawInput,
      url: u.toString(),
      domain: host,
      brand,
      slug: rawSlug.toLowerCase(),
      playStoreId: playId,
    };
  }

  const domain = registrableDomain(host);
  const { brand, slug } = deriveBrand(domain);
  const origin = `${u.protocol}//${u.hostname}`;
  return {
    input: rawInput,
    url: origin,
    domain,
    brand,
    slug,
  };
}
