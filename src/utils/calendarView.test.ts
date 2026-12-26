import test from 'node:test';
import assert from 'node:assert/strict';
import { entriesByDay, monthSummary, unplannedPacks, weeksWithPacks } from './calendarView';
import type { ContentPack, PlanEntry } from '../types/content';

const at = (month: number, day: number, hour = 10) => new Date(2026, month, day, hour).toISOString();
const pack = (id: string, extra: Partial<ContentPack> = {}): ContentPack => ({
  id,
  brandId: 'a',
  title: id,
  sourceType: 'text',
  sourceInput: '',
  status: 'draft',
  createdAt: at(11, 1),
  updatedAt: at(11, 1),
  formats: { xPost: true, carousel: false, reels: false },
  ...extra,
});

test('unplanned packs: approved ones first, then drafts, each longest waiting first, in scope only', () => {
  const packs = [
    pack('d-new', { updatedAt: at(11, 20) }),
    pack('d-old', { updatedAt: at(11, 2) }),
    pack('ap', { status: 'approved', updatedAt: at(11, 22) }),
    pack('sched', { status: 'scheduled', scheduledFor: at(11, 28) }),
    pack('rej', { status: 'rejected' }),
    pack('other', { brandId: 'b' }),
  ];
  assert.deepEqual(unplannedPacks(packs, 'a').map((p) => p.id), ['ap', 'd-old', 'd-new']);
  assert.equal(unplannedPacks(packs, 'all').length, 4);
});

test('month summary counts posted and planned packs of the month and every undated approved pack and draft', () => {
  const packs = [
    pack('p1', { status: 'posted', postedAt: at(11, 3) }),
    pack('p2', { status: 'posted', scheduledFor: at(11, 5), postedAt: at(11, 6) }),
    pack('p-nov', { status: 'posted', postedAt: at(10, 30) }),
    pack('s1', { status: 'scheduled', scheduledFor: at(11, 28) }),
    pack('s-jan', { status: 'scheduled', scheduledFor: at(12, 2) }),
    pack('ap', { status: 'approved' }),
    pack('d1'),
    pack('d2', { brandId: 'b' }),
  ];
  assert.deepEqual(monthSummary(packs, 'all', new Date(2026, 11, 15)), { posted: 2, scheduled: 1, approved: 1, drafts: 2, entriesPlanned: 0, entriesPosted: 0 });
  assert.deepEqual(monthSummary(packs, 'b', new Date(2026, 11, 15)), { posted: 0, scheduled: 0, approved: 0, drafts: 1, entriesPlanned: 0, entriesPosted: 0 });
});

test('weeksWithPacks marks each 7-day row that has at least one pack', () => {
  const days = Array.from({ length: 14 }, (_, i) => new Date(2026, 11, 7 + i));
  assert.deepEqual(weeksWithPacks(days, new Set(['2026-12-16'])), [false, true]);
  assert.deepEqual(weeksWithPacks(days, new Set()), [false, false]);
});

const entry = (id: string, extra: Partial<PlanEntry> = {}): PlanEntry => ({
  id,
  brandId: 'a',
  platform: 'x',
  status: 'planned',
  plannedFor: at(11, 10),
  title: id,
  note: '',
  source: 'plan',
  createdAt: at(11, 1),
  updatedAt: at(11, 1),
  ...extra,
});

test('month summary counts planned and posted plan entries of the month in scope; skipped ones are not counted', () => {
  const entries = [
    entry('e1'),
    entry('e2', { status: 'posted', plannedFor: undefined, postedAt: at(11, 12) }),
    entry('e3', { status: 'skipped' }),
    entry('e-jan', { plannedFor: at(12, 3) }),
    entry('e-b', { brandId: 'b' }),
  ];
  const s = monthSummary([], 'a', new Date(2026, 11, 15), entries);
  assert.equal(s.entriesPlanned, 1);
  assert.equal(s.entriesPosted, 1);
});

test('entriesByDay puts entries on their day in time order; skipped ones stay on their planned day', () => {
  const entries = [
    entry('late', { plannedFor: at(11, 10, 18) }),
    entry('early', { status: 'posted', plannedFor: undefined, postedAt: at(11, 10, 8) }),
    entry('skip', { status: 'skipped', plannedFor: at(11, 11) }),
    entry('other', { brandId: 'b' }),
  ];
  const byDay = entriesByDay(entries, 'a');
  assert.deepEqual(byDay.get('2026-12-10')?.map((e) => e.id), ['early', 'late']);
  assert.deepEqual(byDay.get('2026-12-11')?.map((e) => e.id), ['skip']);
  assert.equal(entriesByDay(entries, 'all').get('2026-12-10')?.length, 3);
});
