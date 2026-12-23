import type {
  BrandProfile,
  CarouselSlide,
  ContentPack,
  ForbiddenMatch,
  FormalAddressMatch,
  GuardrailReport,
  OutputLanguage,
  PlatformTab,
  PostAngle,
  PromoMatch,
  ReelsScene,
  ReelsTimingSummary,
  XPost,
} from '../types/content';

export const MAX_X_CHARS = 270;

// Short-link and shop TLDs count only with a path: bare "log.in" or a missing-space "Done.One" must not be moved out of the post.
const URL_REGEX =
  /(?:https?:\/\/\S+|www\.\S+|\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|io|ai|co|dev|app|org|net|xyz|tr)\b(?:\/\S*)?|\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:ly|me|so|gg|to|in|be|ee|gl|cc|fm|tv|us|uk|de|eu|biz|pro|one|info|link|blog|page|live|news|site|shop|store|tech|online|studio)\/\S+)/gi;

const WPM_SPEAKING_RATE = 140;

export function normalizeForLocale(value: string): string {
  return value.toLowerCase().replace(/i\u0307/g, 'i').trim();
}

export function detectLinksInXPost(mainPost: string): string[] {
  if (!mainPost) return [];
  const matches = mainPost.match(URL_REGEX);
  if (!matches) return [];
  return Array.from(new Set(matches.map((m) => m.trim())));
}

export function extractAndMoveXLinks(xPost: XPost): { xPost: XPost; movedLinks: string[] } {
  const detected = detectLinksInXPost(xPost.mainPost);
  if (detected.length === 0) {
    return { xPost, movedLinks: [] };
  }

  let cleanedMain = xPost.mainPost.replace(URL_REGEX, ' ');
  cleanedMain = cleanedMain
    .split('\n')
    .map((line) =>
      line
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\s+([,.;:!?])/g, '$1')
        .replace(/[:\-–—]\s*$/, '')
        .trim(),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const existingNote = (xPost.bioOrReplyNote ?? '').trim();
  const missingLinks = detected.filter(
    (link) => !existingNote.toLowerCase().includes(link.toLowerCase()),
  );
  const nextNote =
    missingLinks.length > 0
      ? existingNote
        ? `${existingNote}\n${missingLinks.join(' ')}`
        : missingLinks.join(' ')
      : existingNote;

  return {
    xPost: {
      ...xPost,
      mainPost: cleanedMain,
      bioOrReplyNote: nextNote,
    },
    movedLinks: detected,
  };
}

function slideText(slide: CarouselSlide): string {
  const proof = slide.proofData;
  return [
    slide.eyebrow,
    slide.headline,
    slide.body,
    slide.footerNote,
    slide.altText,
    ...(proof?.chatItems ?? []).flatMap((item) => [item.who, item.text, item.value]),
    ...(proof?.steps ?? []).flatMap((step) => [step.title, step.detail]),
    proof?.beforeText,
    proof?.afterText,
    proof?.metricValue,
    proof?.metricLabel,
  ]
    .filter(Boolean)
    .join(' ');
}

function containsForbiddenPhrase(text: string, phrase: string): boolean {
  const normalizedText = normalizeForLocale(text);
  const normalizedPhrase = normalizeForLocale(phrase);
  if (!normalizedPhrase) return false;

  // Escape regex metacharacters
  const escaped = normalizedPhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Use Unicode-friendly non-letter boundary check so Turkish diacritics work accurately
  const boundaryPattern = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'u');
  return boundaryPattern.test(normalizedText);
}

export function scanForbiddenWords(
  pack: Pick<ContentPack, 'xPost' | 'carousel' | 'reels'>,
  forbiddenWords: string[],
): ForbiddenMatch[] {
  const cleanedWords = forbiddenWords.map((w) => w.trim()).filter(Boolean);
  if (cleanedWords.length === 0) return [];

  const matches: ForbiddenMatch[] = [];

  const checkText = (text: string | undefined, platform: ForbiddenMatch['platform'], location: string) => {
    if (!text) return;
    for (const word of cleanedWords) {
      if (containsForbiddenPhrase(text, word)) {
        matches.push({ word, platform, location });
      }
    }
  };

  if (pack.xPost) {
    checkText(pack.xPost.mainPost, 'x', 'X Main Post');
    pack.xPost.thread.forEach((reply, idx) => {
      checkText(reply, 'x', `X Thread #${idx + 2}`);
    });
  }

  if (pack.carousel) {
    checkText(pack.carousel.caption, 'carousel', 'IG Carousel Caption');
    pack.carousel.slides.forEach((slide) => {
      checkText(slideText(slide), 'carousel', `Slide ${slide.slideNumber}`);
    });
  }

  if (pack.reels) {
    checkText(pack.reels.caption, 'reels', 'Reels Caption');
    pack.reels.scenes.forEach((scene) => {
      checkText(scene.voiceover, 'reels', `Reel Scene ${scene.sceneNumber} VO`);
      checkText(scene.onScreenText, 'reels', `Reel Scene ${scene.sceneNumber} Text`);
    });
  }

  return matches;
}

const PRICE_AMOUNT = String.raw`\d(?:[\d.,]*\d)?(?:\s?(?:milyar|milyon|mn|bin|m|k)(?!\p{L}))?`;
const PROMO_PRICE_REGEX = new RegExp(
  String.raw`(?:[₺$€]\s?${PRICE_AMOUNT}|${PRICE_AMOUNT}\s?(?:₺|tl(?!\p{L})|\$|€))`,
  'giu',
);
const EXAMPLE_LABEL_REGEX = /(?<!\p{L})(?:örnek|example)(?!\p{L})/u;
const FORMAL_PRONOUN_REGEX = /(?<!\p{L})siz(?:ler)?(?:e|i|in|inle|de|den|ce)?(?!\p{L})/giu;
const FORMAL_VERB_REGEX = /\p{L}+(?:siniz|sınız|sunuz|sünüz)(?!\p{L})/giu;

