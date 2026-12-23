import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateReelsTiming,
  detectLinksInXPost,
  evaluatePackGuardrails,
  extractAndMoveXLinks,
  MAX_X_CHARS,
  packRenderSlug,
  scanForbiddenWords,
  scanFormalAddress,
  scanPromoOutsideOffer,
  slugifyFilename,
} from './contentGuardrails';
import type { ContentPack, ReelsScene } from '../types/content';

test('detectLinksInXPost detects http, https, www, and bare .com/.io domains', () => {
  assert.deepEqual(detectLinksInXPost('Clean tweet with zero links and strong opinion.'), []);
  assert.deepEqual(detectLinksInXPost('Check out https://squadpost.app/launch for details'), [
    'https://squadpost.app/launch',
  ]);
  assert.deepEqual(detectLinksInXPost('Read more at example.com/docs today'), ['example.com/docs']);
  assert.deepEqual(detectLinksInXPost('Visit www.acme.io now'), ['www.acme.io']);
});

test('detectLinksInXPost catches short links and shop domains when they carry a path', () => {
  for (const link of [
    'bit.ly/3xYzAb',
    't.me/squadpost',
    'wa.me/905551112233',
    'lnkd.in/eAbC12',
    'amzn.to/4kLm',
    'youtu.be/dQw4w9',
    'linktr.ee/evliyo',
    'goo.gl/maps/abc',
    'firlat.store/urun-1',
  ]) {
    assert.deepEqual(detectLinksInXPost(`Detaylar: ${link} adresinde`), [link], link);
  }
});

test('detectLinksInXPost leaves file names, versions and missing-space sentences alone', () => {
  for (const text of [
    'Node.js ve Next.js ile kurduk.',
    'README.md, server.ts ve package.json dosyalarını aç.',
    'install.sh betiği çalışır.',
    'Done.One more thing: ship it.',
    'Hesaba log.in yapmadan bak.',
    'v2.5 sürümü 3.5x daha hızlı.',
    'Bunu e.g. bir örnekle anlat.',
  ]) {
    assert.deepEqual(detectLinksInXPost(text), [], text);
  }
});

test('extractAndMoveXLinks strips URLs from mainPost and appends them cleanly to bioOrReplyNote', () => {
  const { xPost, movedLinks } = extractAndMoveXLinks({
    mainPost: 'We cut latency by 90% — full teardown: https://squadpost.app/blog/latency',
    thread: ['Details in thread'],
    bioOrReplyNote: 'Drop in reply after 15 mins',
  });

  assert.deepEqual(movedLinks, ['https://squadpost.app/blog/latency']);
  assert.equal(detectLinksInXPost(xPost.mainPost).length, 0);
  assert.equal(xPost.mainPost, 'We cut latency by 90% — full teardown');
  assert.equal(
    xPost.bioOrReplyNote,
    'Drop in reply after 15 mins\nhttps://squadpost.app/blog/latency',
  );

  // Calling again when link is already moved is a clean no-op
  const second = extractAndMoveXLinks(xPost);
  assert.equal(second.movedLinks.length, 0);
  assert.equal(second.xPost.bioOrReplyNote, xPost.bioOrReplyNote);
});

