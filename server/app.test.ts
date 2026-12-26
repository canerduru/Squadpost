import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createBrandDb, type BrandDb } from './db.ts';
import { closeSharedBrowser } from './renderWorker.ts';
import { worldAssetDir } from './visualWorldService.ts';
import { isBlockedAddress, type SiteFetchOptions } from './siteFetch.ts';
import { SEED_BRANDS, SEED_PACKS } from '../src/data/seedData.ts';
import type { ContentPack } from '../src/types/content.ts';
import { splitIntoClips } from '../src/utils/flowClips.ts';
import { planToReels } from '../src/utils/episodeRules.ts';
import { buildPublishPlan } from '../src/utils/publishPlan.ts';
import { packRenderSlug } from '../src/utils/contentGuardrails.ts';

// Set before server.ts loads .env.local: dotenv never overrides a variable that already exists,
// so no real key reaches these tests and no test can call Gemini, Zernio, fal.ai or Telegram.
for (const key of ['GEMINI_API_KEY', 'ZERNIO_API_KEY', 'FAL_KEY', 'TELEGRAM_BOT_TOKEN', 'YOUTUBE_API_KEY']) process.env[key] = '';
const { createApp } = await import('../server.ts');

after(() => closeSharedBrowser());

interface Harness {
  base: string;
  port: number;
  db: BrandDb;
  rootDir: string;
  backupDir: string;
  close: () => Promise<void>;
}

async function startApp(
  opts: { backupDir?: string; aiClient?: () => FakeAi; youtubeFetch?: typeof fetch; siteFetchOptions?: SiteFetchOptions } = {},
): Promise<Harness> {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'squadpost-app-test-'));
  const db = createBrandDb(path.join(rootDir, 'data', 'queue.db'));
  const backupDir = opts.backupDir ?? path.join(rootDir, 'data', 'backups');
  const app = createApp({ db, rootDir, backupDir, telegramBridge: { getStatus: () => ({ enabled: false }) as never }, aiClient: opts.aiClient as never, youtubeFetch: opts.youtubeFetch, siteFetchOptions: opts.siteFetchOptions });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    port,
    db,
    rootDir,
    backupDir,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      db.close();
      fs.rmSync(rootDir, { recursive: true, force: true });
    },
  };
}

type FakeAi = { models: { generateContent: (request: unknown) => Promise<unknown> } };

function fakeAi(responses: Array<unknown | Error>) {
  const requests: Array<{ model: string; contents?: unknown; config?: { tools?: unknown[] } }> = [];
  const client: FakeAi = {
    models: {
      generateContent: async (request) => {
        requests.push(request as never);
        const next = responses.shift();
        if (next instanceof Error) throw next;
        return next;
      },
    },
  };
  return { client: () => client, requests };
}

const groundedResponse = (lines: string[]) => ({
  text: lines.map((line, i) => `${i + 1}. [2026-12-22] ${line}`).join('\n'),
  candidates: [
    {
      groundingMetadata: {
        groundingChunks: lines.map((_, i) => ({ web: { uri: `https://news.example/${i + 1}`, title: `Haber ${i + 1}`, domain: 'news.example' } })),
        groundingSupports: lines.map((line, i) => ({ segment: { text: line }, groundingChunkIndices: [i] })),
        searchEntryPoint: { renderedContent: '<div>suggestions</div>' },
      },
    },
  ],
});

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

function rawRequest(port: number, opts: { method: string; path: string; headers: Record<string, string> }) {
  return new Promise<number>((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method: opts.method, path: opts.path, headers: opts.headers }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end();
  });
}

const xPack = (patch: Partial<ContentPack> = {}): ContentPack => ({
  ...SEED_PACKS[0],
  id: 'pack-app-test',
  brandId: SEED_BRANDS[0].id,
  status: 'draft',
  scheduledFor: undefined,
  xPost: { mainPost: 'We shipped the local render worker today.', thread: [], bioOrReplyNote: '' },
  carousel: undefined,
  reels: undefined,
  ...patch,
});

test('a stale content save after approval does not revert the status', async () => {
  const h = await startApp();
  try {
    const pack = xPack();
    assert.equal((await fetch(`${h.base}/api/packs`, json('POST', pack))).status, 200);
    const patched = await fetch(`${h.base}/api/packs/${pack.id}/status`, json('PATCH', { status: 'approved' }));
    assert.equal((await patched.json()).status, 'approved');

    const stale = await fetch(`${h.base}/api/packs/${pack.id}`, json('PUT', { ...pack, title: 'Edited title', status: 'draft' }));
    assert.equal(stale.status, 200);
    const saved = h.db.getPack(pack.id)!;
    assert.equal(saved.title, 'Edited title');
    assert.equal(saved.status, 'approved');
  } finally {
    await h.close();
  }
});

test('PATCH status accepts posted and returns postedAt', async () => {
  const h = await startApp();
  try {
    const pack = xPack({ status: 'approved' });
    await fetch(`${h.base}/api/packs`, json('POST', pack));
    const res = await fetch(`${h.base}/api/packs/${pack.id}/status`, json('PATCH', { status: 'posted' }));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'posted');
    assert.ok(body.postedAt);
    assert.equal((await fetch(`${h.base}/api/packs/${pack.id}/status`, json('PATCH', { status: 'live' }))).status, 400);
  } finally {
    await h.close();
  }
});

test('PATCH status refuses posted for a draft and scheduling outside the publish route', async () => {
  const h = await startApp();
  try {
    const draft = xPack({ id: 'pack-draft-patch', status: 'draft' });
    await fetch(`${h.base}/api/packs`, json('POST', draft));
    const posted = await fetch(`${h.base}/api/packs/${draft.id}/status`, json('PATCH', { status: 'posted' }));
    assert.equal(posted.status, 409);
    assert.equal((await posted.json()).code, 'invalid_status_change');
    assert.equal(h.db.getPack(draft.id)?.status, 'draft');

    const approved = xPack({ id: 'pack-approved-patch', status: 'approved' });
    await fetch(`${h.base}/api/packs`, json('POST', approved));
    const scheduled = await fetch(
      `${h.base}/api/packs/${approved.id}/status`,
      json('PATCH', { status: 'scheduled', scheduledFor: '2026-12-30T09:00:00.000Z' }),
    );
    assert.equal(scheduled.status, 409, 'scheduling must pass the risk gate and guardrails of /api/publish/schedule');
    assert.equal(h.db.getPack(approved.id)?.status, 'approved');
    assert.equal((await fetch(`${h.base}/api/packs/pack-missing/status`, json('PATCH', { status: 'scheduled' }))).status, 404);
  } finally {
    await h.close();
  }
});

test('PATCH status moves a posted pack only back to approved', async () => {
  const h = await startApp();
  try {
    const pack = xPack({ id: 'pack-posted-patch', status: 'approved' });
    await fetch(`${h.base}/api/packs`, json('POST', pack));
    assert.equal((await fetch(`${h.base}/api/packs/${pack.id}/status`, json('PATCH', { status: 'posted' }))).status, 200);

    for (const status of ['draft', 'rejected', 'posted', 'scheduled']) {
      const res = await fetch(`${h.base}/api/packs/${pack.id}/status`, json('PATCH', { status }));
      assert.equal(res.status, 409, status);
      assert.equal((await res.json()).code, 'invalid_status_change', status);
    }
    assert.equal(h.db.getPack(pack.id)?.status, 'posted');

    const undone = await fetch(`${h.base}/api/packs/${pack.id}/status`, json('PATCH', { status: 'approved' }));
    assert.equal(undone.status, 200);
    const body = await undone.json();
    assert.equal(body.status, 'approved');
    assert.equal(body.postedAt, undefined);
  } finally {
    await h.close();
  }
});

test('a content save for a pack that no longer exists is refused instead of recreating it', async () => {
  const h = await startApp();
  try {
    const pack = xPack();
    await fetch(`${h.base}/api/packs`, json('POST', pack));
    assert.equal((await fetch(`${h.base}/api/packs/${pack.id}`, { method: 'DELETE' })).status, 204);

    const late = await fetch(`${h.base}/api/packs/${pack.id}`, json('PUT', { ...pack, title: 'Late edit' }));
    assert.equal(late.status, 404);
    assert.equal(h.db.getPack(pack.id), null);
  } finally {
    await h.close();
  }
});

test('schedule returns 409 with risks on a red risk and goes through with acceptRisks', async () => {
  const h = await startApp();
  try {
    const pack = xPack({
      status: 'approved',
      xPost: { mainPost: 'We shipped the local render worker today #buildinpublic', thread: [], bioOrReplyNote: '' },
    });
    await fetch(`${h.base}/api/packs`, json('POST', pack));

    const blocked = await fetch(`${h.base}/api/publish/schedule`, json('POST', { packId: pack.id }));
    assert.equal(blocked.status, 409);
    const blockedBody = await blocked.json();
    assert.ok(blockedBody.risks.some((r: { rule: string; severity: string }) => r.rule === 'hashtags' && r.severity === 'red'));
    assert.equal(h.db.getPack(pack.id)!.status, 'approved');

    const accepted = await fetch(`${h.base}/api/publish/schedule`, json('POST', { packId: pack.id, acceptRisks: true }));
    assert.equal(accepted.status, 200);
    assert.equal((await accepted.json()).mode, 'local-schedule-only');
    assert.equal(h.db.getPack(pack.id)!.status, 'scheduled');
  } finally {
    await h.close();
  }
});

