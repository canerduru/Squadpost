import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { SiteFetchError, extractSiteText, fetchSiteText, isBlockedAddress } from './siteFetch';

test('blocks loopback, private, link-local, CGNAT, ULA, multicast, unspecified and mapped addresses', () => {
  for (const ip of [
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    'fd00::1',
    'fe80::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
  ]) {
    assert.equal(isBlockedAddress(ip), true, ip);
  }
  for (const ip of ['93.184.216.34', '8.8.8.8', '2606:4700::1111']) assert.equal(isBlockedAddress(ip), false, ip);
});

test('extracts visible text: drops scripts, styles and tags, decodes entities, clips', () => {
  const html = '<html><head><title>Kitap &amp; Kahve</title><style>p{}</style><script>alert(1)</script></head><body><h1>Merhaba</h1><p>dünya&nbsp;&#39;x&#39;</p></body></html>';
  assert.equal(extractSiteText(html), "Kitap & Kahve Merhaba dünya 'x'");
  assert.equal(extractSiteText('a'.repeat(9000)).length, 8000);
});

const lookupTo = (address: string) => (async () => [{ address, family: address.includes(':') ? 6 : 4 }]) as never;

test('refuses non-http URLs, IP literals and hosts that resolve to blocked addresses', async () => {
  await assert.rejects(fetchSiteText('file:///etc/passwd'), (e) => e instanceof SiteFetchError && e.code === 'invalid_url');
  await assert.rejects(fetchSiteText('http://127.0.0.1/'), (e) => e instanceof SiteFetchError && e.code === 'blocked');
  await assert.rejects(fetchSiteText('http://[::1]/'), (e) => e instanceof SiteFetchError && e.code === 'blocked');
  await assert.rejects(
    fetchSiteText('http://rebind.test/', { resolve: lookupTo('192.168.0.5') }),
    (e) => e instanceof SiteFetchError && e.code === 'blocked',
  );
});

async function withServer(handler: http.RequestListener, run: (port: number) => Promise<void>) {
  const server = http.createServer(handler);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    await run((server.address() as AddressInfo).port);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

// The local test server sits on 127.0.0.1, so these tests allow loopback only and keep the rest of the list.
const allowLoopback = (ip: string) => ip !== '127.0.0.1' && isBlockedAddress(ip);
const opts = { resolve: lookupTo('127.0.0.1'), isBlocked: allowLoopback };

test('reads an html page through the checked lookup', async () => {
  await withServer(
    (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<p>Emlak ilanı sunumları</p>');
    },
    async (port) => {
      assert.equal(await fetchSiteText(`http://site.test:${port}/`, opts), 'Emlak ilanı sunumları');
    },
  );
});

test('follows up to 3 redirects, checking each hop, and refuses a redirect to a blocked host', async () => {
  await withServer(
    (req, res) => {
      const n = Number(req.url!.slice(1) || 0);
      if (req.url === '/evil') return res.writeHead(302, { location: 'http://inside.test/' }).end();
      if (n < 3) return res.writeHead(302, { location: `/${n + 1}` }).end();
      if (n === 3) return res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
      res.writeHead(302, { location: `/${n + 1}` }).end();
    },
    async (port) => {
      assert.equal(await fetchSiteText(`http://site.test:${port}/`, opts), 'ok');
      await assert.rejects(fetchSiteText(`http://site.test:${port}/1`, { ...opts, maxRedirects: 1 }), (e) => e instanceof SiteFetchError && e.code === 'too_many_redirects');
      const resolve = (async (host: string) => [{ address: host === 'inside.test' ? '10.0.0.7' : '127.0.0.1', family: 4 }]) as never;
      await assert.rejects(fetchSiteText(`http://site.test:${port}/evil`, { ...opts, resolve }), (e) => e instanceof SiteFetchError && e.code === 'blocked');
    },
  );
});

test('refuses other content types, cuts bodies at the size limit and times out', async () => {
  await withServer(
    (req, res) => {
      if (req.url === '/img') return res.writeHead(200, { 'content-type': 'image/png' }).end('x');
      if (req.url === '/big') return res.writeHead(200, { 'content-type': 'text/plain' }).end('b'.repeat(5000));
      if (req.url === '/slow') return void setTimeout(() => res.end('late'), 500);
    },
    async (port) => {
      await assert.rejects(fetchSiteText(`http://site.test:${port}/img`, opts), (e) => e instanceof SiteFetchError && e.code === 'unsupported_type');
      assert.equal((await fetchSiteText(`http://site.test:${port}/big`, { ...opts, maxBytes: 100 })).length, 100);
      await assert.rejects(fetchSiteText(`http://site.test:${port}/slow`, { ...opts, timeoutMs: 50 }), (e) => e instanceof SiteFetchError && e.code === 'timeout');
    },
  );
});
