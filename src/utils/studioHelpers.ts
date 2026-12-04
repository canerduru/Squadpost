import { DEFAULT_FORBIDDEN_WORDS } from '../data/seedData';
import type {
  BrandLogoPlacement,
  BrandProfile,
  CarouselContent,
  CarouselSlide,
  CarouselTemplate,
  ContentPack,
  FontStyle,
  GuardrailReport,
  OutputLanguage,
  PackCostEstimate,
  ReelsBlueprint,
  ReelsScene,
  XPost,
} from '../types/content';

export const DEFAULT_LOGO_PLACEMENT: BrandLogoPlacement = {
  carousel: true,
  reels: false,
  xCard: false,
};

export function hasBrandLogo(brand: Pick<BrandProfile, 'visualKit'>): boolean {
  return Boolean(brand.visualKit.logoPath || brand.visualKit.logoPublicUrl);
}

export function resolveCarouselShowLogo(
  carousel: Pick<CarouselContent, 'showLogo'> | undefined,
  brand: Pick<BrandProfile, 'visualKit'>,
): boolean {
  if (!hasBrandLogo(brand)) return false;
  if (typeof carousel?.showLogo === 'boolean') return carousel.showLogo;
  return brand.visualKit.logoPlacement?.carousel ?? DEFAULT_LOGO_PLACEMENT.carousel;
}

export function resolveReelsShowLogo(
  reels: Pick<ReelsBlueprint, 'showLogo'> | undefined,
  brand: Pick<BrandProfile, 'visualKit'>,
): boolean {
  if (!hasBrandLogo(brand)) return false;
  if (typeof reels?.showLogo === 'boolean') return reels.showLogo;
  return brand.visualKit.logoPlacement?.reels ?? DEFAULT_LOGO_PLACEMENT.reels;
}

const HEX6_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function isValidHex6(value: string): boolean {
  return HEX6_PATTERN.test(value.trim());
}

export function safeColorInputValue(value: string, fallback = '#111111'): string {
  const trimmed = value.trim();
  return HEX6_PATTERN.test(trimmed) ? trimmed : fallback;
}

export function reorderSlides(
  slides: CarouselSlide[],
  fromIndex: number,
  direction: 'left' | 'right',
): { slides: CarouselSlide[]; nextIndex: number } {
  const targetIndex = direction === 'left' ? fromIndex - 1 : fromIndex + 1;
  if (
    fromIndex < 0 ||
    fromIndex >= slides.length ||
    targetIndex < 0 ||
    targetIndex >= slides.length
  ) {
    return { slides, nextIndex: fromIndex };
  }

  const next = [...slides];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(targetIndex, 0, moved);

  const renumbered = next.map((slide, idx) => ({
    ...slide,
    slideNumber: idx + 1,
  }));

  return { slides: renumbered, nextIndex: targetIndex };
}

