import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addReelsScene,
  buildSlidePlaywrightHtml,
  buildXCardPlaywrightHtml,
  duplicateBrandProfile,
  estimateImageBatchUsd,
  estimatePackCost,
  formatXPostForClipboard,
  getDefaultScheduleInputValue,
  getWeeklyBrandCoverage,
  isValidHex6,
  removeReelsScene,
  reorderReelsScenes,
  reorderSlides,
  resolveCarouselShowLogo,
  resolveReelsShowLogo,
  resolveSlideRole,
  safeColorInputValue,
  validateAndParseBrandJson,
} from './studioHelpers';
import type { BrandProfile, CarouselSlide, ContentPack, ReelsScene, XPost } from '../types/content';

test('reorderSlides moves slides left/right and renumbers slideNumber sequentially', () => {
  const slides: CarouselSlide[] = [
    { id: 's1', slideNumber: 1, headline: 'First', body: 'A', footerNote: '1' },
    { id: 's2', slideNumber: 2, headline: 'Second', body: 'B', footerNote: '2' },
    { id: 's3', slideNumber: 3, headline: 'Third', body: 'C', footerNote: '3' },
  ];

  const movedRight = reorderSlides(slides, 0, 'right');
  assert.equal(movedRight.nextIndex, 1);
  assert.deepEqual(
    movedRight.slides.map((s) => [s.id, s.slideNumber]),
    [
      ['s2', 1],
      ['s1', 2],
      ['s3', 3],
    ],
  );

  const movedLeft = reorderSlides(movedRight.slides, 2, 'left');
  assert.equal(movedLeft.nextIndex, 1);
  assert.deepEqual(
    movedLeft.slides.map((s) => [s.id, s.slideNumber]),
    [
      ['s2', 1],
      ['s3', 2],
      ['s1', 3],
    ],
  );

  // Out-of-bounds move is a no-op
  const noop = reorderSlides(slides, 0, 'left');
  assert.equal(noop.nextIndex, 0);
  assert.equal(noop.slides[0].id, 's1');
});

test('addReelsScene and removeReelsScene maintain sequential numbering and minimum 1 scene', () => {
  const initial: ReelsScene[] = [
    {
      id: 'sc-1',
      sceneNumber: 1,
      startSec: 0,
      endSec: 5,
      type: 'ai_broll_hook',
      onScreenText: 'Hook',
      voiceover: 'Opening line.',
    },
  ];

  // Cannot delete when only 1 scene remains
  assert.equal(removeReelsScene(initial, 0).length, 1);

  const added = addReelsScene(
    initial,
    { onScreenText: 'Point 2', voiceover: 'Second voiceover.' },
    () => 'sc-2',
  );
  assert.equal(added.length, 2);
  assert.equal(added[1].sceneNumber, 2);
  assert.equal(added[1].startSec, 5);
  assert.equal(added[1].endSec, 10);

  const afterRemove = removeReelsScene(added, 0);
  assert.equal(afterRemove.length, 1);
  assert.equal(afterRemove[0].id, 'sc-2');
  assert.equal(afterRemove[0].sceneNumber, 1);
});

test('formatXPostForClipboard combines main post and non-empty thread replies cleanly', () => {
  const text = formatXPostForClipboard({
    mainPost: 'Main insight without links.',
    thread: ['Follow-up 1', '   ', 'Follow-up 2'],
    bioOrReplyNote: 'https://example.com',
  });
  assert.equal(text, 'Main insight without links.\n\nFollow-up 1\n\nFollow-up 2');
});

test('getDefaultScheduleInputValue returns tomorrow at 10:00 in datetime-local format', () => {
  const base = new Date(2026, 4, 15, 16, 45, 0); // May 15, 2026 16:45
  assert.equal(getDefaultScheduleInputValue(base), '2026-05-16T10:00');
});