test('scanForbiddenWords catches English and Turkish banned phrases accurately', () => {
  const samplePack: Pick<ContentPack, 'xPost' | 'carousel' | 'reels'> = {
    xPost: {
      mainPost: 'Let us delve into why latency matters in 2026.',
      thread: ['This is a real game-changer for small teams.'],
      bioOrReplyNote: 'Link in bio',
    },
    carousel: {
      caption: 'Bu gerçekten devrim niteliğinde bir yaklaşım.',
      slides: [
        {
          id: 's1',
          slideNumber: 1,
          headline: 'Unlock faster workflows',
          body: 'Ship weekly without meetings.',
          footerNote: '@brand',
        },
      ],
    },
    reels: {
      hookTitle: 'Latency Hook',
      ttsModel: 'fal-ai/elevenlabs/tts/eleven-v3',
      ttsVoiceLabel: 'fal-ai/elevenlabs/tts/eleven-v3',
      caption: 'Short reel',
      aspectRatio: '9:16',
      targetDurationSec: 25,
      scenes: [
        {
          id: 'r1',
          sceneNumber: 1,
          startSec: 0,
          endSec: 3,
          type: 'ai_broll_hook',
          onScreenText: 'Stop waiting',
          voiceover: "In today's fast-paced world, slow builds kill momentum.",
        },
      ],
    },
  };

  const banned = [
    'delve',
    'game-changer',
    'unlock',
    "in today's fast-paced world",
    'devrim niteliğinde',
  ];

  const matches = scanForbiddenWords(samplePack, banned);
  assert.equal(matches.length, 5);
  assert.equal(matches.some((m) => m.platform === 'x' && m.word === 'delve'), true);
  assert.equal(matches.some((m) => m.platform === 'x' && m.word === 'game-changer'), true);
  assert.equal(matches.some((m) => m.platform === 'carousel' && m.word === 'devrim niteliğinde'), true);
  assert.equal(matches.some((m) => m.platform === 'carousel' && m.word === 'unlock'), true);
  assert.equal(
    matches.some((m) => m.platform === 'reels' && m.word === "in today's fast-paced world"),
    true,
  );
});

test('scanForbiddenWords checks carousel template data', () => {
  const matches = scanForbiddenWords(
    {
      carousel: {
        caption: '',
        slides: [
          {
            id: 's1',
            slideNumber: 3,
            headline: 'Temiz',
            body: '',
            footerNote: '',
            archetype: 'steps',
            proofData: { steps: [{ title: 'Unlock the deal' }, { title: 'b' }, { title: 'c' }] },
          },
        ],
      },
    },
    ['unlock'],
  );
  assert.deepEqual(matches, [{ word: 'unlock', platform: 'carousel', location: 'Slide 3' }]);
});

test('scanForbiddenWords checks the slide eyebrow printed on the image', () => {
  const matches = scanForbiddenWords(
    {
      carousel: {
        caption: '',
        slides: [{ id: 's1', slideNumber: 2, headline: 'Temiz', body: '', footerNote: '', eyebrow: 'Game changer' }],
      },
    },
    ['game changer'],
  );
  assert.deepEqual(matches, [{ word: 'game changer', platform: 'carousel', location: 'Slide 2' }]);
});

test('evaluatePackGuardrails flags over-limit tweets (270+), thread replies, and links together', () => {
  assert.equal(MAX_X_CHARS, 270);
  const longText = `${'a'.repeat(260)} https://acme.com`;
  const report = evaluatePackGuardrails(
    {
      xPost: {
        mainPost: longText,
        thread: ['Short reply', 'b'.repeat(275)],
        bioOrReplyNote: '',
      },
    },
    ['delve'],
  );

  assert.equal(report.hasLinkInMainXPost, true);
  assert.equal(report.isXOverLimit, true);
  assert.deepEqual(report.xThreadOverLimitIndices, [3]);
  assert.equal(report.detectedLinks[0], 'https://acme.com');
  assert.equal(report.forbiddenMatches.length, 0);
});

test('calculateReelsTiming scores 58 words (~25s at 140 WPM) as optimal', () => {
  const words58 = Array.from({ length: 58 }, (_, i) => `word${i + 1}`).join(' ');
  const scenes: ReelsScene[] = [
    {
      id: '1',
      sceneNumber: 1,
      startSec: 0,
      endSec: 3,
      type: 'ai_broll_hook',
      onScreenText: 'Hook',
      voiceover: words58.split(' ').slice(0, 8).join(' '),
    },
    {
      id: '2',
      sceneNumber: 2,
      startSec: 3,
      endSec: 25,
      type: 'screen_demo',
      onScreenText: 'Demo',
      voiceover: words58.split(' ').slice(8).join(' '),
    },
  ];

  const summary = calculateReelsTiming(scenes);
  assert.equal(summary.totalWords, 58);
  assert.equal(summary.estimatedSeconds, 25);
  assert.equal(summary.status, 'optimal');
});

