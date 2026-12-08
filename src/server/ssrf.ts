import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (net.isIPv4(normalized)) {
    return isPrivateIpv4(normalized);
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('::ffff:')) {
      const v4 = normalized.slice('::ffff:'.length);
      if (net.isIPv4(v4)) return isPrivateIpv4(v4);
    }
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
    if (
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb')
    ) {
      return true; // fe80::/10 link-local
    }
    return false;
  }
  return true;
}

const DNS_CACHE_TTL_MS = 60_000;
const validatedHostCache = new Map<string, number>();

export async function validatePublicUrl(rawInput: string): Promise<URL> {
  const trimmed = rawInput.trim();
  const withScheme =
    trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? trimmed
      : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Invalid URL format. Please enter a valid http:// or https:// website URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    throw new Error('Local or internal network addresses cannot be scanned.');
  }

  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('Private or reserved IP addresses cannot be scanned.');
    }
    return parsed;
  }

  const cachedUntil = validatedHostCache.get(hostname);
  if (cachedUntil && cachedUntil > Date.now()) {
    return parsed;
  }

  try {
    let records: Array<{ address: string }> = [];
    try {
      records = await dns.lookup(hostname, { all: true });
    } catch {
      const [v4, v6] = await Promise.allSettled([
        dns.resolve4(hostname),
        dns.resolve6(hostname),
      ]);
      if (v4.status === 'fulfilled') {
        records.push(...v4.value.map((address) => ({ address })));
      }
      if (v6.status === 'fulfilled') {
        records.push(...v6.value.map((address) => ({ address })));
      }
    }

    if (!records.length) {
      throw new Error(`Could not resolve domain "${hostname}".`);
    }
    for (const record of records) {
      if (isPrivateIp(record.address)) {
        throw new Error('Target domain resolves to a restricted network address.');
      }
    }
    if (validatedHostCache.size > 500) {
      validatedHostCache.clear();
    }
    validatedHostCache.set(hostname, Date.now() + DNS_CACHE_TTL_MS);
  } catch (err) {
    if (err instanceof Error && err.message.includes('restricted')) {
      throw err;
    }
    throw new Error(`Could not resolve hostname "${hostname}". Verify the domain exists.`);
  }

  return parsed;
}

const DEFAULT_FETCH_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Cache-Control': 'no-cache',
  'Upgrade-Insecure-Requests': '1',
};

const BOT_COMPAT_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; SEOAIProBot/1.0; +https://seoaipro.app)',
  Accept: 'text/html,application/xhtml+xml,application/xml,text/plain;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

async function readLimitedBody(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        chunks.push(value.slice(0, Math.max(0, value.byteLength - (totalBytes - maxBytes))));
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
    }
  }

  const combined = new Uint8Array(chunks.reduce((acc, c) => acc + c.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(combined);
}

export async function safeFetch(
  rawUrl: string,
  options: {
    method?: 'GET' | 'HEAD';
    timeoutMs?: number;
    maxBytes?: number;
  } = {}
): Promise<{
  response: Response;
  finalUrl: string;
  bodyText: string;
  elapsedMs: number;
}> {
  const method = options.method ?? 'GET';
  const timeoutMs = options.timeoutMs ?? 10000;
  const maxBytes = options.maxBytes ?? 2_000_000;

  let currentUrl = (await validatePublicUrl(rawUrl)).toString();
  const start = Date.now();
  let useBotHeaders = false;

  for (let hops = 0; hops < 8; hops++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let res: Response;
    try {
      res = await fetch(currentUrl, {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: useBotHeaders ? BOT_COMPAT_HEADERS : DEFAULT_FETCH_HEADERS,
      });
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        const elapsedMs = Date.now() - start;
        return { response: res, finalUrl: currentUrl, bodyText: '', elapsedMs };
      }
      const nextParsed = new URL(location, currentUrl);
      const validatedNext = await validatePublicUrl(nextParsed.toString());
      currentUrl = validatedNext.toString();
      continue;
    }

    // Some firewalls or platforms reject browser headers without cookies (e.g. HTTP 400) or bot headers (403/406/429/503); retry once with alternate profile
    if (
      (res.status === 400 ||
        res.status === 403 ||
        res.status === 406 ||
        res.status === 429 ||
        res.status === 503) &&
      !useBotHeaders
    ) {
      await res.body?.cancel().catch(() => {});
      useBotHeaders = true;
      continue;
    }

    const bodyText = method === 'GET' ? await readLimitedBody(res, maxBytes) : '';
    const elapsedMs = Date.now() - start;
    return { response: res, finalUrl: currentUrl, bodyText, elapsedMs };
  }

  throw new Error('Too many redirects encountered while fetching target URL.');
}