test('schedule weighs only the chosen targets in the risk gate', async () => {
  const h = await startApp();
  try {
    const pack = xPack({
      status: 'approved',
      xPost: { mainPost: 'We shipped the local render worker today #buildinpublic', thread: [], bioOrReplyNote: '' },
      carousel: SEED_PACKS[0].carousel,
    });
    await fetch(`${h.base}/api/packs`, json('POST', pack));
    const res = await fetch(`${h.base}/api/publish/schedule`, json('POST', { packId: pack.id, targets: ['carousel'] }));
    assert.equal(res.status, 200, 'the X hashtag does not block a carousel-only schedule');
    assert.equal(h.db.getPack(pack.id)!.status, 'scheduled');
  } finally {
    await h.close();
  }
});

test('local guard refuses a foreign Host and a cross-origin write, and lets Origin-less clients through', async () => {
  const h = await startApp();
  try {
    const host = `127.0.0.1:${h.port}`;
    assert.equal(await rawRequest(h.port, { method: 'GET', path: '/api/brands', headers: { Host: `evil.example:${h.port}` } }), 403);
    assert.equal(
      await rawRequest(h.port, {
        method: 'POST',
        path: '/api/workspace/reset-demo',
        headers: { Host: host, Origin: 'http://evil.example' },
      }),
      403,
    );
    assert.equal(fs.existsSync(h.backupDir), false, 'refused reset must not reach the handler');
    assert.equal(
      await rawRequest(h.port, { method: 'PUT', path: '/api/workspace/active-brand', headers: { Host: host, Origin: `http://${host}`, 'Content-Type': 'application/json' } }),
      400,
      'same-origin write reaches the handler',
    );
    const originless = await fetch(`${h.base}/api/workspace/active-brand`, json('PUT', { brandId: SEED_BRANDS[1].id }));
    assert.equal(originless.status, 200);
  } finally {
    await h.close();
  }
});

test('reset-demo writes a backup first and refuses to wipe data when the backup fails', async () => {
  const ok = await startApp();
  try {
    await fetch(`${ok.base}/api/packs`, json('POST', xPack()));
    const res = await fetch(`${ok.base}/api/workspace/reset-demo`, { method: 'POST' });
    assert.equal(res.status, 200);
    const backups = fs.readdirSync(ok.backupDir);
    assert.equal(backups.length, 1);
    assert.match(backups[0], /^queue-pre-reset-.*\.db$/);
    assert.equal(ok.db.getPack('pack-app-test'), null);
  } finally {
    await ok.close();
  }

  const blockerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'squadpost-app-test-blocker-'));
  const notADir = path.join(blockerDir, 'backups');
  fs.writeFileSync(notADir, 'a file where the backup folder should be');
  const failing = await startApp({ backupDir: notADir });
  try {
    await fetch(`${failing.base}/api/packs`, json('POST', xPack()));
    const brandCount = failing.db.listBrands().length;
    const res = await fetch(`${failing.base}/api/workspace/reset-demo`, { method: 'POST' });
    assert.equal(res.status, 500);
    assert.match((await res.json()).error, /backup failed/);
    assert.ok(failing.db.getPack('pack-app-test'));
    assert.equal(failing.db.listBrands().length, brandCount);
  } finally {
    await failing.close();
    fs.rmSync(blockerDir, { recursive: true, force: true });
  }
});

function seedRenderDirs(h: Harness, packId: string, brandId: string) {
  const touch = (rel: string, file = 'file.bin') => {
    fs.mkdirSync(path.join(h.rootDir, rel), { recursive: true });
    fs.writeFileSync(path.join(h.rootDir, rel, file), 'x');
    return path.join(h.rootDir, rel);
  };
  const carouselDir = path.join('renders', brandId, 'pack-slug', 'carousel');
  const reelsDir = path.join('renders', brandId, 'pack-slug-reels');
  touch(carouselDir);
  touch(reelsDir);
  h.db.saveRenderArtifact(packId, 'carousel', { outputDir: carouselDir });
  h.db.saveRenderArtifact(packId, 'reels', { outputFile: path.join(reelsDir, 'reel.mp4') });
  return {
    packDir: path.join(h.rootDir, 'renders', brandId, 'pack-slug'),
    reelsDir: path.join(h.rootDir, reelsDir),
    xCardDir: touch(path.join('renders', packId), 'x-card-16x9-bold-type.jpg'),
    uploads: touch(path.join('renders', 'uploads')),
    cache: touch(path.join('renders', '.cache')),
  };
}

test('DELETE /api/packs/:id removes the pack and its render folders, X card included', async () => {
  const h = await startApp();
  try {
    const pack = xPack();
    await fetch(`${h.base}/api/packs`, json('POST', pack));
    const dirs = seedRenderDirs(h, pack.id, pack.brandId);

    assert.equal((await fetch(`${h.base}/api/packs/${pack.id}`, { method: 'DELETE' })).status, 204);
    assert.equal(h.db.getPack(pack.id), null);
    assert.deepEqual(h.db.getRenderArtifacts(pack.id), { carousel: null, reels: null });
    for (const dir of [dirs.packDir, dirs.reelsDir, dirs.xCardDir]) assert.equal(fs.existsSync(dir), false, dir);
    assert.ok(fs.existsSync(path.join(dirs.uploads, 'file.bin')));
    assert.ok(fs.existsSync(path.join(dirs.cache, 'file.bin')));
  } finally {
    await h.close();
  }
});

test('DELETE /api/brands/:id removes the brand, its packs and every render folder it owns', async () => {
  const h = await startApp();
  try {
    const brandId = SEED_BRANDS[0].id;
    const pack = xPack();
    await fetch(`${h.base}/api/packs`, json('POST', pack));
    const dirs = seedRenderDirs(h, pack.id, brandId);
    const worldDir = path.join(h.rootDir, worldAssetDir(brandId));
    fs.mkdirSync(worldDir, { recursive: true });

    assert.equal((await fetch(`${h.base}/api/brands/${brandId}`, { method: 'DELETE' })).status, 204);
    assert.equal(h.db.getBrand(brandId), null);
    assert.equal(h.db.listPacks({ brandId }).length, 0);
    for (const dir of [path.join(h.rootDir, 'renders', brandId), dirs.xCardDir, worldDir]) {
      assert.equal(fs.existsSync(dir), false, dir);
    }
    assert.ok(fs.existsSync(path.join(dirs.uploads, 'file.bin')));
    assert.ok(fs.existsSync(path.join(dirs.cache, 'file.bin')));
  } finally {
    await h.close();
  }
});

test('a second Reels render of the same pack is refused with 409 while the first runs', async () => {
  const h = await startApp();
  try {
    const seedReels = SEED_PACKS[0].reels!;
    const pack = xPack({
      reels: { ...seedReels, scenes: [{ ...seedReels.scenes[0], type: 'kinetic_title', visualPrompt: undefined }] },
    });
    await fetch(`${h.base}/api/packs`, json('POST', pack));
    const render = () => fetch(`${h.base}/api/render/reels`, json('POST', { packId: pack.id }));

    const statuses = (await Promise.all([render(), render()])).map((res) => res.status).sort();
    assert.deepEqual(statuses, [200, 409]);
    assert.equal((await render()).status, 200, 'the lock is released after the render');
  } finally {
    await h.close();
  }
});

test('two packs with the same title render into separate folders, and deleting one keeps the other', async () => {
  const h = await startApp();
  try {
    const twin = (id: string): ContentPack => ({
      ...SEED_PACKS[0],
      id,
      brandId: SEED_BRANDS[0].id,
      title: 'Same title',
      status: 'draft',
      scheduledFor: undefined,
      reels: undefined,
    });
    const folders: string[] = [];
    for (const id of ['twin-a', 'twin-b']) {
      await fetch(`${h.base}/api/packs`, json('POST', twin(id)));
      const res = await fetch(`${h.base}/api/render/carousel`, json('POST', { packId: id }));
      assert.equal(res.status, 200);
      folders.push(path.join(h.rootDir, (await res.json()).outputDir));
    }
    assert.notEqual(folders[0], folders[1]);
    const filesOfB = fs.readdirSync(folders[1]);
    assert.ok(filesOfB.some((f) => f.endsWith('.jpg')));

    assert.equal((await fetch(`${h.base}/api/packs/twin-a`, { method: 'DELETE' })).status, 204);
    assert.equal(fs.existsSync(folders[0]), false);
    assert.deepEqual(fs.readdirSync(folders[1]), filesOfB);
  } finally {
    await h.close();
  }
});