test('calculateReelsTiming classifies short and long scripts properly', () => {
  const shortScenes: ReelsScene[] = [
    {
      id: '1',
      sceneNumber: 1,
      startSec: 0,
      endSec: 4,
      type: 'kinetic_title',
      onScreenText: 'Hi',
      voiceover: 'Just ten quick words to test short duration status.',
    },
  ];
  assert.equal(calculateReelsTiming(shortScenes).status, 'short');

  const longScenes: ReelsScene[] = [
    {
      id: '1',
      sceneNumber: 1,
      startSec: 0,
      endSec: 35,
      type: 'kinetic_typography',
      onScreenText: 'Long',
      voiceover: Array.from({ length: 90 }, () => 'spoken').join(' '),
    },
  ];
  assert.equal(calculateReelsTiming(longScenes).status, 'long');
});

test('slugifyFilename sanitizes project titles cleanly', () => {
  assert.equal(slugifyFilename('Project 01 — SaaS Product'), 'project-01-saas-product');
});

test('packRenderSlug joins brand, title and pack id slugs', () => {
  assert.equal(
    packRenderSlug({ name: 'Zodyaq' }, { id: 'pack-1', title: 'Merkür' }),
    `${slugifyFilename('Zodyaq-Merkür')}-${slugifyFilename('pack-1')}`,
  );
});

test('packRenderSlug keeps the pack id even when the long title is cut at 48 characters', () => {
  const title = 'A very long pack title that goes well past the forty eight character cut';
  assert.equal(
    packRenderSlug({ name: 'Zodyaq' }, { id: 'pack-2', title }),
    `${slugifyFilename(`Zodyaq-${title}`)}-${slugifyFilename('pack-2')}`,
  );
});

const xOnly = (mainPost: string): Pick<ContentPack, 'xPost' | 'carousel' | 'reels'> => ({
  xPost: { mainPost, thread: [], bioOrReplyNote: '' },
});

test('scanPromoOutsideOffer flags currency amounts only for non-offer angles', () => {
  const text = 'Pro 499 ₺, ₺499, 1.499 ₺, 0 TL\'ye, $25 ve 3 ay Pro.';
  const matches = scanPromoOutsideOffer(xOnly(text), 'observation').map((m) => m.match);
  assert.deepEqual(matches, ['499 ₺', '₺499', '1.499 ₺', '0 TL', '$25']);
  assert.deepEqual(scanPromoOutsideOffer(xOnly(text), 'offer'), []);
  assert.deepEqual(scanPromoOutsideOffer(xOnly(text), undefined), []);
  assert.deepEqual(scanPromoOutsideOffer(xOnly('3 ay boyunca ücretsiz dene.'), 'myth'), []);
});

test('scanPromoOutsideOffer scans bioOrReplyNote, carousel and reels fields', () => {
  const pack: Pick<ContentPack, 'xPost' | 'carousel' | 'reels'> = {
    xPost: { mainPost: 'Temiz post.', thread: [], bioOrReplyNote: 'Başlangıç 0 ₺' },
    carousel: {
      caption: '',
      slides: [{ id: 's1', slideNumber: 2, headline: 'Plan', body: '999 ₺/ay', footerNote: '' }],
    },
    reels: {
      hookTitle: '€9 deneme',
      ttsModel: 'm',
      ttsVoiceLabel: 'm',
      caption: '',
      aspectRatio: '9:16',
      targetDurationSec: 25,
      scenes: [],
    },
  };
  const locations = scanPromoOutsideOffer(pack, 'how-to').map((m) => m.location);
  assert.deepEqual(locations, ['X Bio/Reply Note', 'Slide 2', 'Reels Hook Title']);
});

