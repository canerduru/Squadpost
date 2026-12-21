import assert from 'node:assert/strict';
import test from 'node:test';
import { checkLocalRequest } from './localGuard.ts';

test('accepts loopback and IP-literal hosts', () => {
  for (const host of ['127.0.0.1:3000', 'localhost:3000', 'LOCALHOST:3000', '[::1]:3000', '192.168.1.20:3000', 'localhost']) {
    assert.equal(checkLocalRequest({ method: 'GET', host }), null, host);
  }
});

test('rejects domain hosts so DNS rebinding cannot reach the API', () => {
  for (const host of ['evil.example:3000', 'attacker.localhost:3000', '127.0.0.1.nip.io:3000', undefined, '']) {
    assert.notEqual(checkLocalRequest({ method: 'GET', host }), null, String(host));
  }
});

test('rejects cross-origin writes, including bodiless form posts', () => {
  const host = '127.0.0.1:3000';
  assert.notEqual(checkLocalRequest({ method: 'POST', host, origin: 'https://evil.example' }), null);
  assert.notEqual(checkLocalRequest({ method: 'DELETE', host, origin: 'http://localhost:3000' }), null);
  assert.notEqual(checkLocalRequest({ method: 'POST', host, origin: 'null' }), null);
  assert.notEqual(checkLocalRequest({ method: 'PUT', host, origin: 'not a url' }), null);
});

test('accepts same-origin writes and writes from non-browser clients', () => {
  assert.equal(checkLocalRequest({ method: 'POST', host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' }), null);
  assert.equal(checkLocalRequest({ method: 'PATCH', host: 'localhost:80', origin: 'http://localhost' }), null);
  assert.equal(checkLocalRequest({ method: 'POST', host: '127.0.0.1:3000' }), null);
});

test('reads never need an Origin match', () => {
  assert.equal(checkLocalRequest({ method: 'GET', host: '127.0.0.1:3000', origin: 'https://evil.example' }), null);
  assert.equal(checkLocalRequest({ method: 'OPTIONS', host: '127.0.0.1:3000', origin: 'https://evil.example' }), null);
});
