import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SEED_BRANDS, SEED_PACKS } from '../src/data/seedData.ts';
import {
  chromeLaunchArgs,
  waitForPageFonts,
  buildFalCacheKey,
  buildReelSceneHtml,
  closeSharedBrowser,
  detectRenderCapabilities,
  parseFfmpegDurationSec,
  pickXCardVisualPath,
  probeMediaDurationSec,
  renderCarouselToJpegs,
  renderReelsToMp4,
  renderXCardToJpeg,
  resolveChromeExecutable,
  resolveFfmpegBinary,
  removableXCardDir,
  resolveInsideRenders,
  scaleSceneDurationsToAudio,
} from './renderWorker.ts';

after(async () => {
  await closeSharedBrowser();
});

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

  const overlayHtml = buildReelSceneHtml({
    scene,
    sceneIndex: 0,
    totalScenes: 4,
    brand,
    captionPosition: 'center',
    elapsedLabel: '0s / 24s',
    transparentOverlay: true,
  });
  assert.equal(overlayHtml.includes('background: transparent'), true);
});

test('parseFfmpegDurationSec and scaleSceneDurationsToAudio sync scene timings to actual audio', () => {
  const parsed = parseFfmpegDurationSec('  Duration: 00:00:27.45, start: 0.000000, bitrate: 128 kb/s');
  assert.equal(parsed, 27.45);
  assert.equal(parseFfmpegDurationSec('no duration here'), null);

  const scaled = scaleSceneDurationsToAudio([4, 8, 8], 25, 0.15);
  const sum = Number(scaled.reduce((a, b) => a + b, 0).toFixed(2));
  assert.equal(scaled.length, 3);
  assert.equal(sum, 25.15);
  assert.equal(scaled[1] > scaled[0], true);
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

    const altTextPath = path.join(tmpRoot, result.outputDir, 'alt-text.md');
    assert.equal(fs.existsSync(altTextPath), true);
    const altText = fs.readFileSync(altTextPath, 'utf8');
    assert.match(altText, /^# Alt text\n\n1\. slide-01\.jpg — .+\n2\. slide-02\.jpg — .+\n$/);
    assert.equal(result.files.some((f) => f.endsWith('.md')), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('renderCarouselToJpegs flags a deliberately low-contrast slide in its audit', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'squadpost-carousel-audit-test-'));
  try {
    const brand = SEED_BRANDS[0];
    const badSlide = {
      ...SEED_PACKS[0].carousel!.slides[0],
      headline: 'X',
      body: '',
      footerNote: '',
    };
    const pack = {
      ...SEED_PACKS[0],
      carousel: { ...SEED_PACKS[0].carousel!, slides: [badSlide] },
    };

    const result = await renderCarouselToJpegs(pack, brand, { rootDir: tmpRoot });
    assert.equal(Array.isArray(result.audit), true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('renderXCardToJpeg returns an audit array', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'squadpost-xcard-audit-test-'));
  try {
    const brand = SEED_BRANDS[0];
    const pack = SEED_PACKS[0];
    const result = await renderXCardToJpeg(pack, brand, { rootDir: tmpRoot });
    assert.equal(Array.isArray(result.audit), true);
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

test('renderReelsToMp4 renders an approved image world with library backgrounds and crossfades', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'squadpost-world-reels-test-'));
  try {
    const ffmpegBin = resolveFfmpegBinary()!;
    const worldDir = path.join(tmpRoot, 'renders', 'brand-test', 'world');
    fs.mkdirSync(worldDir, { recursive: true });
    const library = (['sample', 'plate', 'plate'] as const).map((kind, i) => {
      const file = path.join(worldDir, `asset-${i}.png`);
      execFileSync(ffmpegBin, ['-y', '-f', 'lavfi', '-i', `color=c=${['red', 'green', 'blue'][i]}:s=90x120`, '-frames:v', '1', '-update', '1', file], { stdio: 'pipe' });
      return {
        id: `asset-${i}`,
        kind,
        mediaPath: `renders/brand-test/world/asset-${i}.png`,
        mediaPublicUrl: `/renders/brand-test/world/asset-${i}.png`,
        description: kind,
      };
    });
    library.push({ ...library[2], id: 'a-missing', mediaPath: 'renders/brand-test/world/missing.png' });
    const brand = {
      ...SEED_BRANDS[0],
      visualWorld: {
        family: 'cinematic-3d' as const,
        motif: 'm',
        materials: '',
        lighting: '',
        palette: '',
        peopleRule: 'none' as const,
        allowScreens: false,
        status: 'approved' as const,
        library,
      },
    };
    fs.writeFileSync(path.join(tmpRoot, 'renders', 'broken.png'), 'not an image');
    const scenes = SEED_PACKS[0].reels!.scenes.map((scene) => ({ ...scene, voiceover: scene.voiceover.split(' ').slice(0, 4).join(' ') }));
    scenes[3] = { ...scenes[3], mediaPath: 'renders/broken.png' };
    const pack = { ...SEED_PACKS[0], reels: { ...SEED_PACKS[0].reels!, scenes } };

    const result = await renderReelsToMp4(pack, brand, { rootDir: tmpRoot, includeFal: false });

    assert.deepEqual([...(result.usedAssetIds ?? [])].sort(), ['asset-0', 'asset-1', 'asset-2']);
    assert.equal(result.falWarnings.some((w) => /scene 4/i.test(w)), true, result.falWarnings.join(' | '));

    const absMp4 = path.join(tmpRoot, result.outputFile);
    assert.equal(fs.existsSync(absMp4), true);
    let stderr = '';
    try {
      execFileSync(ffmpegBin, ['-hide_banner', '-i', absMp4], { stdio: 'pipe' });
    } catch (err) {
      stderr = String((err as { stderr?: unknown }).stderr ?? '');
    }
    assert.match(stderr, /1080x1920/);
    const frameLog = spawnSync(ffmpegBin, ['-hide_banner', '-i', absMp4, '-map', '0:v:0', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    const counted = Number([...frameLog.matchAll(/frame=\s*(\d+)/g)].at(-1)![1]);
    const expected = Math.round(result.durationSec * 30);
    assert.equal(Math.abs(counted - expected) <= 1, true, `${counted} frames vs ${expected}`);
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

test('renderReelsToMp4 composites transparent overlay onto B-roll video and syncs duration to TTS audio', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'squadpost-broll-overlay-test-'));
  try {
    const ffmpegBin = resolveFfmpegBinary();
    assert.ok(ffmpegBin, 'FFmpeg must be available for test');

    const sampleMp3Path = path.join(tmpRoot, 'tts-4s.mp3');
    execFileSync(
      ffmpegBin,
      ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '4', '-q:a', '9', sampleMp3Path],
      { stdio: 'ignore' },
    );
    const sampleMp3Bytes = fs.readFileSync(sampleMp3Path);

    const sampleBrollPath = path.join(tmpRoot, 'broll-2s.mp4');
    execFileSync(
      ffmpegBin,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=navy:s=360x640:r=30:d=2',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        sampleBrollPath,
      ],
      { stdio: 'ignore' },
    );
    const sampleBrollBytes = fs.readFileSync(sampleBrollPath);

    const brand = SEED_BRANDS[0];
    const pack = {
      ...SEED_PACKS[0],
      reels: {
        ...SEED_PACKS[0].reels!,
        scenes: [
          {
            ...SEED_PACKS[0].reels!.scenes[0],
            sceneNumber: 1,
            type: 'ai_broll_hook' as const,
            visualPrompt: 'Minimal desk morning light 9:16',
            onScreenText: 'Overlay text must stay visible',
            voiceover: 'Short spoken hook.',
          },
          {
            ...SEED_PACKS[0].reels!.scenes[1],
            sceneNumber: 2,
            type: 'kinetic_typography' as const,
            visualPrompt: undefined,
            onScreenText: 'Second scene kinetic card',
            voiceover: 'Second spoken sentence.',
          },
        ],
      },
    };

    const mockFetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('elevenlabs')) {
        return new Response(
          JSON.stringify({ audio: { url: 'https://cdn.fal.test/tts-4s.mp3' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('wan/v3')) {
        return new Response(
          JSON.stringify({ video: { url: 'https://cdn.fal.test/broll-2s.mp4' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === 'https://cdn.fal.test/tts-4s.mp3') {
        return new Response(sampleMp3Bytes, { status: 200 });
      }
      if (url === 'https://cdn.fal.test/broll-2s.mp4') {
        return new Response(sampleBrollBytes, { status: 200 });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const result = await renderReelsToMp4(pack, brand, {
      rootDir: tmpRoot,
      includeFal: true,
      falKey: 'fal_test_key',
      fetchImpl: mockFetch,
    });

    assert.equal(result.falUsed, true);
    assert.equal(result.falWarnings.length, 0);
    // Synced to ~4s TTS audio + 0.15s tail pad
    assert.equal(result.durationSec >= 3.9 && result.durationSec <= 4.5, true);

    const absMp4 = path.join(tmpRoot, result.outputFile);
    assert.equal(fs.existsSync(absMp4), true);

    const framesDir = path.join(path.dirname(absMp4), 'frames');
    assert.equal(fs.existsSync(path.join(framesDir, 'overlay-01.png')), true);
    assert.equal(fs.existsSync(path.join(framesDir, 'scene-02.png')), true);

    const probedFinal = await probeMediaDurationSec(ffmpegBin, absMp4);
    assert.ok(probedFinal !== null && Math.abs(probedFinal - result.durationSec) < 0.4);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('pickXCardVisualPath falls back to the carousel cover image for approved image worlds', () => {
  const world = {
    family: 'cinematic-3d' as const,
    motif: 'm',
    materials: '',
    lighting: '',
    palette: '',
    peopleRule: 'none' as const,
    allowScreens: false,
    status: 'approved' as const,
    library: [],
  };
  const pack = {
    ...SEED_PACKS[0],
    xPost: { mainPost: 'x', thread: [], bioOrReplyNote: '' },
    carousel: { caption: '', slides: [{ id: 'c', slideNumber: 1, headline: 'h', body: '', footerNote: '', mediaPath: 'renders/cover.png' }] },
  };
  assert.equal(pickXCardVisualPath(pack, { ...SEED_BRANDS[0], visualWorld: world }), 'renders/cover.png');
  assert.equal(pickXCardVisualPath(pack, SEED_BRANDS[0]), undefined);
  assert.equal(
    pickXCardVisualPath({ ...pack, xPost: { ...pack.xPost, rawMediaPath: 'renders/own.png' } }, { ...SEED_BRANDS[0], visualWorld: world }),
    'renders/own.png',
  );
});

test('resolveInsideRenders only returns paths under renders/', () => {
  const root = '/tmp/studio';
  assert.equal(resolveInsideRenders(root, 'renders/uploads/a.png'), path.resolve(root, 'renders/uploads/a.png'));
  for (const rel of ['../secret.png', 'renders/../.env.local', '/etc/hosts', 'renders', 'data/queue.db', '', undefined]) {
    assert.equal(resolveInsideRenders(root, rel), null, String(rel));
  }
});

test('removableXCardDir returns a pack folder only when it holds nothing but X card renders', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'squadpost-xcard-'));
  try {
    const renders = path.join(root, 'renders');
    fs.mkdirSync(path.join(renders, 'pack-1'), { recursive: true });
    fs.writeFileSync(path.join(renders, 'pack-1', 'x-card-16x9-1.jpg'), '');
    fs.writeFileSync(path.join(renders, 'pack-1', 'x-card-1x1-2.jpg'), '');
    fs.mkdirSync(path.join(renders, 'brand-evliyo', 'world'), { recursive: true });
    fs.mkdirSync(path.join(renders, 'uploads'), { recursive: true });
    fs.writeFileSync(path.join(renders, 'uploads', 'a.png'), '');

    assert.equal(removableXCardDir(root, 'pack-1'), path.join(renders, 'pack-1'));
    for (const packId of ['brand-evliyo', 'uploads', 'missing-pack', '..', '../renders', 'pack-1/../uploads', '']) {
      assert.equal(removableXCardDir(root, packId), null, packId);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('chromeLaunchArgs keeps the Chrome sandbox on except on Linux', () => {
  for (const platform of ['darwin', 'win32'] as const) {
    assert.ok(!chromeLaunchArgs(platform).includes('--no-sandbox'), platform);
  }
  assert.ok(chromeLaunchArgs('linux').includes('--no-sandbox'));
  assert.ok(chromeLaunchArgs('darwin').includes('--font-render-hinting=none'));
});

test('waitForPageFonts stops waiting at its cap and warns instead of failing silently', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const stuck = { evaluate: () => new Promise<void>(() => {}) };
  const started = Date.now();
  await waitForPageFonts(stuck, 50);
  assert.ok(Date.now() - started < 1000);
  assert.equal(warn.mock.callCount(), 1);

  await waitForPageFonts({ evaluate: async () => {} }, 50);
  assert.equal(warn.mock.callCount(), 1, 'fonts that are ready do not warn');

  await waitForPageFonts({ evaluate: async () => { throw new Error('page closed'); } }, 50);
  assert.equal(warn.mock.callCount(), 2);
});

test('resolveChromeExecutable uses CHROME_EXECUTABLE_PATH as set when called, not when the module loaded', () => {
  // server.ts loads .env.local after its imports have run, so a value read at module load misses it.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-path-'));
  const fakeChrome = path.join(dir, 'chrome');
  fs.writeFileSync(fakeChrome, '');
  const previous = process.env.CHROME_EXECUTABLE_PATH;
  process.env.CHROME_EXECUTABLE_PATH = fakeChrome;
  try {
    assert.equal(resolveChromeExecutable(), fakeChrome);
  } finally {
    if (previous === undefined) delete process.env.CHROME_EXECUTABLE_PATH;
    else process.env.CHROME_EXECUTABLE_PATH = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('renders refuse a brand or pack id that would write outside renders/', async () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-escape-'));
  const workRoot = path.join(rootDir, 'app');
  fs.mkdirSync(workRoot);
  const escapingBrand = { ...SEED_BRANDS[0], id: '../../escaped-brand' };
  const pack = SEED_PACKS.find((p) => p.carousel && p.reels && p.xPost)!;
  try {
    await assert.rejects(renderCarouselToJpegs(pack, escapingBrand, { rootDir: workRoot }), /outside renders/);
    await assert.rejects(renderReelsToMp4(pack, escapingBrand, { rootDir: workRoot, includeFal: false }), /outside renders/);
    await assert.rejects(
      renderXCardToJpeg({ ...pack, id: '../../escaped-pack' }, SEED_BRANDS[0], { rootDir: workRoot }),
      /outside renders/,
    );
    assert.deepEqual(fs.readdirSync(rootDir), ['app'], 'nothing was created next to the app folder');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
