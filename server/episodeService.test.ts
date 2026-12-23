import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_BRANDS, SEED_PACKS } from '../src/data/seedData.ts';
import type { BrandProfile, CastMember, ContentPack, EpisodeInfo, ShotPlan, TrendEvidence } from '../src/types/content.ts';
import { maxWords } from '../src/utils/episodeRules.ts';
import {
  EPISODE_PLAN_SCHEMA,
  PlanInvalidError,
  analyzeShort,
  buildEpisodePlanPrompt,
  describeLook,
  generateEpisodePlan,
  recentEpisodes,
  suggestEpisodes,
  type GenAiLike,
  type ShortAnalysis,
} from './episodeService.ts';
import { buildBrandSystemInstruction } from './promptRules.ts';

const cast: CastMember[] = [
  { id: 'c1', name: 'Mira', role: 'agent', personality: 'sharp and dry', look: 'woman, red coat', voice: '', references: [] },
  { id: 'c2', name: 'Bolt', role: 'robot sidekick', personality: 'anxious', look: 'small yellow robot', voice: '', references: [] },
];
const brand: BrandProfile = { ...SEED_BRANDS[0], outputLanguage: 'TR', cast };
const recent: EpisodeInfo[] = [{ series: 'Kayıp Anahtar', n: 2, summary: 'Door opens', cliffhanger: 'Someone is inside' }];

const shot = (n: number, startSec: number, endSec: number, extra: object = {}) => ({
  n, startSec, endSec, camera: 'close up', action: 'Mira opens the door', characterSlots: ['A'],
  onScreenText: 'Kim var?', dialogue: [], sfx: 'creak', transition: 'cut', ...extra,
});
const validPlan = (): ShotPlan => ({
  durationSec: 16, turns: 2, language: 'TR', hook: 'Kapı açık', ending: 'cliffhanger',
  episode: { series: 'Kayıp Anahtar', n: 3, summary: 's', cliffhanger: 'c' },
  characters: [{ slot: 'A', castId: 'c1', description: 'Mira' }],
  shots: [shot(1, 0, 4), shot(2, 4, 8), shot(3, 8, 12), shot(4, 12, 16)],
});
const respond = (plan: object, extra: object = {}) => ({ text: JSON.stringify({ ...plan, title: 'T', caption: 'C', ...extra }) });

function fakeAi(responses: Array<{ text: string }>) {
  const requests: any[] = [];
  const ai = { models: { generateContent: async (req: any) => { requests.push(req); return responses.shift(); } } } as unknown as GenAiLike;
  return { ai, requests };
}

const input = { idea: 'Mira finds a hidden door', continueSeries: true, needsVoice: false, recent };

test('prompt includes idea, cast, rules and series context', () => {
  const p = buildEpisodePlanPrompt(brand, input);
  for (const s of [
    'Mira finds a hidden door',
    'Allowed durations: 8 or 16 seconds',
    'c1 | @Mira | agent | sharp and dry | woman, red coat',
    'c2 | @Bolt | robot sidekick | anxious | small yellow robot',
    'Someone is inside',
    'The first seconds must answer the previous cliffhanger with a real result',
    'Write camera, action and sfx in English',
    'Write dialogue and onScreenText in Turkish',
    'Describe what should be visible instead of using negative words',
    '8 s: 18 words, 16 s: 37 words',
    'Word budget per shot: 4 s: 9 words.',
    'Characters do not lip-sync in this video: any dialogue is shown as short on-screen subtitles, so keep it minimal.',
    'One action per shot',
    'Every shot is exactly 4 seconds (8 seconds = 2 shots, 16 seconds = 4 shots).',
    'Also return scene',
  ]) assert.ok(p.includes(s), s);
  assert.ok(!p.includes('8 second stretch'));
});

test('voice path prompt', () => {
  const p = buildEpisodePlanPrompt(brand, { ...input, needsVoice: true });
  assert.ok(p.includes('Allowed durations: 8, 12, 15, 16 or 20 seconds'));
  assert.ok(p.includes('Every shot is 3 to 5 seconds, at most 4 shots.'));
  assert.ok(p.includes('8 s: 18 words, 12 s: 28 words, 15 s: 35 words, 16 s: 37 words, 20 s: 46 words'));
  assert.ok(p.includes(`Word budget per shot: 3 s: ${maxWords(3)} words, 4 s: ${maxWords(4)} words, 5 s: ${maxWords(5)} words.`));
  assert.ok(!p.includes('lip-sync'));
  assert.ok(!p.includes('exactly 4 seconds'));
});

