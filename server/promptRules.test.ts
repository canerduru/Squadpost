import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptShortenedXPost,
  buildXShortenPrompt,
  buildAngleDirective,
  buildBrandSystemInstruction,
  buildHookPlatformRules,
  buildIdeasPrompt,
  buildPromoRestriction,
  parseIdeasResponse,
  parseRequestedAngle,
  resolveGeneratedAngle,
  shouldAvoidPromo,
} from './promptRules.ts';
import type { BrandProfile } from '../src/types/content.ts';

function brand(overrides: Partial<BrandProfile> = {}): BrandProfile {
  return {
    id: 'b1',
    name: 'Kivi',
    niche: 'B2B',
    targetAudience: 'Danışmanlar',
    accentColor: '#2B4BFF',
    outputLanguage: 'TR',
    voiceMarkdown: '# Voice',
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
    ...overrides,
  };
}

test('system instruction adds biz/sen address rule only for TR brands', () => {
  assert.match(buildBrandSystemInstruction(brand()), /"biz"/);
  assert.match(buildBrandSystemInstruction(brand()), /"sen"/);
  assert.doesNotMatch(buildBrandSystemInstruction(brand({ outputLanguage: 'EN' })), /"biz"/);
});

test('system instruction steers template choice and template data', () => {
  const text = buildBrandSystemInstruction(brand());
  assert.ok(text.includes('prefer "chat", "metric-proof" or "before-after"'));
  assert.ok(text.includes('do not number step titles'));
});

test('system instruction reels rule defaults hook to kinetic_title and drops CTA ending', () => {
  const text = buildBrandSystemInstruction(brand());
  assert.match(text, /default type "kinetic_title"/);
  assert.doesNotMatch(text, /Closing \/ CTA/);
  assert.doesNotMatch(text, /"ai_broll_hook" or "kinetic_title"/);
});

test('system instruction requires example labels in every field, including voiceover', () => {
  for (const language of ['TR', 'EN'] as const) {
    const text = buildBrandSystemInstruction(brand({ outputLanguage: language }));
    assert.match(text, /label every such figure in every field where it appears/);
    assert.match(text, /including Reels voiceover/);
  }
});

const personaFields = {
  enabled: true,
  storyWorld: '',
  narratorMode: 'character_speaks' as const,
  narratorPersona: '',
  ttsVoiceId: '',
  ttsVoiceLabel: '',
};

test('system instruction allows ai_broll_hook only for persona brands', () => {
  const persona = buildBrandSystemInstruction(
    brand({
      storyPersona: personaFields,
      cast: [{ id: 'c1', name: 'Ada', role: '', personality: '', look: 'navy coat', voice: '', references: [] }],
    }),
  );
  assert.match(persona, /use "ai_broll_hook"/);
  assert.match(persona, /Ada/);
  assert.match(persona, /navy coat/);
  assert.doesNotMatch(buildBrandSystemInstruction(brand()), /use "ai_broll_hook"/);
});

test('system instruction lists the other cast members after the main character', () => {
  const text = buildBrandSystemInstruction(
    brand({
      storyPersona: personaFields,
      cast: [
        { id: 'c1', name: 'Ada', role: '', personality: '', look: 'navy coat', voice: '', references: [] },
        { id: 'c2', name: 'Bo', role: 'sidekick', personality: '', look: '', voice: '', references: [] },
      ],
    }),
  );
  assert.match(text, /- Other characters: Bo \(sidekick\)/);
});

test('promo restriction depends on angle', () => {
  assert.equal(buildPromoRestriction('offer'), '');
  assert.equal(buildPromoRestriction(undefined), '');
  assert.match(buildPromoRestriction('myth'), /never mention prices/);
  assert.match(buildPromoRestriction('auto'), /unless the chosen angle is "offer"/);
});

test('how-to angle keeps all steps in one steps slide and chat text stays short', () => {
  assert.match(buildAngleDirective('how-to'), /put all steps in ONE "steps" slide/);
  assert.match(buildBrandSystemInstruction(brand()), /"text" is one complete sentence of at most 42 characters/);
});

test('angle directive names the requested angle or asks the model to pick', () => {
  assert.match(buildAngleDirective('how-to'), /Use angle "how-to"/);
  assert.match(buildAngleDirective('auto'), /Pick the single best-fitting angle/);
  assert.match(buildAngleDirective('offer'), /OFFER/);
  assert.equal(buildAngleDirective('offer').includes('PROMO DISCIPLINE'), false);
});

test('parseRequestedAngle and resolveGeneratedAngle fall back safely', () => {
  assert.equal(parseRequestedAngle('myth'), 'myth');
  assert.equal(parseRequestedAngle('nope'), 'auto');
  assert.equal(parseRequestedAngle(undefined), 'auto');
  assert.equal(resolveGeneratedAngle('how-to', 'offer'), 'how-to');
  assert.equal(resolveGeneratedAngle('auto', 'offer'), 'offer');
  assert.equal(resolveGeneratedAngle('auto', 'bogus'), 'observation');
});

test('parseIdeasResponse keeps valid ideas only, max 5', () => {
  const ideas = parseIdeasResponse({
    ideas: [
      { angle: 'myth', core: '  Daha çok grup daha çok satış değil.  ' },
      { angle: 'auto', core: 'geçersiz açı' },
      { angle: 'how-to', core: '   ' },
      { angle: 'offer', core: 'Kurucu programı' },
      { angle: 'observation', core: 'a' },
      { angle: 'observation', core: 'b' },
      { angle: 'observation', core: 'c' },
      { angle: 'observation', core: 'd' },
    ],
  });
  assert.equal(ideas.length, 5);
  assert.deepEqual(ideas[0], { angle: 'myth', core: 'Daha çok grup daha çok satış değil.' });
  assert.deepEqual(parseIdeasResponse({}), []);
  assert.deepEqual(parseIdeasResponse(null), []);
});

