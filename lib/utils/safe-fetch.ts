import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Server-side fetch of a user-supplied URL without SSRF: http(s) only, the
 * host must resolve to a public address (checked after DNS, so a hostname
 * pointing at 127.0.0.1 or the cloud metadata IP is refused too), redirects
 * are never followed, and the body is bounded in time and size.
 */

export const SAFE_FETCH_MAX_BYTES = 25 * 1024 * 1024;
export const SAFE_FETCH_TIMEOUT_MS = 20_000;

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

function ipv4Octets(ip: string): number[] | null {
  const parts = ip.split(".").map(Number);
  return parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? parts : null;
}

/** Loopback, link-local, private, multicast, unspecified, CGNAT and other non-public ranges. */
export function isPrivateIp(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) {
    const o = ipv4Octets(ip);
    if (!o) return true;
    const [a, b] = o;
    return (
      a === 0 || // 0.0.0.0/8
      a === 10 || // 10/8
      a === 127 || // loopback
      (a === 100 && b >= 64 && b <= 127) || // CGNAT 100.64/10
      (a === 169 && b === 254) || // link-local + cloud metadata
      (a === 172 && b >= 16 && b <= 31) || // 172.16/12
      (a === 192 && b === 168) || // 192.168/16
      (a === 192 && b === 0 && o[2] === 0) || // 192.0.0/24
      (a === 198 && (b === 18 || b === 19)) || // benchmarking 198.18/15
      a >= 224 // multicast + reserved + broadcast
    );
  }
  if (kind === 6) {
    const lower = ip.toLowerCase();
    // IPv4-mapped (::ffff:a.b.c.d) — judge the embedded IPv4.
    const mapped = lower.match(/^(?:0*:)*ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    const expanded = lower.replace(/^\[|\]$/g, "");
    if (expanded === "::" || expanded === "::1") return true;
    const first = parseInt(expanded.split(":")[0] || "0", 16);
    return (
      (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
      (first & 0xffc0) === 0xfe80 || // fe80::/10 link-local
      (first & 0xff00) === 0xff00 || // ff00::/8 multicast
      first === 0x2002 || // 6to4 (embeds IPv4 we can't vet here)
      expanded.startsWith("64:ff9b:") // NAT64
    );
  }
  return true;
}

/** Throws UnsafeUrlError unless `raw` is a public http(s) URL. Returns the parsed URL. */
export async function assertPublicHttpUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UnsafeUrlError("Only http(s) URLs are allowed");
  }
  if (url.username || url.password) throw new UnsafeUrlError("Credentials in URLs are not allowed");

  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
    throw new UnsafeUrlError("Host is not allowed");
  }
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new UnsafeUrlError("Host is not allowed");
    return url;
  }
  let addresses: { address: string }[];
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw new UnsafeUrlError("Host could not be resolved");
  }
  if (addresses.length === 0 || addresses.some(({ address }) => isPrivateIp(address))) {
    throw new UnsafeUrlError("Host is not allowed");
  }
  return url;
}

/**
 * fetch() a public http(s) URL with no redirects, a timeout and a body size
 * cap. Resolves to the response body as a Buffer.
 */
export async function safeFetchBuffer(
  raw: string,
  opts: { maxBytes?: number; timeoutMs?: number } = {}
): Promise<{ buffer: Buffer; contentType: string | null }> {
  const maxBytes = opts.maxBytes ?? SAFE_FETCH_MAX_BYTES;
  const timeoutMs = opts.timeoutMs ?? SAFE_FETCH_TIMEOUT_MS;
  const url = await assertPublicHttpUrl(raw);

  const res = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: "*/*" },
  });
  if (res.status >= 300 && res.status < 400) {
    throw new UnsafeUrlError("Redirects are not followed");
  }
  if (!res.ok) throw new Error(`Failed to fetch file: ${res.status}`);

  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error("File is too large");

  const chunks: Uint8Array[] = [];
  let received = 0;
  if (!res.body) return { buffer: Buffer.alloc(0), contentType: res.headers.get("content-type") };
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error("File is too large");
    }
    chunks.push(value);
  }
  return { buffer: Buffer.concat(chunks), contentType: res.headers.get("content-type") };
}
