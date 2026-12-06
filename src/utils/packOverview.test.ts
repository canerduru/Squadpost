import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOverviewModel, countGuardrailWarnings } from './packOverview';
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
