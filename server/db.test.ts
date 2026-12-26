import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SEED_BRANDS, SEED_PACKS } from '../src/data/seedData.ts';
import type { ContentPack } from '../src/types/content.ts';
import { createBrandDb } from './db.ts';

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'squadpost-db-test-'));
  return path.join(dir, 'queue.db');
}

test('SQLite DB enables WAL mode and seeds initial brands and packs once', () => {
  const dbPath = createTempDbPath();
  const db = createBrandDb(dbPath);

  try {
    assert.equal(db.getJournalMode().toLowerCase(), 'wal');
    const brands = db.listBrands();
    const packs = db.listPacks();

    assert.equal(brands.length, SEED_BRANDS.length);
    assert.equal(packs.length, SEED_PACKS.length);
    assert.equal(db.getActiveBrandId(), SEED_BRANDS[0].id);

    // Deleting a pack and reopening should NOT re-seed deleted items
    db.deletePack(packs[0].id);
    db.close();

    const reopened = createBrandDb(dbPath);
    try {
      assert.equal(reopened.listPacks().length, SEED_PACKS.length - 1);
    } finally {
      reopened.close();
    }
  } finally {
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test('Brand CRUD persists create, update, active brand selection, and delete', () => {
  const db = createBrandDb(':memory:');
  try {
    const customBrand = {
      ...SEED_BRANDS[0],
      id: 'brand-custom-test',
      name: 'Custom Test Brand',
      forbiddenWords: ['synergy', 'delve'],
    };

    const saved = db.saveBrand(customBrand);
    assert.equal(saved.id, 'brand-custom-test');
    assert.equal(db.getBrand('brand-custom-test')?.name, 'Custom Test Brand');

    const updated = db.saveBrand({ ...saved, name: 'Custom Test Brand v2' });
    assert.equal(updated.name, 'Custom Test Brand v2');
    assert.equal(db.getBrand('brand-custom-test')?.name, 'Custom Test Brand v2');

    db.setActiveBrandId('brand-custom-test');
    assert.equal(db.getActiveBrandId(), 'brand-custom-test');

    assert.equal(db.deleteBrand('brand-custom-test'), true);
    assert.equal(db.getBrand('brand-custom-test'), null);
  } finally {
    db.close();
  }
});

test('Brand extensible profile_ext_json persists projectType, defaultFormats, storyPersona, and customMetadata', () => {
  const db = createBrandDb(':memory:');
  try {
    const aiInfluencerBrand = {
      ...SEED_BRANDS[0],
      id: 'brand-ai-influencer-01',
      name: 'Lina — Wellness AI Creator',
      projectType: 'ai_influencer' as const,
      defaultFormats: { xPost: false, carousel: true, reels: true },
      storyPersona: {
        enabled: true,
        characterName: 'Lina',
        characterRole: 'Minimalist Wellness AI Creator',
        storyWorld: 'Calm coastal apartment studio',
        visualIdentityPrompt: '28yo woman, linen outfit, golden hour',
        narratorMode: 'separate_narrator' as const,
        narratorPersona: 'Warm documentary voice',
        ttsVoiceId: 'voice_custom_lina_01',
        ttsVoiceLabel: 'ElevenLabs Custom Lina',
      },
      customMetadata: { futureChannel: 'tiktok', loraVersion: 'v2' },
    };

    db.saveBrand(aiInfluencerBrand);
    const loaded = db.getBrand('brand-ai-influencer-01');
    assert.equal(loaded?.projectType, 'ai_influencer');
    assert.equal(loaded?.defaultFormats?.xPost, false);
    assert.equal(loaded?.defaultFormats?.reels, true);
    assert.equal(loaded?.cast?.[0].name, 'Lina');
    assert.equal(loaded?.storyPersona && 'characterName' in loaded.storyPersona, false);
    assert.equal(loaded?.storyPersona?.narratorMode, 'separate_narrator');
    assert.equal(loaded?.storyPersona?.ttsVoiceId, 'voice_custom_lina_01');
    assert.equal(loaded?.customMetadata?.futureChannel, 'tiktok');
  } finally {
    db.close();
  }
});

test('Brand cast and productionPath round-trip', () => {
  const db = createBrandDb(':memory:');
  try {
    const member = (id: string, name: string) => ({
      id,
      name,
      role: 'host',
      personality: 'dry',
      look: 'tall, red coat',
      voice: 'low',
      references: [{ path: `/refs/${id}.png`, publicUrl: '', view: 'front' as const }],
    });
    const cast = [member('c1', 'Lina'), member('c2', 'Kaan')];
    db.saveBrand({ ...SEED_BRANDS[0], id: 'brand-cast', cast, productionPath: 'blender' });
    const loaded = db.getBrand('brand-cast');
    assert.deepEqual(loaded?.cast, cast);
    assert.equal(loaded?.productionPath, 'blender');
  } finally {
    db.close();
  }
});

test('opening a DB migrates a legacy persona into the cast and rewrites the stored JSON', () => {
  const dbPath = createTempDbPath();
  try {
    const first = createBrandDb(dbPath);
    const brandId = SEED_BRANDS[0].id;
    first.close();

    const raw = new DatabaseSync(dbPath);
    raw
      .prepare('UPDATE brands SET profile_ext_json = ? WHERE id = ?')
      .run(
        JSON.stringify({
          storyPersona: { enabled: true, characterName: 'Lina', characterRole: 'host', visualIdentityPrompt: 'red coat', narratorMode: 'character' },
        }),
        brandId,
      );
    raw.close();

    const reopened = createBrandDb(dbPath);
    try {
      const brand = reopened.getBrand(brandId);
      assert.equal(brand?.cast?.[0].name, 'Lina');
      assert.equal(brand?.storyPersona && 'characterName' in brand.storyPersona, false);
    } finally {
      reopened.close();
    }

    const check = new DatabaseSync(dbPath);
    const row = check.prepare('SELECT profile_ext_json FROM brands WHERE id = ?').get(brandId) as { profile_ext_json: string };
    check.close();
    assert.match(row.profile_ext_json, /"cast"/);
    assert.doesNotMatch(row.profile_ext_json, /characterName/);
  } finally {
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test('opening a DB survives odd profile_ext_json rows and strips empty legacy persona fields', () => {
  const dbPath = createTempDbPath();
  try {
    createBrandDb(dbPath).close();
    const [a, b, c] = SEED_BRANDS.map((brand) => brand.id);
    const raw = new DatabaseSync(dbPath);
    const set = raw.prepare('UPDATE brands SET profile_ext_json = ? WHERE id = ?');
    set.run('null', a);
    set.run('[]', b);
    set.run(
      JSON.stringify({
        storyPersona: { enabled: true, characterName: '', characterRole: '', visualIdentityPrompt: '', narratorMode: 'character' },
      }),
      c,
    );
    raw.close();

    const reopened = createBrandDb(dbPath);
    try {
      assert.equal(reopened.getBrand(c)?.cast, undefined);
      assert.equal(reopened.getBrand(a)?.id, a);
    } finally {
      reopened.close();
    }
    const check = new DatabaseSync(dbPath);
    const row = check.prepare('SELECT profile_ext_json FROM brands WHERE id = ?').get(c) as { profile_ext_json: string };
    check.close();
    assert.doesNotMatch(row.profile_ext_json, /characterName|"cast"/);
  } finally {
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test('pack production round-trips and survives a save that omits it', () => {
  const db = createBrandDb(':memory:');
  try {
    const production = {
      path: 'flow' as const,
      needsVoice: false,
      plan: {
        durationSec: 16,
        turns: 2,
        language: 'TR' as const,
        hook: 'Kapıyı kim açtı?',
        ending: 'cliffhanger' as const,
        characters: [{ slot: 'A', castId: 'c1', description: 'Lina' }],
        shots: [1, 2].map((n) => ({
          n,
          startSec: (n - 1) * 8,
          endSec: n * 8,
          camera: 'close-up',
          action: 'turns around',
          characterSlots: ['A'],
          onScreenText: '',
          dialogue: [{ slot: 'A', line: 'Kim var orada?' }],
          sfx: '',
          transition: 'cut',
        })),
      },
      clips: [{ n: 1, startSec: 0, endSec: 16, shotNumbers: [1, 2], model: 'veo-3.1-lite' as const, credits: 20 }],
    };
    const pack: ContentPack = { ...SEED_PACKS[0], id: 'pack-production', production };
    db.savePack(pack);
    assert.deepEqual(db.getPack('pack-production')?.production, production);

    const { production: _drop, ...without } = pack;
    db.savePack(without);
    assert.deepEqual(db.getPack('pack-production')?.production, production);

    db.savePack({ ...without, production: 'junk' as never });
    assert.deepEqual(db.getPack('pack-production')?.production, production);
  } finally {
    db.close();
  }
});

test('Pack CRUD supports filtering, status transitions with scheduledFor, and resetDemoData', () => {
  const db = createBrandDb(':memory:');
  try {
    const newPack = {
      ...SEED_PACKS[0],
      id: 'pack-sqlite-test',
      brandId: SEED_BRANDS[1].id,
      title: 'SQLite Persistence Verification',
      status: 'draft' as const,
      createdAt: '2026-11-22T20:00:00.000Z',
    };

    db.savePack(newPack);
    const byBrand = db.listPacks({ brandId: SEED_BRANDS[1].id });
    assert.equal(byBrand.some((p) => p.id === 'pack-sqlite-test'), true);

    const scheduledAt = '2026-11-26T10:00:00.000Z';
    const transitioned = db.updatePackStatus('pack-sqlite-test', 'scheduled', scheduledAt);
    assert.equal(transitioned?.status, 'scheduled');
    assert.equal(transitioned?.scheduledFor, scheduledAt);

    const scheduledList = db.listPacks({ status: 'scheduled' });
    assert.equal(scheduledList.some((p) => p.id === 'pack-sqlite-test'), true);

    assert.equal(db.updatePackStatus('non-existent-pack', 'approved'), null);

    const reset = db.resetDemoData();
    assert.equal(reset.brands.length, SEED_BRANDS.length);
    assert.equal(reset.packs.length, SEED_PACKS.length);
    assert.equal(db.getPack('pack-sqlite-test'), null);
  } finally {
    db.close();
  }
});

test('a late content save never reverts status or scheduledFor set by a status change', () => {
  const db = createBrandDb(':memory:');
  try {
    const draft = {
      ...SEED_PACKS[0],
      id: 'pack-race',
      brandId: SEED_BRANDS[0].id,
      status: 'draft' as const,
      scheduledFor: undefined,
    };
    db.savePack(draft);
    const scheduledAt = '2026-12-30T09:00:00.000Z';
    db.updatePackStatus('pack-race', 'scheduled', scheduledAt);

    const saved = db.savePack({ ...draft, title: 'Edited after scheduling' });

    const stored = db.getPack('pack-race');
    assert.equal(stored?.title, 'Edited after scheduling');
    assert.equal(stored?.status, 'scheduled');
    assert.equal(stored?.scheduledFor, scheduledAt);
    assert.equal(saved.status, 'scheduled');
    assert.equal(saved.scheduledFor, scheduledAt);
  } finally {
    db.close();
  }
});

test('posting a pack stamps postedAt once, and leaving posted clears it', () => {
  const db = createBrandDb(':memory:');
  try {
    const pack = { ...SEED_PACKS[0], id: 'pack-post', brandId: SEED_BRANDS[0].id, status: 'approved' as const, scheduledFor: undefined };
    db.savePack(pack);

    const posted = db.updatePackStatus('pack-post', 'posted');
    assert.equal(posted?.status, 'posted');
    assert.ok(posted?.postedAt && !Number.isNaN(Date.parse(posted.postedAt)));
    assert.equal(db.getPack('pack-post')?.postedAt, posted?.postedAt);

    const again = db.updatePackStatus('pack-post', 'posted');
    assert.equal(again?.postedAt, posted?.postedAt, 'marking twice keeps the first time');

    const reverted = db.updatePackStatus('pack-post', 'approved');
    assert.equal(reverted?.postedAt, undefined);
    assert.equal(db.getPack('pack-post')?.postedAt, undefined);
  } finally {
    db.close();
  }
});

test('leaving scheduled clears scheduledFor; posting from scheduled keeps it', () => {
  const db = createBrandDb(':memory:');
  try {
    const pack = { ...SEED_PACKS[0], id: 'pack-unschedule', brandId: SEED_BRANDS[0].id, status: 'approved' as const, scheduledFor: undefined };
    db.savePack(pack);
    const at = '2026-12-30T09:00:00.000Z';

    db.updatePackStatus('pack-unschedule', 'scheduled', at);
    assert.equal(db.updatePackStatus('pack-unschedule', 'approved')?.scheduledFor, undefined);
    assert.equal(db.getPack('pack-unschedule')?.scheduledFor, undefined, 'a stale date would put a later post on the old day');

    db.updatePackStatus('pack-unschedule', 'scheduled', at);
    assert.equal(db.updatePackStatus('pack-unschedule', 'posted')?.scheduledFor, at);
    assert.equal(db.getPack('pack-unschedule')?.scheduledFor, at);
  } finally {
    db.close();
  }
});

test('packs keep a sanitized trend source across saves', () => {
  const db = createBrandDb(':memory:');
  try {
    const pack = { ...SEED_PACKS[0], id: 'pack-trend', brandId: SEED_BRANDS[0].id };
    const source = { topic: 'Konut kredisi faizleri düştü', title: 'Haber', url: 'https://example.com/a', domain: 'example.com' };
    assert.deepEqual(db.savePack({ ...pack, trendSource: source }).trendSource, source);
    db.savePack({ ...pack, trendSource: undefined });
    assert.deepEqual(db.getPack('pack-trend')?.trendSource, source, 'a save without the field keeps it');
    const long = db.savePack({ ...pack, trendSource: { ...source, topic: 'a'.repeat(400) } }).trendSource;
    assert.equal(long?.topic.length, 300);
    db.savePack({ ...pack, id: 'pack-trend-bad', trendSource: { ...source, url: 'javascript:alert(1)' } });
    assert.equal(db.getPack('pack-trend-bad')?.trendSource, undefined);
  } finally {
    db.close();
  }
});

test('content saves keep only http(s) post links and never touch postedAt', () => {
  const db = createBrandDb(':memory:');
  try {
    const pack = { ...SEED_PACKS[0], id: 'pack-links', brandId: SEED_BRANDS[0].id, status: 'approved' as const, scheduledFor: undefined };
    db.savePack(pack);
    const postedAt = db.updatePackStatus('pack-links', 'posted')!.postedAt;

    const saved = db.savePack({
      ...pack,
      postedAt: '2020-01-01T00:00:00.000Z',
      postedLinks: { x: ' https://x.com/a/status/1 ', carousel: 'javascript:alert(1)' },
    });
    assert.deepEqual(saved.postedLinks, { x: 'https://x.com/a/status/1' });
    assert.equal(saved.postedAt, postedAt);
    assert.equal(saved.status, 'posted');

    db.savePack({ ...pack, postedLinks: undefined });
    assert.deepEqual(db.getPack('pack-links')?.postedLinks, { x: 'https://x.com/a/status/1' }, 'a save without links keeps them');
    db.savePack({ ...pack, postedLinks: { reels: 'https://instagram.com/reel/1' } });
    assert.deepEqual(db.getPack('pack-links')?.postedLinks, { x: 'https://x.com/a/status/1', reels: 'https://instagram.com/reel/1' });
    db.savePack({ ...pack, postedLinks: { x: '' } });
    assert.deepEqual(db.getPack('pack-links')?.postedLinks, { reels: 'https://instagram.com/reel/1' }, 'an emptied field removes that link');
  } finally {
    db.close();
  }
});

test('deleteBrand cascades to packs, render_artifacts, and publish_logs and checkpointWal runs cleanly', () => {
  const dbPath = createTempDbPath();
  const db = createBrandDb(dbPath);
  try {
    const brandId = SEED_BRANDS[0].id;
    const brandPacks = db.listPacks({ brandId });
    assert.ok(brandPacks.length > 0);
    const packId = brandPacks[0].id;

    db.saveRenderArtifact(packId, 'carousel', { outputDir: `renders/${brandId}/demo/carousel` });
    db.recordPublishLog({
      packId,
      mode: 'local-schedule-only',
      scheduledFor: '2026-12-10T10:00:00.000Z',
      response: { ok: true },
    });

    assert.equal(db.deleteBrand(brandId), true);
    assert.equal(db.getBrand(brandId), null);
    assert.equal(db.listPacks({ brandId }).length, 0);
    assert.equal(db.getRenderArtifacts(packId).carousel, null);
    assert.equal(db.listPublishLogs(packId).length, 0);

    db.checkpointWal();
    assert.equal(fs.existsSync(dbPath), true);
  } finally {
    db.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test('packs persist a valid angle and drop invalid or missing angles', () => {
  const dbPath = createTempDbPath();
  const db = createBrandDb(dbPath);
  try {
    const base = db.listPacks()[0];
    const saved = db.savePack({ ...base, id: 'pack-angle-1', angle: 'myth' });
    db.savePack({ ...base, id: 'pack-angle-2', angle: 'bogus' as never });
    db.savePack({ ...base, id: 'pack-angle-3', angle: undefined });
    assert.equal(saved.angle, 'myth');
    assert.equal(db.getPack('pack-angle-1')?.angle, 'myth');
    assert.equal(db.getPack('pack-angle-2')?.angle, undefined);
    assert.equal(db.getPack('pack-angle-3')?.angle, undefined);
  } finally {
    db.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test('packs persist quality and drop malformed quality', () => {
  const dbPath = createTempDbPath();
  const db = createBrandDb(dbPath);
  try {
    const base = db.listPacks()[0];
    const quality = { hook: 4, specificity: 3, value: 5, shareability: 4, notes: ['Kancayı kısalt'], revised: true };
    db.savePack({ ...base, id: 'pack-q-1', quality });
    db.savePack({ ...base, id: 'pack-q-2', quality: { hook: 'x' } as never });
    db.savePack({ ...base, id: 'pack-q-3', quality: undefined });
    assert.deepEqual(db.getPack('pack-q-1')?.quality, quality);
    assert.equal(db.getPack('pack-q-2')?.quality, undefined);
    assert.equal(db.getPack('pack-q-3')?.quality, undefined);
  } finally {
    db.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test('opening a pre-angle database migrates packs table and keeps old rows', () => {
  const dbPath = createTempDbPath();
  const legacy = new DatabaseSync(dbPath);
  legacy.exec(`
    CREATE TABLE packs (
      id TEXT PRIMARY KEY, brand_id TEXT NOT NULL, title TEXT NOT NULL,
      source_type TEXT NOT NULL, source_input TEXT NOT NULL, source_audio_name TEXT,
      status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      scheduled_for TEXT, formats_json TEXT NOT NULL, x_post_json TEXT,
      carousel_json TEXT, reels_json TEXT
    );
    INSERT INTO packs VALUES ('legacy-1','b1','Old','text','note',NULL,'draft',
      '2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z',NULL,
      '{"xPost":true,"carousel":false,"reels":false}',NULL,NULL,NULL);
  `);
  legacy.close();

  const db = createBrandDb(dbPath);
  try {
    const old = db.getPack('legacy-1');
    assert.ok(old);
    assert.equal(old.angle, undefined);
    db.savePack({ ...old, angle: 'offer' });
    assert.equal(db.getPack('legacy-1')?.angle, 'offer');
    assert.equal(old.quality, undefined);
    db.savePack({ ...old, quality: { hook: 3, specificity: 3, value: 3, shareability: 3, notes: [], revised: false } });
    assert.equal(db.getPack('legacy-1')?.quality?.hook, 3);
    assert.equal(db.updatePackStatus('legacy-1', 'posted')?.status, 'posted');
    db.savePack({ ...old, postedLinks: { x: 'https://x.com/a/status/1' } });
    assert.equal(db.getPack('legacy-1')?.postedLinks?.x, 'https://x.com/a/status/1');
    assert.ok(db.getPack('legacy-1')?.postedAt);
    db.savePack({ ...old, aiImagery: true });
    assert.equal(db.getPack('legacy-1')?.aiImagery, true);
  } finally {
    db.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test('brand visualWorld persists in profile_ext_json', () => {
  const db = createBrandDb(':memory:');
  try {
    const brand = {
      ...SEED_BRANDS[0],
      id: 'brand-world-test',
      visualWorld: {
        family: 'tactile-craft' as const,
        motif: 'paper speech bubbles',
        materials: 'matte paper cut-outs',
        lighting: 'single warm spotlight',
        palette: 'plum and cream',
        peopleRule: 'none' as const,
        allowScreens: false,
        status: 'approved' as const,
        library: [
          {
            id: 'plate-1',
            kind: 'plate' as const,
            mediaPath: 'renders/brand-world-test/world/plate-1.png',
            mediaPublicUrl: '/renders/brand-world-test/world/plate-1.png',
            description: 'empty paper texture',
          },
        ],
      },
    };
    db.saveBrand(brand);
    const loaded = db.getBrand('brand-world-test');
    assert.equal(loaded?.visualWorld?.family, 'tactile-craft');
    assert.equal(loaded?.visualWorld?.library[0].id, 'plate-1');
  } finally {
    db.close();
  }
});

test('remote posts are stored per pack target, updated in place and removed with the pack', () => {
  const db = createBrandDb(':memory:');
  try {
    const pack = { ...SEED_PACKS[0], id: 'pack-remote', brandId: SEED_BRANDS[0].id };
    db.savePack(pack);
    const row = {
      packId: 'pack-remote',
      target: 'x' as const,
      remoteId: 'post-1',
      status: 'scheduled' as const,
      scheduledFor: '2026-12-24T09:00:00.000Z',
    };
    db.saveRemotePost(row);
    db.saveRemotePost({ ...row, target: 'carousel', remoteId: 'post-2' });
    db.saveRemotePost({ ...row, status: 'published', postUrl: 'https://x.com/a/status/1' });

    const rows = db.listRemotePosts('pack-remote');
    assert.deepEqual(
      rows.map((r) => [r.target, r.remoteId, r.status, r.postUrl, r.error]),
      [
        ['carousel', 'post-2', 'scheduled', null, null],
        ['x', 'post-1', 'published', 'https://x.com/a/status/1', null],
      ],
    );
    assert.equal(db.listRemotePosts().length, 2);
    assert.ok(rows[0].updatedAt);

    db.deletePack('pack-remote');
    assert.deepEqual(db.listRemotePosts('pack-remote'), []);
  } finally {
    db.close();
  }
});

test('uploaded media URLs are remembered by content hash', () => {
  const db = createBrandDb(':memory:');
  try {
    assert.equal(db.getUploadedMediaUrl('abc'), null);
    db.saveUploadedMediaUrl('abc', 'https://cdn.test/a.jpg');
    db.saveUploadedMediaUrl('abc', 'https://cdn.test/b.jpg');
    assert.equal(db.getUploadedMediaUrl('abc'), 'https://cdn.test/b.jpg');
  } finally {
    db.close();
  }
});

test('the AI imagery flag is saved with content and survives reopening an older database', () => {
  const db = createBrandDb(':memory:');
  try {
    const pack = { ...SEED_PACKS[0], id: 'pack-ai', brandId: SEED_BRANDS[0].id };
    db.savePack({ ...pack, aiImagery: true });
    assert.equal(db.getPack('pack-ai')?.aiImagery, true);
    db.savePack({ ...pack, aiImagery: false });
    assert.equal(db.getPack('pack-ai')?.aiImagery, undefined);
  } finally {
    db.close();
  }
});

test('episode suggestions are cached per brand, replaced on save and removed with the brand', () => {
  const db = createBrandDb(':memory:');
  try {
    const brandId = SEED_BRANDS[0].id;
    const evidence = { url: 'https://youtube.com/shorts/x', title: 't', channel: 'c', publishedAt: '2026-12-01', views: 10, subscribers: null };
    const first = [{ title: 'A', story: 's', slots: ['Mira'], durationSec: 8, evidence: [evidence] }];
    assert.equal(db.getEpisodeSuggestions(brandId), null);
    assert.equal(db.saveEpisodeSuggestions(brandId, first, 'k1', '2026-12-20T00:00:00.000Z'), '2026-12-20T00:00:00.000Z');
    assert.deepEqual(db.getEpisodeSuggestions(brandId), { createdAt: '2026-12-20T00:00:00.000Z', suggestions: first, inputKey: 'k1' });
    const second = [{ ...first[0], title: 'B' }];
    const createdAt = db.saveEpisodeSuggestions(brandId, second, 'k2');
    assert.deepEqual(db.getEpisodeSuggestions(brandId), { createdAt, suggestions: second, inputKey: 'k2' });
    db.deleteBrand(brandId);
    assert.equal(db.getEpisodeSuggestions(brandId), null);
  } finally {
    db.close();
  }
});

test('plan entries round-trip, filter by brand, delete, and go with their brand and a demo reset', () => {
  const db = createBrandDb(createTempDbPath());
  const brandId = db.listBrands()[0].id;
  const entry = {
    id: 'e1',
    brandId,
    platform: 'x' as const,
    status: 'planned' as const,
    plannedFor: '2026-12-27T18:00:00.000Z',
    title: 'T',
    note: '',
    source: 'plan' as const,
    createdAt: 'c',
    updatedAt: 'u',
  };
  db.savePlanEntry(entry);
  db.savePlanEntry({ ...entry, id: 'e2', brandId: 'other' });
  assert.deepEqual(db.getPlanEntry('e1'), entry);
  assert.equal(db.getPlanEntry('missing'), null);
  assert.deepEqual(db.listPlanEntries({ brandId }).map((e) => e.id), ['e1']);
  db.savePlanEntry({ ...entry, status: 'posted', postedAt: 'p', link: 'https://x.com/1' });
  assert.equal(db.getPlanEntry('e1')?.link, 'https://x.com/1');
  assert.equal(db.getPlanEntry('e1')?.createdAt, 'c');
  assert.equal(db.deletePlanEntry('e2'), true);
  assert.equal(db.deletePlanEntry('e2'), false);
  db.deleteBrand(brandId);
  assert.equal(db.listPlanEntries().length, 0);
  db.savePlanEntry({ ...entry, id: 'e3', brandId: 'x' });
  db.resetDemoData();
  assert.equal(db.listPlanEntries().length, 0);
  db.close();
});

test('notification reads keep the newest 500 keys without duplicates', () => {
  const db = createBrandDb(createTempDbPath());
  db.addNotificationReads(['a', 'b']);
  db.addNotificationReads(['b', 'c']);
  assert.deepEqual(db.getNotificationReads(), ['a', 'b', 'c']);
  db.addNotificationReads(Array.from({ length: 600 }, (_, i) => `k${i}`));
  const reads = db.getNotificationReads();
  assert.equal(reads.length, 500);
  assert.equal(reads.at(-1), 'k599');
  db.close();
});

test('opening a database written before plan_entries adds the table and keeps its rows', () => {
  const file = createTempDbPath();
  createBrandDb(file).close();
  const raw = new DatabaseSync(file);
  raw.exec('DROP TABLE plan_entries;');
  const before = (raw.prepare('SELECT COUNT(*) AS n FROM packs').get() as { n: number }).n;
  raw.close();
  const db = createBrandDb(file);
  assert.equal(db.listPacks().length, before);
  assert.deepEqual(db.listPlanEntries(), []);
  db.close();
});

test('discover tables: followed channels, alerts, saved items and the daily YouTube cache', () => {
  const db = createBrandDb(createTempDbPath());
  const brandId = db.listBrands()[0].id;
  const channel = { brandId, channelId: 'UC1', title: 'Old title', uploadsPlaylistId: 'UU1', addedAt: 'a' };
  db.saveFollowedChannel(channel);
  db.saveFollowedChannel({ ...channel, brandId: 'other' });
  assert.deepEqual(db.listFollowedChannels(brandId), [channel]);
  db.updateChannelTitle('UC1', 'New title');
  assert.deepEqual(db.listFollowedChannels().map((c) => c.title), ['New title', 'New title']);
  assert.equal(db.deleteFollowedChannel('other', 'UC1'), true);
  assert.equal(db.deleteFollowedChannel('other', 'UC1'), false);

  const alert = { brandId, videoId: 'v1', channelId: 'UC1', channelTitle: 'C', title: 'Hit', views: 9000, earlierMax: 300, publishedAt: 'p', foundAt: '2026-12-01T00:00:00.000Z' };
  db.saveDiscoverAlert(alert);
  db.saveDiscoverAlert({ ...alert, views: 1 });
  assert.deepEqual(db.listDiscoverAlerts(), [alert], 'a known alert is not replaced');
  db.saveDiscoverAlert({ ...alert, videoId: 'v2', foundAt: '2026-12-20T00:00:00.000Z' });
  assert.equal(db.purgeDiscoverAlerts('2026-12-10T00:00:00.000Z'), 1);
  assert.deepEqual(db.listDiscoverAlerts().map((a) => a.videoId), ['v2']);

  const item = { id: 's1', brandId, url: 'https://youtu.be/dQw4w9WgXcQ', platform: 'youtube' as const, videoId: 'dQw4w9WgXcQ', label: 'hook', note: 'n', createdAt: 'c' };
  db.saveSavedItem(item);
  db.saveSavedItem({ id: 's2', brandId, url: 'https://instagram.com/reel/x', platform: 'instagram', label: '', note: 'cute', createdAt: 'd' });
  const analysis = { hook: 'h', turns: 2, ending: 'payoff' as const, structure: 's', whyItWorks: 'Guess: w' };
  db.saveSavedItem({ ...item, analysis });
  assert.deepEqual(db.getSavedItem('s1'), { ...item, analysis });
  assert.deepEqual(db.listSavedItems(brandId).map((i) => i.id), ['s2', 's1']);
  assert.equal(db.deleteSavedItem('s2'), true);

  db.setYoutubeCache('k', '2026-12-25', { a: 1 });
  db.setYoutubeCache('k2', '2026-12-26', { b: 2 });
  assert.deepEqual(db.getYoutubeCache('k2', '2026-12-26'), { b: 2 });
  assert.equal(db.getYoutubeCache('k2', '2026-12-27'), null);
  assert.equal(db.purgeYoutubeCache('2026-12-26'), 1);
  assert.equal(db.getYoutubeCache('k', '2026-12-25'), null);

  db.setMetaValue('x', '1');
  assert.equal(db.getMetaValue('x'), '1');
  assert.equal(db.getMetaValue('nope'), null);

  db.deleteBrand(brandId);
  assert.equal(db.listFollowedChannels(brandId).length, 0);
  assert.equal(db.listDiscoverAlerts().length, 0);
  assert.equal(db.listSavedItems(brandId).length, 0);
  db.saveSavedItem({ ...item, brandId: 'x' });
  db.saveFollowedChannel({ ...channel, brandId: 'x' });
  db.resetDemoData();
  assert.equal(db.listSavedItems().length + db.listFollowedChannels().length, 0);
  db.close();
});

test('daily suggestions: one row per brand and day, item updates, purge and brand cleanup', () => {
  const db = createBrandDb(createTempDbPath());
  const brandId = db.listBrands()[0].id;
  const item = { id: 'i1', topic: 't', angle: 'how-to' as const, hook: 'h', why: 'w', platform: 'x' as const, status: 'open' as const };
  const set = { brandId, day: '2026-12-26', createdAt: '2026-12-26T08:00:00.000Z', items: [item] };
  assert.equal(db.insertDailySuggestions(set), true);
  assert.equal(db.insertDailySuggestions({ ...set, items: [] }), false, 'a second generation the same day is refused');
  assert.deepEqual(db.getDailySuggestions(brandId, '2026-12-26'), set);
  assert.equal(db.getDailySuggestions(brandId, '2026-12-27'), null);
  db.updateDailySuggestionItems(brandId, '2026-12-26', [{ ...item, status: 'skipped' }]);
  assert.equal(db.getDailySuggestions(brandId, '2026-12-26')!.items[0].status, 'skipped');

  db.insertDailySuggestions({ ...set, day: '2026-11-20' });
  assert.equal(db.purgeDailySuggestions('2026-11-26'), 1);
  db.deleteBrand(brandId);
  assert.equal(db.getDailySuggestions(brandId, '2026-12-26'), null);
  db.insertDailySuggestions({ ...set, brandId: 'x' });
  db.resetDemoData();
  assert.equal(db.getDailySuggestions('x', '2026-12-26'), null);
  db.close();
});