test('ideas prompt requires five ideas across at least three angles', () => {
  const prompt = buildIdeasPrompt();
  assert.match(prompt, /exactly 5/);
  assert.match(prompt, /at least 3 different angles/);
});

test('ideas prompt keeps how-to ideas usable without the product', () => {
  assert.match(buildIdeasPrompt(), /how-to idea must be a method the reader can apply without the product/);
});

test('X shorten prompt carries the post and the limit', () => {
  const prompt = buildXShortenPrompt('uzun post');
  assert.match(prompt, /uzun post/);
  assert.match(prompt, /under 260 characters/);
});

test('acceptShortenedXPost keeps only a non-empty, link-free post under the limit', () => {
  assert.equal(acceptShortenedXPost('  kısa post  '), 'kısa post');
  assert.equal(acceptShortenedXPost('x'.repeat(271)), null);
  assert.equal(acceptShortenedXPost('bak example.com'), null);
  assert.equal(acceptShortenedXPost('   '), null);
});

test('system instruction guides carousel templates', () => {
  const text = buildBrandSystemInstruction(brand());
  assert.match(text, /"chat"/);
  assert.match(text, /"steps"/);
  assert.match(text, /"quote"/);
  assert.match(text, /Slide 1 must not be "none"/);
  assert.match(text, /never use the same template on two consecutive slides/);
});

test('system instruction enforces brand first-person plural in both languages', () => {
  assert.match(buildBrandSystemInstruction(brand()), /"duydum" → "duyduk"/);
  assert.match(buildBrandSystemInstruction(brand({ outputLanguage: 'EN' })), /"I heard" → "we heard"/);
});

test('rule 10 asks for eyebrow and emphasis only for approved worlds and scenes only for image worlds', () => {
  const plain = buildBrandSystemInstruction(brand());
  assert.doesNotMatch(plain, /eyebrow/);
  assert.doesNotMatch(plain, /"emphasis"/);
  assert.doesNotMatch(plain, /visualPrompt/);

  const world = {
    family: 'cinematic-3d' as const,
    motif: 'orange rocket',
    materials: 'glossy plastic',
    lighting: 'rim light',
    palette: 'navy',
    peopleRule: 'none' as const,
    allowScreens: false,
    status: 'approved' as const,
    library: [],
  };
  const withWorld = buildBrandSystemInstruction(brand({ visualWorld: world }));
  assert.match(withWorld, /"eyebrow"/);
  assert.match(withWorld, /"emphasis"/);
  assert.match(withWorld, /visualPrompt/);
  assert.match(withWorld, /orange rocket/);

  const typographic = buildBrandSystemInstruction(brand({ visualWorld: { ...world, family: 'typographic' } }));
  assert.match(typographic, /"eyebrow"/);
  assert.match(typographic, /"emphasis"/);
  assert.doesNotMatch(typographic, /visualPrompt/);

  assert.doesNotMatch(
    buildBrandSystemInstruction(brand({ visualWorld: { ...world, status: 'draft' } })),
    /eyebrow/,
  );
});

test('ideas prompt adds the brand focus only when one is set', () => {
  assert.doesNotMatch(buildIdeasPrompt(), /current focus/i);
  assert.doesNotMatch(buildIdeasPrompt('   '), /current focus/i);
  const prompt = buildIdeasPrompt('  AI agent review before launch  ');
  assert.match(prompt, /Current focus: "AI agent review before launch"/);
  assert.match(prompt, /At least 3 of the 5 ideas/);
});

test('ideas prompt keeps every idea on the brand audience instead of generic lifestyle tips', () => {
  assert.match(buildIdeasPrompt(), /target audience.*never generic consumer or lifestyle tips/i);
});

test('otomatik açıda yakın zamanda ürün postu varsa ürün açıları yasaklanır', () => {
  const avoid = buildAngleDirective('auto', { avoidPromo: true });
  assert.match(avoid, /Do not choose "product-moment" or "offer"/);
  assert.doesNotMatch(buildAngleDirective('auto'), /Do not choose "product-moment"/);
  assert.doesNotMatch(buildAngleDirective('product-moment', { avoidPromo: true }), /Do not choose "product-moment"/);
});

test('shouldAvoidPromo son 4 paketten birinde ürün açısı varsa true döner', () => {
  assert.equal(shouldAvoidPromo([{ angle: 'myth' }, { angle: 'observation' }]), false);
  assert.equal(shouldAvoidPromo([{ angle: 'myth' }, { angle: 'offer' }]), true);
  assert.equal(
    shouldAvoidPromo([{ angle: 'myth' }, { angle: 'myth' }, { angle: 'myth' }, { angle: 'myth' }, { angle: 'product-moment' }]),
    false,
  );
  assert.equal(shouldAvoidPromo([{}, { angle: 'product-moment' }]), true);
});

test('buildHookPlatformRules asks for short cover headlines on carousel', () => {
  const rules = buildHookPlatformRules('carousel');
  assert.match(rules, /cover/i);
  assert.match(rules, /40 characters/);
  assert.match(rules, /3–6 words/);
});

test('buildHookPlatformRules keeps the X link-free 270 character rule', () => {
  const rules = buildHookPlatformRules('x');
  assert.match(rules, /under 270 characters/);
  assert.match(rules, /ZERO external URLs/);
  assert.match(buildHookPlatformRules('reels'), /Scene 1/);
});
