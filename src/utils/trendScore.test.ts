import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beatsChannelMax,
  linkPlatform,
  parseChannelInput,
  parseYoutubeVideoId,
  rankShorts,
  SHORTS_MAX_SEC,
  uploadsRange,
  type ShortCandidate,
} from './trendScore';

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

test('Shorts run up to three minutes: longer, unknown durations and videos without views are dropped', () => {
  assert.equal(SHORTS_MAX_SEC, 180);
  const result = rankShorts([
    short('ok'),
    short('long', { durationSec: 181 }),
    short('unknown', { durationSec: 0 }),
    short('edge', { durationSec: 180 }),
    short('noviews', { views: null }),
  ]);
  assert.deepEqual(ids(result).sort(), ['edge', 'ok']);
});

test('sorts by raw views, descending; subscriber counts play no part (no derived score)', () => {
  const result = rankShorts([
    short('low', { views: 1_000, subscribers: 10 }),
    short('high', { views: 50_000, subscribers: 9_000_000 }),
    short('mid', { views: 20_000, subscribers: null }),
  ]);
  assert.deepEqual(ids(result), ['high', 'mid', 'low']);
});

test('keeps only the most viewed video per channel', () => {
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
  assert.deepEqual(ids(rankShorts(many, 2)), ['v5', 'v4']);
  assert.equal(rankShorts(many, Infinity).length, 6);
});

test('uploadsRange gives the lowest and highest raw view count, or null without data', () => {
  assert.deepEqual(uploadsRange([500, null, 9_000, 1_200]), { min: 500, max: 9_000, count: 3 });
  assert.equal(uploadsRange([]), null);
  assert.equal(uploadsRange([null]), null);
});

test('beatsChannelMax: strictly more views than every earlier Short; no earlier Shorts means no alert', () => {
  assert.equal(beatsChannelMax(10_001, [10_000, 200]), true);
  assert.equal(beatsChannelMax(10_000, [10_000, 200]), false);
  assert.equal(beatsChannelMax(50, []), false);
  assert.equal(beatsChannelMax(null, [1]), false);
});

test('parseChannelInput accepts @handles, channel ids and youtube.com channel links only', () => {
  assert.deepEqual(parseChannelInput('@GoogleDevelopers'), { kind: 'handle', value: '@GoogleDevelopers' });
  assert.deepEqual(parseChannelInput(' https://www.youtube.com/@some.creator-1/shorts '), { kind: 'handle', value: '@some.creator-1' });
  assert.deepEqual(parseChannelInput('https://m.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw'), { kind: 'id', value: 'UC_x5XG1OV2P6uZZ5FSM9Ttw' });
  assert.deepEqual(parseChannelInput('UC_x5XG1OV2P6uZZ5FSM9Ttw'), { kind: 'id', value: 'UC_x5XG1OV2P6uZZ5FSM9Ttw' });
  assert.equal(parseChannelInput('https://evil.example/@x'), null);
  assert.equal(parseChannelInput('plain words'), null);
  assert.equal(parseChannelInput('@a'), null);
  assert.equal(parseChannelInput(''), null);
});

test('parseYoutubeVideoId reads watch, youtu.be and shorts links', () => {
  assert.equal(parseYoutubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1'), 'dQw4w9WgXcQ');
  assert.equal(parseYoutubeVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYoutubeVideoId('https://youtube.com/shorts/dQw4w9WgXcQ?feature=share'), 'dQw4w9WgXcQ');
  assert.equal(parseYoutubeVideoId('https://www.youtube.com/@chan'), null);
  assert.equal(parseYoutubeVideoId('https://notyoutube.com/watch?v=dQw4w9WgXcQ'), null);
});

test('linkPlatform tells YouTube, Instagram and TikTok apart by host', () => {
  assert.equal(linkPlatform('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'youtube');
  assert.equal(linkPlatform('https://youtu.be/dQw4w9WgXcQ'), 'youtube');
  assert.equal(linkPlatform('https://www.instagram.com/reel/abc/'), 'instagram');
  assert.equal(linkPlatform('https://vm.tiktok.com/xyz/'), 'tiktok');
  assert.equal(linkPlatform('https://example.com/post'), 'other');
  assert.equal(linkPlatform('https://instagram.com.evil.example/x'), 'other');
});
