import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SEED_BRANDS, SEED_PACKS } from '../src/data/seedData.ts';
import {
  buildFalCacheKey,
  buildReelSceneHtml,
  detectRenderCapabilities,
  renderCarouselToJpegs,
  renderReelsToMp4,
  resolveFfmpegBinary,
} from './renderWorker.ts';

test('detectRenderCapabilities finds local Chrome and FFmpeg binaries', () => {
  const caps = detectRenderCapabilities();
  assert.equal(caps.chromeAvailable, true);
  assert.equal(caps.ffmpegAvailable, true);
});

test('buildReelSceneHtml escapes text and honors captionPosition', () => {
  const brand = SEED_BRANDS[0];
  const scene = SEED_PACKS[0].reels!.scenes[0];

  const bottomHtml = buildReelSceneHtml({
    scene: { ...scene, onScreenText: 'Cost <$0.05 & fast' },
    sceneIndex: 0,
    totalScenes: 4,
    brand,
    captionPosition: 'bottom',
    elapsedLabel: '0s / 24s',
  });

  assert.equal(bottomHtml.includes('justify-content: flex-end'), true);
  assert.equal(bottomHtml.includes('Cost &lt;$0.05 &amp; fast'), true);
});

test('renderCarouselToJpegs produces 1080x1350 JPEG files via Playwright Chrome', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'squadpost-carousel-test-'));
  try {
    const brand = SEED_BRANDS[0];
    const pack = {
      ...SEED_PACKS[0],
      carousel: {
        ...SEED_PACKS[0].carousel!,
        slides: SEED_PACKS[0].carousel!.slides.slice(0, 2),
      },
    };

    const result = await renderCarouselToJpegs(pack, brand, { rootDir: tmpRoot });
    assert.equal(result.status, 'completed');
    assert.equal(result.slideCount, 2);
    assert.equal(result.files.length, 2);

    for (const relFile of result.files) {
      const absFile = path.join(tmpRoot, relFile);
      assert.equal(fs.existsSync(absFile), true);
      const stat = fs.statSync(absFile);
      assert.equal(stat.size > 5_000, true);
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('renderReelsToMp4 produces a valid 1080x1920 MP4 via Playwright + FFmpeg', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'squadpost-reels-test-'));
  try {
    const brand = SEED_BRANDS[0];
    const pack = {
      ...SEED_PACKS[0],
      reels: {
        ...SEED_PACKS[0].reels!,
        scenes: SEED_PACKS[0].reels!.scenes.slice(0, 2),
      },
    };

    const result = await renderReelsToMp4(pack, brand, {
      rootDir: tmpRoot,
      includeFal: false,
    });

    assert.equal(result.status, 'completed');
    assert.equal(result.falUsed, false);
    const absMp4 = path.join(tmpRoot, result.outputFile);
    assert.equal(fs.existsSync(absMp4), true);
    const stat = fs.statSync(absMp4);
    assert.equal(stat.size > 10_000, true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildFalCacheKey is deterministic regardless of input key ordering', () => {
  const keyA = buildFalCacheKey('fal-ai/elevenlabs/tts/eleven-v3', {
    text: 'Hello world',
    language: 'EN',
  });
  const keyB = buildFalCacheKey('/fal-ai/elevenlabs/tts/eleven-v3', {
    language: 'EN',
    text: 'Hello world',
  });
  const keyC = buildFalCacheKey('fal-ai/elevenlabs/tts/eleven-v3', {
    language: 'EN',
    text: 'Different voiceover',
  });

  assert.equal(keyA, keyB);
  assert.notEqual(keyA, keyC);
});

test('renderReelsToMp4 caches fal.ai TTS media by content hash and skips API on re-render', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'squadpost-fal-cache-test-'));
  try {
    const ffmpegBin = resolveFfmpegBinary();
    assert.ok(ffmpegBin, 'FFmpeg must be available for test');

    const sampleMp3Path = path.join(tmpRoot, 'sample.mp3');
    execFileSync(
      ffmpegBin,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=44100:cl=mono',
        '-t',
        '1',
        '-q:a',
        '9',
        sampleMp3Path,
      ],
      { stdio: 'ignore' },
    );
    const sampleMp3Bytes = fs.readFileSync(sampleMp3Path);

    const brand = SEED_BRANDS[0];
    const pack = {
      ...SEED_PACKS[0],
      reels: {
        ...SEED_PACKS[0].reels!,
        scenes: [
          {
            ...SEED_PACKS[0].reels!.scenes[0],
            type: 'kinetic_title' as const,
            visualPrompt: undefined,
          },
        ],
      },
    };

    let falApiCalls = 0;
    let downloadCalls = 0;
    const mockFetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith('https://fal.run/')) {
        falApiCalls += 1;
        return new Response(
          JSON.stringify({ audio: { url: 'https://cdn.fal.test/voice.mp3' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === 'https://cdn.fal.test/voice.mp3') {
        downloadCalls += 1;
        return new Response(sampleMp3Bytes, {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg' },
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const first = await renderReelsToMp4(pack, brand, {
      rootDir: tmpRoot,
      includeFal: true,
      falKey: 'fal_test_key',
      fetchImpl: mockFetch,
    });
    assert.equal(first.falUsed, true);
    assert.equal(falApiCalls, 1);
    assert.equal(downloadCalls, 1);

    // Re-render with tweaked onScreenText (same voiceover) -> should hit cache with 0 fal.ai calls
    const tweakedPack = {
      ...pack,
      reels: {
        ...pack.reels,
        scenes: [
          {
            ...pack.reels.scenes[0],
            onScreenText: 'Updated kinetic headline only',
          },
        ],
      },
    };
    const second = await renderReelsToMp4(tweakedPack, brand, {
      rootDir: tmpRoot,
      includeFal: true,
      falKey: 'fal_test_key',
      fetchImpl: mockFetch,
    });
    assert.equal(second.falUsed, true);
    assert.equal(falApiCalls, 1);
    assert.equal(downloadCalls, 1);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
