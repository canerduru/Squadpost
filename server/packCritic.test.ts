import test from 'node:test';
import assert from 'node:assert/strict';
import {
  averageScore,
  buildCriticPrompt,
  buildRevisionNotes,
  needsRevision,
  parseCriticResponse,
  runQualityGate,
} from './packCritic.ts';

const scores = { hook: 4, specificity: 4, value: 4, shareability: 4, notes: [] as string[] };

test('eleştirmen prompt’u puan tanımlarını, kitleyi ve ham notu içerir', () => {
  const prompt = buildCriticPrompt({
    brandName: 'Evliyo',
    niche: 'Emlak',
    targetAudience: 'Emlak danışmanları',
    language: 'TR',
    sourceInput: 'Aynı villa 6 grupta 4 fiyatla dolaştı.',
    packText: 'X ana post: Merhaba',
  });
  for (const part of ['hook', 'specificity', 'value', 'shareability', 'Emlak danışmanları', '6 grupta', 'X ana post: Merhaba', 'Turkish']) {
    assert.ok(prompt.includes(part), part);
  }
});

test('parse geçersiz yanıtı reddeder, puanları 1–5’e sıkıştırır, notları 3’e keser', () => {
  assert.equal(parseCriticResponse(null), null);
  assert.equal(parseCriticResponse({ hook: 'x' }), null);
  const parsed = parseCriticResponse({
    hook: 9,
    specificity: 0,
    value: 3.6,
    shareability: 2,
    notes: ['  bir  ', '', 'iki', 'üç', 'dört', 5],
  });
  assert.deepEqual(parsed, { hook: 5, specificity: 1, value: 4, shareability: 2, notes: ['bir', 'iki', 'üç'] });
});

test('needsRevision yalnızca bir puan 3’ün altındayken true', () => {
  assert.equal(needsRevision(scores), false);
  assert.equal(needsRevision({ ...scores, value: 3 }), false);
  assert.equal(needsRevision({ ...scores, shareability: 2 }), true);
});

test('averageScore bir ondalığa yuvarlar', () => {
  assert.equal(averageScore({ hook: 4, specificity: 5, value: 4, shareability: 4 }), 4.3);
});

test('buildRevisionNotes notları editör talimatına çevirir', () => {
  const text = buildRevisionNotes(['Kancayı somutlaştır', 'Rakam ekle']);
  assert.match(text, /EDITOR NOTES/);
  assert.match(text, /- Kancayı somutlaştır\n- Rakam ekle/);
});

test('kapı: iyi paket bir kez puanlanır, yeniden yazılmaz', async () => {
  let generated = 0;
  const result = await runQualityGate({
    generate: async () => ({ id: ++generated }),
    critique: async () => scores,
  });
  assert.equal(generated, 1);
  assert.deepEqual(result.pack, { id: 1 });
  assert.deepEqual(result.quality, { ...scores, revised: false });
});

test('kapı: zayıf paket notlarla bir kez yeniden yazılır ve yeniden puanlanır', async () => {
  const notesSeen: Array<string[] | undefined> = [];
  const critiques = [
    { ...scores, hook: 2, notes: ['Kanca muğlak'] },
    { ...scores, hook: 2, notes: ['Hâlâ muğlak'] },
  ];
  const result = await runQualityGate({
    generate: async (notes) => {
      notesSeen.push(notes);
      return { id: notesSeen.length };
    },
    critique: async () => critiques.shift()!,
  });
  assert.deepEqual(notesSeen, [undefined, ['Kanca muğlak']]);
  assert.deepEqual(result.pack, { id: 2 });
  assert.equal(result.quality?.revised, true);
  assert.deepEqual(result.quality?.notes, ['Hâlâ muğlak']);
});

test('kapı: eleştirmen hatası paketi puansız geçirir', async () => {
  const result = await runQualityGate({
    generate: async () => ({ id: 1 }),
    critique: async () => {
      throw new Error('boom');
    },
  });
  assert.deepEqual(result, { pack: { id: 1 }, quality: undefined });
});

test('kapı: yeniden yazım hatası ilk paketi ve ilk puanı korur', async () => {
  let calls = 0;
  const weak = { ...scores, value: 1, notes: ['Değer yok'] };
  const result = await runQualityGate({
    generate: async () => {
      calls += 1;
      if (calls === 2) throw new Error('rate limit');
      return { id: calls };
    },
    critique: async () => weak,
  });
  assert.deepEqual(result.pack, { id: 1 });
  assert.deepEqual(result.quality, { ...weak, revised: false });
});

test('kapı: yeniden yazılmış paketin eleştirisi hata verirse yeni paket puansız döner', async () => {
  let critiqueCalls = 0;
  const result = await runQualityGate({
    generate: async (notes) => ({ id: notes ? 2 : 1 }),
    critique: async () => {
      critiqueCalls += 1;
      if (critiqueCalls === 2) throw new Error('boom');
      return { ...scores, hook: 1, notes: ['x'] };
    },
  });
  assert.deepEqual(result.pack, { id: 2 });
  assert.equal(result.quality, undefined);
});
