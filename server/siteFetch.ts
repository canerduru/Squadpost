import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';

export type SiteFetchErrorCode = 'invalid_url' | 'blocked' | 'too_many_redirects' | 'unsupported_type' | 'http_error' | 'timeout' | 'network';

export class SiteFetchError extends Error {
  constructor(public code: SiteFetchErrorCode) {
    super(`site_fetch_${code}`);
  }
}

const blockList = new net.BlockList();
for (const [net4, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blockList.addSubnet(net4, prefix, 'ipv4');
}
for (const [net6, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  blockList.addSubnet(net6, prefix, 'ipv6');
}

// BlockList matches IPv4 addresses against IPv4-mapped IPv6 rules too, so mapped addresses get their own list,
// checked for IPv6 input only (every mapped address is refused: a public site does not need one).
const mappedList = new net.BlockList();
mappedList.addSubnet('::ffff:0:0', 96, 'ipv6');

export function isBlockedAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 0) return true;
  if (family === 4) return blockList.check(ip, 'ipv4');
  return mappedList.check(ip, 'ipv6') || blockList.check(ip, 'ipv6');
}

export const SITE_TEXT_MAX_CHARS = 8000;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function extractSiteText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SITE_TEXT_MAX_CHARS);
}

type Resolve = (host: string) => Promise<Array<{ address: string; family: number }>>;

export interface SiteFetchOptions {
  resolve?: Resolve;
  isBlocked?: (ip: string) => boolean;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

const defaultResolve: Resolve = (host) => dns.promises.lookup(host, { all: true });

// Reads a public web page as plain text for a prompt. Every hop is resolved first, every address checked, and the
// socket is pinned to the checked address, so a DNS answer that changes between check and connect cannot reach inside.
export async function fetchSiteText(rawUrl: string, opts: SiteFetchOptions = {}): Promise<string> {
  const resolve = opts.resolve ?? defaultResolve;
  const isBlocked = opts.isBlocked ?? isBlockedAddress;
  const maxBytes = opts.maxBytes ?? 1024 * 1024;
  const maxRedirects = opts.maxRedirects ?? 3;
  const deadline = Date.now() + (opts.timeoutMs ?? 10_000);

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SiteFetchError('invalid_url');
  }
  for (let hop = 0; ; hop++) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new SiteFetchError('invalid_url');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    let pinned: { address: string; family: number };
    if (net.isIP(host)) {
      pinned = { address: host, family: net.isIP(host) };
    } else {
      let addresses: Array<{ address: string; family: number }>;
      try {
        addresses = await resolve(host);
      } catch {
        throw new SiteFetchError('network');
      }
      if (addresses.length === 0) throw new SiteFetchError('network');
      if (addresses.some((a) => isBlocked(a.address))) throw new SiteFetchError('blocked');
      pinned = addresses[0];
    }
    if (isBlocked(pinned.address)) throw new SiteFetchError('blocked');

    const result = await requestOnce(url, pinned, deadline, maxBytes);
    if ('location' in result) {
      if (hop >= maxRedirects) throw new SiteFetchError('too_many_redirects');
      try {
        url = new URL(result.location, url);
      } catch {
        throw new SiteFetchError('invalid_url');
      }
      continue;
    }
    return extractSiteText(result.body);
  }
}

function requestOnce(
  url: URL,
  pinned: { address: string; family: number },
  deadline: number,
  maxBytes: number,
): Promise<{ body: string } | { location: string }> {
  return new Promise((resolve, reject) => {
    const lookup = ((_host: string, options: { all?: boolean }, cb: (...args: unknown[]) => void) => {
      if (options?.all) cb(null, [pinned]);
      else cb(null, pinned.address, pinned.family);
    }) as unknown as net.LookupFunction;
    const client = url.protocol === 'https:' ? https : http;
    const req = client.request(url, { method: 'GET', lookup, headers: { 'user-agent': 'Squadpost/1.0 (local)', accept: 'text/html,text/plain' } }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        finish(() => resolve({ location: res.headers.location! }));
        return;
      }
      if (status < 200 || status >= 300) {
        res.resume();
        finish(() => reject(new SiteFetchError('http_error')));
        return;
      }
      const type = String(res.headers['content-type'] ?? '').toLowerCase();
      if (!type.startsWith('text/html') && !type.startsWith('text/plain')) {
        res.destroy();
        finish(() => reject(new SiteFetchError('unsupported_type')));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      const done = () => finish(() => resolve({ body: new TextDecoder().decode(Buffer.concat(chunks).subarray(0, maxBytes)) }));
      res.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
        size += chunk.length;
        if (size >= maxBytes) {
          res.destroy();
          done();
        }
      });
      res.on('end', done);
      res.on('error', () => finish(() => reject(new SiteFetchError('network'))));
    });
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      req.destroy();
      finish(() => reject(new SiteFetchError('timeout')));
    }, Math.max(0, deadline - Date.now()));
    req.on('error', () => finish(() => reject(new SiteFetchError('network'))));
    req.end();
  });
}
