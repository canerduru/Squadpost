import assert from 'node:assert/strict';
import test from 'node:test';
import type { CastMember, ContentPack, FlowClip, Shot, ShotPlan } from '../types/content';
import {
  buildClipPrompt,
  buildReferencePrompt,
  buildScenePrompt,
  castBySlot,
  draftCredits,
  episodeCredits,
  lintClip,
  lintScene,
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

const plan16 = planOf(16, [shot(1, 0, 4), shot(2, 4, 8), shot(3, 8, 12), shot(4, 12, 16)]);
const plan8 = planOf(8, [shot(1, 0, 4), shot(2, 4, 8)]);
const plan20 = planOf(20, [shot(1, 0, 5), shot(2, 5, 10), shot(3, 10, 15), shot(4, 15, 20)]);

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
  endSec: 4,
  shotNumbers: [1],
  model: 'veo-3.1-lite',
  credits: 10,
  ...over,
});

test('splitIntoClips: one 4 s lite clip per shot', () => {
  const clips = splitIntoClips(plan16, false);
  assert.deepEqual(clips.map((c) => [c.n, c.startSec, c.endSec]), [[1, 0, 4], [2, 4, 8], [3, 8, 12], [4, 12, 16]]);
  assert.deepEqual(clips.map((c) => c.shotNumbers), [[1], [2], [3], [4]]);
  assert.ok(clips.every((c) => c.model === 'veo-3.1-lite' && c.credits === 10));
  assert.equal(splitIntoClips(plan8, false).length, 2);
});

test('splitIntoClips: omni clips follow shots in time order, 3 credits per second', () => {
  const clips = splitIntoClips(planOf(12, [shot(2, 3, 8), shot(1, 0, 3), shot(3, 8, 12)]), true);
  assert.deepEqual(clips.map((c) => [c.n, c.startSec, c.endSec, c.shotNumbers[0]]), [[1, 0, 3, 1], [2, 3, 8, 2], [3, 8, 12, 3]]);
  assert.deepEqual(clips.map((c) => c.credits), [9, 15, 12]);
  assert.ok(clips.every((c) => c.model === 'omni-1.2'));
});

test('episodeCredits and draftCredits', () => {
  assert.equal(episodeCredits(splitIntoClips(plan20, true)), 60);
  assert.equal(draftCredits(splitIntoClips(plan20, true)), 20);
  assert.equal(episodeCredits(splitIntoClips(plan16, false)), 40);
  assert.equal(draftCredits(splitIntoClips(plan16, false)), 0);
});

test('buildReferencePrompt', () => {
  const p = buildReferencePrompt('A small red apple with big eyes and tiny arms', 'soft 3D cartoon, pastel colors');
  for (const s of ['character reference sheet', 'front', 'three-quarter', 'side profile', 'full body', 'plain light grey background', 'A small red apple with big eyes and tiny arms', 'soft 3D cartoon, pastel colors']) {
    assert.ok(p.toLowerCase().includes(s.toLowerCase()), s);
  }
  assert.ok(!p.includes('9:16'));
});

const talk = planOf(8, [
  shot(1, 0, 4, { camera: 'Close up', action: 'Character A looks up', characterSlots: ['A', 'B'], dialogue: [{ slot: 'A', line: 'He said "hi".' }], sfx: 'door creak' }),
  shot(2, 4, 8, { camera: 'Wide', action: 'Character B laughs', characterSlots: ['B'] }),
]);

test('buildScenePrompt: still image, references, looks, scene text, no timestamps', () => {
  const lines = buildScenePrompt({ ...talk, scene: 'A dark kitchen; Character A stands by the fridge, Character B sits on the table.' }, bySlot).split('\n');
  assert.deepEqual(lines, [
    'Vertical 9:16 still image.',
    'Using the provided images for @Ada and @Bo.',
    '@Ada: Ada look',
    '@Bo: Bo look',
    'Scene: A dark kitchen; @Ada stands by the fridge, @Bo sits on the table.',
    'Keep every character exactly as in the reference images.',
  ]);
});