test('no cliffhanger context without continueSeries', () => {
  const p = buildEpisodePlanPrompt(brand, { ...input, continueSeries: false });
  assert.ok(!p.includes('Someone is inside'));
  assert.ok(!p.toLowerCase().includes('previous cliffhanger'));
});

test('generateEpisodePlan returns plan, title and caption', async () => {
  const { ai, requests } = fakeAi([respond(validPlan())]);
  const out = await generateEpisodePlan(ai, 'm-1', brand, input);
  assert.equal(out.title, 'T');
  assert.equal(out.caption, 'C');
  assert.equal(out.plan.durationSec, 16);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].model, 'm-1');
  assert.equal(requests[0].config.responseMimeType, 'application/json');
  assert.equal(requests[0].config.responseSchema, EPISODE_PLAN_SCHEMA);
  assert.equal(requests[0].config.systemInstruction, buildBrandSystemInstruction(brand));
});

test('normalizes the plan before validating', async () => {
  const raw = validPlan() as any;
  raw.language = 'EN';
  raw.characters = [{ slot: 'A', castId: 'ghost', description: 'x' }];
  raw.shots = [
    { n: 9, startSec: 4, endSec: 8, camera: 'c', action: 'a', onScreenText: '' },
    { n: 7, startSec: 0, endSec: 4, camera: 'c', action: 'a', onScreenText: '' },
  ];
  raw.durationSec = 8;
  const { ai } = fakeAi([respond(raw)]);
  const { plan } = await generateEpisodePlan(ai, 'm', brand, input);
  assert.deepEqual(plan.shots.map((s) => [s.n, s.startSec]), [[1, 0], [2, 4]]);
  assert.equal(plan.shots[0].sfx, '');
  assert.equal(plan.shots[0].transition, '');
  assert.deepEqual(plan.shots[0].dialogue, []);
  assert.deepEqual(plan.shots[0].characterSlots, []);
  assert.equal(plan.characters[0].castId, undefined);
  assert.equal(plan.language, 'TR');
  assert.equal(plan.scene, '');
});

test('scene is in the schema and trimmed', async () => {
  assert.ok(EPISODE_PLAN_SCHEMA.required.includes('scene'));
  assert.equal(EPISODE_PLAN_SCHEMA.properties.scene.type, 'STRING');
  const { ai } = fakeAi([respond({ ...validPlan(), scene: '  A dark kitchen.  ' })]);
  assert.equal((await generateEpisodePlan(ai, 'm', brand, input)).plan.scene, 'A dark kitchen.');
});

test('retries once with issue codes, returns second plan', async () => {
  const bad = { ...validPlan(), durationSec: 12 };
  const { ai, requests } = fakeAi([respond(bad), respond(validPlan())]);
  const out = await generateEpisodePlan(ai, 'm', brand, input);
  assert.equal(out.plan.durationSec, 16);
  assert.equal(requests.length, 2);
  assert.ok(requests[1].contents.includes('Previous attempt was invalid: '));
  assert.ok(requests[1].contents.includes('bad_duration'));
});

test('throws PlanInvalidError after two invalid answers; bad JSON is no_shots', async () => {
  const { ai } = fakeAi([{ text: 'not json' }, respond({ ...validPlan(), shots: [shot(1, 0, 8)] })]);
  await assert.rejects(
    generateEpisodePlan(ai, 'm', brand, input),
    (e: unknown) => e instanceof PlanInvalidError && e.issues.includes('end_mismatch'),
  );
  const { ai: ai2, requests } = fakeAi([{ text: 'x' }, { text: 'y' }]);
  await assert.rejects(
    generateEpisodePlan(ai2, 'm', brand, input),
    (e: unknown) => e instanceof PlanInvalidError && e.issues.join() === 'no_shots',
  );
  assert.ok(requests[1].contents.includes('no_shots'));
});

test('recentEpisodes: newest first, max 3, own brand, with episode only', () => {
  const base = SEED_PACKS[0];
  const mk = (id: string, brandId: string, createdAt: string, n?: number): ContentPack => ({
    ...base, id, brandId, createdAt,
    production: n === undefined ? undefined : {
      path: 'flow', needsVoice: false, clips: [],
      plan: { ...validPlan(), episode: { series: 'S', n, summary: '', cliffhanger: '' } },
    },
  });
  const packs = [
    mk('a', 'b1', '2026-01-01', 1), mk('b', 'b1', '2026-01-02', 2), mk('c', 'b1', '2026-01-03', 3),
    mk('d', 'b1', '2026-01-04', 4), mk('e', 'b2', '2026-01-05', 9), mk('f', 'b1', '2026-01-06'),
  ];
  assert.deepEqual(recentEpisodes(packs, 'b1').map((e) => e.n), [4, 3, 2]);
});