test('safeColorInputValue guards partial hex codes with fallback', () => {
  assert.equal(isValidHex6('#2563EB'), true);
  assert.equal(isValidHex6('#256'), false);
  assert.equal(safeColorInputValue('#059669'), '#059669');
  assert.equal(safeColorInputValue('#25'), '#111111');
  assert.equal(safeColorInputValue('invalid', '#000000'), '#000000');
});

test('validateAndParseBrandJson validates valid Brand-as-Code JSON and rejects invalid input', () => {
  const invalidJson = validateAndParseBrandJson('{ bad json');
  assert.equal(invalidJson.ok, false);
  if (!invalidJson.ok) assert.equal(invalidJson.errorCode, 'invalid_json');

  const invalidSchema = validateAndParseBrandJson(JSON.stringify({ name: 'Incomplete' }));
  assert.equal(invalidSchema.ok, false);
  if (!invalidSchema.ok) assert.equal(invalidSchema.errorCode, 'invalid_schema');

  const validRaw = JSON.stringify({
    id: 'brand-saas-01',
    name: 'Imported SaaS Brand',
    niche: 'Developer Tools',
    targetAudience: 'Founders',
    accentColor: '#2563EB',
    outputLanguage: 'TR',
    voiceMarkdown: '# Voice\n- Direct.',
    forbiddenWords: ['delve'],
    examplePosts: ['Post 1'],
    visualKit: {
      bgColor: '#111111',
      surfaceColor: '#1C1C1C',
      textColor: '#FAFAFA',
      accentColor: '#2563EB',
      fontStyle: 'tech-mono',
      carouselTemplate: 'data-card',
    },
    socialAccounts: {
      xHandle: '@imported',
      instagramHandle: '',
      zernioXAccountId: '',
      zernioIgAccountId: '',
    },
  });

  // Existing ID collision generates a fresh unique ID
  const imported = validateAndParseBrandJson(validRaw, ['brand-saas-01']);
  assert.equal(imported.ok, true);
  if (imported.ok) {
    assert.notEqual(imported.brand.id, 'brand-saas-01');
    assert.equal(imported.brand.name, 'Imported SaaS Brand');
    assert.equal(imported.brand.outputLanguage, 'TR');
    assert.equal(imported.brand.visualKit.bgColor, '#111111');
    assert.equal(imported.brand.visualKit.carouselTemplate, 'data-card');
  }
});

test('resolveSlideRole falls back to cover/body/cta by index while honoring explicit role', () => {
  assert.equal(resolveSlideRole({}, 0, 5), 'cover');
  assert.equal(resolveSlideRole({}, 2, 5), 'body');
  assert.equal(resolveSlideRole({}, 4, 5), 'cta');
  assert.equal(resolveSlideRole({ role: 'cta' }, 0, 5), 'cta');
  assert.equal(resolveSlideRole({ role: 'body' }, 4, 5), 'body');
  assert.equal(resolveSlideRole({}, 0, 1), 'cover');
});

