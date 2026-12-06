import { assertSafeUrl, type LookupFn } from "./security.js";
import { TOOL_VERSION } from "./version.js";

export interface FetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  accept?: string;
  headers?: Record<string, string>;
  lookupFn?: LookupFn;
}

export interface SafeFetchResponse {
  ok: boolean;
  status: number;
  url: string;
  contentType: string;
  buffer: Buffer;
  text: string;
}

export const USER_AGENT = `rem-growth-bot/${TOOL_VERSION} (+https://github.com/ridloabelian/rem)`;

async function readBoundedBuffer(res: Response, maxBytes: number): Promise<Buffer> {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    const remaining = maxBytes - total;
    if (remaining <= 0) {
      await reader.cancel();
      break;
    }
    if (value.byteLength > remaining) {
      chunks.push(value.subarray(0, remaining));
      total += remaining;
      await reader.cancel();
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  return Buffer.concat(chunks, total);
}

/** Performs an SSRF-safe, size-bounded HTTP GET with validated manual redirects. */
export async function safeFetch(rawUrl: string, opts: FetchOptions = {}): Promise<SafeFetchResponse> {
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const maxBytes = opts.maxBytes ?? 2 * 1024 * 1024;
  const maxRedirects = opts.maxRedirects ?? 5;
  const deadline = Date.now() + timeoutMs;

  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeUrl = await assertSafeUrl(currentUrl, opts.lookupFn);
    const remainingMs = Math.max(500, deadline - Date.now());
    const res = await fetch(safeUrl.toString(), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(remainingMs),
      headers: {
        "user-agent": USER_AGENT,
        accept: opts.accept ?? "text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.8",
        ...opts.headers,
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      await res.body?.cancel();
      if (!loc) {
        return { ok: false, status: res.status, url: safeUrl.toString(), contentType: "", buffer: Buffer.alloc(0), text: "" };
      }
      if (hop === maxRedirects) {
        throw new Error(`Too many redirects (>${maxRedirects}) fetching ${rawUrl}`);
      }
      currentUrl = new URL(loc, safeUrl).toString();
      continue;
    }

    const buffer = await readBoundedBuffer(res, maxBytes);
    const contentType = res.headers.get("content-type") ?? "";
    return {
      ok: res.ok,
      status: res.status,
      url: safeUrl.toString(),
      contentType,
      buffer,
      text: buffer.toString("utf8"),
    };
  }

  throw new Error(`Redirect loop fetching ${rawUrl}`);
}

/** Helper that returns decoded JSON on HTTP 2xx or null otherwise. */
export async function safeFetchJson<T = unknown>(rawUrl: string, opts: FetchOptions = {}): Promise<T | null> {
  try {
    const res = await safeFetch(rawUrl, { accept: "application/json", ...opts });
    if (!res.ok) return null;
    return JSON.parse(res.text) as T;
  } catch {
    return null;
  }
}
