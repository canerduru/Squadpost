import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allowedDurations,
  durationForTurns,
  maxWords,
  nextEpisodeNumber,
  planToReels,
  validateShotPlan,
} from './episodeRules';
import type { ContentPack, Shot, ShotPlan } from '../types/content';

const shot = (n: number, startSec: number, endSec: number, extra: Partial<Shot> = {}): Shot => ({
  n,
  startSec,
  endSec,
  camera: 'close-up',
  action: 'walks in',
  characterSlots: ['A'],
  onScreenText: `text ${n}`,
  dialogue: [],
  sfx: '',
  transition: 'cut',
  ...extra,
});

const validShots = (): Shot[] => [
  shot(1, 0, 3, { dialogue: [{ slot: 'A', line: 'Bugün kapı açık.' }] }),
  shot(2, 3, 8, { characterSlots: ['A', 'B'], dialogue: [{ slot: 'B', line: 'Neden?' }] }),
  shot(3, 8, 12, { characterSlots: ['B'] }),
  shot(4, 12, 16, { characterSlots: ['A'], dialogue: [{ slot: 'A', line: 'Devam.' }] }),
];

const basePlan = (overrides: Partial<ShotPlan> = {}): ShotPlan => ({
  durationSec: 16,
  turns: 2,
  language: 'TR',
  hook: 'Kapı neden açık?',
  ending: 'cliffhanger',
  characters: [
    { slot: 'A', description: 'host' },
    { slot: 'B', description: 'guest' },
  ],
  shots: validShots(),
  ...overrides,
});

test('allowedDurations depends on voice', () => {
  assert.deepEqual(allowedDurations(false), [8, 16]);
  assert.deepEqual(allowedDurations(true), [8, 12, 15, 16, 20]);
});

test('durationForTurns maps turns to episode length', () => {
  assert.equal(durationForTurns(1, false), 8);
  assert.equal(durationForTurns(2, false), 16);
  assert.equal(durationForTurns(3, false), 16);
  assert.equal(durationForTurns(4, false), null);
  assert.equal(durationForTurns(1, true), 8);
  assert.equal(durationForTurns(2, true), 15);
  assert.equal(durationForTurns(3, true), 20);
});

test('maxWords uses 140 WPM', () => {
  assert.equal(maxWords(8), 18);
  assert.equal(maxWords(20), 46);
});

test('valid 16 s plan has no issues', () => {
  assert.deepEqual(validateShotPlan(basePlan(), false), []);
});

test('too_long when duration exceeds 20 s', () => {
  assert.ok(validateShotPlan(basePlan({ durationSec: 21 }), true).includes('too_long'));
});

test('bad_duration when duration is not allowed for the mode', () => {
  const plan = basePlan({ durationSec: 12, shots: [shot(1, 0, 6), shot(2, 6, 12)] });
  assert.ok(validateShotPlan(plan, false).includes('bad_duration'));
});

test('gap_or_overlap on a gap between shots', () => {
  const shots = [shot(1, 0, 3), shot(2, 4, 8), shot(3, 8, 12), shot(4, 12, 16)];
  assert.ok(validateShotPlan(basePlan({ shots }), false).includes('gap_or_overlap'));
});

test('end_mismatch when last shot does not end at duration', () => {
  const shots = [shot(1, 0, 3), shot(2, 3, 8), shot(3, 8, 12), shot(4, 12, 15)];
  assert.ok(validateShotPlan(basePlan({ shots }), false).includes('end_mismatch'));
});

test('shot_too_long for a 9 s shot without voice', () => {
  const shots = [shot(1, 0, 9), shot(2, 9, 16)];
  assert.ok(validateShotPlan(basePlan({ shots }), false).includes('shot_too_long'));
});

test('shot_too_long for an 11 s shot with voice', () => {
  const shots = [shot(1, 0, 11), shot(2, 11, 16)];
  assert.ok(validateShotPlan(basePlan({ shots }), true).includes('shot_too_long'));
});

test('clip_boundary when no shot ends at 8 s in a 16 s lite plan', () => {
  const shots = [shot(1, 0, 5), shot(2, 5, 10), shot(3, 10, 16)];
  assert.deepEqual(validateShotPlan(basePlan({ shots }), false), ['clip_boundary']);
});

test('too_many_words when dialogue exceeds the word budget', () => {
  const long = Array.from({ length: 40 }, () => 'kelime').join(' ');
  const shots = validShots();
  shots[0] = { ...shots[0], dialogue: [{ slot: 'A', line: long }] };
  assert.ok(validateShotPlan(basePlan({ shots }), false).includes('too_many_words'));
});

test('unknown_slot when a shot uses a slot without a character', () => {
  const shots = validShots();
  shots[2] = { ...shots[2], characterSlots: ['C'] };
  assert.ok(validateShotPlan(basePlan({ shots }), false).includes('unknown_slot'));
});

test('no_shots returns only no_shots', () => {
  assert.deepEqual(validateShotPlan(basePlan({ shots: [] }), false), ['no_shots']);
});

test('bad_turns when turns is 0', () => {
  assert.ok(validateShotPlan(basePlan({ turns: 0 }), false).includes('bad_turns'));
});

test('planToReels maps shots to scenes', () => {
  const reels = planToReels(basePlan(), 'cap');
  assert.equal(reels.hookTitle, 'Kapı neden açık?');
  assert.equal(reels.caption, 'cap');
  assert.equal(reels.aspectRatio, '9:16');
  assert.equal(reels.targetDurationSec, 16);
  assert.equal(reels.captionPosition, 'center');
  assert.equal(reels.ttsModel, '');
  assert.equal(reels.ttsVoiceLabel, '');
  assert.equal(reels.scenes.length, 4);
  assert.deepEqual(reels.scenes[0], {
    id: 'scene-1',
    sceneNumber: 1,
    startSec: 0,
    endSec: 3,
    type: 'kinetic_title',
    onScreenText: 'text 1',
    voiceover: 'Bugün kapı açık.',
  });
  assert.equal(reels.scenes[1].type, 'kinetic_typography');
  assert.equal(reels.scenes[1].voiceover, 'Neden?');
  assert.equal(reels.scenes[2].voiceover, '');
});

const packWith = (brandId: string, series: string | undefined, n: number | undefined): ContentPack =>
  ({
    brandId,
    production:
      n === undefined
        ? undefined
        : { plan: basePlan({ episode: series === undefined ? undefined : { series, n, summary: '', cliffhanger: '' } }) },
  }) as unknown as ContentPack;

test('nextEpisodeNumber uses the highest episode of the same brand and series', () => {
  const packs = [
    packWith('b1', 's1', 1),
    packWith('b1', 's1', 4),
    packWith('b1', 's2', 9),
    packWith('b2', 's1', 20),
    packWith('b1', 's1', undefined),
  ];
  assert.equal(nextEpisodeNumber(packs, 'b1', 's1'), 5);
  assert.equal(nextEpisodeNumber(packs, 'b1', 's3'), 1);
  assert.equal(nextEpisodeNumber([], 'b1', 's1'), 1);
});
