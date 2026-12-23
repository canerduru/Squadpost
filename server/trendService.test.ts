import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_BRANDS } from '../src/data/seedData.ts';
import {
  buildTrendIdeasPrompt,
  buildTrendSearchPrompt,
  dropUsedTrendItems,
  parseTrendIdeasResponse,
  parseTrendItems,
  parseTrendKeywords,
  type TrendItem,
} from './trendService.ts';

const trBrand = { ...SEED_BRANDS[0], outputLanguage: 'TR' as const };
const enBrand = { ...SEED_BRANDS[0], outputLanguage: 'EN' as const };

const item = (index: number, summary: string): TrendItem => ({
  index,
  summary,
  source: { title: 'Kaynak', url: `https://example.com/${index}`, domain: 'example.com' },
});

test('trend keywords are split, trimmed and capped', () => {
  assert.deepEqual(parseTrendKeywords('a, b\nc,,'), ['a', 'b', 'c']);
  assert.equal(parseTrendKeywords(Array.from({ length: 10 }, (_, i) => `k${i}`).join(',')).length, 8);
  assert.equal(parseTrendKeywords('x'.repeat(100))[0].length, 60);
  assert.deepEqual(parseTrendKeywords(undefined), []);
});

test('the search prompt follows the brand language and excludes unsafe topics', () => {
  const tr = buildTrendSearchPrompt(trBrand, ['konut kredisi'], '2026-12-23');
  const en = buildTrendSearchPrompt(enBrand, ['agent tools'], '2026-12-23');
  assert.match(tr, /Turkey/);
  assert.doesNotMatch(en, /Turkey/);
  for (const prompt of [tr, en]) {
    assert.match(prompt, /NONE/);
    assert.match(prompt, /elections/);
    assert.match(prompt, /2026-12-23/);
    assert.match(prompt, /last 30 days/);
    assert.doesNotMatch(prompt, /48 hours/);
  }
  assert.match(tr, /konut kredisi/);
});

test('trend items keep only lines a web source supports', () => {
  const text = "1. [2026-12-22] İstanbul'da konut satışları %5 düştü.\n2. [2026-12-23] Kredi faizleri sabit kaldı.\nExtra line";
  const items = parseTrendItems(text, {
    groundingChunks: [{ web: { uri: 'https://news.example/a', title: 'Haber A', domain: 'news.example' } }, {}],
    groundingSupports: [
      { segment: { text: "İstanbul'da konut satışları %5 düştü" }, groundingChunkIndices: [0] },
      { segment: { text: 'Kredi faizleri sabit kaldı' }, groundingChunkIndices: [1] },
    ],
  });
  assert.deepEqual(items, [
    {
      index: 1,
      date: '2026-12-22',
      summary: "İstanbul'da konut satışları %5 düştü.",
      source: { title: 'Haber A', url: 'https://news.example/a', domain: 'news.example' },
    },
  ]);
  assert.deepEqual(parseTrendItems('NONE', { groundingChunks: [], groundingSupports: [] }), []);
  assert.deepEqual(parseTrendItems(text, undefined), []);
});

test('a source without a title falls back to its domain', () => {
  const items = parseTrendItems('1. Something happened today', {
    groundingChunks: [{ web: { uri: 'https://news.example/a', domain: 'news.example' } }],
    groundingSupports: [{ segment: { text: 'Something happened' }, groundingChunkIndices: [0] }],
  });
  assert.equal(items[0].source.title, 'news.example');
});

test('items already used by a recent trend pack are dropped', () => {
  const items = [item(1, 'Konut kredisi faizleri yüzde iki düştü'), item(2, 'Yeni tapu harcı düzenlemesi açıklandı')];
  const kept = dropUsedTrendItems(items, ['Konut kredisi faizleri yüzde iki düştü bu hafta']);
  assert.deepEqual(kept.map((i) => i.index), [2]);
});

test('the ideas prompt lists the numbered items and the no-claims rule', () => {
  const prompt = buildTrendIdeasPrompt([item(3, 'Kredi faizleri düştü')]);
  assert.match(prompt, /3\. Kredi faizleri düştü \(Kaynak\)/);
  assert.match(prompt, /tested, measured or verified/);
  assert.match(prompt, /hashtags/);
});

test('trend ideas must point at a known item and a valid angle', () => {
  const items = [item(1, 'Kredi faizleri düştü')];
  const ideas = parseTrendIdeasResponse(
    {
      ideas: [
        { angle: 'how-to', core: 'Müşteriye faizi anlat', item: 1 },
        { angle: 'how-to', core: 'Bilinmeyen kaynak', item: 9 },
        { angle: 'nope', core: 'Geçersiz açı', item: 1 },
        { angle: 'how-to', core: '  ', item: 1 },
      ],
    },
    items,
  );
  assert.deepEqual(ideas, [
    {
      angle: 'how-to',
      core: 'Müşteriye faizi anlat',
      source: { title: 'Kaynak', url: 'https://example.com/1', domain: 'example.com', topic: 'Kredi faizleri düştü' },
    },
  ]);
  assert.deepEqual(parseTrendIdeasResponse(null, items), []);
});

test('a support whose text includes the date prefix still matches its line', () => {
  const items = parseTrendItems('1. [2026-12-21] Anthropic released Claude Code 2.1.354.', {
    groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/x', title: 'claudeupdates.dev' } }],
    groundingSupports: [{ segment: { text: '[2026-12-21] Anthropic released Claude Code 2.1.354' }, groundingChunkIndices: [0] }],
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].summary, 'Anthropic released Claude Code 2.1.354.');
  assert.equal(items[0].source.title, 'claudeupdates.dev');
});
