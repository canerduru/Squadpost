import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_BRANDS, SEED_PACKS } from '../data/seedData';
import { buildWorkerRenderPayload } from './renderAdapter';
import { buildZernioPostPayload, publishAdapter, PublishRiskError } from './publishAdapter';

test('buildWorkerRenderPayload builds Playwright carousel and Remotion + fal.ai Reels jobs', () => {
  const brand = SEED_BRANDS[0];
  const pack = SEED_PACKS[0];
  const payload = buildWorkerRenderPayload(pack, brand);

  assert.equal(payload.schemaVersion, '1.0.0');
  assert.equal(payload.brand.id, brand.id);
  assert.equal(payload.playwrightCarouselJob?.viewport.width, 1080);
  assert.equal(payload.playwrightCarouselJob?.viewport.height, 1350);
  assert.equal(payload.playwrightCarouselJob?.slides.length, 5);
  assert.equal(payload.remotionReelsJob?.resolution.width, 1080);
  assert.equal(payload.remotionReelsJob?.resolution.height, 1920);
  assert.equal(payload.remotionReelsJob?.captionPosition, 'center');
  assert.equal(payload.remotionReelsJob?.ttsModel, 'fal-ai/elevenlabs/tts/eleven-v3');
  assert.equal(
    payload.remotionReelsJob?.falTasks.some((t) => t.endpoint === 'fal-ai/wan/v3/text-to-video'),
    true,
  );

  const bottomPack = {
    ...pack,
    reels: pack.reels ? { ...pack.reels, captionPosition: 'bottom' as const } : undefined,
  };
  const bottomPayload = buildWorkerRenderPayload(bottomPack, brand);
  assert.equal(bottomPayload.remotionReelsJob?.captionPosition, 'bottom');
});

test('buildWorkerRenderPayload gives every pack its own render folder, even with the same title', () => {
  const brand = SEED_BRANDS[0];
  const base = { ...SEED_PACKS[0], brandId: brand.id, title: 'Weekly update' };
  const folder = (id: string) => {
    const payload = buildWorkerRenderPayload({ ...base, id }, brand);
    const carouselFolder = payload.playwrightCarouselJob!.outputDir.replace(/\/carousel$/, '');
    const reelsFolder = payload.remotionReelsJob!.outputFile.replace(/\/reel-1080p\.mp4$/, '');
    assert.equal(carouselFolder, reelsFolder, 'carousel and reels of one pack share its folder');
    return carouselFolder;
  };

  const a = folder('pack-1001');
  const b = folder('pack-1002');
  assert.notEqual(a, b);
  for (const dir of [a, b]) {
    assert.ok(dir.startsWith(`renders/${brand.id}/`), dir);
    assert.ok(dir.includes('weekly-update'), `${dir} keeps the readable title`);
  }

  const longTitle = 'A very long title that only differs at the very end of it, version';
  const longA = buildWorkerRenderPayload({ ...base, id: 'pack-1', title: `${longTitle} one` }, brand);
  const longB = buildWorkerRenderPayload({ ...base, id: 'pack-2', title: `${longTitle} two` }, brand);
  assert.notEqual(longA.playwrightCarouselJob!.outputDir, longB.playwrightCarouselJob!.outputDir);

  const hostile = folder('../../../etc');
  assert.equal(hostile.split('/').length, 3, hostile);
  assert.ok(!hostile.includes('..'), hostile);
});

test('buildZernioPostPayload constructs POST /v1/posts with twitter and instagram targets', () => {
  const brand = SEED_BRANDS[0];
  const pack = SEED_PACKS[0];
  const zernio = buildZernioPostPayload(pack, brand, '2026-11-25T10:00:00.000Z');

  assert.equal(zernio.endpoint, 'POST /v1/posts');
  assert.equal(zernio.scheduledFor, '2026-11-25T10:00:00.000Z');
  assert.equal(zernio.targets.length, 3);
  assert.equal(zernio.targets[0].platform, 'twitter');
  assert.equal(zernio.targets[1].contentType, 'carousel');
  assert.equal(zernio.targets[2].contentType, 'reel');
});

test('publishAdapter.buildCompleteWorkerBundle includes both render and publish contracts', () => {
  const bundle = publishAdapter.buildCompleteWorkerBundle(SEED_PACKS[1], SEED_BRANDS[1]);
  assert.equal(bundle.render.brand.outputLanguage, 'TR');
  assert.equal(bundle.publish.metadata.brandId, SEED_BRANDS[1].id);
});

test('scheduleViaServer forwards acceptRisks and turns a 409 risk response into PublishRiskError', async () => {
  const original = globalThis.fetch;
  const bodies: Array<{ acceptRisks?: boolean }> = [];
  const risks = [{ rule: 'promptLeak', severity: 'red', platform: 'x', match: 'as an ai' }];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ error: 'Publish risks need confirmation.', risks }), {
      status: 409,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  try {
    await assert.rejects(
      publishAdapter.scheduleViaServer(SEED_PACKS[0], SEED_BRANDS[0], undefined, { acceptRisks: true }),
      (err: unknown) => err instanceof PublishRiskError && err.risks.length === 1,
    );
    assert.equal(bodies[0].acceptRisks, true);
  } finally {
    globalThis.fetch = original;
  }
});