test('scanPromoOutsideOffer catches scaled amounts like 8,5M ₺ and 8,5 milyon ₺', () => {
  const matches = scanPromoOutsideOffer(
    xOnly('Bir grupta 8,5M ₺, diğerinde 8,2 milyon ₺, kirası 45 bin TL, bütçe $1.2k.'),
    'myth',
  ).map((m) => m.match);
  assert.deepEqual(matches, ['8,5M ₺', '8,2 milyon ₺', '45 bin TL', '$1.2k']);
  assert.deepEqual(scanPromoOutsideOffer(xOnly('5 milyon kişi, 3 bin grup.'), 'myth'), []);
});

test('scanPromoOutsideOffer skips fields that carry an example label', () => {
  const pack: Pick<ContentPack, 'xPost' | 'carousel' | 'reels'> = {
    xPost: { mainPost: 'Aynı daire 8,5M ₺ (Örnek) diye dolaşıyor.', thread: [], bioOrReplyNote: '' },
    reels: {
      hookTitle: '',
      ttsModel: 'm',
      ttsVoiceLabel: 'm',
      caption: '',
      aspectRatio: '9:16',
      targetDurationSec: 25,
      scenes: [
        {
          id: 'sc1',
          sceneNumber: 2,
          startSec: 3,
          endSec: 8,
          type: 'kinetic_typography',
          onScreenText: '8,5M ₺ — ÖRNEK',
          voiceover: 'Aynı daire bir grupta 8,5 milyon ₺.',
        },
      ],
    },
  };
  const found = scanPromoOutsideOffer(pack, 'observation').map((m) => `${m.location}: ${m.match}`);
  assert.deepEqual(found, ['Reel Scene 2 VO: 8,5 milyon ₺']);
  assert.deepEqual(
    scanPromoOutsideOffer(xOnly('Örneğin 499 ₺ gibi bir plan.'), 'myth').map((m) => m.match),
    ['499 ₺'],
  );
});

test('scanFormalAddress catches siz pronouns and -sInIz verbs in TR only', () => {
  const words = scanFormalAddress(
    xOnly('Size söylüyoruz. SİZE de. Sizinle çalışırız. Formu doldurabilirsiniz, zaman kaybediyorsunuz.'),
    'TR',
  ).map((m) => m.word);
  assert.deepEqual(words, ['size', 'size', 'sizinle', 'doldurabilirsiniz', 'kaybediyorsunuz']);
  assert.deepEqual(scanFormalAddress(xOnly('Yalnız deniz kenarında sen de gel.'), 'TR'), []);
  assert.deepEqual(scanFormalAddress(xOnly('Pick the right size for you.'), 'EN'), []);
  assert.deepEqual(scanFormalAddress(xOnly('Size söylüyoruz.'), undefined), []);
});

test('evaluatePackGuardrails returns empty new warning arrays without options', () => {
  const report = evaluatePackGuardrails(xOnly('Size 499 ₺ diyoruz.'), []);
  assert.deepEqual(report.promoOutsideOffer, []);
  assert.deepEqual(report.formalAddressMatches, []);
  const withOptions = evaluatePackGuardrails(xOnly('Size 499 ₺ diyoruz.'), [], {
    angle: 'observation',
    outputLanguage: 'TR',
  });
  assert.equal(withOptions.promoOutsideOffer.length, 1);
  assert.equal(withOptions.formalAddressMatches.length, 1);
});

test('scanForbiddenWords also checks founder-written slide alt text', () => {
  const pack: Pick<ContentPack, 'xPost' | 'carousel' | 'reels'> = {
    xPost: { mainPost: 'Clean post', thread: [], bioOrReplyNote: '' },
    carousel: {
      caption: 'Clean caption',
      slides: [
        { id: 's1', slideNumber: 1, headline: 'Clean', body: 'Clean', footerNote: '', altText: 'A real game-changer chart' },
      ],
    },
  };
  const matches = scanForbiddenWords(pack, ['game-changer']);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].location, 'Slide 1');
});
