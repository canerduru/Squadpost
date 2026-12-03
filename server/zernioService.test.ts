import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_BRANDS, SEED_PACKS } from '../src/data/seedData.ts';
import { publishToZernio } from './zernioService.ts';

test('publishToZernio blocks X posts containing external URLs via guardrail', async () => {
  const brand = {
    ...SEED_BRANDS[0],
    socialAccounts: {
      ...SEED_BRANDS[0].socialAccounts,
      zernioXAccountId: 'acc_x_test_1',
    },
  };
  const packWithLink = {
    ...SEED_PACKS[0],
    xPost: {
      mainPost: 'Check out our release at https://example.com right now',
      thread: [],
      bioOrReplyNote: '',
    },
  };

  await assert.rejects(
    () =>
      publishToZernio({
        pack: packWithLink,
        brand,
        apiKey: 'test-key',
      }),
    /Guardrail blocked X publish: external URL detected/,
  );
});

test('publishToZernio blocks packs with forbidden words or >270 char thread replies', async () => {
  const brand = {
    ...SEED_BRANDS[0],
    forbiddenWords: ['game-changer'],
    socialAccounts: {
      ...SEED_BRANDS[0].socialAccounts,
      zernioXAccountId: 'acc_x_test_1',
    },
  };

  const packWithForbidden = {
    ...SEED_PACKS[0],
    xPost: {
      mainPost: 'This update is a real game-changer for our workflow.',
      thread: [],
      bioOrReplyNote: '',
    },
  };

  await assert.rejects(
    () => publishToZernio({ pack: packWithForbidden, brand, apiKey: 'test-key' }),
    /Guardrail blocked publish: forbidden word\(s\) detected \(game-changer\)/,
  );

  const packWithLongThread = {
    ...SEED_PACKS[0],
    xPost: {
      mainPost: 'Clean main tweet under the limit.',
      thread: ['x'.repeat(275)],
      bioOrReplyNote: '',
    },
  };

  await assert.rejects(
    () => publishToZernio({ pack: packWithLongThread, brand, apiKey: 'test-key' }),
    /Guardrail blocked X publish: thread reply #2 exceeds 270 characters/,
  );
});

test('publishToZernio falls back cleanly to local-schedule-only when ZERNIO_API_KEY is absent', async () => {
  const result = await publishToZernio({
    pack: SEED_PACKS[0],
    brand: SEED_BRANDS[0],
    scheduledFor: '2026-11-28T10:00:00.000Z',
    apiKey: '',
  });

  assert.equal(result.mode, 'local-schedule-only');
  assert.equal(result.dispatchedTargets, 0);
  assert.equal(result.scheduledFor, '2026-11-28T10:00:00.000Z');
  assert.equal(result.warnings.length > 0, true);
});

test('publishToZernio dispatches connected 1 X + 1 IG targets to POST /v1/posts with Bearer auth', async () => {
  const brand = {
    ...SEED_BRANDS[0],
    socialAccounts: {
      xHandle: '@testfounder',
      instagramHandle: '@testbrand',
      zernioXAccountId: 'zernio_x_123',
      zernioIgAccountId: 'zernio_ig_456',
    },
  };

  const captured: {
    url: string;
    auth: string;
    body: Record<string, unknown> | null;
  } = { url: '', auth: '', body: null };

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    captured.url = String(input);
    const headers = init?.headers as Record<string, string>;
    captured.auth = headers?.Authorization ?? '';
    captured.body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    return new Response(JSON.stringify({ id: 'zpost_live_001' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const result = await publishToZernio({
    pack: SEED_PACKS[0],
    brand,
    scheduledFor: '2026-11-29T09:00:00.000Z',
    apiKey: 'zn_live_secret_test',
    baseUrl: 'https://api.zernio.com',
    fetchImpl: mockFetch,
  });

  assert.equal(result.mode, 'zernio-live');
  assert.equal(result.remotePostId, 'zpost_live_001');
  assert.equal(result.dispatchedTargets, 3);
  assert.equal(result.skippedTargets, 0);
  assert.equal(captured.url, 'https://api.zernio.com/v1/posts');
  assert.equal(captured.auth, 'Bearer zn_live_secret_test');
  assert.equal(Array.isArray(captured.body?.targets), true);
});
