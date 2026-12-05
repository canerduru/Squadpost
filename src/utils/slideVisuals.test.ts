import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ensureCoverTemplate,
  itemsToProofLines,
  mergeSharpenedSlides,
  splitExampleMarker,
  proofLinesToItems,
  resolveSlideVisual,
} from './slideVisuals';
import type { CarouselSlide } from '../types/content';

const base = (patch: Partial<CarouselSlide> = {}): CarouselSlide => ({
  id: 's1',
  slideNumber: 1,
  role: 'body',
  headline: 'Başlık',
  body: 'Gövde',
  footerNote: 'Not',
  ...patch,
});

test('resolveSlideVisual keeps a valid chat and clips long fields', () => {
  const slide = resolveSlideVisual(
    base({
      archetype: 'chat',
      proofData: {
        chatItems: [
          { who: 'Danışman A ve uzun bir unvan burada', text: 'Sahibi bunu istiyor', value: '8,4M ₺' },
          { who: 'Danışman B', text: 'Son fiyat bu' },
          { who: '', text: 'kimsiz satır atılır' },
          { who: 'C', text: 'üç' },
          { who: 'D', text: 'dört' },
          { who: 'E', text: 'beş fazla' },
        ],
      },
    }),
  );
  assert.equal(slide.archetype, 'chat');
  assert.equal(slide.proofData?.chatItems?.length, 4);
  assert.ok((slide.proofData?.chatItems?.[0].who.length ?? 99) <= 18);
  assert.equal(slide.proofData?.chatItems?.[1].value, undefined);
});

test('resolveSlideVisual drops templates with missing data', () => {
  const oneChat = resolveSlideVisual(base({ archetype: 'chat', proofData: { chatItems: [{ who: 'A', text: 'x' }] } }));
  assert.equal(oneChat.archetype, undefined);
  assert.equal(oneChat.proofData, undefined);
  assert.equal(resolveSlideVisual(base({ archetype: 'steps', proofData: { steps: [{ title: 'a' }, { title: 'b' }] } })).archetype, undefined);
  assert.equal(resolveSlideVisual(base({ archetype: 'metric-proof', proofData: { metricValue: '  ' } })).archetype, undefined);
  assert.equal(resolveSlideVisual(base({ archetype: 'before-after', proofData: { beforeText: 'x' } })).archetype, undefined);
  assert.equal(resolveSlideVisual(base({ archetype: 'quote', headline: '  ' })).archetype, undefined);
  assert.equal(resolveSlideVisual(base({ archetype: 'none' as never })).archetype, undefined);
  assert.equal(resolveSlideVisual(base({ archetype: 'split' })).archetype, undefined);
});

test('resolveSlideVisual keeps valid steps, metric, before-after, quote and poster', () => {
  const steps = resolveSlideVisual(
    base({ archetype: 'steps', proofData: { steps: [{ title: 'Bir' }, { title: 'İki', detail: 'açıklama' }, { title: 'Üç' }] } }),
  );
  assert.equal(steps.proofData?.steps?.length, 3);
  assert.equal(steps.proofData?.steps?.[0].detail, undefined);
  assert.equal(resolveSlideVisual(base({ archetype: 'metric-proof', proofData: { metricValue: '3' } })).archetype, 'metric-proof');
  assert.equal(
    resolveSlideVisual(base({ archetype: 'before-after', proofData: { beforeText: 'a', afterText: 'b' } })).archetype,
    'before-after',
  );
  assert.equal(resolveSlideVisual(base({ archetype: 'quote' })).archetype, 'quote');
  assert.equal(resolveSlideVisual(base({ archetype: 'poster' })).archetype, 'poster');
});

test('resolveSlideVisual strips example markers and non-numeric values from chat items', () => {
  const resolved = resolveSlideVisual(
    base({
      archetype: 'chat',
      proofData: {
        chatItems: [
          { who: 'Danışman A (Örnek)', text: 'Kadıköy 3+1 satılık 8.5M ₺', value: '8.5M ₺ (Örnek)' },
          { who: 'B', text: 'Alıcım hazır', value: 'Örnek Mesaj' },
          { who: 'C', text: 'Örneğin bu daire' },
        ],
      },
    }),
  );
  assert.deepEqual(resolved.proofData?.chatItems, [
    { who: 'Danışman A', text: 'Kadıköy 3+1 satılık', value: '8.5M ₺' },
    { who: 'B', text: 'Alıcım hazır' },
    { who: 'C', text: 'Örneğin bu daire' },
  ]);
});

