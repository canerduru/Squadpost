import test from 'node:test';
import assert from 'node:assert/strict';
import { monthSummary, unplannedPacks, weeksWithPacks } from './calendarView';
import type { ContentPack } from '../types/content';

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
  assert.deepEqual(monthSummary(packs, 'all', new Date(2026, 11, 15)), { posted: 2, scheduled: 1, approved: 1, drafts: 2 });
  assert.deepEqual(monthSummary(packs, 'b', new Date(2026, 11, 15)), { posted: 0, scheduled: 0, approved: 0, drafts: 1 });
});

test('weeksWithPacks marks each 7-day row that has at least one pack', () => {
  const days = Array.from({ length: 14 }, (_, i) => new Date(2026, 11, 7 + i));
  assert.deepEqual(weeksWithPacks(days, new Set(['2026-12-16'])), [false, true]);
  assert.deepEqual(weeksWithPacks(days, new Set()), [false, false]);
});
