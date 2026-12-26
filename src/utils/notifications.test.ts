import test from 'node:test';
import assert from 'node:assert/strict';
import { browserNotifyCandidates, buildNotifications, unreadCount } from './notifications';
import type { ContentPack, PlanEntry } from '../types/content';

const NOW = new Date('2026-12-26T12:00:00.000Z');
const pack = (id: string, extra: Partial<ContentPack> = {}): ContentPack => ({
  id,
  brandId: 'b1',
  title: `Pack ${id}`,
  sourceType: 'text',
  sourceInput: '',
  status: 'draft',
  createdAt: 'c',
  updatedAt: 'u',
  formats: { xPost: true, carousel: false, reels: false },
  ...extra,
});
const entry = (id: string, extra: Partial<PlanEntry> = {}): PlanEntry => ({
  id,
  brandId: 'b1',
  platform: 'x',
  status: 'planned',
  plannedFor: '2026-12-26T11:00:00.000Z',
  title: `Entry ${id}`,
  note: '',
  source: 'plan',
  createdAt: 'c',
  updatedAt: 'u',
  ...extra,
});

const packs = [
  pack('due', { status: 'scheduled', scheduledFor: '2026-12-26T11:30:00.000Z' }),
  pack('late', { status: 'scheduled', scheduledFor: '2026-12-26T10:00:00.000Z' }),
  pack('future', { status: 'scheduled', scheduledFor: '2026-12-26T13:00:00.000Z' }),
  pack('done', { status: 'posted', scheduledFor: '2026-12-26T10:00:00.000Z' }),
  pack('old', { status: 'scheduled', scheduledFor: '2026-12-10T10:00:00.000Z' }),
];
const entries = [
  entry('e1', { plannedFor: '2026-12-26T11:59:00.000Z' }),
  entry('e2', { status: 'skipped', plannedFor: '2026-12-26T10:00:00.000Z' }),
  entry('e3', { status: 'posted', plannedFor: '2026-12-26T10:00:00.000Z' }),
];

test('due within an hour of the time, overdue after (up to 7 days), only for scheduled packs and planned entries', () => {
  const list = buildNotifications({ packs, entries, reads: [] }, NOW);
  assert.deepEqual(list.map((n) => n.key), [
    'due:entry:e1:2026-12-26T11:59:00.000Z',
    'due:pack:due:2026-12-26T11:30:00.000Z',
    'overdue:pack:late:2026-12-26T10:00:00.000Z',
  ]);
  assert.deepEqual(list[0].target, { entryId: 'e1' });
  assert.deepEqual(list[1].target, { packId: 'due' });
});

test('read keys are marked read and unreadCount counts the rest', () => {
  const list = buildNotifications({ packs, entries, reads: ['due:pack:due:2026-12-26T11:30:00.000Z'] }, NOW);
  assert.equal(list.find((n) => n.target.packId === 'due')?.read, true);
  assert.equal(unreadCount(list), 2);
});

test('a moved time makes a new unread notification', () => {
  const moved = [pack('due', { status: 'scheduled', scheduledFor: '2026-12-26T11:45:00.000Z' })];
  const list = buildNotifications({ packs: moved, entries: [], reads: ['due:pack:due:2026-12-26T11:30:00.000Z'] }, NOW);
  assert.equal(unreadCount(list), 1);
});

test('outlier alerts and ready suggestions become notifications with stable keys', () => {
  const list = buildNotifications(
    {
      packs: [],
      entries: [],
      reads: [],
      alerts: [{ brandId: 'b1', videoId: 'v1', title: 'T', foundAt: '2026-12-26T08:00:00.000Z' }],
      suggestions: [
        { brandId: 'b1', day: '2026-12-26', count: 3, createdAt: '2026-12-26T07:00:00.000Z' },
        { brandId: 'b2', day: '2026-12-26', count: 0, createdAt: '2026-12-26T07:00:00.000Z' },
      ],
    },
    NOW,
  );
  assert.deepEqual(list.map((n) => n.key), ['outlier:b1:v1', 'suggestions:b1:2026-12-26']);
  assert.deepEqual(list[0].target, { section: 'discover' });
});

test('browser candidates are unread, not overdue and not shown before', () => {
  const list = buildNotifications({ packs, entries, reads: ['due:entry:e1:2026-12-26T11:59:00.000Z'] }, NOW);
  assert.deepEqual(browserNotifyCandidates(list, new Set()).map((n) => n.key), ['due:pack:due:2026-12-26T11:30:00.000Z']);
  assert.deepEqual(browserNotifyCandidates(list, new Set(['due:pack:due:2026-12-26T11:30:00.000Z'])), []);
});
