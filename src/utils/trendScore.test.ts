import test from 'node:test';
import assert from 'node:assert/strict';
import { rankShorts, type ShortCandidate } from './trendScore';

const short = (id: string, extra: Partial<ShortCandidate> = {}): ShortCandidate => ({
  videoId: id,
  title: `title ${id}`,
  channelId: `ch-${id}`,
  channelTitle: `Channel ${id}`,
  publishedAt: '2026-12-20T10:00:00Z',
  durationSec: 30,
  views: 10_000,
  subscribers: 10_000,
  ...extra,
});

const ids = (items: ShortCandidate[]) => items.map((s) => s.videoId);

test('drops videos over 60 seconds, unknown durations and videos without views', () => {
  const result = rankShorts([
    short('ok'),
    short('long', { durationSec: 61 }),
    short('unknown', { durationSec: 0 }),
    short('edge', { durationSec: 60 }),
    short('noviews', { views: null }),
  ]);
  assert.deepEqual(ids(result).sort(), ['edge', 'ok']);
});

test('sorts by views per subscriber, descending', () => {
  const result = rankShorts([
    short('low', { views: 1_000, subscribers: 10_000 }),
    short('high', { views: 50_000, subscribers: 10_000 }),
    short('mid', { views: 20_000, subscribers: 10_000 }),
  ]);
  assert.deepEqual(ids(result), ['high', 'mid', 'low']);
});

test('subscriber counts below 1000 are floored at 1000', () => {
  const result = rankShorts([
    short('tiny', { views: 2_000, subscribers: 10 }),
    short('floor', { views: 3_000, subscribers: 1_000 }),
  ]);
  assert.deepEqual(ids(result), ['floor', 'tiny']);
});

test('hidden subscriber counts score views over one million and sink below small channels', () => {
  const result = rankShorts([
    short('hidden', { views: 50_000, subscribers: null }),
    short('small', { views: 1_000, subscribers: 10_000 }),
  ]);
  assert.deepEqual(ids(result), ['small', 'hidden']);
});

test('equal scores put the channel under 50k subscribers first', () => {
  const result = rankShorts([
    short('big', { views: 200_000, subscribers: 100_000 }),
    short('small', { views: 20_000, subscribers: 10_000 }),
  ]);
  assert.deepEqual(ids(result), ['small', 'big']);
});

test('keeps only the best video per channel', () => {
  const result = rankShorts([
    short('a1', { channelId: 'same', views: 5_000 }),
    short('a2', { channelId: 'same', views: 9_000 }),
    short('b', { views: 1_000 }),
  ]);
  assert.deepEqual(ids(result), ['a2', 'b']);
});

test('returns at most the limit, default 3', () => {
  const many = Array.from({ length: 6 }, (_, i) => short(`v${i}`, { views: 1_000 * (i + 1) }));
  assert.equal(rankShorts(many).length, 3);
  assert.equal(rankShorts(many, 2).length, 2);
  assert.deepEqual(ids(rankShorts(many, 2)), ['v5', 'v4']);
});
