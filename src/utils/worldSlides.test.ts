import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCarouselSlideHtml } from './worldSlides';
import { hexLuminance } from './studioHelpers';
import { SEED_BRANDS } from '../data/seedData';
import type { BrandProfile, CarouselSlide, VisualFamily } from '../types/content';

const brandWith = (family: VisualFamily | null, status: 'draft' | 'approved' = 'approved'): BrandProfile => ({
  ...SEED_BRANDS[0],
  outputLanguage: 'TR',
  ...(family
    ? {
        visualWorld: {
          family,
          motif: 'm',
          materials: '',
          lighting: '',
          palette: '',
          peopleRule: 'none',
          allowScreens: false,
          status,
          library: [],
        },
      }
    : {}),
});

const slide = (patch: Partial<CarouselSlide> = {}): CarouselSlide => ({
  id: 's1',
  slideNumber: 1,
  role: 'cover',
  headline: 'Yola çıkmadan önce tam kontrol.',
  body: 'AI ajanları yakında iş başında.',
  footerNote: '',
  eyebrow: 'acme v2',
  emphasis: 'tam kontrol',
  ...patch,
});

const render = (family: VisualFamily | null, patch: Partial<CarouselSlide> = {}, image?: string) =>
  buildCarouselSlideHtml({
    slide: slide(patch),
    index: patch.slideNumber ? patch.slideNumber - 1 : 0,
    totalSlides: 4,
    brand: brandWith(family),
    stepPrefix: 'ADIM',
    slideImageDataUri: image,
  });

test('brands without an approved world keep the existing layout', () => {
  assert.doesNotMatch(render(null), /class="world /);
  assert.match(render('cinematic-3d'), /class="world family-cinematic-3d/);
});

test('a draft world keeps the existing layout', () => {
  const html = buildCarouselSlideHtml({
    slide: slide(),
    index: 0,
    totalSlides: 4,
    brand: brandWith('cinematic-3d', 'draft'),
    stepPrefix: 'ADIM',
  });
  assert.doesNotMatch(html, /class="world /);
});

test('world cover shows image, eyebrow, emphasis and counter', () => {
  const html = render('tactile-craft', {}, 'data:image/png;base64,AAA');
  assert.match(html, /<img class="bg" src="data:image\/png;base64,AAA"/);
  assert.match(html, /ACME V2/);
  assert.match(html, /Yola çıkmadan önce <span class="em">tam kontrol<\/span>\./);
  assert.match(html, /01 \/ 04/);
});

test('image worlds keep white text on a dark stage when a light-bg brand slide has no image', () => {
  for (const family of ['cinematic-3d', 'editorial-photo'] as const) {
    const brand = brandWith(family);
    const html = buildCarouselSlideHtml({
      slide: slide(),
      index: 0,
      totalSlides: 4,
      brand: { ...brand, visualKit: { ...brand.visualKit, bgColor: '#F8FAFC' } },
      stepPrefix: 'ADIM',
    });
    const stage = html.match(/html, body \{[^}]*background: (#[0-9A-Fa-f]{6})/)?.[1];
    assert.ok(stage, 'stage background color');
    assert.notEqual(stage.toUpperCase(), '#F8FAFC');
    assert.ok(hexLuminance(stage) < 0.35, `${stage} should be dark`);
    assert.match(html, /\.world \{[^}]*color: #FFFFFF;/);
  }
});

test('typographic family never renders an image', () => {
  assert.doesNotMatch(render('typographic', {}, 'data:image/png;base64,AAA'), /<img class="bg"/);
});

test('world chat and steps slides render themed components and escape text', () => {
  const chat = render('cinematic-3d', {
    slideNumber: 2,
    role: 'body',
    archetype: 'chat',
    headline: 'Kim ne dedi?',
    proofData: { chatItems: [{ who: 'A', text: '<b>Merhaba</b>' }, { who: 'B', text: 'Selam' }] },
  });
  assert.match(chat, /class="panel bubble"/);
  assert.match(chat, /&lt;b&gt;Merhaba&lt;\/b&gt;/);
  assert.match(chat, /ÖRNEK/);
  const steps = render('editorial-photo', {
    slideNumber: 2,
    role: 'body',
    archetype: 'steps',
    headline: 'Üç adım',
    proofData: { steps: [{ title: 'Bir' }, { title: 'İki' }, { title: 'Üç' }] },
  });
  assert.match(steps, /class="panel step"/);
});

test('world metric without a label shows the slide body inside the panel', () => {
  const html = render('cinematic-3d', {
    slideNumber: 2,
    role: 'body',
    archetype: 'metric-proof',
    headline: 'Eşit şartlar',
    body: 'Herkesin günde bir yakıt hakkı var.',
    proofData: { metricValue: '1' },
  });
  assert.match(html, /class="metric-label">Herkesin günde bir yakıt hakkı var\.</);
});

test('a light logo gets a dark chip so it stays visible', () => {
  const html = (logoTone?: 'light' | 'dark') =>
    buildCarouselSlideHtml({
      slide: slide({ slideNumber: 2, role: 'body' }),
      index: 1,
      totalSlides: 4,
      brand: brandWith('editorial-photo'),
      stepPrefix: 'ADIM',
      logoDataUri: 'data:image/png;base64,AAAA',
      logoTone,
    });
  assert.match(html('light'), /class="logo chip chip-dark"/);
  assert.match(html('dark'), /class="logo chip"/);
  assert.match(html(), /class="logo chip"/);
});

test('photo and craft worlds put the slide counter on its own dark chip', () => {
  for (const family of ['editorial-photo', 'tactile-craft'] as const) {
    const html = render(family, {}, 'data:image/png;base64,AAA');
    assert.match(html, /<span class="counter-chip"><span class="counter">01 \/ 04<\/span><\/span>/, family);
  }
  assert.doesNotMatch(render('cinematic-3d', {}, 'data:image/png;base64,AAA'), /<span class="counter-chip">/);
});