export function addReelsScene(
  scenes: ReelsScene[],
  defaults: { onScreenText: string; voiceover: string },
  idFactory: () => string = () => `scene-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
): ReelsScene[] {
  const lastEnd = scenes.length > 0 ? scenes[scenes.length - 1].endSec : 0;
  const newScene: ReelsScene = {
    id: idFactory(),
    sceneNumber: scenes.length + 1,
    startSec: lastEnd,
    endSec: lastEnd + 5,
    type: 'kinetic_typography',
    onScreenText: defaults.onScreenText,
    voiceover: defaults.voiceover,
  };

  return [...scenes, newScene].map((scene, idx) => ({
    ...scene,
    sceneNumber: idx + 1,
  }));
}

export function removeReelsScene(scenes: ReelsScene[], indexToRemove: number): ReelsScene[] {
  if (scenes.length <= 1 || indexToRemove < 0 || indexToRemove >= scenes.length) {
    return scenes;
  }

  return scenes
    .filter((_, idx) => idx !== indexToRemove)
    .map((scene, idx) => ({
      ...scene,
      sceneNumber: idx + 1,
    }));
}

export function formatXPostForClipboard(xPost: XPost): string {
  const parts = [xPost.mainPost.trim()];
  for (const reply of xPost.thread) {
    const cleaned = reply.trim();
    if (cleaned) {
      parts.push(cleaned);
    }
  }
  return parts.filter(Boolean).join('\n\n');
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatDateToDatetimeLocal(date: Date): string {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  const hours = pad2(date.getHours());
  const minutes = pad2(date.getMinutes());
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export function getDefaultScheduleInputValue(baseNow: Date = new Date()): string {
  const tomorrow = new Date(
    baseNow.getFullYear(),
    baseNow.getMonth(),
    baseNow.getDate() + 1,
    10,
    0,
    0,
    0,
  );
  return formatDateToDatetimeLocal(tomorrow);
}

export function isoToDatetimeLocal(isoString?: string): string | null {
  if (!isoString) return null;
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return null;
  return formatDateToDatetimeLocal(parsed);
}

export type BrandImportResult =
  | { ok: true; brand: BrandProfile }
  | { ok: false; errorCode: 'invalid_json' | 'invalid_schema' };

const VALID_FONT_STYLES: ReadonlySet<FontStyle> = new Set([
  'editorial',
  'modern-sans',
  'tech-mono',
]);

const VALID_TEMPLATES: ReadonlySet<CarouselTemplate> = new Set([
  'minimal-quote',
  'data-card',
  'step-guide',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateAndParseBrandJson(
  rawText: string,
  existingIds: string[] = [],
): BrandImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, errorCode: 'invalid_json' };
  }

  if (!isRecord(parsed)) {
    return { ok: false, errorCode: 'invalid_schema' };
  }

  const name = typeof parsed.name === 'string' ? parsed.name.trim() : '';
  const niche = typeof parsed.niche === 'string' ? parsed.niche.trim() : '';
  const voiceMarkdown =
    typeof parsed.voiceMarkdown === 'string' ? parsed.voiceMarkdown.trim() : '';

  if (!name || !niche || !voiceMarkdown || !isRecord(parsed.visualKit)) {
    return { ok: false, errorCode: 'invalid_schema' };
  }

  const rawKit = parsed.visualKit;
  const accentColor =
    typeof parsed.accentColor === 'string' && isValidHex6(parsed.accentColor)
      ? parsed.accentColor.trim()
      : '#111111';

  const outputLanguage: OutputLanguage = parsed.outputLanguage === 'TR' ? 'TR' : 'EN';

  const rawFont = rawKit.fontStyle;
  const fontStyle: FontStyle =
    typeof rawFont === 'string' && VALID_FONT_STYLES.has(rawFont as FontStyle)
      ? (rawFont as FontStyle)
      : 'modern-sans';

  const rawTemplate = rawKit.carouselTemplate;
  const carouselTemplate: CarouselTemplate =
    typeof rawTemplate === 'string' && VALID_TEMPLATES.has(rawTemplate as CarouselTemplate)
      ? (rawTemplate as CarouselTemplate)
      : 'minimal-quote';

  const forbiddenWords = Array.isArray(parsed.forbiddenWords)
    ? parsed.forbiddenWords
        .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
        .map((w) => w.trim())
    : [...DEFAULT_FORBIDDEN_WORDS];

  const examplePosts = Array.isArray(parsed.examplePosts)
    ? parsed.examplePosts
        .filter((p): p is string => typeof p === 'string')
        .slice(0, 5)
    : [];

  const rawSocial = isRecord(parsed.socialAccounts) ? parsed.socialAccounts : {};

  const existingSet = new Set(existingIds);
  const rawId = typeof parsed.id === 'string' ? parsed.id.trim() : '';
  const id =
    rawId && !existingSet.has(rawId)
      ? rawId
      : `brand-imported-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const brand: BrandProfile = {
    id,
    name,
    niche,
    targetAudience:
      typeof parsed.targetAudience === 'string' ? parsed.targetAudience.trim() : '',
    accentColor,
    outputLanguage,
    voiceMarkdown: parsed.voiceMarkdown as string,
    forbiddenWords,
    examplePosts:
      examplePosts.length > 0
        ? examplePosts
        : ['Add a reference post to anchor tone and cadence.'],
    visualKit: {
      bgColor:
        typeof rawKit.bgColor === 'string' && isValidHex6(rawKit.bgColor)
          ? rawKit.bgColor.trim()
          : '#FAFAFA',
      surfaceColor:
        typeof rawKit.surfaceColor === 'string' && isValidHex6(rawKit.surfaceColor)
          ? rawKit.surfaceColor.trim()
          : '#FFFFFF',
      textColor:
        typeof rawKit.textColor === 'string' && isValidHex6(rawKit.textColor)
          ? rawKit.textColor.trim()
          : '#111111',
      accentColor:
        typeof rawKit.accentColor === 'string' && isValidHex6(rawKit.accentColor)
          ? rawKit.accentColor.trim()
          : accentColor,
      fontStyle,
      carouselTemplate,
      ...(typeof rawKit.logoPath === 'string' && rawKit.logoPath.trim()
        ? { logoPath: rawKit.logoPath.trim() }
        : {}),
      ...(typeof rawKit.logoPublicUrl === 'string' && rawKit.logoPublicUrl.trim()
        ? { logoPublicUrl: rawKit.logoPublicUrl.trim() }
        : {}),
      ...(isRecord(rawKit.logoPlacement)
        ? {
            logoPlacement: {
              carousel: Boolean(rawKit.logoPlacement.carousel),
              reels: Boolean(rawKit.logoPlacement.reels),
              xCard: Boolean(rawKit.logoPlacement.xCard),
            },
          }
        : {}),
    },
    socialAccounts: {
      xHandle: typeof rawSocial.xHandle === 'string' ? rawSocial.xHandle : '',
      instagramHandle:
        typeof rawSocial.instagramHandle === 'string' ? rawSocial.instagramHandle : '',
      zernioXAccountId:
        typeof rawSocial.zernioXAccountId === 'string' ? rawSocial.zernioXAccountId : '',
      zernioIgAccountId:
        typeof rawSocial.zernioIgAccountId === 'string' ? rawSocial.zernioIgAccountId : '',
    },
    updatedAt: new Date().toISOString(),
  };

  return { ok: true, brand };
}

