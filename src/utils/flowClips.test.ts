import assert from 'node:assert/strict';
import test from 'node:test';
import type { CastMember, ContentPack, FlowClip, Shot, ShotPlan } from '../types/content';
import {
  buildClipPrompt,
  buildReferencePrompt,
  castBySlot,
  draftCredits,
  episodeCredits,
  lintClip,
  localMonth,
  monthlyBudget,
  monthlyCreditEstimate,
  splitIntoClips,
} from './flowClips';

const shot = (n: number, startSec: number, endSec: number, extra: Partial<Shot> = {}): Shot => ({
  n,
  startSec,
  endSec,
  camera: 'Medium shot',
  action: 'Ada waves',
  characterSlots: ['A'],
  onScreenText: '',
  dialogue: [],
  sfx: '',
  transition: 'cut',
  ...extra,
});

const planOf = (durationSec: number, shots: Shot[]): ShotPlan => ({
  durationSec,
  turns: 1,
  language: 'EN',
  hook: 'h',
  ending: 'payoff',
  characters: [
    { slot: 'A', castId: 'a', description: 'a red apple' },
    { slot: 'B', castId: 'b', description: 'a green pear' },
  ],
  shots,
});

const plan16 = planOf(16, [shot(1, 0, 3), shot(2, 3, 8), shot(3, 8, 12), shot(4, 12, 16)]);
const plan8 = planOf(8, [shot(1, 0, 4), shot(2, 4, 8)]);
const plan20 = planOf(20, [shot(1, 0, 4), shot(2, 4, 9), shot(3, 9, 13), shot(4, 13, 17), shot(5, 17, 20)]);

const member = (id: string, name: string, over: Partial<CastMember> = {}): CastMember => ({
  id,
  name,
  role: 'lead',
  personality: 'p',
  look: `${name} look`,
  voice: 'v',
  references: [{ path: 'p', publicUrl: 'u', view: 'front' }],
  ...over,
});
const ada = member('a', 'Ada');
const bo = member('b', 'Bo');
const bySlot = { A: ada, B: bo };

const clipOf = (over: Partial<FlowClip> = {}): FlowClip => ({
  n: 1,
  startSec: 0,
  endSec: 8,
  shotNumbers: [1, 2],
  model: 'veo-3.1-lite',
  credits: 10,
  ...over,
});

test('splitIntoClips: 16 s lite plan gives two 8 s clips', () => {
  const clips = splitIntoClips(plan16, false);
  assert.deepEqual(clips.map((c) => [c.startSec, c.endSec]), [[0, 8], [8, 16]]);
  assert.deepEqual(clips.map((c) => c.shotNumbers), [[1, 2], [3, 4]]);
  assert.ok(clips.every((c) => c.model === 'veo-3.1-lite' && c.credits === 10));
});

test('splitIntoClips: 8 s plan gives one clip', () => {
  assert.equal(splitIntoClips(plan8, false).length, 1);
});

test('splitIntoClips: omni greedy clips up to 10 s', () => {
  const clips = splitIntoClips(plan20, true);
  assert.deepEqual(clips.map((c) => [c.startSec, c.endSec]), [[0, 9], [9, 17], [17, 20]]);
  assert.deepEqual(clips.map((c) => c.credits), [27, 24, 9]);
  assert.ok(clips.every((c) => c.model === 'omni-1.2'));
});

test('episodeCredits and draftCredits', () => {
  assert.equal(episodeCredits(splitIntoClips(plan20, true)), 60);
  assert.equal(draftCredits(splitIntoClips(plan20, true)), 20);
  assert.equal(draftCredits(splitIntoClips(plan16, false)), 0);
});

test('buildReferencePrompt', () => {
  const p = buildReferencePrompt('A small red apple with big eyes and tiny arms', 'soft 3D cartoon, pastel colors');
  for (const s of ['character reference sheet', 'front', 'three-quarter', 'side profile', 'full body', 'plain light grey background', 'A small red apple with big eyes and tiny arms', 'soft 3D cartoon, pastel colors']) {
    assert.ok(p.toLowerCase().includes(s.toLowerCase()), s);
  }
  assert.ok(!p.includes('9:16'));
});

