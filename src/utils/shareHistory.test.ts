import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHistory } from './shareHistory';
import type { ContentPack, PlanEntry } from '../types/content';

const pack = (id: string, extra: Partial<ContentPack> = {}): ContentPack => ({
  id,
  brandId: 'b1',
  title: id,
  sourceType: 'text',
  sourceInput: '',
  status: 'draft',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  formats: { xPost: true, carousel: true, reels: false },
  xPost: { mainPost: 'x', thread: [], bioOrReplyNote: '' },
  carousel: { caption: '', slides: [] },
  ...extra,
});
const entry = (id: string, extra: Partial<PlanEntry> = {}): PlanEntry => ({
  id,
  brandId: 'b1',
  platform: 'x',
  status: 'posted',
  postedAt: '2026-12-23T10:00:00.000Z',
  title: id,
  note: '',
  source: 'log',
  createdAt: 'c',
  updatedAt: 'u',
  ...extra,
});

test('history merges posted packs and posted entries, newest first, in scope and date range', () => {
  const packs = [
    pack('p1', { status: 'posted', postedAt: '2026-12-20T10:00:00.000Z', postedLinks: { x: 'https://x.com/1' } }),
    pack('p2', { status: 'scheduled', scheduledFor: '2026-12-21T10:00:00.000Z' }),
    pack('p3', { status: 'posted', brandId: 'b2', postedAt: '2026-12-22T10:00:00.000Z' }),
  ];
  const entries = [
    entry('e1', { link: 'https://instagram.com/p/1', platform: 'reels' }),
    entry('e2', { status: 'planned', postedAt: undefined, plannedFor: '2026-12-24T10:00:00.000Z' }),
    entry('e3', { postedAt: '2026-11-01T10:00:00.000Z' }),
  ];
  const rows = buildHistory(packs, entries, { scope: 'b1', from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(rows.map((r) => [r.kind, r.id]), [['entry', 'e1'], ['pack', 'p1']]);
  assert.deepEqual(rows[0].platforms, ['reels']);
  assert.deepEqual(rows[0].links, ['https://instagram.com/p/1']);
  assert.deepEqual(rows[1].platforms, ['x', 'carousel']);
  assert.deepEqual(rows[1].links, ['https://x.com/1']);
});

test('date bounds are optional and inclusive of the whole local day', () => {
  const entries = [entry('a', { postedAt: new Date(2026, 11, 5, 23, 30).toISOString() }), entry('b', { postedAt: new Date(2026, 11, 6, 0, 10).toISOString() })];
  assert.deepEqual(buildHistory([], entries, { scope: 'all', to: '2026-12-05' }).map((r) => r.id), ['a']);
  assert.deepEqual(buildHistory([], entries, { scope: 'all', from: '2026-12-06' }).map((r) => r.id), ['b']);
  assert.equal(buildHistory([], entries, { scope: 'all' }).length, 2);
});