export function resolveSlideRole(
  slide: Pick<CarouselSlide, 'role'>,
  index: number,
  totalSlides: number,
): 'cover' | 'body' | 'cta' {
  if (slide.role === 'cover' || slide.role === 'body' || slide.role === 'cta') {
    return slide.role;
  }
  if (index === 0) return 'cover';
  if (totalSlides > 1 && index === totalSlides - 1) return 'cta';
  return 'body';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildSlidePlaywrightHtml(params: {
  slide: CarouselSlide;
  index: number;
  totalSlides: number;
  brand: BrandProfile;
  stepPrefix: string;
  logoDataUri?: string;
}): string {
  const { slide, index, totalSlides, brand, stepPrefix, logoDataUri } = params;
  const { visualKit } = brand;
  const role = resolveSlideRole(slide, index, totalSlides);
  const handleWatermark = brand.socialAccounts.instagramHandle
    ? `@${brand.socialAccounts.instagramHandle.replace(/^@/, '')}`
    : brand.name.split('—')[0].trim().toLowerCase().replace(/\s+/g, '');

  const headingFontCss =
    visualKit.fontStyle === 'editorial'
      ? "'Fraunces', Georgia, serif"
      : visualKit.fontStyle === 'tech-mono'
        ? "'JetBrains Mono', ui-monospace, monospace"
        : "'Plus Jakarta Sans', 'DM Sans', sans-serif";

  const slideNum = String(slide.slideNumber).padStart(2, '0');
  const totalNum = String(totalSlides).padStart(2, '0');
  const headline = escapeHtml(slide.headline || 'Untitled slide');
  const body = escapeHtml(slide.body || '');
  const footerNote = escapeHtml(slide.footerNote || '');
  const brandName = escapeHtml(brand.name);
  const watermark = escapeHtml(handleWatermark);
  const safeBg = safeColorInputValue(visualKit.bgColor, '#FAFAFA');
  const safeSurface = safeColorInputValue(visualKit.surfaceColor, '#FFFFFF');
  const safeText = safeColorInputValue(visualKit.textColor, '#111111');
  const safeAccent = safeColorInputValue(visualKit.accentColor, '#111111');

  let centerMarkup = '';
  if (role === 'cover') {
    centerMarkup = `
      <div class="cover-stage">
        <div class="accent-bar"></div>
        <h1 class="cover-headline">${headline}</h1>
        ${body ? `<p class="cover-subtitle">${body}</p>` : ''}
      </div>
    `;
  } else if (role === 'cta') {
    centerMarkup = `
      <div class="cta-stage">
        <div class="cta-card">
          ${logoDataUri ? `<img class="cta-logo" src="${logoDataUri}" alt="" />` : ''}
          <div class="cta-handle">${watermark}</div>
          <h1 class="cta-headline">${headline}</h1>
          ${body ? `<p class="cta-body">${body}</p>` : ''}
          ${footerNote ? `<div class="cta-pill">${footerNote}</div>` : ''}
        </div>
      </div>
    `;
  } else if (visualKit.carouselTemplate === 'data-card') {
    centerMarkup = `
      <div class="body-stage">
        <div class="data-card">
          <h1 class="body-headline">${headline}</h1>
          ${body ? `<p class="body-copy">${body}</p>` : ''}
        </div>
      </div>
    `;
  } else {
    centerMarkup = `
      <div class="body-stage">
        ${
          visualKit.carouselTemplate === 'step-guide'
            ? `<div class="step-label">${escapeHtml(stepPrefix)} ${slideNum}</div>`
            : `<div class="accent-bar-sm"></div>`
        }
        <h1 class="body-headline">${headline}</h1>
        ${body ? `<p class="body-copy">${body}</p>` : ''}
      </div>
    `;
  }

  const footerMarkup =
    role === 'cover'
      ? `
        <footer class="slide-footer">
          <span class="footer-accent">${footerNote}</span>
          <span class="swipe-cue">${watermark} &nbsp;&rarr;</span>
        </footer>
      `
      : role === 'cta'
        ? `
          <footer class="slide-footer">
            <span class="footer-muted">${brandName}</span>
            <span class="footer-accent">${watermark}</span>
          </footer>
        `
        : `
          <footer class="slide-footer">
            <span class="footer-accent">${footerNote}</span>
            <span class="footer-muted">${watermark}</span>
          </footer>
        `;

  return `<!doctype html>
<html lang="${brand.outputLanguage === 'TR' ? 'tr' : 'en'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=1080, initial-scale=1.0" />
  <title>${brandName} — Slide ${slideNum}/${totalNum}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700;1,9..40,400&family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@500;600;700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1080px;
      height: 1350px;
      overflow: hidden;
      background: ${safeBg};
      color: ${safeText};
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .canvas {
      position: relative;
      width: 1080px;
      height: 1350px;
      padding: 84px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: ${safeBg};
      color: ${safeText};
    }
    .top-rule {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 12px;
      background: ${safeAccent};
    }
    .slide-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 28px;
      opacity: 0.78;
      font-variant-numeric: tabular-nums;
    }
    .header-brand {
      display: flex;
      align-items: center;
      gap: 18px;
      min-width: 0;
    }
    .header-logo {
      height: 44px;
      max-width: 160px;
      width: auto;
      object-fit: contain;
      border-radius: 8px;
      display: block;
    }
    .cta-logo {
      height: 64px;
      max-width: 220px;
      width: auto;
      object-fit: contain;
      margin-bottom: 24px;
      display: block;
    }
    .cover-stage, .body-stage, .cta-stage {
      margin: auto 0;
      padding: 40px 0;
    }
    .accent-bar {
      width: 112px;
      height: 8px;
      background: ${safeAccent};
      margin-bottom: 48px;
    }
    .accent-bar-sm {
      width: 84px;
      height: 6px;
      background: ${safeAccent};
      margin-bottom: 44px;
    }
    .step-label {
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 30px;
      font-weight: 600;
      letter-spacing: 0.06em;
      color: ${safeAccent};
      margin-bottom: 28px;
    }
    .cover-headline {
      font-family: ${headingFontCss};
      font-size: 86px;
      line-height: 1.08;
      font-weight: 600;
      letter-spacing: -0.025em;
    }
    .cover-subtitle {
      margin-top: 40px;
      font-size: 38px;
      line-height: 1.5;
      opacity: 0.8;
      max-width: 820px;
    }
    .data-card {
      background: ${safeSurface};
      border: 2px solid color-mix(in srgb, currentColor 12%, transparent);
      border-radius: 28px;
      padding: 64px;
    }
    .body-headline {
      font-family: ${headingFontCss};
      font-size: 68px;
      line-height: 1.16;
      font-weight: 600;
      letter-spacing: -0.02em;
    }
    .body-copy {
      margin-top: 40px;
      font-size: 40px;
      line-height: 1.58;
      opacity: 0.82;
    }
    .cta-card {
      background: ${safeSurface};
      border: 2px solid color-mix(in srgb, currentColor 12%, transparent);
      border-radius: 32px;
      padding: 76px 64px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .cta-handle {
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 28px;
      color: ${safeAccent};
      margin-bottom: 28px;
    }
    .cta-headline {
      font-family: ${headingFontCss};
      font-size: 68px;
      line-height: 1.14;
      font-weight: 600;
      letter-spacing: -0.02em;
    }
    .cta-body {
      margin-top: 32px;
      font-size: 36px;
      line-height: 1.55;
      opacity: 0.8;
      max-width: 720px;
    }
    .cta-pill {
      margin-top: 48px;
      padding: 20px 44px;
      border-radius: 999px;
      background: ${safeAccent};
      color: #FFFFFF;
      font-size: 30px;
      font-weight: 600;
    }
    .slide-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 24px;
      padding-top: 36px;
      border-top: 2px solid color-mix(in srgb, currentColor 12%, transparent);
      font-size: 30px;
    }
    .footer-accent {
      color: ${safeAccent};
      font-weight: 600;
    }
    .footer-muted, .swipe-cue {
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      opacity: 0.65;
    }
  </style>
</head>
<body>
  <main class="canvas">
    ${visualKit.carouselTemplate === 'data-card' && role === 'body' ? '<div class="top-rule"></div>' : ''}
    <header class="slide-header">
      <span class="header-brand">
        ${logoDataUri ? `<img class="header-logo" src="${logoDataUri}" alt="" />` : ''}
        <span>${brandName}</span>
      </span>
      <span>${slideNum} / ${totalNum}</span>
    </header>
    ${centerMarkup}
    ${footerMarkup}
  </main>
</body>
</html>`;
}

export function estimatePackCost(
  pack: Pick<ContentPack, 'xPost' | 'carousel' | 'reels'>,
  guardrails: Pick<GuardrailReport, 'hasLinkInMainXPost'>,
): PackCostEstimate {
  const xApiUsd = pack.xPost ? (guardrails.hasLinkInMainXPost ? 0.2 : 0.015) : 0;
  const carouselRenderUsd = 0;

  let ttsChars = 0;
  let reelsTtsUsd = 0;
  let brollSeconds = 0;
  let brollScenesCount = 0;
  let reelsBrollUsd = 0;

  if (pack.reels) {
    const joinedVoiceover = pack.reels.scenes
      .map((s) => s.voiceover.trim())
      .filter(Boolean)
      .join(' ');
    ttsChars = joinedVoiceover.length;
    reelsTtsUsd = (ttsChars / 1000) * 0.1;

    for (const scene of pack.reels.scenes) {
      if (scene.type === 'ai_broll_hook') {
        const rawDur = scene.endSec - scene.startSec;
        const clampedSec = Math.max(3, Math.min(5, rawDur > 0 ? rawDur : 4));
        brollScenesCount += 1;
        brollSeconds += clampedSec;
        reelsBrollUsd += clampedSec * 0.04;
      }
    }
  }

  const totalUsd = xApiUsd + carouselRenderUsd + reelsTtsUsd + reelsBrollUsd;

  return {
    xApiUsd,
    carouselRenderUsd,
    reelsTtsUsd,
    reelsBrollUsd,
    totalUsd,
    ttsChars,
    brollSeconds,
    brollScenesCount,
  };
}

export function reorderReelsScenes(
  scenes: ReelsScene[],
  fromIndex: number,
  direction: 'up' | 'down',
): { scenes: ReelsScene[]; nextIndex: number } {
  const targetIndex = direction === 'up' ? fromIndex - 1 : fromIndex + 1;
  if (
    fromIndex < 0 ||
    fromIndex >= scenes.length ||
    targetIndex < 0 ||
    targetIndex >= scenes.length
  ) {
    return { scenes, nextIndex: fromIndex };
  }

  const next = [...scenes];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(targetIndex, 0, moved);

  const renumbered = next.map((scene, idx) => ({
    ...scene,
    sceneNumber: idx + 1,
  }));

  return { scenes: renumbered, nextIndex: targetIndex };
}

export function duplicateBrandProfile(
  brand: BrandProfile,
  copySuffix = ' (Copy)',
  idFactory: () => string = () => `brand-copy-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
): BrandProfile {
  return {
    ...brand,
    id: idFactory(),
    name: `${brand.name}${copySuffix}`,
    forbiddenWords: [...brand.forbiddenWords],
    examplePosts: [...brand.examplePosts],
    visualKit: {
      ...brand.visualKit,
      ...(brand.visualKit.logoPlacement
        ? { logoPlacement: { ...brand.visualKit.logoPlacement } }
        : {}),
    },
    socialAccounts: {
      xHandle: '',
      instagramHandle: '',
      zernioXAccountId: '',
      zernioIgAccountId: '',
    },
    updatedAt: new Date().toISOString(),
  };
}

export interface BrandWeeklyCoverage {
  brand: BrandProfile;
  draftCount: number;
  approvedCount: number;
  scheduledCount: number;
  totalActiveCount: number;
}

export function getWeeklyBrandCoverage(
  brands: BrandProfile[],
  packs: ContentPack[],
): BrandWeeklyCoverage[] {
  return brands.map((brand) => {
    const brandPacks = packs.filter((p) => p.brandId === brand.id);
    const draftCount = brandPacks.filter((p) => p.status === 'draft').length;
    const approvedCount = brandPacks.filter((p) => p.status === 'approved').length;
    const scheduledCount = brandPacks.filter((p) => p.status === 'scheduled').length;
    return {
      brand,
      draftCount,
      approvedCount,
      scheduledCount,
      totalActiveCount: draftCount + approvedCount + scheduledCount,
    };
  });
}