const talk = planOf(16, [
  shot(1, 0, 3, { camera: 'Close up', action: 'Ada looks up', characterSlots: ['A', 'B'], dialogue: [{ slot: 'A', line: 'He said "hi".' }], sfx: 'door creak' }),
  shot(2, 3, 8, { camera: 'Wide', action: 'Bo laughs', characterSlots: ['B'] }),
  shot(3, 8, 12, { camera: 'Pan', action: 'They run', characterSlots: ['A', 'B'] }),
]);

test('buildClipPrompt: header, references, timestamped lines', () => {
  const lines = buildClipPrompt(clipOf(), talk, bySlot).split('\n');
  assert.equal(lines[0], 'Vertical 9:16 video, 8 seconds.');
  assert.equal(lines[1], 'Using the provided images for @Ada and @Bo.');
  assert.equal(lines[2], '@Ada: Ada look');
  assert.equal(lines[3], '@Bo: Bo look');
  assert.equal(lines[4], '[00:00-00:03] Close up. Ada looks up. Ada says: He said hi. SFX: door creak.');
  assert.equal(lines[5], '[00:03-00:08] Wide. Bo laughs.');
});

test('buildClipPrompt: times are relative to clip start and quotes are removed', () => {
  const out = buildClipPrompt(clipOf({ n: 2, startSec: 8, endSec: 12, shotNumbers: [3] }), talk, bySlot);
  assert.ok(out.split('\n').some((l) => l.startsWith('[00:00-00:04]')));
  assert.ok(!buildClipPrompt(clipOf(), talk, bySlot).includes('"'));
  assert.ok(!out.includes('SFX:'));
});

test('buildClipPrompt: character without cast uses plan description and slot handle', () => {
  const out = buildClipPrompt(clipOf({ shotNumbers: [2] }), talk, {});
  assert.ok(out.includes('Using the provided images for @B.'));
  assert.ok(out.includes('@B: a green pear'));
});

test('lintClip', () => {
  const clean = planOf(8, [shot(1, 0, 4), shot(2, 4, 8)]);
  assert.deepEqual(lintClip(clipOf(), clean, bySlot), []);
  assert.ok(lintClip(clipOf(), clean, { A: undefined }).includes('missing_reference'));
  assert.ok(lintClip(clipOf(), clean, { A: member('a', 'Ada', { references: [] }) }).includes('missing_reference'));
  assert.deepEqual(lintClip(clipOf(), clean, { A: member('a', 'Ada', { look: ' ' }) }), ['missing_look']);

  const long = planOf(8, [shot(1, 0, 8, { dialogue: [{ slot: 'A', line: Array(25).fill('word').join(' ') }] })]);
  assert.ok(lintClip(clipOf({ shotNumbers: [1] }), long, bySlot).includes('too_many_words'));

  const short = planOf(4, [shot(1, 0, 4)]);
  assert.deepEqual(lintClip(clipOf({ endSec: 4, shotNumbers: [1] }), short, bySlot), ['lite_length']);

  const neg = planOf(8, [shot(1, 0, 8, { action: 'Ada does not blink' })]);
  assert.deepEqual(lintClip(clipOf({ shotNumbers: [1] }), neg, bySlot), ['negative_phrasing']);
});

test('castBySlot maps castId to cast member', () => {
  const map = castBySlot(plan8, [ada]);
  assert.equal(map.A, ada);
  assert.equal(map.B, undefined);
});

test('monthlyCreditEstimate and monthlyBudget', () => {
  const pack = (clips: FlowClip[] | undefined) => ({ production: clips && { clips } }) as unknown as ContentPack;
  const packs = [
    pack([clipOf({ producedAt: '2026-12-02T10:00:00Z' }), clipOf({ producedAt: '2026-11-15T10:00:00Z' }), clipOf()]),
    pack([clipOf({ credits: 27, producedAt: '2026-12-20T10:00:00Z' })]),
    pack(undefined),
  ];
  assert.equal(monthlyCreditEstimate(packs, '2026-12'), 37);
  assert.equal(monthlyBudget('2026-12'), 1000 + 50 * 31);
  assert.equal(monthlyBudget('2026-02'), 1000 + 50 * 28);
  assert.equal(monthlyBudget('2028-02'), 1000 + 50 * 29);
});