test('buildScenePrompt: without scene uses the first shot; plan description without cast', () => {
  const out = buildScenePrompt(talk, {});
  assert.ok(out.includes('Using the provided images for @A and @B.'), out);
  assert.ok(out.includes('@B: a green pear'));
  assert.ok(out.includes('Scene: Close up. @A looks up.'), out);
  assert.ok(!/\[\d/.test(out));
  const empty = planOf(4, [shot(1, 0, 4, { characterSlots: [] })]);
  assert.ok(buildScenePrompt(empty, bySlot).includes('Using the provided images for @Ada and @Bo.'), 'all plan characters when the first shot has none');
});

test('buildClipPrompt: first clip starts from the scene image, one direction line, no look text', () => {
  const lines = buildClipPrompt(clipOf(), talk, bySlot).split('\n');
  assert.deepEqual(lines, [
    'Vertical 9:16 video, 4 seconds.',
    'Start from the provided scene image.',
    'Characters: @Ada, @Bo.',
    'Close up. @Ada looks up. Ada says: He said hi. SFX: door creak.',
  ]);
});

test('buildClipPrompt: later clips start from the previous clip\'s last frame', () => {
  const lines = buildClipPrompt(clipOf({ n: 2, startSec: 4, endSec: 8, shotNumbers: [2] }), talk, {}).split('\n');
  assert.deepEqual(lines, ['Vertical 9:16 video, 4 seconds.', 'Start from the last frame of clip 1.', 'Characters: @B.', 'Wide. @B laughs.']);
});

test('lintScene: references, looks and negative phrasing', () => {
  const scened = (scene: string) => ({ ...plan8, scene });
  assert.deepEqual(lintScene(scened('A sunny park'), bySlot), []);
  assert.deepEqual(lintScene(scened('A sunny park'), { A: undefined }), ['missing_reference']);
  assert.deepEqual(lintScene(scened('A sunny park'), { A: member('a', 'Ada', { references: [] }) }), ['missing_reference']);
  assert.deepEqual(lintScene(scened('A sunny park'), { A: member('a', 'Ada', { look: ' ' }) }), ['missing_look']);
  assert.deepEqual(lintScene(scened('A park without people'), bySlot), ['negative_phrasing']);
  assert.deepEqual(lintScene(planOf(4, [shot(1, 0, 4, { action: 'Ada does not blink' })]), bySlot), ['negative_phrasing']);
});

test('lintClip', () => {
  assert.deepEqual(lintClip(clipOf(), plan8, bySlot), [], 'characters already in the scene are not re-checked');

  const long = planOf(4, [shot(1, 0, 4, { dialogue: [{ slot: 'A', line: Array(10).fill('word').join(' ') }] })]);
  assert.deepEqual(lintClip(clipOf(), long, bySlot), ['too_many_words']);

  const old = planOf(8, [shot(1, 0, 8)]);
  assert.deepEqual(lintClip(clipOf({ endSec: 8 }), old, bySlot), ['lite_length']);
  assert.deepEqual(lintClip(clipOf({ endSec: 8 }), planOf(8, [shot(1, 0, 8, { characterSlots: [] })]), bySlot), ['lite_length']);

  const neg = planOf(4, [shot(1, 0, 4, { action: 'Ada does not blink' })]);
  assert.deepEqual(lintClip(clipOf(), neg, bySlot), ['negative_phrasing']);
});

const lateB = planOf(8, [shot(1, 0, 4), shot(2, 4, 8, { characterSlots: ['A', 'B'] })]);
const clip2 = clipOf({ n: 2, startSec: 4, endSec: 8, shotNumbers: [2] });

test('lintClip: a character new in this clip needs references and a look', () => {
  assert.deepEqual(lintClip(clip2, lateB, { A: ada }), ['missing_reference']);
  assert.deepEqual(lintClip(clip2, lateB, { A: ada, B: member('b', 'Bo', { references: [] }) }), ['missing_reference']);
  assert.deepEqual(lintClip(clip2, lateB, { A: ada, B: member('b', 'Bo', { look: ' ' }) }), ['missing_look']);
  assert.deepEqual(lintClip(clip2, lateB, bySlot), []);
  assert.deepEqual(lintClip(clipOf(), lateB, { A: ada }), [], 'clip 1 has only A, which is in the scene');
  assert.deepEqual(lintClip(clip2, planOf(8, [shot(1, 0, 4, { characterSlots: ['B'] }), shot(2, 4, 8, { characterSlots: ['B'] })]), { B: undefined }), [], 'already seen earlier');
});

test('lintClip: old multi-shot clips skip the length check', () => {
  const plan = planOf(8, [shot(1, 0, 4), shot(2, 4, 8)]);
  assert.deepEqual(lintClip(clipOf({ endSec: 8, shotNumbers: [1, 2] }), plan, bySlot), []);
  const omniOld = planOf(8, [shot(1, 0, 3), shot(2, 3, 8)]);
  assert.deepEqual(lintClip(clipOf({ model: 'omni-1.2', endSec: 8, shotNumbers: [1, 2] }), omniOld, bySlot), []);
});

test('buildScenePrompt: characters named in the scene text are included', () => {
  const p = { ...plan8, scene: 'A kitchen; Character A stands, Character B sits.' };
  const out = buildScenePrompt(p, bySlot);
  assert.ok(out.includes('Using the provided images for @Ada and @Bo.'), out);
  assert.ok(out.includes('@Bo: Bo look'));
  assert.deepEqual(lintScene(p, { A: ada }), ['missing_reference']);
  const unknown = buildScenePrompt({ ...plan8, scene: 'Character Z waits.' }, bySlot);
  assert.ok(unknown.includes('Using the provided images for @Ada.'), unknown);
});

test('lintClip: omni_length outside 3-5 s', () => {
  const omni = (endSec: number) => lintClip(clipOf({ model: 'omni-1.2', endSec, credits: endSec * 3 }), planOf(endSec, [shot(1, 0, endSec)]), bySlot);
  assert.deepEqual(omni(3), []);
  assert.deepEqual(omni(5), []);
  assert.deepEqual(omni(2), ['omni_length']);
  assert.deepEqual(omni(6), ['omni_length']);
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

test('lintClip: negative phrasing catches contractions and negations, ignores substrings', () => {
  const issues = (action: string) => lintClip(clipOf(), planOf(4, [shot(1, 0, 4, { action })]), bySlot);
  for (const action of ['Ada doesn’t blink', 'Ada isn\'t sad', 'Ada cannot move', 'Ada sees nothing', 'Ada tries to avoid it']) {
    assert.deepEqual(issues(action), ['negative_phrasing'], action);
  }
  for (const action of ['Ada opens a notebook', 'Ada plays the piano']) assert.deepEqual(issues(action), [], action);
});

test('castBySlot with a removed castId gives undefined', () => {
  assert.equal(castBySlot(plan8, [member('zzz', 'Gone')]).A, undefined);
});

test('buildClipPrompt: "Character A" in shot text becomes the @handle', () => {
  const slotted = planOf(8, [
    shot(1, 0, 4, { camera: 'Character A in focus', action: "Character B takes a sip from Character A's top", characterSlots: ['A', 'B'], sfx: 'character B slurps' }),
    shot(2, 4, 8, { camera: 'Wide', action: 'Character C waves like a character a bit sleepy', characterSlots: ['B'] }),
  ]);
  const out = buildClipPrompt(clipOf(), slotted, bySlot);
  assert.ok(out.includes("@Ada in focus. @Bo takes a sip from @Ada's top. SFX: @Bo slurps."), out);
  const second = buildClipPrompt(clipOf({ n: 2, startSec: 4, endSec: 8, shotNumbers: [2] }), slotted, bySlot);
  assert.ok(second.includes('@C waves like a character a bit sleepy'), 'unknown slot keeps its letter; plain prose is untouched');
  assert.ok(!/Character [A-Z]\b/.test(out));
});

test('buildClipPrompt: an old multi-shot clip keeps one timed line per shot, in time order', () => {
  const p = planOf(8, [shot(2, 4, 8, { action: 'second' }), shot(1, 0, 4, { action: 'first' })]);
  const lines = buildClipPrompt(clipOf({ endSec: 8, shotNumbers: [2, 1] }), p, bySlot).split('\n');
  assert.equal(lines[0], 'Vertical 9:16 video, 8 seconds.');
  assert.deepEqual(lines.slice(-2), ['[00:00-00:04] Medium shot. first.', '[00:04-00:08] Medium shot. second.']);
});

test('buildClipPrompt: a character who first appears after the scene image gets its look', () => {
  const entering = planOf(8, [
    shot(1, 0, 4, { action: 'Character A waits', characterSlots: ['A'] }),
    shot(2, 4, 8, { action: 'Character B walks in', characterSlots: ['A', 'B'] }),
  ]);
  const clips = splitIntoClips(entering, false);
  assert.ok(!buildScenePrompt(entering, bySlot).includes('@Bo'));
  const second = buildClipPrompt(clips[1], entering, bySlot);
  assert.ok(second.includes('Using the provided image for @Bo.'), second);
  assert.ok(second.includes('@Bo: Bo look'), second);
  assert.ok(!second.includes('@Ada: Ada look'), 'a character already in the scene image needs no look line');
});