export interface LocatedText {
  text: string;
  platform: PlatformTab;
  location: string;
}

export function collectPackTexts(pack: Pick<ContentPack, 'xPost' | 'carousel' | 'reels'>): LocatedText[] {
  const out: LocatedText[] = [];
  const push = (text: string | undefined, platform: PlatformTab, location: string) => {
    if (text && text.trim()) out.push({ text, platform, location });
  };
  if (pack.xPost) {
    push(pack.xPost.mainPost, 'x', 'X Main Post');
    pack.xPost.thread.forEach((reply, idx) => push(reply, 'x', `X Thread #${idx + 2}`));
    push(pack.xPost.bioOrReplyNote, 'x', 'X Bio/Reply Note');
  }
  if (pack.carousel) {
    push(pack.carousel.caption, 'carousel', 'IG Carousel Caption');
    pack.carousel.slides.forEach((slide) =>
      push(slideText(slide), 'carousel', `Slide ${slide.slideNumber}`),
    );
  }
  if (pack.reels) {
    push(pack.reels.hookTitle, 'reels', 'Reels Hook Title');
    push(pack.reels.caption, 'reels', 'Reels Caption');
    pack.reels.scenes.forEach((scene) => {
      push(scene.voiceover, 'reels', `Reel Scene ${scene.sceneNumber} VO`);
      push(scene.onScreenText, 'reels', `Reel Scene ${scene.sceneNumber} Text`);
    });
  }
  return out;
}

export function scanPromoOutsideOffer(
  pack: Pick<ContentPack, 'xPost' | 'carousel' | 'reels'>,
  angle: PostAngle | undefined,
): PromoMatch[] {
  if (!angle || angle === 'offer') return [];
  return collectPackTexts(pack).flatMap(({ text, platform, location }) =>
    EXAMPLE_LABEL_REGEX.test(normalizeForLocale(text))
      ? []
      : (text.match(PROMO_PRICE_REGEX) ?? []).map((match) => ({
          platform,
          location,
          match,
        })),
  );
}

export function scanFormalAddress(
  pack: Pick<ContentPack, 'xPost' | 'carousel' | 'reels'>,
  outputLanguage: OutputLanguage | undefined,
): FormalAddressMatch[] {
  if (outputLanguage !== 'TR') return [];
  return collectPackTexts(pack).flatMap(({ text, platform, location }) => {
    const normalized = normalizeForLocale(text);
    const words = [
      ...(normalized.match(FORMAL_PRONOUN_REGEX) ?? []),
      ...(normalized.match(FORMAL_VERB_REGEX) ?? []),
    ];
    return words.map((word) => ({ platform, location, word }));
  });
}

export function evaluatePackGuardrails(
  pack: Pick<ContentPack, 'xPost' | 'carousel' | 'reels'>,
  forbiddenWords: string[],
  options: { angle?: PostAngle; outputLanguage?: OutputLanguage } = {},
): GuardrailReport {
  const mainPost = pack.xPost?.mainPost ?? '';
  const detectedLinks = detectLinksInXPost(mainPost);
  const forbiddenMatches = scanForbiddenWords(pack, forbiddenWords);
  const xCharCount = mainPost.length;
  const xThreadOverLimitIndices: number[] = [];
  if (pack.xPost?.thread) {
    pack.xPost.thread.forEach((reply, idx) => {
      if (reply.length > MAX_X_CHARS) {
        xThreadOverLimitIndices.push(idx + 2);
      }
    });
  }

  return {
    forbiddenMatches,
    hasLinkInMainXPost: detectedLinks.length > 0,
    detectedLinks,
    xCharCount,
    isXOverLimit: xCharCount > MAX_X_CHARS,
    xThreadOverLimitIndices,
    promoOutsideOffer: scanPromoOutsideOffer(pack, options.angle),
    formalAddressMatches: scanFormalAddress(pack, options.outputLanguage),
  };
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function calculateReelsTiming(scenes: ReelsScene[]): ReelsTimingSummary {
  const sceneDurations = scenes.map((scene) => {
    const words = countWords(scene.voiceover);
    if (words === 0) {
      return Math.max(1, scene.endSec - scene.startSec);
    }
    return Math.max(1.5, Number(((words / WPM_SPEAKING_RATE) * 60).toFixed(1)));
  });

  const totalWords = scenes.reduce((sum, scene) => sum + countWords(scene.voiceover), 0);
  const estimatedSeconds =
    totalWords > 0
      ? Math.round((totalWords / WPM_SPEAKING_RATE) * 60)
      : scenes.reduce((sum, scene) => sum + Math.max(0, scene.endSec - scene.startSec), 0);

  let status: ReelsTimingSummary['status'] = 'optimal';
  if (estimatedSeconds < 20) {
    status = 'short';
  } else if (estimatedSeconds > 30) {
    status = 'long';
  }

  return {
    totalWords,
    estimatedSeconds,
    sceneDurations,
    status,
  };
}

export function slugifyFilename(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'squadpost-export'
  );
}

// The pack id keeps folders apart: the title slug is cut at 48 characters and titles can repeat.
export function packRenderSlug(brand: Pick<BrandProfile, 'name'>, pack: Pick<ContentPack, 'id' | 'title'>): string {
  return `${slugifyFilename(`${brand.name}-${pack.title}`)}-${slugifyFilename(pack.id)}`;
}
