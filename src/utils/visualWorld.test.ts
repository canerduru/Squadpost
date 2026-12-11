import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignPlates,
  buildWorldImagePrompt,
  isSlideImageStale,
  limitScenes,
  mergeClientWorld,
  parseVisualWorldDraft,
  slideSourceText,
  splitEmphasis,
  worldUsesImages,
  buildImageCheckPrompt,
  parseImageCheck,
  sceneFraming,
} from './visualWorld';
import type { CarouselSlide, VisualWorld } from '../types/content';

const world = (patch: Partial<VisualWorld> = {}): VisualWorld => ({
  family: 'cinematic-3d',
  motif: 'glossy orange toy rocket',
  materials: 'glossy plastic, brushed metal',
  lighting: 'dramatic rim light, night sky',
  palette: 'deep navy with orange accents',
  peopleRule: 'no-faces',
  allowScreens: false,
  status: 'draft',
  library: [],
  ...patch,
});

test('parseVisualWorldDraft accepts a valid draft and fills safe defaults', () => {
  const parsed = parseVisualWorldDraft({
    family: 'tactile-craft',
    motif: '  paper speech bubbles  ',
    materials: 'matte paper',
    lighting: 'warm spotlight',
    palette: 'plum and cream',
    peopleRule: 'bogus',
  });
  assert.equal(parsed?.family, 'tactile-craft');
  assert.equal(parsed?.motif, 'paper speech bubbles');
  assert.equal(parsed?.peopleRule, 'no-faces');
  assert.equal(parsed?.allowScreens, false);
  assert.equal(parsed?.status, 'draft');
  assert.deepEqual(parsed?.library, []);
});

test('parseVisualWorldDraft rejects unknown families and image families without a motif', () => {
  assert.equal(parseVisualWorldDraft({ family: 'vaporwave', motif: 'x' }), null);
  assert.equal(parseVisualWorldDraft({ family: 'cinematic-3d', motif: ' ' }), null);
  assert.equal(parseVisualWorldDraft(null), null);
  assert.equal(parseVisualWorldDraft({ family: 'typographic' })?.family, 'typographic');
});

test('mergeClientWorld keeps the server library and takes the rest from the client', () => {
  const plate = { id: 'p1', kind: 'plate' as const, mediaPath: 'a', mediaPublicUrl: '/a', description: 'd' };
  const stored = world({ library: [plate] });
  const incoming = world({ motif: 'new motif', library: [{ ...plate, id: 'forged' }] });
  const merged = mergeClientWorld(stored, incoming);
  assert.equal(merged?.motif, 'new motif');
  assert.deepEqual(merged?.library, [plate]);
  assert.equal(mergeClientWorld(stored, undefined), stored);
  assert.equal(mergeClientWorld(undefined, undefined), undefined);
  assert.deepEqual(mergeClientWorld(undefined, incoming)?.library, []);
});

test('mergeClientWorld drops samples when the world content changed and keeps plates and scenes', () => {
  const asset = (id: string, kind: 'sample' | 'plate' | 'scene') => ({
    id,
    kind,
    mediaPath: id,
    mediaPublicUrl: `/${id}`,
    description: 'd',
  });
  const stored = world({ library: [asset('s1', 'sample'), asset('p1', 'plate'), asset('c1', 'scene')] });
  assert.deepEqual(
    mergeClientWorld(stored, world({ family: 'editorial-photo' }))?.library.map((a) => a.id),
    ['p1', 'c1'],
  );
  assert.deepEqual(
    mergeClientWorld(stored, world({ allowScreens: true }))?.library.map((a) => a.id),
    ['p1', 'c1'],
  );
  assert.deepEqual(mergeClientWorld(stored, world())?.library, stored.library);
});

test('mergeClientWorld never lets the client set status', () => {
  assert.equal(mergeClientWorld(world(), world({ status: 'approved' }))?.status, 'draft');
  assert.equal(mergeClientWorld(undefined, world({ status: 'approved' }))?.status, 'draft');
  const approved = world({ status: 'approved' });
  assert.equal(mergeClientWorld(approved, world({ status: 'draft' }))?.status, 'approved');
  assert.equal(mergeClientWorld(approved, world({ status: 'approved', motif: 'paper boat' }))?.status, 'draft');
});

test('mergeClientWorld ignores an invalid client world and clips long fields', () => {
  const stored = world({ status: 'approved' });
  assert.equal(mergeClientWorld(stored, { ...world(), family: 'nope' } as unknown as VisualWorld), stored);
  assert.equal(mergeClientWorld(undefined, { ...world(), family: 'nope' } as unknown as VisualWorld), undefined);
  assert.equal(mergeClientWorld(stored, world({ palette: 'x'.repeat(500) }))?.palette.length, 200);
});

