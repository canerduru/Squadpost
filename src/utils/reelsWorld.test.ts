import test from 'node:test';
import assert from 'node:assert/strict';
import type { VisualWorld, WorldAsset, WorldAssetKind } from '../types/content';
import {
  assignReelBackgrounds,
  buildCaptionTimeline,
  buildXfadeOffsets,
  chunkWords,
  deriveReelEmphasis,
  frameAlignDurations,
  markAssetsUsed,
  splitCaptionWords,
} from './reelsWorld';

function asset(id: string, kind: WorldAssetKind, lastUsedAt?: string): WorldAsset {
  return { id, kind, mediaPath: `renders/b/world/${id}.jpg`, mediaPublicUrl: `/renders/b/world/${id}.jpg`, description: id, lastUsedAt };
}

function world(library: WorldAsset[], family: VisualWorld['family'] = 'cinematic-3d'): VisualWorld {
  return { family, motif: 'm', materials: '', lighting: '', palette: '', peopleRule: 'none', allowScreens: false, status: 'approved', library };
}

const scenes = (n: number) => Array.from({ length: n }, () => ({}));

test('assignReelBackgrounds gives scene 1 a hero shot and the rest plates', () => {
  const lib = [asset('p1', 'plate'), asset('s1', 'sample'), asset('p2', 'plate'), asset('c1', 'scene')];
  const ids = assignReelBackgrounds(scenes(3), world(lib)).map((a) => a?.id);
  assert.equal(['s1', 'c1'].includes(ids[0]!), true);
  assert.deepEqual(ids.slice(1), ['p1', 'p2']);
});

test('assignReelBackgrounds picks least recently used first and never repeats while assets remain', () => {
  const lib = [
    asset('p1', 'plate', '2026-03-01'),
    asset('p2', 'plate'),
    asset('p3', 'plate', '2026-01-01'),
    asset('s1', 'sample', '2026-05-01'),
    asset('s2', 'sample', '2026-02-01'),
  ];
  const ids = assignReelBackgrounds(scenes(5), world(lib)).map((a) => a?.id);
  assert.deepEqual(ids, ['s2', 'p2', 'p3', 'p1', 's1']);
});

test('assignReelBackgrounds cycles without back-to-back repeats once the library runs out', () => {
  const lib = [asset('p1', 'plate'), asset('p2', 'plate')];
  const ids = assignReelBackgrounds(scenes(5), world(lib)).map((a) => a?.id);
  assert.equal(ids.every(Boolean), true);
  for (let i = 1; i < ids.length; i++) assert.notEqual(ids[i], ids[i - 1]);
});

test('assignReelBackgrounds returns nothing for typographic worlds or an empty library', () => {
  assert.deepEqual(assignReelBackgrounds(scenes(2), world([asset('p1', 'plate')], 'typographic')), [undefined, undefined]);
  assert.deepEqual(assignReelBackgrounds(scenes(2), world([])), [undefined, undefined]);
});

test('assignReelBackgrounds leaves scenes with their own media alone', () => {
  const lib = [asset('p1', 'plate'), asset('p2', 'plate')];
  const ids = assignReelBackgrounds([{}, { mediaPath: 'renders/x.mp4' }, {}], world(lib)).map((a) => a?.id);
  assert.equal(ids[1], undefined);
  assert.notEqual(ids[0], ids[2]);
});

test('splitCaptionWords splits on whitespace and drops empties', () => {
  assert.deepEqual(splitCaptionWords('  Hello   big\nworld '), ['Hello', 'big', 'world']);
  assert.deepEqual(splitCaptionWords(''), []);
});

test('buildCaptionTimeline covers the whole duration proportionally to word length', () => {
  const words = ['a', 'longerword', 'mid'];
  const timeline = buildCaptionTimeline(words, 3);
  assert.equal(timeline.length, 3);
  assert.equal(timeline[0].startSec, 0);
  assert.equal(timeline[2].endSec, 3);
  for (let i = 1; i < timeline.length; i++) assert.equal(timeline[i].startSec, timeline[i - 1].endSec);
  assert.equal(timeline[1].endSec - timeline[1].startSec > timeline[2].endSec - timeline[2].startSec, true);
  assert.deepEqual(timeline.map((t) => t.wordIndex), [0, 1, 2]);
});

