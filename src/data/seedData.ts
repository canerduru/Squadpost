import type { BrandProfile, ContentPack } from '../types/content';

export const DEFAULT_FORBIDDEN_WORDS = [
  'delve',
  'game-changer',
  'unlock',
  "in today's fast-paced world",
  'devrim niteliğinde',
];

export const SEED_BRANDS: BrandProfile[] = [
  {
    id: 'brand-saas-01',
    name: 'Project 01 — SaaS Product',
    niche: 'B2B Software',
    targetAudience: 'Ops leads, technical founders, and RevOps teams at 10–150 person B2B companies',
    accentColor: '#2563EB',
    outputLanguage: 'EN',
    voiceMarkdown: `# Voice & Editorial Rules

## Tone
- Direct, empirical, calm authority. Sound like a founder sharing field notes, never a marketing department.
- Lead with a concrete observation, constraint, or metric before offering the takeaway.

## Structure
- Short sentences. One idea per paragraph.
- Zero hype adjectives ("revolutionary", "seamless", "supercharge").
- Avoid rhetorical questions as hooks when a sharp declarative statement works better.

## Platform Guardrails
- X: Never put external URLs in the main tweet. Put links only in the reply or bio note.
- Instagram Carousel: Keep each slide under 28 words so it scans cleanly on a phone screen.`,
    forbiddenWords: [...DEFAULT_FORBIDDEN_WORDS, 'supercharge', 'seamless'],
    examplePosts: [
      'Most onboarding churn happens before day 3, not day 30. We cut time-to-first-report from 42 minutes to 4 minutes by deleting 6 required setup fields.',
      'Your weekly ops review should not take 3 hours of CSV exports. If a metric requires manual cleanup, nobody trusts it by Friday.',
      'We stopped shipping feature requests from prospects who had never completed a trial. Retention jumped 14% in two quarters.',
    ],
    visualKit: {
      bgColor: '#F8FAFC',
      surfaceColor: '#FFFFFF',
      textColor: '#0F172A',
      accentColor: '#2563EB',
      fontStyle: 'modern-sans',
      carouselTemplate: 'data-card',
    },
    socialAccounts: {
      xHandle: '',
      instagramHandle: '',
      zernioXAccountId: '',
      zernioIgAccountId: '',
    },
    updatedAt: '2026-11-20T09:15:00.000Z',
  },
  {
    id: 'brand-consumer-02',
    name: 'Project 02 — Consumer Brand',
    niche: 'Lifestyle / B2C',
    targetAudience: 'Şehirli, tasarım odaklı, günlük rutinlerinde kalite ve sadelik arayan 25–40 yaş kullanıcılar',
    accentColor: '#D97706',
    outputLanguage: 'TR',
    voiceMarkdown: `# Marka Sesi ve Yazım Kuralları

## Ton
- Sıcak, sade, samimi ama abartısız. Günlük hayattan gerçek gözlemlerle konuş.
- Çeviri kokan kalıplardan uzak dur; doğal Türkçe cümle yapısı kur.

## Yapı
- İlk cümle okuyucunun kendi sabahından ya da alışkanlığından bir sahne yakalasın.
- Gereksiz ünlem, aşırı emoji ve satış baskısı yok.
- Kısa paragraflar; her slaytta tek bir sakin fikir.

## Platform Kuralları
- X: Ana gönderide dış bağlantı verme; yönlendirmeyi bio veya ilk yanıta bırak.
- Instagram Reels: 22–28 saniye aralığında doğal konuşma temposu kur.`,
    forbiddenWords: [...DEFAULT_FORBIDDEN_WORDS, 'ezber bozan', 'kaçırılmayacak fırsat'],
    examplePosts: [
      'Sabah kahvesini aceleyle karton bardakta içtiğimiz günlerde, günün geri kalanı da hep aynı aceleyle geçiyor. İlk 15 dakikayı yavaşlatmak bütün ritmi değiştiriyor.',
      'İyi tasarlanmış bir ürün kendini bağırmaz; masada durduğu yerde gözünü yormaz, eline aldığında ağırlığıyla güven verir.',
      'Yeni seride 4 yerine tek bir renk paletinde karar kıldık. Daha az seçenek, daha sakin bir seçim demek.',
    ],
    visualKit: {
      bgColor: '#FAF7F2',
      surfaceColor: '#FFFFFF',
      textColor: '#1C1917',
      accentColor: '#D97706',
      fontStyle: 'editorial',
      carouselTemplate: 'minimal-quote',
    },
    socialAccounts: {
      xHandle: '',
      instagramHandle: '',
      zernioXAccountId: '',
      zernioIgAccountId: '',
    },
    updatedAt: '2026-11-20T14:30:00.000Z',
  },
  {
    id: 'brand-devtool-03',
    name: 'Project 03 — Dev Tool',
    niche: 'Developer Infrastructure',
    targetAudience: 'Staff engineers, indie builders, and backend teams shipping TypeScript & Postgres apps',
    accentColor: '#059669',
    outputLanguage: 'EN',
    voiceMarkdown: `# Engineering Voice Guide

## Tone
- Crisp, technical, zero fluff. Respect the reader's time and intelligence.
- Show real numbers (ms, KB, p99, lines of config) rather than abstract claims.

## Structure
- Problem -> Constraint -> Concrete architecture choice -> Result.
- Prefer code-adjacent clarity over storytelling tropes.
- Never use corporate buzzwords or empty engagement bait.

## Platform Guardrails
- X: Main post stays link-free so reach isn't throttled; drop GitHub/docs link in reply note.
- Carousel: Use clear numbered steps with scannable technical takeaways.`,
    forbiddenWords: [...DEFAULT_FORBIDDEN_WORDS, 'next-gen', 'blazingly fast'],
    examplePosts: [
      'Moving queue workers from polling every 500ms to LISTEN/NOTIFY dropped idle Postgres CPU from 24% to 1.8%. Sometimes the boring primitive wins.',
      'Your CLI should return useful output in under 80ms. Anything slower breaks keyboard flow and engineers stop running it locally.',
      'We replaced 1,400 lines of custom retry glue with a single SQLite state table. Debugging failed jobs now takes one SELECT query.',
    ],
    visualKit: {
      bgColor: '#F4F7F5',
      surfaceColor: '#FFFFFF',
      textColor: '#0B1612',
      accentColor: '#059669',
      fontStyle: 'tech-mono',
      carouselTemplate: 'step-guide',
    },
    socialAccounts: {
      xHandle: '',
      instagramHandle: '',
      zernioXAccountId: '',
      zernioIgAccountId: '',
    },
    updatedAt: '2026-11-21T11:00:00.000Z',
  },
];