test('buildWorldImagePrompt carries the world, scene, composition and hard rules', () => {
  const prompt = buildWorldImagePrompt({
    world: world(),
    scene: 'the rocket on a launch pad at dusk',
    brandName: 'Acme',
    niche: 'Startup launch arena',
    hasReferences: true,
  });
  assert.match(prompt, /glossy orange toy rocket/);
  assert.match(prompt, /the rocket on a launch pad at dusk/);
  assert.match(prompt, /top 35%/);
  assert.match(prompt, /No text, letters, numbers, logos or watermarks/);
  assert.match(prompt, /no human faces/i);
  assert.match(prompt, /no screens/i);
  assert.match(prompt, /reference images/);
  assert.doesNotMatch(
    buildWorldImagePrompt({ world: world(), scene: 's', brandName: 'b', niche: 'n', hasReferences: false }),
    /reference images/,
  );
});

test('worldUsesImages is true only for approved image families', () => {
  assert.equal(worldUsesImages(world({ status: 'approved' })), true);
  assert.equal(worldUsesImages(world({ status: 'draft' })), false);
  assert.equal(worldUsesImages(world({ status: 'approved', family: 'typographic' })), false);
  assert.equal(worldUsesImages(undefined), false);
});

const slide = (patch: Partial<CarouselSlide> = {}): CarouselSlide => ({
  id: 's',
  slideNumber: 1,
  role: 'body',
  headline: 'Başlık',
  body: 'Gövde',
  footerNote: '',
  ...patch,
});

test('limitScenes keeps the cover scene plus two more and fills a missing cover scene', () => {
  const slides = [
    slide({ id: 'a', role: 'cover' }),
    slide({ id: 'b', visualPrompt: 'scene b' }),
    slide({ id: 'c', visualPrompt: 'scene c' }),
    slide({ id: 'd', visualPrompt: 'scene d' }),
  ];
  const out = limitScenes(slides, 'hero shot of the rocket');
  assert.equal(out[0].visualPrompt, 'hero shot of the rocket');
  assert.equal(out[1].visualPrompt, 'scene b');
  assert.equal(out[2].visualPrompt, 'scene c');
  assert.equal(out[3].visualPrompt, undefined);
});

test('assignPlates gives each slide without media the least recently used asset, no repeats', () => {
  const w = world({
    status: 'approved',
    library: [
      { id: 'p1', kind: 'plate', mediaPath: 'r/p1', mediaPublicUrl: '/r/p1', description: '', lastUsedAt: '2026-12-01T00:00:00.000Z' },
      { id: 'p2', kind: 'plate', mediaPath: 'r/p2', mediaPublicUrl: '/r/p2', description: '' },
      { id: 'p3', kind: 'scene', mediaPath: 'r/p3', mediaPublicUrl: '/r/p3', description: '', lastUsedAt: '2026-11-01T00:00:00.000Z' },
    ],
  });
  const now = '2026-12-05T10:00:00.000Z';
  const { slides, world: next } = assignPlates(
    [slide({ id: 'a' }), slide({ id: 'b', mediaPath: 'own', mediaPublicUrl: '/own' }), slide({ id: 'c' })],
    w,
    now,
  );
  assert.equal(slides[0].plateId, 'p2');
  assert.equal(slides[0].mediaPath, 'r/p2');
  assert.equal(slides[1].mediaPath, 'own');
  assert.equal(slides[2].plateId, 'p3');
  assert.equal(next.library.find((a) => a.id === 'p2')?.lastUsedAt, now);
  assert.equal(next.library.find((a) => a.id === 'p1')?.lastUsedAt, '2026-12-01T00:00:00.000Z');
});

test('assignPlates cycles when the library is smaller than the slide count and skips empty libraries', () => {
  const w = world({
    status: 'approved',
    library: [{ id: 'p1', kind: 'plate', mediaPath: 'r/p1', mediaPublicUrl: '/r/p1', description: '' }],
  });
  const { slides } = assignPlates([slide({ id: 'a' }), slide({ id: 'b' })], w, '2026-12-05T10:00:00.000Z');
  assert.equal(slides[0].plateId, 'p1');
  assert.equal(slides[1].plateId, 'p1');
  const empty = assignPlates([slide()], world({ status: 'approved' }), 'x');
  assert.equal(empty.slides[0].mediaPath, undefined);
});

test('isSlideImageStale flags images whose source text mostly changed', () => {
  const base = slide({ headline: 'Komisyon oranını yazılı netleştir', body: 'Paylaşım oranı baştan belli olsun.' });
  const generated = { ...base, mediaSourceText: slideSourceText(base) };
  assert.equal(isSlideImageStale(generated), false);
  assert.equal(isSlideImageStale({ ...generated, headline: 'Komisyon oranını mutlaka yazılı netleştir' }), false);
  assert.equal(
    isSlideImageStale({ ...generated, headline: 'Yetki belgesini kontrol et', body: 'Numara sor ve doğrula.' }),
    true,
  );
  assert.equal(isSlideImageStale(base), false);
});

test('splitEmphasis splits on the first exact match and ignores missing phrases', () => {
  assert.deepEqual(splitEmphasis('Yola çıkmadan önce tam kontrol.', 'tam kontrol'), {
    before: 'Yola çıkmadan önce ',
    em: 'tam kontrol',
    after: '.',
  });
  assert.deepEqual(splitEmphasis('Başlık', 'yok'), { before: 'Başlık', em: '', after: '' });
  assert.deepEqual(splitEmphasis('Başlık', undefined), { before: 'Başlık', em: '', after: '' });
});

