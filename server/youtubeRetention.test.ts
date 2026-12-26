import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBrandDb } from './db.ts';
import { runYoutubeRetention, stripStaleEvidenceStats } from './youtubeRetention.ts';
import type { ContentPack, TrendEvidence } from '../src/types/content.ts';

const NOW = new Date('2026-12-26T12:00:00.000Z');
const evidence: TrendEvidence = { url: 'https://www.youtube.com/shorts/abc', title: 'T', channel: 'C', publishedAt: 'p', views: 100, subscribers: 5 };
const pack = (id: string, createdAt: string, ev = [evidence]): ContentPack => ({
  id,
  brandId: 'b',
  title: id,
  sourceType: 'text',
  sourceInput: '',
  status: 'draft',
  createdAt,
  updatedAt: createdAt,
  formats: { xPost: false, carousel: false, reels: true },
  production: { path: 'flow', plan: { durationSec: 8, turns: 1, language: 'EN', hook: 'h', ending: 'payoff', characters: [], shots: [] }, needsVoice: false, clips: [], evidence: ev },
});

test('stats are cleared from evidence older than 30 days only; links and titles stay', () => {
  const old = stripStaleEvidenceStats(pack('old', '2026-11-20T00:00:00.000Z'), NOW);
  assert.deepEqual(old?.production?.evidence, [{ ...evidence, views: null, subscribers: null }]);
  assert.equal(stripStaleEvidenceStats(pack('young', '2026-12-20T00:00:00.000Z'), NOW), null);
  assert.equal(stripStaleEvidenceStats(pack('clean', '2026-11-01T00:00:00.000Z', [{ ...evidence, views: null, subscribers: null }]), NOW), null);
  assert.equal(stripStaleEvidenceStats({ ...pack('none', '2026-01-01T00:00:00.000Z'), production: undefined }, NOW), null);
});

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-retention-'));
  const db = createBrandDb(path.join(dir, 'queue.db'));
  db.savePack(pack('old', '2026-11-20T00:00:00.000Z'));
  db.savePack(pack('young', '2026-12-20T00:00:00.000Z'));
  return { dir, db, backupDir: path.join(dir, 'backups') };
}

test('the first clearing writes queue-before-discover-<day>.db first; later runs do not back up again', () => {
  const { dir, db, backupDir } = setup();
  const first = runYoutubeRetention(db, backupDir, NOW);
  assert.equal(first.packsCleared, 1);
  assert.equal(path.basename(first.backupFile!), 'queue-before-discover-2026-12-26.db');
  assert.ok(fs.existsSync(first.backupFile!));
  assert.equal(db.getPack('old')?.production?.evidence?.[0].views, null);
  assert.equal(db.getPack('young')?.production?.evidence?.[0].views, 100);
  const later = runYoutubeRetention(db, backupDir, new Date('2027-01-25T12:00:00.000Z'));
  assert.equal(later.packsCleared, 1);
  assert.equal(later.backupFile, undefined);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('when the backup fails nothing is cleared', () => {
  const { dir, db, backupDir } = setup();
  const result = runYoutubeRetention(db, backupDir, NOW, () => {
    throw new Error('disk full');
  });
  assert.equal(result.skipped, 'backup_failed');
  assert.equal(result.packsCleared, 0);
  assert.equal(db.getPack('old')?.production?.evidence?.[0].views, 100);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the run also drops YouTube cache rows of other days and alerts older than 30 days', () => {
  const { dir, db, backupDir } = setup();
  db.setYoutubeCache('a', '2026-12-25', {});
  db.setYoutubeCache('b', '2026-12-26', {});
  const alert = { brandId: 'b', videoId: 'v', channelId: 'c', channelTitle: 'C', title: 'T', views: 1, earlierMax: 0, publishedAt: 'p' };
  db.saveDiscoverAlert({ ...alert, foundAt: '2026-11-01T00:00:00.000Z' });
  db.saveDiscoverAlert({ ...alert, videoId: 'w', foundAt: '2026-12-20T00:00:00.000Z' });
  const result = runYoutubeRetention(db, backupDir, new Date(2026, 11, 26, 12));
  assert.equal(result.cachePurged, 1);
  assert.equal(result.alertsPurged, 1);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
