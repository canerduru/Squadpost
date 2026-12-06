import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPackReviewText, buildReviewPrompt, mergeReviewIssues, parseReviewResponse } from './publishReview';
import type { ContentPack } from '../types/content';

const pack = (patch: Partial<ContentPack> = {}): ContentPack => ({
  id: 'p1',
  brandId: 'b1',
  title: 'T',
  sourceType: 'text',
  sourceInput: 'Ham not: v2 yakında.',
  status: 'draft',
  createdAt: '2026-12-05T00:00:00.000Z',
  updatedAt: '2026-12-05T00:00:00.000Z',
  formats: { xPost: true, carousel: true, reels: true },
  xPost: { mainPost: 'Ana post metni', thread: ['Flood bir'], bioOrReplyNote: '' },
  carousel: {
    caption: 'IG açıklaması',
    slides: [
      { id: 's1', slideNumber: 1, headline: 'Kapak başlığı', body: 'Kapak gövdesi', footerNote: 'Not', eyebrow: 'ETİKET' },
      {
        id: 's2',
        slideNumber: 2,
        headline: 'Adımlar',
        body: '',
        footerNote: '',
        proofData: {
          steps: [{ title: 'Birinci adım', detail: 'Açıklama' }],
          chatItems: [{ who: 'Ajan', text: 'Merhaba' }],
          metricValue: '%57',
        },
      },
    ],
  },
  reels: {
    hookTitle: 'Kanca',
    ttsModel: 'm',
    ttsVoiceLabel: 'v',
    caption: 'Reels açıklaması',
    aspectRatio: '9:16',
    targetDurationSec: 25,
    scenes: [
      { id: 'r1', sceneNumber: 1, startSec: 0, endSec: 5, type: 'kinetic_title', onScreenText: 'Ekran yazısı', voiceover: 'Seslendirme metni' },
    ],
  },
  ...patch,
});

test('buildPackReviewText labels every text a reader will see, including eyebrow and slide components', () => {
  const text = buildPackReviewText(pack());
  for (const expected of [
    'X ana post: Ana post metni',
    'X flood 2: Flood bir',
    'Slayt 1 etiket: ETİKET',
    'Slayt 1 başlık: Kapak başlığı',
    'Slayt 2 adım 1: Birinci adım — Açıklama',
    'Slayt 2 mesaj 1: Ajan: Merhaba',
    'Slayt 2 rakam: %57',
    'IG açıklaması: IG açıklaması',
    'Reels sahne 1 seslendirme: Seslendirme metni',
    'Reels sahne 1 ekran yazısı: Ekran yazısı',
  ]) {
    assert.ok(text.includes(expected), `missing line: ${expected}`);
  }
});

test('buildPackReviewText skips formats the pack does not have', () => {
  const text = buildPackReviewText(pack({ carousel: undefined, reels: undefined }));
  assert.ok(text.includes('X ana post'));
  assert.ok(!text.includes('Slayt'));
  assert.ok(!text.includes('Reels'));
});

test('parseReviewResponse keeps valid issues, trims fields and caps the list at 8', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({
    kind: 'typo',
    location: `Slayt ${i}`,
    quote: ' Topluluğın ',
    suggestion: ' Topluluğun ',
  }));
  const issues = parseReviewResponse({
    issues: [
      { kind: 'unsupported', location: 'X ana post', quote: 'v2 15 Aralık', suggestion: '' },
      { kind: 'bogus', location: 'x', quote: 'y', suggestion: 'z' },
      { kind: 'typo', location: '  ', quote: 'y', suggestion: 'z' },
      { kind: 'typo', location: 'x', quote: '', suggestion: 'z' },
      ...many,
    ],
  });
  assert.equal(issues.length, 8);
  assert.deepEqual(issues[0], { kind: 'unsupported', location: 'X ana post', quote: 'v2 15 Aralık', suggestion: '' });
  assert.deepEqual(issues[1], { kind: 'typo', location: 'Slayt 0', quote: 'Topluluğın', suggestion: 'Topluluğun' });
  assert.deepEqual(parseReviewResponse(null), []);
  assert.deepEqual(parseReviewResponse({ issues: 'nope' }), []);
});

test('buildReviewPrompt names the sources of truth and the two issue kinds', () => {
  const prompt = buildReviewPrompt({
    voiceMarkdown: '# Ses rehberi\nFırlat v2 yakında.',
    examplePosts: ['Örnek post bir'],
    sourceInput: 'Ham not: v2 yakında.',
    packText: 'X ana post: Merhaba',
    language: 'TR',
  });
  assert.match(prompt, /Fırlat v2 yakında/);
  assert.match(prompt, /Örnek post bir/);
  assert.match(prompt, /Ham not: v2 yakında/);
  assert.match(prompt, /X ana post: Merhaba/);
  assert.match(prompt, /"typo"/);
  assert.match(prompt, /"unsupported"/);
  assert.match(prompt, /at most 8/);
  assert.match(prompt, /example|örnek/i);
});

test('review prompt tells the model to ignore the location labels', () => {
  const prompt = buildReviewPrompt({
    voiceMarkdown: 'v',
    examplePosts: [],
    sourceInput: '',
    packText: 'X ana post: Merhaba',
    language: 'TR',
  });
  assert.match(prompt, /never report the location labels/i);
});

test('parseReviewResponse drops suggestions that only change letter case', () => {
  const issues = parseReviewResponse({
    issues: [
      { kind: 'typo', location: 'Slayt 1 başlık', quote: 'Fotoğraf Mı Sunum', suggestion: 'Fotoğraf mı Sunum' },
      { kind: 'typo', location: 'X ana post', quote: 'Topluluğın', suggestion: 'Topluluğun' },
    ],
  });
  assert.deepEqual(issues.map((i) => i.quote), ['Topluluğın']);
});

test('mergeReviewIssues unions two passes without duplicates and caps at 8', () => {
  const issue = (quote: string) => ({ kind: 'typo' as const, location: 'X ana post', quote, suggestion: 'x' });
  const merged = mergeReviewIssues(
    [issue('a'), issue('b')],
    [issue('B'), ...Array.from({ length: 9 }, (_, i) => issue(`n${i}`))],
  );
  assert.equal(merged.length, 8);
  assert.equal(merged.filter((i) => i.quote.toLowerCase() === 'b').length, 1);
});