test('uploaded SVGs are served sandboxed so their scripts cannot act as the app', async () => {
  const h = await startApp();
  try {
    const uploads = path.join(h.rootDir, 'renders', 'uploads');
    fs.mkdirSync(uploads, { recursive: true });
    fs.writeFileSync(path.join(uploads, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    fs.writeFileSync(path.join(uploads, 'shot.jpg'), 'x');

    const svg = await fetch(`${h.base}/renders/uploads/logo.svg`);
    assert.equal(svg.status, 200);
    assert.match(svg.headers.get('content-security-policy') ?? '', /\bsandbox\b/);
    assert.match(svg.headers.get('content-security-policy') ?? '', /script-src 'none'|default-src 'none'/);
    assert.equal(svg.headers.get('x-content-type-options'), 'nosniff');

    const jpg = await fetch(`${h.base}/renders/uploads/shot.jpg`);
    assert.equal(jpg.status, 200);
    assert.equal(jpg.headers.get('content-security-policy'), null);
  } finally {
    await h.close();
  }
});

test('Gemini routes answer with a key error when GEMINI_API_KEY is missing', async () => {
  const h = await startApp();
  try {
    const stored = h.db.getBrand(SEED_BRANDS[0].id)!;
    const brand = h.db.saveBrand({ ...stored, customMetadata: { ...stored.customMetadata, trendKeywords: 'konut' } });
    for (const [route, body] of [
      ['/api/gemini/ideas', { brandId: brand.id }],
      ['/api/gemini/trend-ideas', { brandId: brand.id }],
      ['/api/gemini/generate-pack', { brand, formats: { xPost: true, carousel: false, reels: false }, textInput: 'A note.' }],
    ] as const) {
      const res = await fetch(`${h.base}${route}`, json('POST', body));
      assert.equal(res.status, 400, route);
      assert.match((await res.json()).error, /GEMINI_API_KEY/, route);
    }
  } finally {
    await h.close();
  }
});

test('trend ideas need trend topics on the stored brand', async () => {
  const h = await startApp({ aiClient: fakeAi([]).client });
  try {
    const res = await fetch(`${h.base}/api/gemini/trend-ideas`, json('POST', { brandId: SEED_BRANDS[0].id }));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, 'trend_keywords_missing');
    const missing = await fetch(`${h.base}/api/gemini/trend-ideas`, json('POST', { brandId: 'nope' }));
    assert.equal(missing.status, 404);
  } finally {
    await h.close();
  }
});

test('trend ideas search Google, cite each idea and skip news another brand used', async () => {
  const ai = fakeAi([
    groundedResponse(['Konut kredisi faizleri yüzde iki düştü', 'Yeni tapu harcı düzenlemesi açıklandı']),
    { text: JSON.stringify({ ideas: [{ angle: 'how-to', core: 'Tapu harcını müşteriye anlat', item: 2 }, { angle: 'myth', core: 'Faiz fikri', item: 1 }] }) },
  ]);
  const h = await startApp({ aiClient: ai.client });
  try {
    const [brand, other] = [h.db.getBrand(SEED_BRANDS[0].id)!, h.db.getBrand(SEED_BRANDS[1].id)!];
    h.db.saveBrand({ ...brand, customMetadata: { ...brand.customMetadata, trendKeywords: 'konut, tapu' } });
    h.db.savePack({
      ...SEED_PACKS[0],
      id: 'pack-other-trend',
      brandId: other.id,
      createdAt: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString(),
      trendSource: { topic: 'Konut kredisi faizleri yüzde iki düştü', title: 'Eski', url: 'https://old.example/a' },
    });

    const res = await fetch(`${h.base}/api/gemini/trend-ideas`, json('POST', { brandId: brand.id, brand: { ...brand, customMetadata: {} } }));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.ideas, [
      {
        angle: 'how-to',
        core: 'Tapu harcını müşteriye anlat',
        source: { title: 'Haber 2', url: 'https://news.example/2', domain: 'news.example', topic: 'Yeni tapu harcı düzenlemesi açıklandı' },
      },
    ]);
    assert.equal(body.searchSuggestionsHtml, '<div>suggestions</div>');
    assert.deepEqual(ai.requests[0].config?.tools, [{ googleSearch: {} }]);
    assert.equal(ai.requests[1].config?.tools, undefined);
  } finally {
    await h.close();
  }
});

test('trend ideas report an empty day and a key without Google search', async () => {
  const ai = fakeAi([{ text: 'NONE', candidates: [{ groundingMetadata: {} }] }, new Error('google_search is not supported for this API key tier')]);
  const h = await startApp({ aiClient: ai.client });
  try {
    const brand = h.db.getBrand(SEED_BRANDS[0].id)!;
    h.db.saveBrand({ ...brand, customMetadata: { ...brand.customMetadata, trendKeywords: 'konut' } });
    const empty = await fetch(`${h.base}/api/gemini/trend-ideas`, json('POST', { brandId: brand.id }));
    assert.equal(empty.status, 200);
    assert.deepEqual(await empty.json(), { ideas: [], code: 'no_trends', searchSuggestionsHtml: '' });
    assert.equal(ai.requests.length, 1, 'no ideas call without news');

    const blocked = await fetch(`${h.base}/api/gemini/trend-ideas`, json('POST', { brandId: brand.id }));
    assert.equal(blocked.status, 400);
    assert.equal((await blocked.json()).code, 'grounding_unavailable');
  } finally {
    await h.close();
  }
});

// --- Episode Studio routes ---
const episodeCast = [
  { id: 'c1', name: 'Mira', role: 'agent', personality: 'sharp', look: 'woman, red coat', voice: '', references: [] as { path: string; publicUrl: string; view: 'front' }[] },
];
const epShot = (n: number, startSec: number, endSec: number) => ({
  n, startSec, endSec, camera: 'close up', action: 'Mira opens the door', characterSlots: ['A'],
  onScreenText: 'Kim var?', dialogue: [], sfx: '', transition: 'cut',
});
const epPlan = (episode: object | undefined = { series: 'S', n: 7, summary: 's', cliffhanger: 'c' }) => ({
  durationSec: 16, turns: 2, language: 'TR', hook: 'Kapı açık', ending: 'cliffhanger', episode,
  characters: [{ slot: 'A', castId: 'c1', description: 'Mira' }],
  shots: [epShot(1, 0, 4), epShot(2, 4, 8), epShot(3, 8, 12), epShot(4, 12, 16)],
});
const planResponse = (plan: object) => ({ text: JSON.stringify({ ...plan, title: 'T', caption: 'C' }) });
const withCast = (h: Harness, outputLanguage: 'TR' | 'EN' = 'TR') =>
  h.db.saveBrand({ ...SEED_BRANDS[0], outputLanguage, cast: episodeCast });

test('POST /api/episodes/plan validates input', async () => {
  const h = await startApp({ aiClient: fakeAi([]).client });
  try {
    const plan = (body: unknown) => fetch(`${h.base}/api/episodes/plan`, json('POST', body));
    const missing = await plan({ brandId: 'nope', idea: 'x' });
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).code, 'brand_not_found');
    const noIdea = await plan({ brandId: SEED_BRANDS[0].id, idea: '   ' });
    assert.equal(noIdea.status, 400);
    assert.equal((await noIdea.json()).code, 'idea_missing');
    h.db.saveBrand({ ...SEED_BRANDS[0], cast: [] });
    const noCast = await plan({ brandId: SEED_BRANDS[0].id, idea: 'x' });
    assert.equal(noCast.status, 400);
    assert.equal((await noCast.json()).code, 'cast_missing');
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/plan returns plan, reels and clips', async () => {
  const ai = fakeAi([planResponse(epPlan())]);
  const h = await startApp({ aiClient: ai.client });
  try {
    withCast(h);
    const res = await fetch(`${h.base}/api/episodes/plan`, json('POST', { brandId: SEED_BRANDS[0].id, idea: 'Mira finds a door' }));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.title, 'T');
    assert.equal(body.caption, 'C');
    assert.equal(body.plan.episode.n, 7);
    assert.equal(body.reels.scenes.length, body.plan.shots.length);
    assert.deepEqual(body.clips, splitIntoClips(body.plan, false));
    assert.equal(body.clips.length, 4);
    assert.equal(body.plan.scene, '');
    assert.equal(ai.requests.length, 1);
    assert.ok(ai.requests[0].model);
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/plan continues the series numbering per brand language', async () => {
  for (const [language, word] of [['TR', 'Bölüm'], ['EN', 'Part']] as const) {
    const ai = fakeAi([planResponse(epPlan())]);
    const h = await startApp({ aiClient: ai.client });
    try {
      withCast(h, language);
      const previous = epPlan({ series: 'S', n: 2, summary: 's', cliffhanger: 'c' });
      h.db.savePack({
        ...xPack({ id: 'pack-ep-prev' }),
        production: { path: 'flow', plan: previous as never, needsVoice: false, clips: [] },
      });
      const res = await fetch(`${h.base}/api/episodes/plan`, json('POST', { brandId: SEED_BRANDS[0].id, idea: 'next', continueSeries: true }));
      const body = await res.json();
      assert.equal(body.plan.episode.n, 3);
      assert.equal(body.title, `S · ${word} 3`);
      assert.ok(String(ai.requests[0].contents).includes('continues the series "S"'));
    } finally {
      await h.close();
    }
  }
});