export const SEED_PACKS: ContentPack[] = [
  {
    id: 'pack-seed-01',
    brandId: 'brand-saas-01',
    title: 'Cutting B2B Onboarding Setup from 42m to 4m',
    sourceType: 'text',
    sourceInput:
      'We deleted 6 required onboarding steps yesterday. New accounts now land straight on a live sample dashboard with one CSV import button. Trial-to-active went from 28% to 51% in 10 days.',
    status: 'draft',
    createdAt: '2026-11-22T08:10:00.000Z',
    updatedAt: '2026-11-22T08:10:00.000Z',
    formats: { xPost: true, carousel: true, reels: true },
    xPost: {
      mainPost:
        'We deleted 6 required onboarding steps last week.\n\nInstead of a setup wizard, new accounts land straight on a populated workspace with one CSV import button.\n\nDay-1 activation jumped from 28% to 51% in ten days.',
      thread: [
        'We used to ask for team invites, billing roles, and custom tags before showing a single chart. Almost half of signups closed the tab on step 3.',
        'Now users see the finished workflow first and configure settings only after they care. Friction should happen after value, never before it.',
      ],
      bioOrReplyNote: 'Drop changelog link in first reply after 15 mins: /changelog/onboarding-v2',
    },
    carousel: {
      caption:
        'Deleting 6 onboarding fields doubled our Day-1 activation faster than any feature we shipped this quarter. Swipe through the exact before/after teardown.',
      slides: [
        {
          id: 'p1-s1',
          slideNumber: 1,
          headline: 'We deleted 6 setup steps. Activation jumped 28% -> 51%.',
          body: 'Why showing the finished workspace first beats every onboarding wizard.',
          footerNote: 'Swipe for the teardown ->',
        },
        {
          id: 'p1-s2',
          slideNumber: 2,
          headline: 'The old mistake: homework before value',
          body: 'New users had to invite teammates, pick roles, and tag pipelines before seeing a single report.',
          footerNote: '47% dropped at step 3',
        },
        {
          id: 'p1-s3',
          slideNumber: 3,
          headline: '42 minutes down to 4 minutes',
          body: 'Time-to-first-report dropped by 90% when we preloaded a realistic sample workspace.',
          footerNote: 'Measured across 180 trials',
        },
        {
          id: 'p1-s4',
          slideNumber: 4,
          headline: 'One clear import button',
          body: 'Replace empty states with one obvious CSV or API sync trigger right above the table.',
          footerNote: 'Zero blank screens',
        },
        {
          id: 'p1-s5',
          slideNumber: 5,
          headline: 'Move configuration behind intent',
          body: 'Ask for roles and permissions only when the user actually clicks Share or Export.',
          footerNote: 'Save this for your next onboarding audit',
        },
      ],
    },
    reels: {
      hookTitle: 'Deleting 6 Setup Fields Doubled Activation',
      ttsModel: 'fal-ai/elevenlabs/tts/eleven-v3',
      ttsVoiceLabel: 'fal-ai/elevenlabs/tts/eleven-v3',
      caption:
        'Stop making new users fill out a 6-step form before they see what your product actually does. Here is what changed when we deleted our setup wizard.',
      aspectRatio: '9:16',
      targetDurationSec: 25,
      scenes: [
        {
          id: 'p1-r1',
          sceneNumber: 1,
          startSec: 0,
          endSec: 3,
          type: 'ai_broll_hook',
          onScreenText: 'We deleted 6 onboarding steps.',
          voiceover: 'We deleted six onboarding steps last week and activation doubled.',
          visualPrompt:
            'Minimalist overhead shot of a founder desk in soft morning Scandinavian light, notebook page being cleanly torn out, shallow depth of field, 35mm film texture, calm neutral palette.',
        },
        {
          id: 'p1-r2',
          sceneNumber: 2,
          startSec: 3,
          endSec: 11,
          type: 'screen_demo',
          onScreenText: '42 min -> 4 min to first report',
          voiceover:
            'Before, new signups hit a six-screen setup wizard asking for team roles and tags. Almost half closed the tab before seeing a single chart.',
        },
        {
          id: 'p1-r3',
          sceneNumber: 3,
          startSec: 11,
          endSec: 21,
          type: 'data_highlight',
          onScreenText: '28% -> 51% Day-1 Activation',
          voiceover:
            'Now every account opens straight into a live sample workspace with one CSV import button. Day-one activation jumped from twenty-eight to fifty-one percent.',
        },
        {
          id: 'p1-r4',
          sceneNumber: 4,
          startSec: 21,
          endSec: 26,
          type: 'kinetic_title',
          onScreenText: 'Show value first. Ask for setup later.',
          voiceover:
            'Show the finished workspace first, and hide setup until they actually need it.',
        },
      ],
    },
  },
  {
    id: 'pack-seed-02',
    brandId: 'brand-consumer-02',
    title: 'Sabah Rutininde İlk 15 Dakika',
    sourceType: 'audio',
    sourceInput:
      'Sesli not özeti: Sabah telefona bakmadan önceki ilk 15 dakikayı sakin geçirmek bütün günün temposunu belirliyor. Yeni seramik kupa serisini bu yüzden tek elde rahat tutulan mat dokuda tasarladık.',
    sourceAudioName: 'sabah-notu-22nov.m4a',
    status: 'draft',
    createdAt: '2026-11-22T09:40:00.000Z',
    updatedAt: '2026-11-22T09:40:00.000Z',
    formats: { xPost: true, carousel: true, reels: true },
    xPost: {
      mainPost:
        'Sabah uyandıktan sonraki ilk 15 dakika telefona bakmadan geçince günün kalanı da aynı sakinlikte akıyor.\n\nYeni mat seramik serisini tam bu sessiz başlangıç için, elde sıcaklığı hissedilen tek bir formda tasarladık.',
      thread: [
        'Çoğu gün acelemiz işten değil, sabah ilk bildirimle başlayan zihinsel gürültüden geliyor. Küçük bir fiziksel ritüel o gürültüyü kesiyor.',
      ],
      bioOrReplyNote: 'Koleksiyon bağlantısını yalnızca Instagram bio ve ilk yanıtta paylaş.',
    },
    carousel: {
      caption:
        'Günün ritmi ilk 15 dakikada kuruluyor. Yeni mat seramik serisinin tasarım notları ve sade sabah rutini için kaydır.',
      slides: [
        {
          id: 'p2-s1',
          slideNumber: 1,
          headline: 'Günün temposu ilk 15 dakikada belirlenir.',
          body: 'Bildirimlerden önce kendine ayırdığın kısa bir sessizlik bütün günü değiştirir.',
          footerNote: 'Tasarım notları ->',
        },
        {
          id: 'p2-s2',
          slideNumber: 2,
          headline: 'Karton bardak hızı vs. seramik sakinliği',
          body: 'Aceleyle içilen kahve zihne tek bir mesaj verir: yetişmen gereken bir yer var.',
          footerNote: '02 / Ritüel',
        },
        {
          id: 'p2-s3',
          slideNumber: 3,
          headline: 'Neden tek form ve mat doku?',
          body: 'Parlak yüzeyler yerine ışığı yumuşatan, avuç içinde dengeli duran ham taş dokusu seçtik.',
          footerNote: '03 / Malzeme',
        },
        {
          id: 'p2-s4',
          slideNumber: 4,
          headline: 'Daha az seçenek, daha sakin masa',
          body: 'Dört farklı renk yerine sıcak kum ve kırık beyaz tonlarında zamansız iki parça.',
          footerNote: '04 / Palet',
        },
        {
          id: 'p2-s5',
          slideNumber: 5,
          headline: 'Yarın sabah 15 dakika erken değil, sadece sakin başla.',
          body: 'Telefonu mutfak dışında bırak, ilk yudumu masada oturarak al.',
          footerNote: 'Kaydet ve yarın dene',
        },
      ],
    },
    reels: {
      hookTitle: 'İlk 15 Dakika Ritüeli',
      ttsModel: 'fal-ai/elevenlabs/tts/eleven-v3',
      ttsVoiceLabel: 'fal-ai/elevenlabs/tts/eleven-v3',
      caption:
        'Sabah ilk 15 dakikada telefonu bir kenara bırakıp sakin bir kahve molasıyla güne başlamak üzerine kısa tasarım notu.',
      aspectRatio: '9:16',
      targetDurationSec: 24,
      scenes: [
        {
          id: 'p2-r1',
          sceneNumber: 1,
          startSec: 0,
          endSec: 3,
          type: 'ai_broll_hook',
          onScreenText: 'İlk 15 dakika bütün günü belirler.',
          voiceover: 'Sabahın ilk on beş dakikası bütün günün hızını belirliyor.',
          visualPrompt:
            'Warm morning sunlight hitting a matte stoneware ceramic mug on a pale oak table, gentle steam rising, quiet minimalist apartment, slow 24fps cinematic motion.',
        },
        {
          id: 'p2-r2',
          sceneNumber: 2,
          startSec: 3,
          endSec: 12,
          type: 'kinetic_typography',
          onScreenText: 'Bildirimlerden önce kısa bir sessizlik',
          voiceover:
            'Güne ekrana bakarak başladığımızda zihnimiz hemen başkasının gündemine geçiyor. Oysa küçük bir masa ritüeli o gürültüyü kesiyor.',
        },
        {
          id: 'p2-r3',
          sceneNumber: 3,
          startSec: 12,
          endSec: 20,
          type: 'screen_demo',
          onScreenText: 'Mat seramik · Dengeli ağırlık',
          voiceover:
            'Yeni seriyi bu yüzden sade iki tonda ve elde dengeli duran mat bir dokuda ürettik.',
        },
        {
          id: 'p2-r4',
          sceneNumber: 4,
          startSec: 20,
          endSec: 25,
          type: 'kinetic_title',
          onScreenText: 'Yarın sabah acele etme.',
          voiceover: 'Yarın sabah telefonu beş dakika geç aç ve sadece kahveni iç.',
        },
      ],
    },
  },
  {
    id: 'pack-seed-03',
    brandId: 'brand-devtool-03',
    title: 'Replacing Redis Queue Glue with SQLite WAL Mode',
    sourceType: 'text',
    sourceInput:
      'For solo SaaS workers handling <200 jobs/sec, SQLite in WAL mode replaced Redis + BullMQ completely. Zero extra Docker container, inspectable with one SELECT query, and p99 enqueue is 0.4ms.',
    status: 'approved',
    createdAt: '2026-11-21T16:20:00.000Z',
    updatedAt: '2026-11-21T18:05:00.000Z',
    formats: { xPost: true, carousel: true, reels: true },
    xPost: {
      mainPost:
        'We replaced Redis + BullMQ with a single SQLite table in WAL mode for our background render queue.\n\n- 0.4ms p99 enqueue\n- Zero extra containers to babysit\n- Failed jobs debugged with one SELECT query\n\nBoring local primitives age well.',
      thread: [
        'If your worker processes under 200 jobs per second, a separate broker often adds more failure modes than throughput.',
      ],
      bioOrReplyNote: 'Share GitHub schema snippet in first reply.',
    },
    carousel: {
      caption:
        'You probably do not need Redis for a background job queue under 200 jobs/sec. Here is the 5-step SQLite WAL setup we run in production.',
      slides: [
        {
          id: 'p3-s1',
          slideNumber: 1,
          headline: 'One SQLite table replaced our Redis queue.',
          body: '0.4ms p99 enqueue, zero extra containers, full SQL visibility.',
          footerNote: '01 / Architecture',
        },
        {
          id: 'p3-s2',
          slideNumber: 2,
          headline: 'Enable WAL + busy_timeout',
          body: 'PRAGMA journal_mode = WAL lets readers inspect queue state while workers claim jobs concurrently.',
          footerNote: '02 / Config',
        },
        {
          id: 'p3-s3',
          slideNumber: 3,
          headline: 'Atomic claim with UPDATE ... RETURNING',
          body: 'No distributed lock library needed. Claim the next pending row in a single statement.',
          footerNote: '03 / Locking',
        },
        {
          id: 'p3-s4',
          slideNumber: 4,
          headline: 'Debug retries with plain SQL',
          body: 'SELECT id, error, attempts FROM jobs WHERE status = "failed" beats digging through opaque Redis keys.',
          footerNote: '04 / Observability',
        },
        {
          id: 'p3-s5',
          slideNumber: 5,
          headline: 'Scale the architecture when metrics ask for it',
          body: 'Keep your local stack small so one developer can understand every byte.',
          footerNote: 'Save for your next worker service',
        },
      ],
    },
    reels: {
      hookTitle: 'SQLite WAL Queue vs Redis',
      ttsModel: 'fal-ai/elevenlabs/tts/eleven-v3',
      ttsVoiceLabel: 'fal-ai/elevenlabs/tts/eleven-v3',
      caption:
        'Replaced Redis and BullMQ with one SQLite table in WAL mode. Faster local dev, zero extra containers, 0.4ms enqueue.',
      aspectRatio: '9:16',
      targetDurationSec: 24,
      scenes: [
        {
          id: 'p3-r1',
          sceneNumber: 1,
          startSec: 0,
          endSec: 3,
          type: 'kinetic_title',
          onScreenText: 'We deleted Redis from our worker stack.',
          voiceover: 'We deleted Redis from our background worker stack this week.',
        },
        {
          id: 'p3-r2',
          sceneNumber: 2,
          startSec: 3,
          endSec: 12,
          type: 'data_highlight',
          onScreenText: '0.4ms p99 enqueue · 0 extra containers',
          voiceover:
            'Under two hundred jobs per second, SQLite in WAL mode handles concurrent claims with zero extra containers and point-four millisecond enqueue.',
        },
        {
          id: 'p3-r3',
          sceneNumber: 3,
          startSec: 12,
          endSec: 20,
          type: 'screen_demo',
          onScreenText: 'UPDATE jobs SET status="running" RETURNING *',
          voiceover:
            'One atomic UPDATE RETURNING statement claims the job, and debugging retries takes a single SELECT query.',
        },
        {
          id: 'p3-r4',
          sceneNumber: 4,
          startSec: 20,
          endSec: 25,
          type: 'kinetic_title',
          onScreenText: 'Pick the simplest primitive that fits.',
          voiceover: 'Keep the stack small until real throughput forces you to split it.',
        },
      ],
    },
  },
];