test('buildWorldImagePrompt uses references for style only and keeps the motif small on backgrounds', () => {
  const base = { world: world(), scene: 'empty navy floor', brandName: 'b', niche: 'n', hasReferences: true };
  const hero = buildWorldImagePrompt(base);
  assert.match(hero, /Recurring motif: glossy orange toy rocket/);
  assert.match(hero, /do not copy their composition/);
  assert.doesNotMatch(hero, /exactly/);
  const background = buildWorldImagePrompt({ ...base, role: 'background' });
  assert.doesNotMatch(background, /Recurring motif/);
  assert.match(background, /at most a small, off-center detail/);
  assert.match(background, /empty navy floor/);
});

test('splitEmphasis ignores an emphasis that covers the whole headline', () => {
  assert.deepEqual(splitEmphasis('Eksiklerini baştan tamamla', 'Eksiklerini baştan tamamla'), {
    before: 'Eksiklerini baştan tamamla',
    em: '',
    after: '',
  });
  assert.deepEqual(splitEmphasis('Kalkış Öncesi Son Kontrol.', 'Kalkış Öncesi Son Kontrol'), {
    before: 'Kalkış Öncesi Son Kontrol.',
    em: '',
    after: '',
  });
});

test('buildWorldImagePrompt demands one continuous image without bands or hard edges', () => {
  const prompt = buildWorldImagePrompt({ world: world(), scene: 's', brandName: 'b', niche: 'n', hasReferences: false });
  assert.match(prompt, /single continuous (photograph|image)/i);
  assert.match(prompt, /no (flat )?bands/i);
  assert.match(prompt, /hard horizontal edges/i);
});

test('buildWorldImagePrompt detail rolü motifi kahraman yapmaz ve farklı kadraj ister', () => {
  const detail = buildWorldImagePrompt({ world: world(), scene: 'quiet hangar corner', brandName: 'b', niche: 'n', hasReferences: false, role: 'detail' });
  assert.doesNotMatch(detail, /Recurring motif/);
  assert.match(detail, /at most as a small background detail or not at all/);
  assert.match(detail, /extreme close-up|wide empty space/);
  assert.match(detail, /quiet hangar corner/);
});

test('buildImageCheckPrompt kurallara göre yüz ve ekran kontrolü ekler', () => {
  const strict = buildImageCheckPrompt({ ...world(), peopleRule: 'none', allowScreens: false });
  assert.match(strict, /flat band|seam/);
  assert.match(strict, /any person/);
  assert.match(strict, /screen/);
  assert.match(strict, /handshake/);
  const loose = buildImageCheckPrompt({ ...world(), peopleRule: 'allowed', allowScreens: true });
  assert.doesNotMatch(loose, /any person/);
  assert.doesNotMatch(loose, /screen, monitor/);
});

test('parseImageCheck geçersiz yanıtta null, sorunları temizler', () => {
  assert.equal(parseImageCheck(null), null);
  assert.equal(parseImageCheck({ ok: 'yes' }), null);
  assert.deepEqual(parseImageCheck({ ok: true, problems: [] }), { ok: true, problems: [] });
  assert.deepEqual(parseImageCheck({ ok: false, problems: [' seam at top ', '', 4] }), { ok: false, problems: ['seam at top'] });
  assert.deepEqual(parseImageCheck({ ok: false, problems: [] }), { ok: false, problems: ['unspecified problem'] });
});

test('sceneFraming kapağa kahraman, diğer slaytlara detay verir', () => {
  const slides = [slide({ id: 'a', role: 'body' }), slide({ id: 'b', role: 'body' }), slide({ id: 'c', role: 'cover' })];
  assert.equal(sceneFraming(slides[2], slides), 'hero');
  assert.equal(sceneFraming(slides[1], slides), 'detail');
  const noCover = [slide({ id: 'x', role: 'body' }), slide({ id: 'y', role: 'body' })];
  assert.equal(sceneFraming(noCover[0], noCover), 'hero');
  assert.equal(sceneFraming(noCover[1], noCover), 'detail');
});

test('assignPlates kalite kontrolünden kalan görselleri temiz olanlar varken kullanmaz', () => {
  const w = world({
    status: 'approved',
    library: [
      { id: 'bad', kind: 'plate', mediaPath: 'r/bad', mediaPublicUrl: '/r/bad', description: '', qaIssues: ['seam'] },
      { id: 'ok', kind: 'plate', mediaPath: 'r/ok', mediaPublicUrl: '/r/ok', description: '', lastUsedAt: '2026-12-01T00:00:00.000Z' },
    ],
  });
  const { slides } = assignPlates([slide({ id: 'a' }), slide({ id: 'b' })], w, '2026-12-11T10:00:00.000Z');
  assert.deepEqual(slides.map((s) => s.plateId), ['ok', 'ok']);
  const onlyFlagged = world({ status: 'approved', library: [w.library[0]] });
  assert.equal(assignPlates([slide({ id: 'a' })], onlyFlagged, 'x').slides[0].plateId, 'bad');
});