test('describeLook sends one image part per reference plus the prompt and trims the answer', async () => {
  const { ai, requests } = fakeAi([{ text: '  A small yellow robot.\n' }]);
  const images = [{ mimeType: 'image/png', data: 'AAA' }, { mimeType: 'image/jpeg', data: 'BBB' }];
  assert.equal(await describeLook(ai, 'lite', images), 'A small yellow robot.');
  const parts = requests[0].contents[0].parts;
  assert.equal(requests[0].model, 'lite');
  assert.deepEqual(parts.slice(0, 2), images.map((i) => ({ inlineData: i })));
  assert.equal(parts.length, 3);
  assert.ok(parts[2].text.includes('at most 60 words'));
  assert.match(parts[2].text, /character itself.*background/i, 'the look must leave out the background and other objects');
  assert.match(parts[2].text, /positive/i, 'the look is copied into clip prompts, which must not contain negations');
  await assert.rejects(describeLook(fakeAi([{ text: ' ' }]).ai, 'lite', images));
});

const analysis: ShortAnalysis = {
  hook: '0–2 s: a door slams', turns: 2, ending: 'cliffhanger', structure: '0–2 s door; 2–8 s chase', whyItWorks: 'Guess: instant threat.',
};

test('analyzeShort sends the video URL as fileData and returns the analysis', async () => {
  const url = 'https://www.youtube.com/shorts/abc123';
  const { ai, requests } = fakeAi([{ text: JSON.stringify(analysis) }]);
  assert.deepEqual(await analyzeShort(ai, 'm', url), analysis);
  const parts = requests[0].contents[0].parts;
  assert.equal(parts[0].fileData.fileUri, url);
  assert.ok(parts[1].text.includes('Guess:'));
  assert.equal(requests[0].config.responseMimeType, 'application/json');
  assert.ok(requests[0].config.responseSchema);
});

test('analyzeShort returns null for malformed answers', async () => {
  for (const text of ['not json', JSON.stringify({ ...analysis, turns: 5 }), JSON.stringify({ ...analysis, turns: 1.5 }),
    JSON.stringify({ ...analysis, ending: 'twist' }), JSON.stringify({ ...analysis, hook: undefined })]) {
    assert.equal(await analyzeShort(fakeAi([{ text }]).ai, 'm', 'https://youtu.be/x'), null, text);
  }
});

const evidence: TrendEvidence = {
  url: 'https://www.youtube.com/shorts/src1', title: 'Src', channel: 'Ch', publishedAt: '2026-12-01', views: 1000, subscribers: 50,
};

test('suggestEpisodes makes no AI call without items', async () => {
  const { ai, requests } = fakeAi([]);
  assert.deepEqual(await suggestEpisodes(ai, 'lite', brand, []), []);
  assert.equal(requests.length, 0);
});

test('suggestEpisodes post-processes slots, duration and evidence in code', async () => {
  const raw = { suggestions: [
    { title: 'Kapı', story: 'Mira kapıyı açar', slots: ['mira', 'Ghost'], turns: 4, sourceIndex: 1, url: 'https://evil.test' },
    { title: 'Robot', story: 'Bolt kaçar', slots: ['BOLT'], turns: 1, sourceIndex: 9 },
    { title: '', story: 'boş', slots: [], turns: 1, sourceIndex: 1 },
  ] };
  const { ai, requests } = fakeAi([{ text: JSON.stringify(raw) }]);
  const out = await suggestEpisodes(ai, 'lite', brand, [{ analysis, evidence }]);
  assert.equal(requests[0].model, 'lite');
  assert.ok(requests[0].contents.includes('Mira | agent | sharp and dry | woman, red coat'));
  assert.ok(requests[0].contents.includes('Turkish'));
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], {
    title: 'Kapı', story: 'Mira kapıyı açar (İki bölüme bölün.)', slots: ['Mira'], durationSec: 16, evidence: [evidence],
  });
  assert.notEqual(out[0].evidence[0], evidence);
  assert.deepEqual(out[1], { title: 'Robot', story: 'Bolt kaçar', slots: ['Bolt'], durationSec: 8, evidence: [] });
});
