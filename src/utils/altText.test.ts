import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAltTextMarkdown, slideAltText } from './altText';
import type { CarouselSlide } from '../types/content';

const base: CarouselSlide = { id: 's1', slideNumber: 1, headline: '', body: '', footerNote: '01 / niche' };

test('slideAltText prefers the founder-written alt text', () => {
  assert.equal(
    slideAltText({ ...base, headline: 'Ship faster', altText: '  A chart of build times dropping.  ' }),
    'A chart of build times dropping.',
  );
});

test('slideAltText ignores whitespace-only alt text and derives from the copy', () => {
  assert.equal(
    slideAltText({ ...base, headline: 'Ship faster', body: 'Cut builds from 9 to 2 minutes', altText: '   ' }),
    'Ship faster. Cut builds from 9 to 2 minutes.',
  );
});

test('slideAltText keeps existing end punctuation and never uses the footer', () => {
  assert.equal(
    slideAltText({ ...base, headline: 'Why wait?', body: 'Start today!' }),
    'Why wait? Start today!',
  );
});

test('slideAltText reads the proof data of the slide template', () => {
  const steps = [{ title: 'Upload', detail: 'drop the photos' }, { title: 'Review' }, { title: 'Publish' }];
  assert.equal(
    slideAltText({ ...base, headline: 'Three steps', archetype: 'steps', proofData: { steps } }),
    'Three steps. 1. Upload: drop the photos. 2. Review. 3. Publish.',
  );
  assert.equal(
    slideAltText({ ...base, archetype: 'metric-proof', proofData: { metricValue: '4x', metricLabel: 'more replies' } }),
    '4x more replies.',
  );
  assert.equal(
    slideAltText({
      ...base,
      archetype: 'before-after',
      proofData: { beforeLabel: 'Before', beforeText: '2 hours', afterText: '10 minutes' },
    }),
    'Before: 2 hours. 10 minutes.',
  );
  assert.equal(
    slideAltText({
      ...base,
      archetype: 'chat',
      proofData: { chatItems: [{ who: 'Client', text: 'Looks great' }, { who: 'Me', text: 'Thanks' }] },
    }),
    'Looks great. Thanks.',
  );
});

test('slideAltText describes what the render shows, not leftover or clipped-away proof data', () => {
  const steps = Array.from({ length: 6 }, (_, idx) => ({ title: `Step ${idx + 1}` }));
  assert.equal(
    slideAltText({ ...base, headline: 'Six steps', archetype: 'steps', proofData: { steps } }),
    'Six steps. 1. Step 1. 2. Step 2. 3. Step 3. 4. Step 4. 5. Step 5.',
    'the render shows at most 5 steps',
  );
  assert.equal(
    slideAltText({ ...base, headline: 'Switched to a quote', archetype: 'quote', proofData: { steps } }),
    'Switched to a quote.',
    'proof data left from an earlier template is not rendered',
  );
  assert.equal(
    slideAltText({
      ...base,
      headline: 'Too few steps',
      archetype: 'steps',
      proofData: { steps: [{ title: 'Only one' }] },
    }),
    'Too few steps.',
    'below the threshold the render drops the visual',
  );
});

test('slideAltText returns an empty string for a slide without copy', () => {
  assert.equal(slideAltText(base), '');
});

test('buildAltTextMarkdown lists each slide with its file name', () => {
  const slides: CarouselSlide[] = [
    { ...base, headline: 'Ship faster' },
    { ...base, id: 's2', slideNumber: 2, headline: 'Done', altText: 'Custom text.' },
  ];
  assert.equal(
    buildAltTextMarkdown(slides, ['slide-01.jpg', 'slide-02.jpg']),
    '# Alt text\n\n1. slide-01.jpg — Ship faster.\n2. slide-02.jpg — Custom text.\n',
  );
  assert.equal(buildAltTextMarkdown([{ ...base, headline: 'Solo' }], []), '# Alt text\n\n1. Solo.\n');
});