test('buildSlidePlaywrightHtml produces self-contained 1080x1350 HTML with escaped copy', () => {
  const brand: BrandProfile = {
    id: 'b1',
    name: 'Acme <Labs>',
    niche: 'SaaS',
    targetAudience: 'Founders',
    accentColor: '#2563EB',
    outputLanguage: 'EN',
    voiceMarkdown: '# Voice',
    forbiddenWords: [],
    examplePosts: [],
    visualKit: {
      bgColor: '#111111',
      surfaceColor: '#1E1E1E',
      textColor: '#FAFAFA',
      accentColor: '#2563EB',
      fontStyle: 'editorial',
      carouselTemplate: 'data-card',
    },
    socialAccounts: {
      xHandle: '',
      instagramHandle: 'acmelabs',
      zernioXAccountId: '',
      zernioIgAccountId: '',
    },
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const slide: CarouselSlide = {
    id: 's1',
    slideNumber: 1,
    role: 'cover',
    headline: 'Cut latency < 40ms',
    body: 'Real engineering trade-offs.',
    footerNote: 'Read on',
  };

  const html = buildSlidePlaywrightHtml({
    slide,
    index: 0,
    totalSlides: 5,
    brand,
    stepPrefix: 'STEP',
  });
  assert.ok(html.includes('width: 1080px;'));
  assert.ok(html.includes('height: 1350px;'));
  assert.ok(html.includes('Cut latency &lt; 40ms'));
  assert.ok(html.includes('Acme &lt;Labs&gt;'));
  assert.ok(html.includes('color-mix(in srgb, currentColor 12%, transparent)'));
  for (const family of ['DM Sans', 'Plus Jakarta Sans', 'Fraunces', 'JetBrains Mono']) {
    assert.ok(html.includes(`font-family:'${family}'`), family);
  }
  assert.ok(!html.includes('fonts.googleapis.com'));
  assert.ok(html.includes("'Fraunces', Georgia, serif"));

  const modernHtml = buildSlidePlaywrightHtml({
    slide,
    index: 0,
    totalSlides: 5,
    brand: {
      ...brand,
      visualKit: {
        ...brand.visualKit,
        fontStyle: 'modern-sans',
        bgColor: 'red; background-image:url(x)',
        surfaceColor: 'invalid',
        textColor: '#zzz',
        accentColor: 'expression(1)',
      },
    },
    stepPrefix: 'STEP',
  });
  assert.ok(modernHtml.includes("'Plus Jakarta Sans', 'DM Sans', sans-serif"));
  assert.ok(!modernHtml.includes('background-image:url(x)'));
  assert.ok(!modernHtml.includes('expression(1)'));
  assert.ok(modernHtml.includes('background: #FAFAFA;'));
});

test('estimatePackCost computes X link-free/link fees, Carousel $0, Reels TTS, and clamped B-roll cost', () => {
  const basePack: Pick<ContentPack, 'xPost' | 'carousel' | 'reels'> = {
    xPost: { mainPost: 'Hello world', thread: [], bioOrReplyNote: '' },
    carousel: {
      caption: 'Caption',
      slides: [{ id: 's1', slideNumber: 1, headline: 'H', body: 'B', footerNote: 'F' }],
    },
    reels: {
      hookTitle: 'Hook',
      ttsModel: 'fal-ai/elevenlabs/tts/eleven-v3',
      ttsVoiceLabel: 'fal-ai/elevenlabs/tts/eleven-v3',
      caption: 'Reel cap',
      aspectRatio: '9:16',
      targetDurationSec: 25,
      scenes: [
        {
          id: 'sc1',
          sceneNumber: 1,
          startSec: 0,
          endSec: 4, // 4s clamped to [3, 5] => $0.16
          type: 'ai_broll_hook',
          onScreenText: 'Hook',
          voiceover: 'a'.repeat(500), // 500 chars => $0.05
        },
        {
          id: 'sc2',
          sceneNumber: 2,
          startSec: 4,
          endSec: 12, // 8s -> not ai_broll_hook => $0 B-roll
          type: 'kinetic_typography',
          onScreenText: 'Point',
          voiceover: 'b'.repeat(499), // joined with 1 space => 1000 chars total => $0.10
        },
      ],
    },
  };

  const linkFree = estimatePackCost(basePack, { hasLinkInMainXPost: false });
  assert.equal(linkFree.xApiUsd, 0.015);
  assert.equal(linkFree.carouselRenderUsd, 0);
  assert.equal(linkFree.ttsChars, 1000);
  assert.ok(Math.abs(linkFree.reelsTtsUsd - 0.1) < 1e-6);
  assert.equal(linkFree.brollScenesCount, 1);
  assert.equal(linkFree.brollSeconds, 4);
  assert.ok(Math.abs(linkFree.reelsBrollUsd - 0.16) < 1e-6);
  assert.ok(Math.abs(linkFree.totalUsd - 0.275) < 1e-6);

  const withLink = estimatePackCost(basePack, { hasLinkInMainXPost: true });
  assert.equal(withLink.xApiUsd, 0.2);
  assert.ok(Math.abs(withLink.totalUsd - 0.46) < 1e-6);
});

test('reorderReelsScenes moves scenes up/down and renumbers sceneNumber sequentially', () => {
  const scenes: ReelsScene[] = [
    { id: 'sc1', sceneNumber: 1, startSec: 0, endSec: 4, type: 'ai_broll_hook', onScreenText: '1', voiceover: 'A' },
    { id: 'sc2', sceneNumber: 2, startSec: 4, endSec: 10, type: 'screen_demo', onScreenText: '2', voiceover: 'B' },
    { id: 'sc3', sceneNumber: 3, startSec: 10, endSec: 15, type: 'kinetic_title', onScreenText: '3', voiceover: 'C' },
  ];

  const down = reorderReelsScenes(scenes, 0, 'down');
  assert.equal(down.nextIndex, 1);
  assert.deepEqual(
    down.scenes.map((s) => [s.id, s.sceneNumber]),
    [
      ['sc2', 1],
      ['sc1', 2],
      ['sc3', 3],
    ],
  );

  const up = reorderReelsScenes(down.scenes, 2, 'up');
  assert.equal(up.nextIndex, 1);
  assert.deepEqual(
    up.scenes.map((s) => [s.id, s.sceneNumber]),
    [
      ['sc2', 1],
      ['sc3', 2],
      ['sc1', 3],
    ],
  );
});

test('duplicateBrandProfile clones brand with new ID, copy suffix, and blank socialAccounts', () => {
  const original: BrandProfile = {
    id: 'brand-1',
    name: 'Project 01 — SaaS',
    niche: 'B2B',
    targetAudience: 'Founders',
    accentColor: '#2563EB',
    outputLanguage: 'EN',
    voiceMarkdown: '# Voice',
    forbiddenWords: ['delve'],
    examplePosts: ['Post 1'],
    visualKit: {
      bgColor: '#FAFAFA',
      surfaceColor: '#FFFFFF',
      textColor: '#111111',
      accentColor: '#2563EB',
      fontStyle: 'modern-sans',
      carouselTemplate: 'data-card',
    },
    socialAccounts: {
      xHandle: '@acme',
      instagramHandle: '@acme_ig',
      zernioXAccountId: 'acc_x_1',
      zernioIgAccountId: 'acc_ig_1',
    },
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  const cloned = duplicateBrandProfile(original, ' (Copy)', () => 'brand-copy-1');
  assert.equal(cloned.id, 'brand-copy-1');
  assert.equal(cloned.name, 'Project 01 — SaaS (Copy)');
  assert.equal(cloned.socialAccounts.xHandle, '');
  assert.equal(cloned.socialAccounts.instagramHandle, '');
  assert.equal(cloned.socialAccounts.zernioXAccountId, '');
  assert.equal(cloned.socialAccounts.zernioIgAccountId, '');
  assert.notEqual(cloned.forbiddenWords, original.forbiddenWords);
});

test('getWeeklyBrandCoverage counts draft, approved, and scheduled packs per brand', () => {
  const brandA = { id: 'a', name: 'A' } as BrandProfile;
  const brandB = { id: 'b', name: 'B' } as BrandProfile;
  const packs = [
    { id: 'p1', brandId: 'a', status: 'draft' },
    { id: 'p2', brandId: 'a', status: 'scheduled' },
    { id: 'p3', brandId: 'a', status: 'rejected' },
    { id: 'p4', brandId: 'b', status: 'approved' },
  ] as ContentPack[];

  const coverage = getWeeklyBrandCoverage([brandA, brandB], packs);
  assert.equal(coverage[0].draftCount, 1);
  assert.equal(coverage[0].scheduledCount, 1);
  assert.equal(coverage[0].approvedCount, 0);
  assert.equal(coverage[0].totalActiveCount, 2);
  assert.equal(coverage[1].approvedCount, 1);
  assert.equal(coverage[1].totalActiveCount, 1);
});

test('logo placement defaults to carousel-only when uploaded, respects per-pack overrides, and never shows without upload', () => {
  const noLogoBrand = {
    id: 'b0',
    name: 'No Logo',
    outputLanguage: 'EN',
    visualKit: {
      bgColor: '#FAFAFA',
      surfaceColor: '#FFFFFF',
      textColor: '#111111',
      accentColor: '#2563EB',
      fontStyle: 'modern-sans',
      carouselTemplate: 'minimal-quote',
    },
    socialAccounts: { xHandle: '', instagramHandle: '', zernioXAccountId: '', zernioIgAccountId: '' },
  } as BrandProfile;

  // Without an uploaded logo, even showLogo=true must remain false
  assert.equal(resolveCarouselShowLogo({ showLogo: true }, noLogoBrand), false);
  assert.equal(resolveReelsShowLogo({ showLogo: true }, noLogoBrand), false);

  const brandWithLogo: BrandProfile = {
    ...noLogoBrand,
    visualKit: {
      ...noLogoBrand.visualKit,
      logoPath: 'renders/uploads/logo.svg',
      logoPublicUrl: '/renders/uploads/logo.svg',
    },
  };

  // Defaults: Carousel ON, Reels OFF
  assert.equal(resolveCarouselShowLogo({}, brandWithLogo), true);
  assert.equal(resolveReelsShowLogo({}, brandWithLogo), false);

  // Per-pack overrides
  assert.equal(resolveCarouselShowLogo({ showLogo: false }, brandWithLogo), false);
  assert.equal(resolveReelsShowLogo({ showLogo: true }, brandWithLogo), true);

  // Playwright HTML embeds uploaded logo ONLY when logoDataUri is passed
  const slide: CarouselSlide = {
    id: 's1',
    slideNumber: 1,
    role: 'cover',
    headline: 'Title',
    body: 'Body',
    footerNote: 'Footer',
  };
  const htmlWithoutLogo = buildSlidePlaywrightHtml({
    slide,
    index: 0,
    totalSlides: 3,
    brand: brandWithLogo,
    stepPrefix: 'STEP',
  });
  assert.equal(htmlWithoutLogo.includes('class="header-logo"'), false);

  const htmlWithLogo = buildSlidePlaywrightHtml({
    slide,
    index: 0,
    totalSlides: 3,
    brand: brandWithLogo,
    stepPrefix: 'STEP',
    logoDataUri: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
  });
  assert.equal(htmlWithLogo.includes('class="header-logo"'), true);
});

const trCardBrand: BrandProfile = {
  id: 'b-ev',
  name: 'Kivi',
  niche: 'Kapalı Devre B2B Ağ',
  targetAudience: 'Danışmanlar',
  accentColor: '#2B4BFF',
  outputLanguage: 'TR',
  voiceMarkdown: 'Site: kivi.com',
  forbiddenWords: [],
  examplePosts: [],
  visualKit: {
    bgColor: '#F8FAFC',
    surfaceColor: '#FFFFFF',
    textColor: '#101820',
    accentColor: '#2B4BFF',
    fontStyle: 'modern-sans',
    carouselTemplate: 'data-card',
  },
  socialAccounts: { xHandle: '', instagramHandle: '', zernioXAccountId: '', zernioIgAccountId: '' },
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const IMG = 'data:image/png;base64,AAAA';
const cardPost: XPost = {
  mainPost: 'Aynı portföy 6 grupta 4 farklı fiyatla dolaşıyor.',
  thread: [],
  bioOrReplyNote: '',
  posterCopy: {
    headlineLead: 'Aynı portföy',
    headlineAccent: '6 grupta',
    subcopy: 'Dört farklı fiyat, tek ilan.',
    ctaLabel: 'Davetiye al',
    metricValue: '6',
    metricLabel: 'grup',
    beforeText: 'Grup kaosu',
    afterText: 'Tek eşleşme',
  },
};
const CARD_STYLES = ['poster', 'split', 'bold-type', 'before-after', 'metric-proof'] as const;

test('X card hides CTA and domain unless the pack angle is offer', () => {
  for (const style of CARD_STYLES) {
    const nonOffer = buildXCardPlaywrightHtml({
      xPost: cardPost, brand: trCardBrand, style, visualImageDataUri: IMG, angle: 'observation',
    });
    assert.ok(!nonOffer.includes('kivi.com'), `${style} leaks domain`);
    assert.ok(!nonOffer.includes('Davetiye al'), `${style} leaks CTA`);
    assert.ok(!nonOffer.includes('class="cta-bar"'), `${style} renders cta-bar`);

    const offer = buildXCardPlaywrightHtml({
      xPost: cardPost, brand: trCardBrand, style, visualImageDataUri: IMG, angle: 'offer',
    });
    assert.ok(offer.includes('kivi.com'), `${style} offer misses domain`);
  }
});

test('X card treats missing angle as non-offer', () => {
  const html = buildXCardPlaywrightHtml({ xPost: cardPost, brand: trCardBrand, style: 'split', visualImageDataUri: IMG });
  assert.ok(!html.includes('kivi.com'));
});

test('split without an image falls back to bold-type instead of an empty panel', () => {
  const html = buildXCardPlaywrightHtml({
    xPost: cardPost, brand: trCardBrand, style: 'split', angle: 'observation',
  });
  assert.ok(!html.includes('class="right-fallback"'));
  assert.ok(html.includes('class="headline"'));
});

test('metric-proof without a real metric renders bold-type and never fabricates 0 ₺', () => {
  const html = buildXCardPlaywrightHtml({
    xPost: { ...cardPost, posterCopy: { ...cardPost.posterCopy, metricValue: '' } },
    brand: trCardBrand,
    style: 'metric-proof',
    angle: 'observation',
  });
  assert.ok(!html.includes('<div class="metric">'));
  assert.ok(!html.includes('0 ₺'));
  assert.ok(html.includes('class="headline"'));
});

test('carousel metric-proof slide without metricValue falls back to the default layout', () => {
  const html = buildSlidePlaywrightHtml({
    slide: { id: 's2', slideNumber: 2, role: 'body', archetype: 'metric-proof', headline: 'Başlık', body: 'Gövde', footerNote: 'Not' },
    index: 1,
    totalSlides: 5,
    brand: trCardBrand,
    stepPrefix: 'ADIM',
  });
  assert.ok(!html.includes('class="metric-hero"'));
  assert.ok(html.includes('Başlık'));
});

test('metric example marker renders as a small tag, not inside the big number', () => {
  const html = buildSlidePlaywrightHtml({
    slide: {
      id: 's2',
      slideNumber: 2,
      role: 'body',
      archetype: 'metric-proof',
      proofData: { metricValue: '%57 (Örnek)' },
      headline: 'Başlık',
      body: '',
      footerNote: '',
    },
    index: 1,
    totalSlides: 5,
    brand: trCardBrand,
    stepPrefix: 'ADIM',
  });
  assert.ok(html.includes('<div class="metric-hero">%57</div>'));
  assert.ok(html.includes('<span class="example-tag">ÖRNEK</span>'));
});

test('steps slide gets the dense layout only when the step text is long', () => {
  const render = (title: string, detail: string, count: number) =>
    buildSlidePlaywrightHtml({
      slide: {
        id: 's3',
        slideNumber: 3,
        role: 'body',
        archetype: 'steps',
        proofData: { steps: Array.from({ length: count }, () => ({ title, detail })) },
        headline: 'Başlık',
        body: '',
        footerNote: '',
      },
      index: 2,
      totalSlides: 5,
      brand: trCardBrand,
      stepPrefix: 'ADIM',
    });
  assert.ok(!render('Kısa başlık', 'Kısa bir açıklama cümlesi.', 4).includes('body-stage steps-dense'));
  assert.ok(render('x'.repeat(40), 'y'.repeat(70), 4).includes('body-stage steps-dense'));
});

test('slide and X card builders no longer contain ui-proof markup', () => {
  const slide = buildSlidePlaywrightHtml({
    slide: { id: 's2', slideNumber: 2, role: 'body', headline: 'H', body: 'B', footerNote: 'F' },
    index: 1,
    totalSlides: 5,
    brand: trCardBrand,
    stepPrefix: 'ADIM',
  });
  assert.ok(!slide.includes('ui-window'));
});

const bodySlide = (patch: Partial<CarouselSlide> = {}): CarouselSlide => ({
  id: 's2',
  slideNumber: 2,
  role: 'body',
  headline: 'Başlık <b>',
  body: 'Hangisi doğru?',
  footerNote: 'Not',
  ...patch,
});
const slideHtml = (slide: CarouselSlide) =>
  buildSlidePlaywrightHtml({ slide, index: 1, totalSlides: 5, brand: trCardBrand, stepPrefix: 'ADIM' });

test('default body slide fills the canvas with large type', () => {
  const html = slideHtml(bodySlide());
  const headlinePx = Number(/\n\s+\.body-headline \{[^}]*font-size: (\d+)px/.exec(html)?.[1]);
  const copyPx = Number(/\n\s+\.body-copy \{[^}]*font-size: (\d+)px/.exec(html)?.[1]);
  assert.ok(headlinePx >= 64, `headline ${headlinePx}`);
  assert.ok(copyPx >= 34, `copy ${copyPx}`);
  assert.match(html, /\.body-stage \{[^}]*flex: 1/);
});

test('user image wins over the template on cover slides', () => {
  const coverHtml = (patch: Partial<CarouselSlide>) =>
    buildSlidePlaywrightHtml({
      slide: bodySlide({ role: 'cover', ...patch }),
      index: 0,
      totalSlides: 5,
      brand: trCardBrand,
      stepPrefix: 'ADIM',
      slideImageDataUri: IMG,
    });
  const chat = coverHtml({
    archetype: 'chat',
    proofData: { chatItems: [{ who: 'A', text: 'x' }, { who: 'B', text: 'y' }] },
  });
  assert.ok(chat.includes('cover-fullbleed'));
  assert.ok(!chat.includes('class="chat-bubble"'));
  const ba = coverHtml({ archetype: 'before-after', proofData: { beforeText: 'a', afterText: 'b' } });
  assert.ok(ba.includes('cover-fullbleed'));
  assert.ok(!ba.includes('class="ba-card'));
});

test('quote slide puts the logo on a light chip', () => {
  const html = buildSlidePlaywrightHtml({
    slide: bodySlide({ archetype: 'quote', headline: 'Belirsizlik tıkıyor.' }),
    index: 1,
    totalSlides: 5,
    brand: trCardBrand,
    stepPrefix: 'ADIM',
    logoDataUri: IMG,
  });
  assert.ok(html.includes('class="header-logo-chip"'));
});

test('chat template renders messages and always shows the example tag', () => {
  const html = slideHtml(
    bodySlide({
      archetype: 'chat',
      proofData: {
        chatItems: [
          { who: 'Danışman A', text: 'Sahibi <bunu> istiyor', value: '8,4M ₺' },
          { who: 'Danışman B', text: 'Son fiyat bu', value: '8,9M ₺' },
        ],
      },
    }),
  );
  assert.equal((html.match(/class="chat-bubble"/g) ?? []).length, 2);
  assert.ok(html.includes('Sahibi &lt;bunu&gt; istiyor'));
  assert.ok(html.includes('class="example-tag">ÖRNEK<'));
  assert.ok(html.includes('Hangisi doğru?'));
});

test('chat with too few items falls back to the default layout', () => {
  const html = slideHtml(bodySlide({ archetype: 'chat', proofData: { chatItems: [{ who: 'A', text: 'x' }] } }));
  assert.ok(!html.includes('class="chat-bubble"'));
  assert.ok(html.includes('class="body-headline"'));
});

test('steps template renders numbered steps', () => {
  const html = slideHtml(
    bodySlide({
      archetype: 'steps',
      proofData: { steps: [{ title: 'Yetki kimde?', detail: 'Belge iste' }, { title: 'Fiyat teyidi' }, { title: 'Komisyon yazılı mı?' }] },
    }),
  );
  assert.equal((html.match(/class="step-row"/g) ?? []).length, 3);
  assert.ok(html.includes('class="step-num">3<'));
  assert.ok(html.includes('Belge iste'));
});

test('quote template inverts brand colors', () => {
  const html = slideHtml(bodySlide({ archetype: 'quote', headline: 'Belirsizlik tıkıyor.' }));
  assert.ok(html.includes('class="quote-text">Belirsizlik tıkıyor.<'));
  assert.match(html, /\.canvas \{[^}]*background: #101820;/);
});

test('before-after default after label is neutral on carousel and X card', () => {
  const slide = slideHtml(bodySlide({ archetype: 'before-after', proofData: { beforeText: 'a', afterText: 'b' } }));
  assert.ok(slide.includes('DOĞRUSU'));
  assert.ok(!slide.includes('KİVİ İLE'));
  const card = buildXCardPlaywrightHtml({
    xPost: { ...cardPost, posterCopy: { ...cardPost.posterCopy, afterLabel: '' } },
    brand: trCardBrand,
    style: 'before-after',
    angle: 'myth',
  });
  assert.ok(card.includes('DOĞRUSU'));
  assert.ok(!card.includes('KİVİ İLE'));
});

test('split X card fits the image instead of cropping', () => {
  const html = buildXCardPlaywrightHtml({ xPost: cardPost, brand: trCardBrand, style: 'split', visualImageDataUri: IMG, angle: 'observation' });
  assert.match(html, /\.right img \{[^}]*object-fit: contain/);
});

test('chat with up to three messages uses roomier type', () => {
  const items = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ who: `Danışman ${i + 1}`, text: 'Son fiyat bu', value: '8,4M ₺' }));
  const roomy = slideHtml(bodySlide({ archetype: 'chat', proofData: { chatItems: items(2) } }));
  const dense = slideHtml(bodySlide({ archetype: 'chat', proofData: { chatItems: items(4) } }));
  assert.ok(roomy.includes('class="body-stage chat-roomy"'));
  assert.ok(!dense.includes('class="body-stage chat-roomy"'));
});

test('bold-type X card keeps the eyebrow and accent word readable on dark and light accents', () => {
  for (const accentColor of ['#16150F', '#F4D35E']) {
    const brand = {
      ...trCardBrand,
      visualKit: { ...trCardBrand.visualKit, accentColor },
    };
    const html = buildXCardPlaywrightHtml({ xPost: cardPost, brand, style: 'bold-type' });
    const contrast = html.match(/\.headline-contrast \{ color: ([^;]+);/)?.[1] ?? '';
    const eyebrow = html.match(/\.eyebrow \{[^}]*color: ([^;]+);/)?.[1] ?? '';
    const stage = accentColor.toLowerCase();
    assert.notEqual(contrast.toLowerCase(), stage, `accent word vanishes on ${accentColor}`);
    assert.notEqual(eyebrow.toLowerCase(), stage, `eyebrow vanishes on ${accentColor}`);
    assert.doesNotMatch(contrast, /#0B0E14/i);
  }
});

test('estimateImageBatchUsd prices each Gemini image at the estimate shown for visual world images', () => {
  assert.equal(estimateImageBatchUsd(1), 0.07);
  assert.equal(estimateImageBatchUsd(5).toFixed(2), '0.35');
  assert.equal(estimateImageBatchUsd(0), 0);
});