test('monthlyCreditEstimate counts producedAt in the local month', () => {
  const iso = '2026-11-30T22:30:00Z';
  const month = localMonth(new Date(iso));
  const packs = [{ production: { clips: [clipOf({ producedAt: iso })] } }] as unknown as ContentPack[];
  assert.equal(monthlyCreditEstimate(packs, month), 10);
});

test('splitIntoClips: lite clips are 8 s and omni clips at most 10 s for valid plans', () => {
  for (const plan of [plan8, plan16]) {
    assert.ok(splitIntoClips(plan, false).every((c) => c.endSec - c.startSec === 8));
  }
  const plan15 = planOf(15, [shot(1, 0, 5), shot(2, 5, 10), shot(3, 10, 15)]);
  const plan12 = planOf(12, [shot(1, 0, 6), shot(2, 6, 12)]);
  for (const plan of [plan8, plan12, plan15, plan16, plan20]) {
    assert.ok(splitIntoClips(plan, true).every((c) => c.endSec - c.startSec <= 10));
  }
});

test('lintClip: omni_length on a 12 s omni clip', () => {
  const p = planOf(12, [shot(1, 0, 12)]);
  const clip = clipOf({ model: 'omni-1.2', endSec: 12, shotNumbers: [1], credits: 36 });
  assert.ok(lintClip(clip, p, bySlot).includes('omni_length'));
});

test('lintClip: negative phrasing catches contractions and negations, ignores substrings', () => {
  const issues = (action: string) => lintClip(clipOf({ shotNumbers: [1] }), planOf(8, [shot(1, 0, 8, { action })]), bySlot);
  for (const action of ['Ada doesn’t blink', 'Ada isn\'t sad', 'Ada cannot move', 'Ada sees nothing', 'Ada tries to avoid it']) {
    assert.deepEqual(issues(action), ['negative_phrasing'], action);
  }
  for (const action of ['Ada opens a notebook', 'Ada plays the piano']) assert.deepEqual(issues(action), [], action);
});

test('castBySlot with a removed castId gives undefined', () => {
  assert.equal(castBySlot(plan8, [member('zzz', 'Gone')]).A, undefined);
});

test('lintClip: lite_length does not fire without characters', () => {
  const p = planOf(4, [shot(1, 0, 4, { characterSlots: [] })]);
  assert.deepEqual(lintClip(clipOf({ endSec: 4, shotNumbers: [1] }), p, bySlot), []);
});

test('buildClipPrompt: unsorted shots come out in time order', () => {
  const p = planOf(8, [shot(2, 4, 8, { action: 'second' }), shot(1, 0, 4, { action: 'first' })]);
  const lines = buildClipPrompt(clipOf({ shotNumbers: [2, 1] }), p, bySlot).split('\n');
  assert.ok(lines[lines.length - 2].startsWith('[00:00-00:04]'));
  assert.ok(lines[lines.length - 1].startsWith('[00:04-00:08]'));
});

test('buildClipPrompt: "Character A" in shot text becomes the @handle', () => {
  const slotted = planOf(8, [
    shot(1, 0, 4, { camera: 'Character A in focus', action: "Character B takes a sip from Character A's top", characterSlots: ['A', 'B'], sfx: 'character B slurps' }),
    shot(2, 4, 8, { camera: 'Wide', action: 'Character C waves like a character a bit sleepy', characterSlots: ['B'] }),
  ]);
  const out = buildClipPrompt(clipOf(), slotted, bySlot);
  assert.ok(out.includes("[00:00-00:04] @Ada in focus. @Bo takes a sip from @Ada's top. SFX: @Bo slurps."), out);
  assert.ok(out.includes('@C waves like a character a bit sleepy'), 'unknown slot keeps its letter; plain prose is untouched');
  assert.ok(!/Character [A-Z]\b/.test(out));
});
