import type {
  ContentPack,
  ForbiddenMatch,
  GuardrailReport,
  ReelsScene,
  ReelsTimingSummary,
  XPost,
} from '../types/content';

export const MAX_X_CHARS = 270;

const URL_REGEX = /(?:https?:\/\/\S+|www\.\S+|\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|io|ai|co|dev|app|org|net|xyz|tr)\b(?:\/\S*)?)/gi;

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
      checkText(`${slide.headline} ${slide.body} ${slide.footerNote}`, 'carousel', `Slide ${slide.slideNumber}`);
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

export function evaluatePackGuardrails(
  pack: Pick<ContentPack, 'xPost' | 'carousel' | 'reels'>,
  forbiddenWords: string[],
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