test('buildCaptionTimeline gives every word at least 0.12s', () => {
  const words = ['a', 'b', 'extraordinarilylongword'];
  const timeline = buildCaptionTimeline(words, 1);
  for (const slice of timeline) assert.equal(slice.endSec - slice.startSec >= 0.12 - 1e-9, true);
  assert.equal(timeline[2].endSec, 1);
});

test('buildCaptionTimeline splits evenly when the duration cannot fit the minimum', () => {
  const timeline = buildCaptionTimeline(['a', 'b', 'c', 'd'], 0.2);
  assert.equal(timeline[3].endSec, 0.2);
  assert.equal(Math.abs(timeline[0].endSec - 0.05) < 1e-9, true);
  assert.deepEqual(buildCaptionTimeline([], 2), []);
});

test('chunkWords groups words into chunks of the given size', () => {
  assert.deepEqual(chunkWords(['a', 'b', 'c', 'd', 'e'], 4), [['a', 'b', 'c', 'd'], ['e']]);
  assert.deepEqual(chunkWords(['a', 'b', 'c']), [['a', 'b', 'c']]);
});

test('deriveReelEmphasis colours the last word, or the last two of a long line', () => {
  assert.deepEqual(deriveReelEmphasis('Fırlat v2 Yakında'), { before: 'Fırlat v2 ', em: 'Yakında', after: '' });
  assert.deepEqual(deriveReelEmphasis('Roketin Rampa’ya çıkmadan önce teste hazır mı?'), {
    before: 'Roketin Rampa’ya çıkmadan önce teste ',
    em: 'hazır mı',
    after: '?',
  });
});

test('deriveReelEmphasis uses the text after the first line break when present', () => {
  assert.deepEqual(deriveReelEmphasis('Ship faster.\nSleep better'), { before: 'Ship faster.\n', em: 'Sleep better', after: '' });
});

test('deriveReelEmphasis leaves a single word or empty text uncoloured', () => {
  assert.deepEqual(deriveReelEmphasis('Launch!'), { before: 'Launch!', em: '', after: '' });
  assert.deepEqual(deriveReelEmphasis(''), { before: '', em: '', after: '' });
});

test('buildXfadeOffsets chains crossfades so each starts where the next segment begins', () => {
  assert.deepEqual(buildXfadeOffsets([3.25, 4.25, 2.25, 5], 0.25), [3, 7, 9]);
  assert.deepEqual(buildXfadeOffsets([5], 0.25), []);
});

test('buildXfadeOffsets stays frame exact with an 8-frame crossfade', () => {
  const fade = 8 / 30;
  const offsets = buildXfadeOffsets([100 / 30, 130 / 30, 60 / 30], fade);
  assert.deepEqual(offsets.map((o) => Math.round(o * 30 * 1000) / 1000), [92, 214]);
});

test('frameAlignDurations snaps scene durations to whole frames that add up to the rounded total', () => {
  const durations = [2.05, 2.05, 2.05, 3.17];
  const aligned = frameAlignDurations(durations, 30);
  for (const sec of aligned) assert.equal(Math.abs(sec * 30 - Math.round(sec * 30)) < 1e-9, true);
  const frames = aligned.reduce((sum, sec) => sum + Math.round(sec * 30), 0);
  assert.equal(frames, Math.round(Number(durations.reduce((a, b) => a + b, 0).toFixed(2)) * 30));
});

test('markAssetsUsed stamps lastUsedAt only on the listed assets', () => {
  const lib = [asset('p1', 'plate', '2026-01-01'), asset('p2', 'plate'), asset('s1', 'sample', '2026-02-01')];
  const before = world(lib);
  const after = markAssetsUsed(before, ['p2', 's1'], '2026-12-06T10:00:00.000Z');
  assert.deepEqual(after.library.map((a) => a.lastUsedAt), ['2026-01-01', '2026-12-06T10:00:00.000Z', '2026-12-06T10:00:00.000Z']);
  assert.deepEqual({ ...after.library[1], lastUsedAt: undefined }, { ...lib[1], lastUsedAt: undefined });
  assert.equal(after.motif, before.motif);
  assert.equal(before.library[1].lastUsedAt, undefined);
});