test('resolveSlideVisual strips numbering from step titles', () => {
  const resolved = resolveSlideVisual(
    base({
      archetype: 'steps',
      proofData: { steps: [{ title: '1. Yetki Doğrulaması' }, { title: '2) Fiyat' }, { title: '3 - Komisyon' }] },
    }),
  );
  assert.deepEqual(
    resolved.proofData?.steps?.map((step) => step.title),
    ['Yetki Doğrulaması', 'Fiyat', 'Komisyon'],
  );
});

test('ensureCoverTemplate turns a template-less cover into a quote and leaves others alone', () => {
  const slides = [base({ role: 'cover' }), base({ id: 's2', slideNumber: 2 })];
  const out = ensureCoverTemplate(slides);
  assert.equal(out[0].archetype, 'quote');
  assert.equal(out[1].archetype, undefined);
  const chatCover = base({ role: 'cover', archetype: 'before-after', proofData: { beforeText: 'a', afterText: 'b' } });
  assert.equal(ensureCoverTemplate([chatCover])[0].archetype, 'before-after');
  assert.deepEqual(ensureCoverTemplate([]), []);
});

test('splitExampleMarker separates the label from the value', () => {
  assert.deepEqual(splitExampleMarker('%57 (Örnek)'), { text: '%57', isExample: true });
  assert.deepEqual(splitExampleMarker('12 gün'), { text: '12 gün', isExample: false });
});

test('proof lines round-trip for chat and steps', () => {
  const chat = proofLinesToItems('chat', 'Danışman A | Sahibi bunu istiyor | 8,4M ₺\n\n Danışman B | Son fiyat bu \nC | metin | ek | parça');
  assert.deepEqual(chat.chatItems, [
    { who: 'Danışman A', text: 'Sahibi bunu istiyor', value: '8,4M ₺' },
    { who: 'Danışman B', text: 'Son fiyat bu' },
    { who: 'C', text: 'metin', value: 'ek | parça' },
  ]);
  assert.equal(
    itemsToProofLines('chat', { chatItems: chat.chatItems }),
    'Danışman A | Sahibi bunu istiyor | 8,4M ₺\nDanışman B | Son fiyat bu\nC | metin | ek | parça',
  );
  const steps = proofLinesToItems('steps', 'Yetki kimde? | Belge numarasını iste\nFiyat teyidi');
  assert.deepEqual(steps.steps, [{ title: 'Yetki kimde?', detail: 'Belge numarasını iste' }, { title: 'Fiyat teyidi' }]);
  assert.equal(itemsToProofLines('steps', { steps: steps.steps }), 'Yetki kimde? | Belge numarasını iste\nFiyat teyidi');
  assert.equal(itemsToProofLines('chat', undefined), '');
});

test('mergeSharpenedSlides takes new text and keeps visual fields', () => {
  const original: CarouselSlide[] = [
    base({ id: 'a', archetype: 'chat', proofData: { chatItems: [{ who: 'A', text: 'x' }, { who: 'B', text: 'y' }] }, mediaPath: 'renders/x.jpg', mediaPublicUrl: '/renders/x.jpg', visualPrompt: 'p' }),
    base({ id: 'b', slideNumber: 2, role: 'cta' }),
  ];
  const merged = mergeSharpenedSlides(original, [
    { headline: 'Yeni başlık', body: 'Yeni gövde', footerNote: 'Yeni not', role: 'cover' },
    { headline: 'Son', body: '', footerNote: '' },
    { headline: 'Fazladan', body: '', footerNote: '' },
  ]);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].id, 'a');
  assert.equal(merged[0].headline, 'Yeni başlık');
  assert.equal(merged[0].role, 'cover');
  assert.equal(merged[0].archetype, 'chat');
  assert.equal(merged[0].mediaPublicUrl, '/renders/x.jpg');
  assert.equal(merged[0].visualPrompt, 'p');
  assert.equal(merged[1].role, 'cta');
  assert.equal(merged[2].slideNumber, 3);
  assert.equal(merged[2].role, 'cta');
  assert.match(merged[2].id, /^slide-sharp-/);
});