test('POST /api/episodes/plan forces the previous series on continuation', async () => {
  const ai = fakeAi([planResponse(epPlan({ series: 'Renamed', n: 1, summary: 's', cliffhanger: 'c' }))]);
  const h = await startApp({ aiClient: ai.client });
  try {
    withCast(h);
    h.db.savePack({
      ...xPack({ id: 'pack-ep-prev' }),
      production: { path: 'flow', plan: epPlan({ series: 'S', n: 4, summary: 's', cliffhanger: 'c' }) as never, needsVoice: false, clips: [] },
    });
    const res = await fetch(`${h.base}/api/episodes/plan`, json('POST', { brandId: SEED_BRANDS[0].id, idea: 'next', continueSeries: true }));
    const body = await res.json();
    assert.equal(body.plan.episode.series, 'S');
    assert.equal(body.plan.episode.n, 5);
    assert.equal(body.title, 'S · Bölüm 5');
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/plan: continueSeries without earlier episodes keeps Gemini numbering', async () => {
  const ai = fakeAi([planResponse(epPlan())]);
  const h = await startApp({ aiClient: ai.client });
  try {
    withCast(h);
    const res = await fetch(`${h.base}/api/episodes/plan`, json('POST', { brandId: SEED_BRANDS[0].id, idea: 'x', continueSeries: true }));
    const body = await res.json();
    assert.equal(body.title, 'T');
    assert.equal(body.plan.episode.n, 7);
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/plan: idea length cap, title fallback and the voice path', async () => {
  const noTitle = { text: JSON.stringify({ ...epPlan(undefined), title: '  ', caption: 'C' }) };
  const ai = fakeAi([noTitle, planResponse(epPlan())]);
  const h = await startApp({ aiClient: ai.client });
  try {
    withCast(h);
    const post = (body: object) => fetch(`${h.base}/api/episodes/plan`, json('POST', { brandId: SEED_BRANDS[0].id, ...body }));
    const long = await post({ idea: 'x'.repeat(2001) });
    assert.equal(long.status, 400);
    assert.equal((await long.json()).code, 'idea_too_long');
    const idea = 'Mira bulduğu kapıyı açar '.repeat(5);
    assert.equal((await (await post({ idea })).json()).title, idea.trim().slice(0, 60));
    const voice = await (await post({ idea: 'x', needsVoice: true })).json();
    assert.ok(voice.clips.length > 0 && voice.clips.every((c: { model: string }) => c.model === 'omni-1.2'));
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/plan: two invalid plans give 502 plan_invalid with issues', async () => {
  const bad = planResponse({ ...epPlan(), durationSec: 12 });
  const h = await startApp({ aiClient: fakeAi([bad, bad]).client });
  try {
    withCast(h);
    const res = await fetch(`${h.base}/api/episodes/plan`, json('POST', { brandId: SEED_BRANDS[0].id, idea: 'x' }));
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.code, 'plan_invalid');
    assert.ok(Array.isArray(body.issues) && body.issues.length > 0);
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/plan maps a Gemini timeout to 504', async () => {
  const timeout = new Error('aborted');
  timeout.name = 'AbortError';
  const h = await startApp({ aiClient: fakeAi([timeout]).client });
  try {
    withCast(h);
    const res = await fetch(`${h.base}/api/episodes/plan`, json('POST', { brandId: SEED_BRANDS[0].id, idea: 'x' }));
    assert.equal(res.status, 504);
  } finally {
    await h.close();
  }
});

// --- Episode suggestions ---
const suggestionAnalysis = { hook: '0–2 s: a door slams', turns: 2, ending: 'cliffhanger', structure: '0–8 s setup', whyItWorks: 'Guess: tension' };
const suggestionsJson = { suggestions: [{ title: 'Kapı', story: 'Mira bir kapı bulur.', slots: ['Mira'], turns: 2, sourceIndex: 1 }] };

function suggestionAi(opts: { failAnalysisOf?: string } = {}) {
  const requests: unknown[] = [];
  const client: FakeAi = {
    models: {
      generateContent: async (request) => {
        requests.push(request);
        const contents = JSON.stringify((request as { contents?: unknown }).contents);
        const isAnalysis = contents.includes('fileData');
        if (isAnalysis && opts.failAnalysisOf && contents.includes(opts.failAnalysisOf)) throw new Error('Request contains an invalid argument.');
        return { text: JSON.stringify(isAnalysis ? suggestionAnalysis : suggestionsJson) };
      },
    },
  };
  return { client: () => client, requests };
}

function youtubeFake(opts: { quota?: boolean; two?: boolean; badKey?: boolean; empty?: boolean } = {}) {
  const urls: string[] = [];
  const impl = (async (input: string | URL) => {
    const url = new URL(String(input));
    urls.push(url.toString());
    const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (opts.quota) return new Response(JSON.stringify({ error: { errors: [{ reason: 'quotaExceeded' }] } }), { status: 403 });
    if (opts.badKey) return new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 400 });
    if (url.pathname.endsWith('/search')) {
      if (opts.empty) return ok({ items: [] });
      const items = [{ id: { videoId: 'vid1' }, snippet: { title: 'Door', channelId: 'ch1', channelTitle: 'Chan', publishedAt: '2026-12-20T00:00:00Z' } }];
      if (opts.two) items.push({ id: { videoId: 'vid2' }, snippet: { title: 'Key', channelId: 'ch2', channelTitle: 'Chan2', publishedAt: '2026-12-21T00:00:00Z' } });
      return ok({ items });
    }
    if (url.pathname.endsWith('/videos')) {
      const items = [{ id: 'vid1', contentDetails: { duration: 'PT30S' }, statistics: { viewCount: '50000' } }];
      if (opts.two) items.push({ id: 'vid2', contentDetails: { duration: 'PT20S' }, statistics: { viewCount: '40000' } });
      return ok({ items });
    }
    if (url.pathname.endsWith('/channels')) {
      const items = [{ id: 'ch1', statistics: { subscriberCount: '2000' } }];
      if (opts.two) items.push({ id: 'ch2', statistics: { subscriberCount: '3000' } });
      return ok({ items });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  return { impl, urls };
}

const trendInputKey = JSON.stringify([['kapı', 'gizem'], episodeCast.map((member) => member.name).sort()]);

const withTrendCast = (h: Harness) =>
  h.db.saveBrand({ ...SEED_BRANDS[0], outputLanguage: 'TR', cast: episodeCast, customMetadata: { ...SEED_BRANDS[0].customMetadata, trendKeywords: 'kapı, gizem' } });

async function withYoutubeKey(value: string, run: () => Promise<void>) {
  const previous = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = value;
  try {
    await run();
  } finally {
    process.env.YOUTUBE_API_KEY = previous;
  }
}

test('POST /api/episodes/suggestions validates brand, key, topics and cast', async () => {
  const h = await startApp({ aiClient: suggestionAi().client, youtubeFetch: youtubeFake().impl });
  try {
    const post = (body: unknown) => fetch(`${h.base}/api/episodes/suggestions`, json('POST', body));
    await withYoutubeKey('', async () => {
      const missing = await post({ brandId: 'nope' });
      assert.equal(missing.status, 404);
      assert.equal((await missing.json()).code, 'brand_not_found');
      withTrendCast(h);
      const noKey = await post({ brandId: SEED_BRANDS[0].id });
      assert.equal(noKey.status, 400);
      assert.equal((await noKey.json()).code, 'youtube_key_missing');
    });
    await withYoutubeKey('yt-key', async () => {
      h.db.saveBrand({ ...SEED_BRANDS[0], cast: episodeCast, customMetadata: {} });
      const noTopics = await post({ brandId: SEED_BRANDS[0].id });
      assert.equal(noTopics.status, 400);
      assert.equal((await noTopics.json()).code, 'trend_keywords_missing');
      h.db.saveBrand({ ...SEED_BRANDS[0], cast: [], customMetadata: { trendKeywords: 'kapı' } });
      const noCast = await post({ brandId: SEED_BRANDS[0].id });
      assert.equal(noCast.status, 400);
      assert.equal((await noCast.json()).code, 'cast_missing');
    });
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/suggestions returns today\'s cached row without calls', async () => {
  const ai = suggestionAi();
  const yt = youtubeFake();
  const h = await startApp({ aiClient: ai.client, youtubeFetch: yt.impl });
  try {
    withTrendCast(h);
    const cached = [{ title: 'Eski', story: 's', slots: ['Mira'], durationSec: 16, evidence: [] }];
    const createdAt = h.db.saveEpisodeSuggestions(SEED_BRANDS[0].id, cached, trendInputKey);
    await withYoutubeKey('yt-key', async () => {
      const res = await fetch(`${h.base}/api/episodes/suggestions`, json('POST', { brandId: SEED_BRANDS[0].id }));
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { suggestions: cached, createdAt, cached: true });
    });
    assert.equal(ai.requests.length, 0);
    assert.equal(yt.urls.length, 0);
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/suggestions searches, analyzes and saves suggestions', async () => {
  const ai = suggestionAi();
  const yt = youtubeFake();
  const h = await startApp({ aiClient: ai.client, youtubeFetch: yt.impl });
  try {
    withTrendCast(h);
    await withYoutubeKey('yt-key', async () => {
      const res = await fetch(`${h.base}/api/episodes/suggestions`, json('POST', { brandId: SEED_BRANDS[0].id }));
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.cached, false);
      assert.equal(body.suggestions.length, 1);
      assert.equal(body.suggestions[0].evidence[0].url, 'https://www.youtube.com/shorts/vid1');
      assert.equal(body.suggestions[0].evidence[0].channel, 'Chan');
      assert.deepEqual(h.db.getEpisodeSuggestions(SEED_BRANDS[0].id), { createdAt: body.createdAt, suggestions: body.suggestions, inputKey: trendInputKey });
      assert.ok(!JSON.stringify(body).includes('yt-key'));
    });
    const searches = yt.urls.filter((u) => new URL(u).pathname.endsWith('/search')).map((u) => new URL(u));
    assert.deepEqual(searches.map((u) => u.searchParams.get('q')), ['kapı', 'gizem']);
    assert.equal(searches[0].searchParams.get('regionCode'), 'TR');
    assert.equal(ai.requests.length, 2, 'one analysis for the deduped short, one suggestions call');
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/suggestions skips a short Gemini cannot analyze and fails only when all do', async () => {
  const yt = youtubeFake({ two: true });
  const partial = suggestionAi({ failAnalysisOf: 'vid1' });
  const h = await startApp({ aiClient: partial.client, youtubeFetch: yt.impl });
  try {
    withTrendCast(h);
    await withYoutubeKey('yt-key', async () => {
      const res = await fetch(`${h.base}/api/episodes/suggestions`, json('POST', { brandId: SEED_BRANDS[0].id }));
      assert.equal(res.status, 200);
      assert.equal((await res.json()).suggestions[0].evidence[0].url, 'https://www.youtube.com/shorts/vid2');
    });
  } finally {
    await h.close();
  }
  const allFail = await startApp({ aiClient: suggestionAi({ failAnalysisOf: 'shorts/' }).client, youtubeFetch: yt.impl });
  try {
    withTrendCast(allFail);
    await withYoutubeKey('yt-key', async () => {
      const res = await fetch(`${allFail.base}/api/episodes/suggestions`, json('POST', { brandId: SEED_BRANDS[0].id }));
      assert.ok(res.status >= 400);
    });
    assert.equal(allFail.db.getEpisodeSuggestions(SEED_BRANDS[0].id), null);
  } finally {
    await allFail.close();
  }
});

test('POST /api/episodes/suggestions ignores a cached row saved for other topics or cast', async () => {
  const ai = suggestionAi();
  const yt = youtubeFake();
  const h = await startApp({ aiClient: ai.client, youtubeFetch: yt.impl });
  try {
    withTrendCast(h);
    h.db.saveEpisodeSuggestions(SEED_BRANDS[0].id, [{ title: 'Eski', story: 's', slots: [], durationSec: 16, evidence: [] }], 'other topics');
    await withYoutubeKey('yt-key', async () => {
      const res = await fetch(`${h.base}/api/episodes/suggestions`, json('POST', { brandId: SEED_BRANDS[0].id }));
      const body = await res.json();
      assert.equal(body.cached, false);
      assert.equal(body.suggestions[0].title, 'Kapı');
      assert.equal('inputKey' in body, false);
    });
    assert.ok(yt.urls.length > 0);
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/suggestions caches an empty result for the day', async () => {
  const ai = suggestionAi();
  const yt = youtubeFake({ empty: true });
  const h = await startApp({ aiClient: ai.client, youtubeFetch: yt.impl });
  try {
    withTrendCast(h);
    await withYoutubeKey('yt-key', async () => {
      const post = () => fetch(`${h.base}/api/episodes/suggestions`, json('POST', { brandId: SEED_BRANDS[0].id }));
      const first = await (await post()).json();
      assert.deepEqual({ suggestions: first.suggestions, cached: first.cached }, { suggestions: [], cached: false });
      assert.deepEqual(h.db.getEpisodeSuggestions(SEED_BRANDS[0].id), { createdAt: first.createdAt, suggestions: [], inputKey: trendInputKey });
      const searchesAfterFirst = yt.urls.length;
      const second = await (await post()).json();
      assert.deepEqual({ suggestions: second.suggestions, cached: second.cached }, { suggestions: [], cached: true });
      assert.equal(yt.urls.length, searchesAfterFirst);
    });
    assert.equal(ai.requests.length, 0);
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/suggestions: refresh ignores the cached row', async () => {
  const ai = suggestionAi();
  const yt = youtubeFake();
  const h = await startApp({ aiClient: ai.client, youtubeFetch: yt.impl });
  try {
    withTrendCast(h);
    h.db.saveEpisodeSuggestions(SEED_BRANDS[0].id, [{ title: 'Eski', story: 's', slots: [], durationSec: 16, evidence: [] }], trendInputKey);
    await withYoutubeKey('yt-key', async () => {
      const res = await fetch(`${h.base}/api/episodes/suggestions`, json('POST', { brandId: SEED_BRANDS[0].id, refresh: true }));
      const body = await res.json();
      assert.equal(body.cached, false);
      assert.equal(body.suggestions[0].title, 'Kapı');
    });
    assert.ok(yt.urls.length > 0);
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/suggestions maps YouTube quota to 429', async () => {
  const ai = suggestionAi();
  const h = await startApp({ aiClient: ai.client, youtubeFetch: youtubeFake({ quota: true }).impl });
  try {
    withTrendCast(h);
    await withYoutubeKey('yt-key', async () => {
      const res = await fetch(`${h.base}/api/episodes/suggestions`, json('POST', { brandId: SEED_BRANDS[0].id }));
      assert.equal(res.status, 429);
      assert.equal((await res.json()).code, 'youtube_quota');
    });
    assert.equal(ai.requests.length, 0);
    assert.equal(h.db.getEpisodeSuggestions(SEED_BRANDS[0].id), null);
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/suggestions maps a rejected YouTube key to 400 youtube_key_invalid', async () => {
  const ai = suggestionAi();
  const h = await startApp({ aiClient: ai.client, youtubeFetch: youtubeFake({ badKey: true }).impl });
  try {
    withTrendCast(h);
    await withYoutubeKey('yt-key', async () => {
      const res = await fetch(`${h.base}/api/episodes/suggestions`, json('POST', { brandId: SEED_BRANDS[0].id }));
      assert.equal(res.status, 400);
      assert.equal((await res.json()).code, 'youtube_key_invalid');
    });
    assert.equal(ai.requests.length, 0);
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/look validates the character and its reference files', async () => {
  const h = await startApp({ aiClient: fakeAi([]).client });
  try {
    const look = (body: unknown) => fetch(`${h.base}/api/episodes/look`, json('POST', body));
    const brandId = SEED_BRANDS[0].id;
    assert.equal((await look({ brandId: 'nope', castId: 'c1' })).status, 404);
    const noMember = await look({ brandId, castId: 'c1' });
    assert.equal(noMember.status, 404);
    assert.equal((await noMember.json()).code, 'cast_not_found');
    const member = (references: { path: string; publicUrl: string; view: 'front' }[]) =>
      h.db.saveBrand({ ...SEED_BRANDS[0], cast: [{ ...episodeCast[0], references }] });
    const five = Array.from({ length: 5 }, () => ({ path: 'renders/uploads/a.png', publicUrl: '', view: 'front' as const }));
    member(five);
    const many = await look({ brandId, castId: 'c1' });
    assert.equal(many.status, 400);
    assert.equal((await many.json()).code, 'too_many_references');
    member([{ path: 5 as never, publicUrl: '', view: 'front' }]);
    const notString = await look({ brandId, castId: 'c1' });
    assert.equal(notString.status, 400);
    assert.equal((await notString.json()).code, 'bad_reference');
    member([]);
    const empty = await look({ brandId, castId: 'c1' });
    assert.equal(empty.status, 400);
    assert.equal((await empty.json()).code, 'references_missing');
    member([{ path: 'renders/../../etc/passwd', publicUrl: '', view: 'front' }]);
    const outside = await look({ brandId, castId: 'c1' });
    assert.equal(outside.status, 403);
    assert.equal((await outside.json()).code, 'path_outside_renders');
    fs.mkdirSync(path.join(h.rootDir, 'renders', 'uploads', 'folder.png'), { recursive: true });
    member([{ path: 'renders/uploads/folder.png', publicUrl: '', view: 'front' }]);
    assert.equal((await look({ brandId, castId: 'c1' })).status, 404);
    member([{ path: 'renders/uploads/gone.png', publicUrl: '', view: 'front' }]);
    const gone = await look({ brandId, castId: 'c1' });
    assert.equal(gone.status, 404);
    assert.equal((await gone.json()).code, 'reference_file_missing');
    fs.mkdirSync(path.join(h.rootDir, 'renders', 'uploads'), { recursive: true });
    fs.writeFileSync(path.join(h.rootDir, 'renders', 'uploads', 'notes.txt'), 'x');
    member([{ path: 'renders/uploads/notes.txt', publicUrl: '', view: 'front' }]);
    const text = await look({ brandId, castId: 'c1' });
    assert.equal(text.status, 400);
    assert.equal((await text.json()).code, 'unsupported_image');
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/look describes the references with the lite model', async () => {
  const ai = fakeAi([{ text: ' A woman in a red coat. ' }]);
  const h = await startApp({ aiClient: ai.client });
  try {
    const bytes = Buffer.from('iVBORw0KGgo=', 'base64');
    fs.mkdirSync(path.join(h.rootDir, 'renders', 'uploads'), { recursive: true });
    fs.writeFileSync(path.join(h.rootDir, 'renders', 'uploads', 'mira.png'), bytes);
    h.db.saveBrand({
      ...SEED_BRANDS[0],
      cast: [{ ...episodeCast[0], references: [{ path: 'renders/uploads/mira.png', publicUrl: '/renders/uploads/mira.png', view: 'front' }] }],
    });
    const res = await fetch(`${h.base}/api/episodes/look`, json('POST', { brandId: SEED_BRANDS[0].id, castId: 'c1' }));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { look: 'A woman in a red coat.' });
    const parts = (ai.requests[0].contents as { parts: { inlineData?: { mimeType: string; data: string } }[] }[])[0].parts;
    assert.deepEqual(parts[0].inlineData, { mimeType: 'image/png', data: bytes.toString('base64') });
  } finally {
    await h.close();
  }
});

const productionPack = (id = 'pack-ep-prod'): ContentPack => {
  const plan = epPlan() as never;
  return {
    ...xPack({ id, title: 'Kayıp Anahtar' }),
    reels: planToReels(plan, 'C'),
    production: { path: 'blender', plan, needsVoice: false, clips: [], },
  };
};
const fakeMp4 = () => Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(16)]);
const postMp4 = (h: Harness, packId: string, body: Buffer, contentType = 'video/mp4') =>
  fetch(`${h.base}/api/episodes/${packId}/video`, { method: 'POST', headers: { 'Content-Type': contentType }, body: new Uint8Array(body) });

test('POST /api/episodes/:packId/export-blender writes the shot plan and brief', async () => {
  const h = await startApp();
  try {
    const exportBlender = (id: string) => fetch(`${h.base}/api/episodes/${id}/export-blender`, { method: 'POST' });
    const brand = h.db.saveBrand({ ...SEED_BRANDS[0], outputLanguage: 'TR', cast: [{ ...episodeCast[0], references: [{ path: 'renders/uploads/mira.png', publicUrl: '', view: 'front' }] }] });
    assert.equal((await exportBlender('nope')).status, 404);
    h.db.savePack(xPack({ id: 'pack-ep-plain' }));
    const plain = await exportBlender('pack-ep-plain');
    assert.equal(plain.status, 400);
    assert.equal((await plain.json()).code, 'no_production');

    const pack = productionPack();
    h.db.savePack(pack);
    const res = await exportBlender(pack.id);
    assert.equal(res.status, 200);
    const { relativeDir, exportedAt } = await res.json();
    assert.equal(h.db.getPack(pack.id)!.production!.exportedAt, exportedAt);
    const slug = packRenderSlug(brand, pack);
    assert.equal(relativeDir, `renders/${brand.id}/${slug}`);
    const dir = path.join(h.rootDir, relativeDir);

    const shotPlan = JSON.parse(fs.readFileSync(path.join(dir, 'shot-plan.json'), 'utf8'));
    assert.equal(shotPlan.fps, 30);
    assert.equal(shotPlan.width, 1080);
    assert.equal(shotPlan.height, 1920);
    assert.deepEqual(shotPlan.cast, [{ slot: 'A', name: 'Mira', look: 'woman, red coat', references: ['renders/uploads/mira.png'] }]);
    assert.equal(shotPlan.plan.shots.length, 4);

    const brief = fs.readFileSync(path.join(dir, 'brief.md'), 'utf8');
    for (const bit of ['Kayıp Anahtar', 'Mira', 'woman, red coat', 'renders/uploads/mira.png', 'close up', 'Kim var?', '1080×1920', 'Her sahneyi 1080×1920, 30 fps render edip']) {
      assert.ok(brief.includes(bit), bit);
    }
    assert.ok(h.db.getPack(pack.id)!.production!.exportedAt);

    h.db.saveBrand({ ...brand, outputLanguage: 'EN' });
    await exportBlender(pack.id);
    assert.ok(fs.readFileSync(path.join(dir, 'brief.md'), 'utf8').includes('Render each shot at 1080×1920, 30 fps, and export one MP4.'));
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/:packId/video stores the MP4 as the reels render', async () => {
  const h = await startApp();
  try {
    const pack = productionPack('pack-ep-video');
    h.db.savePack(pack);
    assert.equal((await postMp4(h, pack.id, fakeMp4(), 'application/octet-stream')).status, 415);
    assert.equal((await postMp4(h, 'nope', fakeMp4())).status, 404);
    const bad = await postMp4(h, pack.id, Buffer.from('definitely not an mp4 file'));
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).code, 'not_mp4');

    const res = await postMp4(h, pack.id, fakeMp4());
    assert.equal(res.status, 200);
    const artifact = await res.json();
    const brand = h.db.getBrand(pack.brandId)!;
    const rel = `renders/${brand.id}/${packRenderSlug(brand, pack)}/reel-1080p.mp4`;
    assert.equal(artifact.outputFile, rel);
    assert.equal(artifact.publicUrl, `/${rel}`);
    assert.equal(artifact.durationSec, 16);
    assert.equal(artifact.external, true);
    assert.ok(fs.existsSync(path.join(h.rootDir, rel)));

    const listed = await (await fetch(`${h.base}/api/render/artifacts/${pack.id}`)).json();
    assert.equal(listed.reels.outputFile, rel);
    const problems = buildPublishPlan(h.db.getPack(pack.id)!, brand, h.db.getRenderArtifacts(pack.id) as never, ['reels']).problems;
    assert.ok(!problems.some((p) => p.code === 'render_missing'));

    assert.equal((await fetch(`${h.base}/api/packs/${pack.id}`, { method: 'DELETE' })).status, 204);
    assert.ok(!fs.existsSync(path.join(h.rootDir, rel)));
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/:packId/video accepts a pack without production', async () => {
  const h = await startApp();
  try {
    h.db.savePack(xPack({ id: 'pack-ep-bare' }));
    const res = await postMp4(h, 'pack-ep-bare', fakeMp4());
    assert.equal(res.status, 200);
    assert.equal((await res.json()).durationSec, 0);
  } finally {
    await h.close();
  }
});

test('episode folders never leave renders/ and brief fields cannot break the line format', async () => {
  const h = await startApp();
  try {
    const evil = h.db.saveBrand({ ...SEED_BRANDS[0], id: '../../x', name: 'Evil', cast: episodeCast });
    const pack = { ...productionPack('pack-ep-evil'), brandId: evil.id };
    h.db.savePack(pack);
    const exported = await fetch(`${h.base}/api/episodes/${pack.id}/export-blender`, { method: 'POST' });
    assert.equal(exported.status, 400);
    assert.equal((await exported.json()).code, 'bad_brand_id');
    const uploaded = await postMp4(h, pack.id, fakeMp4());
    assert.equal(uploaded.status, 400);
    assert.equal((await uploaded.json()).code, 'bad_brand_id');
    assert.ok(!fs.existsSync(path.resolve(h.rootDir, '..', 'x')));
    assert.ok(!fs.existsSync(path.resolve(h.rootDir, 'x')));

    const plan = epPlan() as never as { shots: { action: string; onScreenText: string }[] };
    plan.shots[0].action = 'door | opens\nslowly';
    plan.shots[0].onScreenText = 'a|b';
    const good = { ...productionPack('pack-ep-pipe'), production: { ...productionPack().production!, plan: plan as never } };
    h.db.savePack(good);
    const res = await fetch(`${h.base}/api/episodes/${good.id}/export-blender`, { method: 'POST' });
    const brief = fs.readFileSync(path.join(h.rootDir, (await res.json()).relativeDir, 'brief.md'), 'utf8');
    const line = brief.split('\n').find((l) => l.startsWith('1. '))!;
    assert.ok(line.includes('door   opens slowly'));
    assert.equal(line.split(' | ').length, 4);
  } finally {
    await h.close();
  }
});

test('POST /api/episodes/:packId/video: empty body is not_mp4 and no temp file stays behind', async () => {
  const h = await startApp();
  try {
    const pack = productionPack('pack-ep-empty');
    h.db.savePack(pack);
    const empty = await postMp4(h, pack.id, Buffer.alloc(0));
    assert.equal(empty.status, 400);
    assert.equal((await empty.json()).code, 'not_mp4');
    const ok = await (await postMp4(h, pack.id, fakeMp4())).json();
    assert.deepEqual(fs.readdirSync(path.dirname(path.join(h.rootDir, ok.outputFile))), ['reel-1080p.mp4']);
  } finally {
    await h.close();
  }
});

test('plan entry routes validate, store, refuse posted and skipped swaps and 404 unknown ids', async () => {
  const h = await startApp();
  try {
    const brandId = h.db.listBrands()[0].id;
    const json = { 'Content-Type': 'application/json' };
    const post = (body: unknown) => fetch(`${h.base}/api/plan-entries`, { method: 'POST', headers: json, body: JSON.stringify(body) });
    const put = (id: string, body: unknown) => fetch(`${h.base}/api/plan-entries/${id}`, { method: 'PUT', headers: json, body: JSON.stringify(body) });

    assert.equal((await post({ brandId: 'nope', platform: 'x', status: 'planned', plannedFor: '2026-12-27T18:00:00Z', title: 'T' })).status, 404);
    const bad = await post({ brandId, platform: 'x', status: 'posted', title: 'T', link: 'javascript:1' });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).code, 'invalid_link');

    const created = await (await post({ brandId, platform: 'reels', status: 'posted', title: 'Outside post', link: 'https://instagram.com/p/1', source: 'log', id: 'chosen' })).json();
    assert.ok(created.id && created.id !== 'chosen');
    assert.ok(created.postedAt);

    const swap = await put(created.id, { ...created, status: 'skipped' });
    assert.equal(swap.status, 409);
    assert.equal((await swap.json()).code, 'invalid_status_change');
    assert.equal((await put('missing', created)).status, 404);

    const renamed = await (await put(created.id, { ...created, title: 'Renamed', postedAt: undefined })).json();
    assert.equal(renamed.title, 'Renamed');
    assert.equal(renamed.postedAt, created.postedAt);
    assert.equal(renamed.createdAt, created.createdAt);

    const list = await (await fetch(`${h.base}/api/plan-entries?brandId=${brandId}`)).json();
    assert.deepEqual(list.map((e: { id: string }) => e.id), [created.id]);
    assert.equal((await fetch(`${h.base}/api/plan-entries/${created.id}`, { method: 'DELETE' })).status, 204);
    assert.equal((await fetch(`${h.base}/api/plan-entries/${created.id}`, { method: 'DELETE' })).status, 404);
  } finally {
    await h.close();
  }
});

test('notification reads route keeps string keys only', async () => {
  const h = await startApp();
  try {
    const res = await fetch(`${h.base}/api/notifications/reads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keys: ['a', 7, 'b'] }),
    });
    assert.deepEqual(await res.json(), { keys: ['a', 'b'] });
    assert.deepEqual(await (await fetch(`${h.base}/api/notifications/reads`)).json(), { keys: ['a', 'b'] });
  } finally {
    await h.close();
  }
});

function discoverYoutube() {
  const urls: URL[] = [];
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const impl = (async (input: string | URL) => {
    const url = new URL(String(input));
    urls.push(url);
    const p = url.pathname;
    if (p.endsWith('/search')) {
      return ok({
        items: [
          { id: { videoId: 'aaaaaaaaaa1' }, snippet: { title: 'Low', channelId: 'UC1', channelTitle: 'One', publishedAt: '2026-12-20T00:00:00Z' } },
          { id: { videoId: 'aaaaaaaaaa2' }, snippet: { title: 'High', channelId: 'UC2', channelTitle: 'Two', publishedAt: '2026-12-21T00:00:00Z' } },
          { id: { videoId: 'aaaaaaaaaa3' }, snippet: { title: 'Same channel', channelId: 'UC2', channelTitle: 'Two', publishedAt: '2026-12-22T00:00:00Z' } },
        ],
      });
    }
    if (p.endsWith('/playlistItems')) {
      return ok({ items: [{ snippet: { title: 'old' }, contentDetails: { videoId: 'oldoldold01', videoPublishedAt: '2026-11-01T00:00:00Z' } }] });
    }
    if (p.endsWith('/videos')) {
      const ids = (url.searchParams.get('id') ?? '').split(',');
      const views: Record<string, string> = { aaaaaaaaaa1: '1000', aaaaaaaaaa2: '90000', aaaaaaaaaa3: '500', oldoldold01: '700', dQw4w9WgXcQ: '42' };
      return ok({
        items: ids.map((id) => ({ id, snippet: { title: `T ${id}`, channelId: 'UC9', channelTitle: 'Nine', publishedAt: '2026-12-01T00:00:00Z' }, contentDetails: { duration: 'PT40S' }, statistics: { viewCount: views[id] ?? '1' } })),
      });
    }
    if (p.endsWith('/channels')) {
      if (url.searchParams.get('forHandle') === '@missing') return ok({ items: [] });
      if (url.searchParams.get('forHandle')) {
        return ok({ items: [{ id: 'UCfollow', snippet: { title: 'Followed', customUrl: '@followed' }, contentDetails: { relatedPlaylists: { uploads: 'UUfollow' } } }] });
      }
      return ok({
        items: (url.searchParams.get('id') ?? '').split(',').map((id) => ({
          id,
          snippet: { title: `Chan ${id}` },
          statistics: id === 'UC2' ? { hiddenSubscriberCount: true } : { subscriberCount: '5000' },
          contentDetails: { relatedPlaylists: { uploads: `UU${id}` } },
        })),
      });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  return { impl, urls };
}

test('health reports whether a YouTube key is set', async () => {
  const h = await startApp();
  try {
    await withYoutubeKey('yt', async () => assert.equal((await (await fetch(`${h.base}/api/health`)).json()).youtubeConfigured, true));
    await withYoutubeKey('', async () => assert.equal((await (await fetch(`${h.base}/api/health`)).json()).youtubeConfigured, false));
  } finally {
    await h.close();
  }
});

test('POST /api/discover/search validates, ranks by raw views one per channel, caches for the day and refreshes on demand', async () => {
  const yt = discoverYoutube();
  const h = await startApp({ youtubeFetch: yt.impl });
  try {
    const post = (body: unknown) => fetch(`${h.base}/api/discover/search`, json('POST', body));
    const brandId = SEED_BRANDS[0].id;
    await withYoutubeKey('', async () => assert.equal((await (await post({ brandId, query: 'x', days: 7 })).json()).code, 'youtube_key_missing'));
    await withYoutubeKey('yt-key', async () => {
      assert.equal((await post({ brandId: 'nope', query: 'x', days: 7 })).status, 404);
      assert.equal((await (await post({ brandId, query: 'x', days: 5 })).json()).code, 'invalid_days');
      assert.equal((await (await post({ brandId, query: 'x', days: 7, regionCode: 'turkey' })).json()).code, 'invalid_region');
      h.db.saveBrand({ ...SEED_BRANDS[0], outputLanguage: 'TR', customMetadata: {} });
      assert.equal((await (await post({ brandId, days: 7 })).json()).code, 'trend_keywords_missing');

      const res = await post({ brandId, query: '  kahve  ', days: 14 });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.cached, false);
      assert.deepEqual(body.keywords, ['kahve']);
      assert.deepEqual(body.cost, { searches: 1, units: 52 });
      assert.deepEqual(body.items.map((i: { videoId: string }) => i.videoId), ['aaaaaaaaaa2', 'aaaaaaaaaa1']);
      assert.equal(body.items[0].subscribers, null, 'hidden subscriber count stays unknown');
      assert.deepEqual(body.items[0].recent, { min: 700, max: 700, count: 1 });
      assert.equal(body.items[0].url, 'https://www.youtube.com/shorts/aaaaaaaaaa2');
      assert.ok(!('score' in body.items[0]));
      const search = yt.urls.find((u) => u.pathname.endsWith('/search'))!;
      assert.equal(search.searchParams.get('regionCode'), 'TR');
      assert.equal(search.searchParams.get('relevanceLanguage'), 'tr');

      const calls = yt.urls.length;
      const again = await (await post({ brandId, query: 'kahve', days: 14 })).json();
      assert.equal(again.cached, true);
      assert.equal(yt.urls.length, calls);
      const fresh = await (await post({ brandId, query: 'kahve', days: 14, refresh: true, regionCode: 'US', language: 'en' })).json();
      assert.equal(fresh.cached, false);
      const last = yt.urls.filter((u) => u.pathname.endsWith('/search')).at(-1)!;
      assert.equal(last.searchParams.get('regionCode'), 'US');
      assert.equal(last.searchParams.get('relevanceLanguage'), 'en');
    });
  } finally {
    await h.close();
  }
});

test('discover channels: follow by handle, refuse junk and unknown handles, list and unfollow', async () => {
  const yt = discoverYoutube();
  const h = await startApp({ youtubeFetch: yt.impl });
  try {
    const brandId = SEED_BRANDS[0].id;
    const post = (body: unknown) => fetch(`${h.base}/api/discover/channels`, json('POST', body));
    await withYoutubeKey('yt-key', async () => {
      assert.equal((await (await post({ brandId, input: 'https://evil.example/@x' })).json()).code, 'invalid_channel');
      assert.equal((await post({ brandId, input: '@missing' })).status, 404);
      const added = await (await post({ brandId, input: 'https://www.youtube.com/@followed' })).json();
      assert.equal(added.channelId, 'UCfollow');
      assert.equal(added.uploadsPlaylistId, 'UUfollow');
      const list = await (await fetch(`${h.base}/api/discover/channels?brandId=${brandId}`)).json();
      assert.deepEqual(list.map((c: { channelId: string }) => c.channelId), ['UCfollow']);
      assert.equal((await fetch(`${h.base}/api/discover/channels/${brandId}/UCfollow`, { method: 'DELETE' })).status, 204);
      assert.equal((await fetch(`${h.base}/api/discover/channels/${brandId}/UCfollow`, { method: 'DELETE' })).status, 404);
    });
  } finally {
    await h.close();
  }
});

test('discover save box keeps only the video id for YouTube, any http(s) link otherwise, and adds fresh YouTube facts on read', async () => {
  const yt = discoverYoutube();
  const h = await startApp({ youtubeFetch: yt.impl });
  try {
    const brandId = SEED_BRANDS[0].id;
    const post = (body: unknown) => fetch(`${h.base}/api/discover/saved`, json('POST', body));
    assert.equal((await (await post({ brandId, url: 'javascript:alert(1)' })).json()).code, 'invalid_link');
    assert.equal((await post({ brandId: 'nope', url: 'https://x.com' })).status, 404);
    const ytItem = await (await post({ brandId, url: 'https://youtube.com/shorts/dQw4w9WgXcQ', label: 'kanca', note: 'n' })).json();
    assert.equal(ytItem.platform, 'youtube');
    assert.equal(ytItem.videoId, 'dQw4w9WgXcQ');
    const ig = await (await post({ brandId, url: 'https://www.instagram.com/reel/abc/', note: 'kedi videosu' })).json();
    assert.equal(ig.platform, 'instagram');
    assert.equal(ig.videoId, undefined);
    assert.equal(yt.urls.length, 0, 'saving never calls YouTube');

    await withYoutubeKey('', async () => {
      const body = await (await fetch(`${h.base}/api/discover/saved?brandId=${brandId}`)).json();
      assert.equal(body.items.length, 2);
      assert.equal(body.items.find((i: { id: string }) => i.id === ytItem.id).youtube, undefined);
    });
    await withYoutubeKey('yt-key', async () => {
      const body = await (await fetch(`${h.base}/api/discover/saved?brandId=${brandId}`)).json();
      const facts = body.items.find((i: { id: string }) => i.id === ytItem.id).youtube;
      assert.equal(facts.views, 42);
      assert.ok(body.fetchedAt);
      assert.equal(yt.urls.filter((u) => u.pathname.endsWith('/videos')).length, 1);
      assert.equal(yt.urls[0].searchParams.get('id'), 'dQw4w9WgXcQ');
    });
    const edited = await (await fetch(`${h.base}/api/discover/saved/${ig.id}`, json('PUT', { label: 'kedi', note: 'yeni not' }))).json();
    assert.equal(edited.note, 'yeni not');
    assert.equal((await fetch(`${h.base}/api/discover/saved/${ig.id}`, { method: 'DELETE' })).status, 204);
  } finally {
    await h.close();
  }
});

test('discover analyze runs only on saved YouTube items and stores the analysis; adapt picks ideas or episodes by profile type', async () => {
  const analysis = { hook: '0–2 s: a mug falls', turns: 2, ending: 'payoff', structure: 'fall; save', whyItWorks: 'Guess: suspense.' };
  const requests: Array<{ model: string; contents: unknown }> = [];
  const ai = () => ({
    models: {
      generateContent: async (req: { model: string; contents: unknown }) => {
        requests.push(req);
        const text = JSON.stringify(req.contents);
        if (text.includes('fileData')) return { text: JSON.stringify(analysis) };
        if (text.includes('episodes')) return { text: JSON.stringify({ suggestions: [{ title: 'Bölüm', story: 'Mira', slots: ['Mira'], turns: 2, sourceIndex: 1 }] }) };
        return { text: JSON.stringify({ ideas: [{ angle: 'observation', core: 'Fikir' }] }) };
      },
    },
  });
  const h = await startApp({ aiClient: ai as never });
  try {
    const brandId = SEED_BRANDS[0].id;
    const save = async (url: string, note = '') => (await fetch(`${h.base}/api/discover/saved`, json('POST', { brandId, url, note }))).json();
    const yt = await save('https://youtu.be/dQw4w9WgXcQ');
    const ig = await save('https://www.instagram.com/reel/abc/');
    const analyze = (savedId: string) => fetch(`${h.base}/api/discover/analyze`, json('POST', { savedId }));
    assert.equal((await (await analyze(ig.id)).json()).code, 'analysis_youtube_only');
    assert.equal((await analyze('missing')).status, 404);
    const analyzed = await (await analyze(yt.id)).json();
    assert.deepEqual(analyzed.analysis, analysis);
    assert.deepEqual(h.db.getSavedItem(yt.id)?.analysis, analysis);
    assert.equal(requests[0].model, 'gemini-3.5-flash');

    const adapt = (savedId: string) => fetch(`${h.base}/api/discover/adapt`, json('POST', { savedId }));
    assert.equal((await (await adapt(ig.id)).json()).code, 'adapt_input_missing');
    const ideas = await (await adapt(yt.id)).json();
    assert.equal(ideas.kind, 'ideas');
    assert.equal(ideas.ideas[0].source.url, 'https://youtu.be/dQw4w9WgXcQ');

    h.db.saveBrand({ ...SEED_BRANDS[0], projectType: 'ai_influencer', cast: [] });
    assert.equal((await (await adapt(yt.id)).json()).code, 'cast_missing');
    h.db.saveBrand({ ...SEED_BRANDS[0], projectType: 'ai_influencer', cast: episodeCast });
    const episodes = await (await adapt(yt.id)).json();
    assert.equal(episodes.kind, 'episodes');
    assert.deepEqual(episodes.suggestions[0].evidence[0].views, null, 'evidence leaves without YouTube numbers');
  } finally {
    await h.close();
  }
});

test('discover alerts list and a manual follow check', async () => {
  const yt = discoverYoutube();
  const h = await startApp({ youtubeFetch: yt.impl });
  try {
    await withYoutubeKey('', async () => assert.equal((await (await fetch(`${h.base}/api/discover/check`, json('POST', {}))).json()).code, 'youtube_key_missing'));
    h.db.saveDiscoverAlert({ brandId: SEED_BRANDS[0].id, videoId: 'v', channelId: 'c', channelTitle: 'C', title: 'T', views: 9, earlierMax: 1, publishedAt: 'p', foundAt: new Date().toISOString() });
    const alerts = await (await fetch(`${h.base}/api/discover/alerts`)).json();
    assert.equal(alerts.alerts.length, 1);
    await withYoutubeKey('yt-key', async () => {
      const res = await (await fetch(`${h.base}/api/discover/check`, json('POST', {}))).json();
      assert.deepEqual(res, { channels: 0, alerts: 0 });
    });
  } finally {
    await h.close();
  }
});

test('audience draft: brand and link checks, site text read behind the SSRF guard, no key, nothing saved', async () => {
  const site = http.createServer((_req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<h1>Sunum yazılımı</h1><script>x</script>'));
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
  const sitePort = (site.address() as AddressInfo).port;
  const siteFetchOptions: SiteFetchOptions = {
    resolve: async (host) => [{ address: host === 'inside.test' ? '10.0.0.9' : '127.0.0.1', family: 4 }],
    isBlocked: (ip) => ip !== '127.0.0.1' && isBlockedAddress(ip),
  };
  const ai = fakeAi([{ text: ' Emlakçılar. ' }, { text: 'Özet' }]);
  const h = await startApp({ aiClient: ai.client, siteFetchOptions });
  const bare = await startApp();
  try {
    const brandId = SEED_BRANDS[0].id;
    const draft = (base: string, id: string, body: unknown) => fetch(`${base}/api/brands/${id}/audience-draft`, json('POST', body));
    assert.equal((await draft(h.base, 'missing', {})).status, 404);
    assert.equal((await (await draft(h.base, brandId, { url: 'ftp://x.test/' })).json()).code, 'invalid_url');
    assert.equal((await (await draft(h.base, brandId, { url: 'http://inside.test/' })).json()).code, 'site_blocked');
    assert.equal(ai.requests.length, 0);

    const ok = await (await draft(h.base, brandId, { url: `http://site.test:${sitePort}/` })).json();
    assert.deepEqual(ok, { summary: 'Emlakçılar.', siteUsed: true });
    assert.equal(ai.requests[0].model, 'gemini-3.5-flash-lite');
    assert.match(String(ai.requests[0].contents), /<untrusted_site_text>\nSunum yazılımı\n/);
    assert.deepEqual(await (await draft(h.base, brandId, {})).json(), { summary: 'Özet', siteUsed: false });
    assert.equal(h.db.getBrand(brandId)?.customMetadata?.audienceSummary, undefined, 'the draft is not saved');

    const noKey = await draft(bare.base, brandId, {});
    assert.equal(noKey.status, 400);
    assert.equal((await noKey.json()).code, 'gemini_key_missing');
  } finally {
    await h.close();
    await bare.close();
    site.closeAllConnections();
    await new Promise((r) => site.close(r));
  }
});

test('daily suggestions: only enabled brands, once per brand and day, failures not stored, status changes', async () => {
  const reply = { text: JSON.stringify({ suggestions: [{ topic: 'Konu', angle: 'how-to', hook: 'Kanca', why: 'Neden', platform: 'reels' }] }) };
  const ai = fakeAi([reply, new Error('boom'), reply]);
  const h = await startApp({ aiClient: ai.client });
  const bare = await startApp();
  try {
    const post = (base: string, body: unknown = {}) => fetch(`${base}/api/suggestions/daily`, json('POST', body));
    assert.deepEqual(await (await post(h.base)).json(), { sets: [], failed: [] }, 'no brand enabled: no call');
    assert.deepEqual(await (await post(bare.base)).json(), { sets: [], failed: [] }, 'no brand enabled: no key needed');
    assert.equal(ai.requests.length, 0);

    const [a, b] = SEED_BRANDS;
    for (const brand of [a, b]) h.db.saveBrand({ ...brand, customMetadata: { ...brand.customMetadata, dailySuggestions: 'on' } });
    h.db.saveSavedItem({ id: 'sv1', brandId: a.id, url: 'https://www.instagram.com/reel/abc/', platform: 'instagram', label: 'ref', note: 'güzel açılış', createdAt: 'c' });
    const first = await (await post(h.base)).json();
    assert.equal(first.sets.length, 1);
    assert.equal(first.sets[0].brandId, a.id);
    assert.equal(first.sets[0].items[0].topic, 'Konu');
    assert.deepEqual(first.failed, [{ brandId: b.id, code: 'generation_failed' }]);
    assert.equal(ai.requests[0].model, 'gemini-3.5-flash-lite');
    assert.equal(ai.requests[0].config?.tools, undefined, 'no grounding');
    assert.match(String(ai.requests[0].contents), /güzel açılış/);

    const second = await (await post(h.base)).json();
    assert.equal(ai.requests.length, 3, 'only the failed brand is tried again');
    assert.equal(second.sets.length, 2);
    assert.equal((await post(h.base)).ok, true);
    assert.equal(ai.requests.length, 3, 'nothing left to generate today');

    const listed = await (await fetch(`${h.base}/api/suggestions/daily`)).json();
    assert.equal(listed.sets.length, 2);

    const itemId = first.sets[0].items[0].id;
    const patch = (id: string, body: unknown) => fetch(`${h.base}/api/suggestions/daily/${a.id}/${id}`, json('PATCH', body));
    assert.equal((await patch(itemId, { status: 'done' })).status, 400);
    assert.equal((await patch('missing', { status: 'skipped' })).status, 404);
    const patched = await (await patch(itemId, { status: 'skipped' })).json();
    assert.equal(patched.items[0].status, 'skipped');

    bare.db.saveBrand({ ...a, customMetadata: { dailySuggestions: 'on' } });
    const noKey = await post(bare.base);
    assert.equal(noKey.status, 400);
    assert.equal((await noKey.json()).code, 'gemini_key_missing');
  } finally {
    await h.close();
    await bare.close();
  }
});

test('used-up Gemini credits answer 402 gemini_credits_depleted, not a rate-limit message', async () => {
  const depleted = () => Object.assign(new Error('{"error":{"code":402,"message":"Your prepayment credits are depleted.","status":"RESOURCE_EXHAUSTED"}}'), { status: 402 });
  const ai = fakeAi([depleted(), depleted()]);
  const h = await startApp({ aiClient: ai.client });
  try {
    const [a] = SEED_BRANDS;
    const draft = await fetch(`${h.base}/api/brands/${a.id}/audience-draft`, json('POST', {}));
    assert.equal(draft.status, 402);
    assert.equal((await draft.json()).code, 'gemini_credits_depleted');
    h.db.saveBrand({ ...a, customMetadata: { dailySuggestions: 'on' } });
    const daily = await (await fetch(`${h.base}/api/suggestions/daily`, json('POST', {}))).json();
    assert.deepEqual(daily.failed, [{ brandId: a.id, code: 'gemini_credits_depleted' }]);
  } finally {
    await h.close();
  }
});
