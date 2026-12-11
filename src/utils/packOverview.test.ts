import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyXCardResult,
  buildOverviewModel,
  carouselFingerprint,
  countGuardrailWarnings,
  mergeRenderedXPost,
  qualityAverage,
  xCardFingerprint,
} from './packOverview';
import type { ContentPack, GuardrailReport } from '../types/content';
import type { PackRenderArtifacts } from '../services/renderAdapter';

const pack = (patch: Partial<ContentPack> = {}): ContentPack =>
  ({
    id: 'p1',
    brandId: 'b1',
    title: 'T',
    sourceType: 'text',
    sourceInput: '',
    status: 'draft',
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
    formats: { xPost: true, carousel: true, reels: true },
    xPost: { mainPost: 'Ana post', thread: ['iki', 'üç'], bioOrReplyNote: '' },
    carousel: {
      caption: 'c',
      slides: [
        { id: 's1', slideNumber: 1, headline: 'Kapak', body: '', footerNote: '' },
        { id: 's2', slideNumber: 2, headline: 'İkinci', body: '', footerNote: '' },
      ],
    },
    reels: {
      hookTitle: 'Kanca',
      ttsModel: '',
      ttsVoiceLabel: '',
      caption: '',
      aspectRatio: '9:16',
      targetDurationSec: 24,
      scenes: [
        { id: 'r1', sceneNumber: 1, voiceover: 'İlk cümle', onScreenText: '' },
        { id: 'r2', sceneNumber: 2, voiceover: 'İkinci', onScreenText: '' },
      ],
    },
    ...patch,
  }) as ContentPack;

const noArtifacts: PackRenderArtifacts = { carousel: null, reels: null };

const report = (patch: Partial<GuardrailReport> = {}): GuardrailReport => ({
  forbiddenMatches: [],
  hasLinkInMainXPost: false,
  detectedLinks: [],
  xCharCount: 10,
  isXOverLimit: false,
  xThreadOverLimitIndices: [],
  promoOutsideOffer: [],
  formalAddressMatches: [],
  ...patch,
});

test('render edilmemiş pakette kartlar boş ve önizleme gerekli', () => {
  const model = buildOverviewModel(pack(), noArtifacts);
  assert.equal(model.x?.imageUrl, null);
  assert.equal(model.x?.replyCount, 2);
  assert.equal(model.x?.charCount, 8);
  assert.deepEqual(model.carousel?.imageUrls, []);
  assert.deepEqual(model.carousel?.headlines, ['Kapak', 'İkinci']);
  assert.equal(model.reels?.videoUrl, null);
  assert.equal(model.reels?.sceneCount, 2);
  assert.equal(model.reels?.durationSec, 24);
  assert.equal(model.reels?.firstLine, 'İlk cümle');
  assert.equal(model.needsPreviews, true);
});

test('render edilmiş pakette url’ler gelir ve önizleme gerekmez', () => {
  const p = pack();
  p.xPost = { ...p.xPost!, mediaPublicUrl: '/renders/x.jpg', mediaAspectRatio: '1:1' };
  const model = buildOverviewModel(p, {
    carousel: {
      status: 'completed',
      packId: 'p1',
      outputDir: 'd',
      files: [],
      publicUrls: ['/renders/1.jpg', '/renders/2.jpg'],
      slideCount: 2,
      audit: [],
      renderedAt: '2026-12-06T10:00:00.000Z',
      durationMs: 1,
    },
    reels: {
      status: 'completed',
      packId: 'p1',
      outputFile: 'f',
      publicUrl: '/renders/r.mp4',
      durationSec: 26,
      falUsed: false,
      falWarnings: [],
      renderedAt: '2026-12-06T10:00:00.000Z',
      durationMs: 1,
    },
  });
  assert.equal(model.x?.imageUrl, '/renders/x.jpg');
  assert.equal(model.x?.square, true);
  assert.equal(model.carousel?.imageUrls.length, 2);
  assert.match(model.carousel!.imageUrls[0], /^\/renders\/1\.jpg\?t=/);
  assert.match(model.reels!.videoUrl!, /^\/renders\/r\.mp4\?t=.+#t=1$/);
  assert.equal(model.reels?.durationSec, 26);
  assert.equal(model.needsPreviews, false);
});

test('pakette olmayan format için kart yok, eksik sayılmaz', () => {
  const model = buildOverviewModel(pack({ xPost: undefined, reels: undefined }), {
    carousel: {
      status: 'completed',
      packId: 'p1',
      outputDir: 'd',
      files: [],
      publicUrls: ['/a.jpg'],
      slideCount: 1,
      audit: [],
      renderedAt: 'r',
      durationMs: 1,
    },
    reels: null,
  });
  assert.equal(model.x, null);
  assert.equal(model.reels, null);
  assert.equal(model.needsPreviews, false);
});

test('countGuardrailWarnings her uyarı türünü bir kez sayar', () => {
  assert.equal(countGuardrailWarnings(report()), 0);
  assert.equal(
    countGuardrailWarnings(
      report({
        forbiddenMatches: [{ word: 'a' }, { word: 'b' }] as GuardrailReport['forbiddenMatches'],
        promoOutsideOffer: [{ match: '8,5M' }] as GuardrailReport['promoOutsideOffer'],
        formalAddressMatches: [{ word: 'sizde' }] as GuardrailReport['formalAddressMatches'],
        hasLinkInMainXPost: true,
        isXOverLimit: true,
        xThreadOverLimitIndices: [0, 1],
      }),
    ),
    6,
  );
});

const renderedCarousel = {
  status: 'completed' as const,
  packId: 'p1',
  outputDir: 'd',
  files: [],
  publicUrls: ['/a.jpg'],
  slideCount: 1,
  audit: [],
  renderedAt: 'r',
  durationMs: 1,
};

test('parmak izi render’ı etkilemeyen alanlarda değişmez, etkileyenlerde değişir', () => {
  const c = pack().carousel!;
  assert.equal(carouselFingerprint(c), carouselFingerprint({ ...c, caption: 'başka', renderFingerprint: 'x' }));
  assert.notEqual(
    carouselFingerprint(c),
    carouselFingerprint({ ...c, slides: [{ ...c.slides[0], headline: 'Yeni' }, c.slides[1]] }),
  );
  const x = pack().xPost!;
  assert.equal(xCardFingerprint(x), xCardFingerprint({ ...x, thread: ['farklı'], renderFingerprint: 'x' }));
  assert.notEqual(xCardFingerprint(x), xCardFingerprint({ ...x, mainPost: 'Yeni post' }));
  assert.notEqual(xCardFingerprint(x), xCardFingerprint({ ...x, mediaStyle: 'bold-type' as never }));
});

test('render sonrası düzenlenen içerik eskimiş sayılır ve önizleme yeniden gerekir', () => {
  const p = pack();
  p.xPost = { ...p.xPost!, mediaPublicUrl: '/x.jpg' };
  p.xPost.renderFingerprint = xCardFingerprint(p.xPost);
  p.carousel = { ...p.carousel!, renderFingerprint: carouselFingerprint(p.carousel!) };
  const fresh = buildOverviewModel(p, { carousel: renderedCarousel, reels: null });
  assert.equal(fresh.x?.stale, false);
  assert.equal(fresh.carousel?.stale, false);
  assert.equal(fresh.needsPreviews, false);

  const edited = {
    ...p,
    xPost: { ...p.xPost, mainPost: 'Düzenlendi' },
    carousel: { ...p.carousel, slides: [{ ...p.carousel.slides[0], headline: 'Düzenlendi' }] },
  };
  const stale = buildOverviewModel(edited, { carousel: renderedCarousel, reels: null });
  assert.equal(stale.x?.stale, true);
  assert.equal(stale.carousel?.stale, true);
  assert.equal(stale.needsPreviews, true);
});

test('parmak izi olmayan eski render eskimiş sayılmaz', () => {
  const p = pack();
  p.xPost = { ...p.xPost!, mediaPublicUrl: '/x.jpg' };
  const model = buildOverviewModel(p, { carousel: renderedCarousel, reels: null });
  assert.equal(model.x?.stale, false);
  assert.equal(model.carousel?.stale, false);
  assert.equal(model.needsPreviews, false);
});

test('applyXCardResult render sonucunu ve güncel parmak izini yazar', () => {
  const x = pack().xPost!;
  const next = applyXCardResult(x, {
    status: 'completed',
    packId: 'p1',
    outputDir: 'd',
    mediaPath: 'm.jpg',
    mediaPublicUrl: '/m.jpg',
    width: 1600,
    height: 900,
    aspectRatio: '16:9',
    posterCopy: { headlineLead: 'Başlık' },
    audit: [],
    renderedAt: 'r',
    durationMs: 1,
  });
  assert.equal(next.mediaPublicUrl, '/m.jpg');
  assert.equal(next.mediaAspectRatio, '16:9');
  assert.equal(next.posterCopy?.headlineLead, 'Başlık');
  assert.equal(next.renderFingerprint, xCardFingerprint(next));
});

test('mergeRenderedXPost render sırasında yapılan düzenlemeyi korur ve eskimiş sayar', () => {
  const snapshot = pack().xPost!;
  const rendered = applyXCardResult(snapshot, {
    status: 'completed',
    packId: 'p1',
    outputDir: 'd',
    mediaPath: 'm.jpg',
    mediaPublicUrl: '/m.jpg',
    width: 1600,
    height: 900,
    aspectRatio: '16:9',
    posterCopy: { headlineLead: 'Sunucu başlığı' },
    audit: [],
    renderedAt: 'r',
    durationMs: 1,
  });

  const untouched = mergeRenderedXPost(snapshot, snapshot, rendered);
  assert.deepEqual(untouched, rendered);

  const editedDuringRender = { ...snapshot, mainPost: 'Render sürerken yazıldı', posterCopy: { headlineLead: 'Elle' } };
  const merged = mergeRenderedXPost(editedDuringRender, snapshot, rendered);
  assert.equal(merged.mainPost, 'Render sürerken yazıldı');
  assert.equal(merged.posterCopy?.headlineLead, 'Elle');
  assert.equal(merged.mediaPublicUrl, '/m.jpg');
  assert.equal(merged.mediaAspectRatio, '16:9');
  assert.notEqual(merged.renderFingerprint, xCardFingerprint(merged));
});

test('qualityAverage dört puanın ortalamasını bir ondalığa yuvarlar', () => {
  assert.equal(qualityAverage({ hook: 4, specificity: 5, value: 4, shareability: 4, notes: [], revised: false }), 4.3);
});

test('applyXCardResult carries the render audit onto the post', () => {
  const x = pack().xPost!;
  const next = applyXCardResult(x, {
    status: 'completed',
    packId: 'p1',
    outputDir: 'd',
    mediaPath: 'm.jpg',
    mediaPublicUrl: '/m.jpg',
    width: 1600,
    height: 900,
    aspectRatio: '16:9',
    audit: [{ level: 'warning', type: 'low-contrast', target: 'x.h1', contrastRatio: 3.2 }],
    renderedAt: 'r',
    durationMs: 1,
  });
  assert.deepEqual(next.renderAudit, [{ level: 'warning', type: 'low-contrast', target: 'x.h1', contrastRatio: 3.2 }]);
});

test('mergeRenderedXPost carries the rendered audit even when the founder edited other fields', () => {
  const snapshot = pack().xPost!;
  const rendered = applyXCardResult(snapshot, {
    status: 'completed',
    packId: 'p1',
    outputDir: 'd',
    mediaPath: 'm.jpg',
    mediaPublicUrl: '/m.jpg',
    width: 1600,
    height: 900,
    aspectRatio: '16:9',
    audit: [{ level: 'error', type: 'overflow', target: 'x.h1', overflowPx: 40 }],
    renderedAt: 'r',
    durationMs: 1,
  });

  const editedDuringRender = { ...snapshot, mainPost: 'Render sürerken yazıldı' };
  const merged = mergeRenderedXPost(editedDuringRender, snapshot, rendered);
  assert.deepEqual(merged.renderAudit, rendered.renderAudit);
  assert.equal(merged.mainPost, 'Render sürerken yazıldı');
});

test('buildOverviewModel summarizes render audit findings per card, hidden while stale', () => {
  const basePack = pack();
  const renderedXPost = {
    ...basePack.xPost!,
    mediaPublicUrl: '/renders/p1/x.jpg',
  };
  const target = pack({
    xPost: {
      ...renderedXPost,
      renderFingerprint: xCardFingerprint(renderedXPost),
      renderAudit: [
        { level: 'warning', type: 'low-contrast', target: 'x.h1', contrastRatio: 3.8 },
        { level: 'error', type: 'overflow', target: 'x.p', overflowPx: 12 },
      ],
    },
  });

  const model = buildOverviewModel(target, noArtifacts);
  assert.equal(model.x?.audit?.warnings, 1);
  assert.equal(model.x?.audit?.errors, 1);
  assert.equal(model.x?.audit?.findings.length, 2);
});

test('buildOverviewModel hides the audit summary when the preview is stale', () => {
  const target = pack({
    xPost: {
      ...pack().xPost!,
      mediaPublicUrl: '/renders/p1/x.jpg',
      renderFingerprint: 'stale-fingerprint',
      renderAudit: [{ level: 'error', type: 'overflow', target: 'x.p', overflowPx: 12 }],
    },
  });

  const model = buildOverviewModel(target, noArtifacts);
  assert.equal(model.x?.stale, true);
  assert.equal(model.x?.audit, null);
});
