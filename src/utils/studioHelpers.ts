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
  PostAngle,
  ReelsBlueprint,
  ReelsScene,
  VisualArchetype,
  VisualProofFields,
  XCardStyle,
  XPost,
} from '../types/content';

export interface BrandVisualDna {
  preset: 'editorial-magazine' | 'saas-precision' | 'dev-terminal' | 'bold-poster';
  texture: 'none' | 'grid' | 'grain' | 'radial';
  artDirectionPrompt: string;
  negativePrompt: string;
}

export function resolveBrandVisualDna(brand: BrandProfile): BrandVisualDna {
  const meta = brand.customMetadata ?? {};
  const preset = (meta.visualDnaPreset as BrandVisualDna['preset']) ||
    (brand.visualKit.fontStyle === 'editorial'
      ? 'editorial-magazine'
      : brand.visualKit.fontStyle === 'tech-mono'
        ? 'dev-terminal'
        : 'saas-precision');

  const texture = (meta.visualTexture as BrandVisualDna['texture']) ||
    (preset === 'dev-terminal'
      ? 'grid'
      : preset === 'editorial-magazine'
        ? 'grain'
        : 'radial');

  const defaultArtDirection =
    preset === 'editorial-magazine'
      ? 'Warm archival editorial illustration, delicate fine-line printmaking feel, soft diffused natural daylight, rich negative space, magazine-grade minimalism.'
      : preset === 'dev-terminal'
        ? 'Precision hardware and engineering aesthetic, crisp architectural studio lighting, high-contrast clean geometry, subtle depth of field.'
        : preset === 'bold-poster'
          ? 'Dramatic editorial poster art, bold cinematic contrast, glowing directional light trails, vivid focal point with clean dark negative space.'
          : 'Sunlit modern architectural minimalism, warm tactile materials, crisp clean studio photography with generous breathing room.';

  return {
    preset,
    texture,
    artDirectionPrompt: meta.visualDnaPrompt?.trim() || defaultArtDirection,
    negativePrompt:
      meta.visualNegativePrompt?.trim() ||
      'No stock-photo smiling people, no messy clutter, no neon cyberpunk clichés, no text or watermarks.',
  };
}

function buildBrandTextureOverlay(
  texture: BrandVisualDna['texture'],
  safeAccent: string,
  isDarkCanvas: boolean,
): string {
  if (texture === 'grid') {
    const dotColor = isDarkCanvas ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
    return `radial-gradient(${dotColor} 1.5px, transparent 1.5px)`;
  }
  if (texture === 'radial') {
    return `radial-gradient(circle at 82% 18%, ${safeAccent}${isDarkCanvas ? '26' : '18'} 0%, transparent 52%)`;
  }
  if (texture === 'grain') {
    const lineColor = isDarkCanvas ? 'rgba(255,255,255,0.035)' : 'rgba(26,31,43,0.04)';
    return `repeating-linear-gradient(0deg, ${lineColor} 0px, ${lineColor} 1px, transparent 1px, transparent 36px)`;
  }
  return 'none';
}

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

export function resolveXCardShowLogo(
  xPost: Pick<XPost, 'showLogo'> | undefined,
  brand: Pick<BrandProfile, 'visualKit'>,
): boolean {
  if (!hasBrandLogo(brand)) return false;
  if (typeof xPost?.showLogo === 'boolean') return xPost.showLogo;
  return brand.visualKit.logoPlacement?.xCard ?? DEFAULT_LOGO_PLACEMENT.xCard;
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
  slideImageDataUri?: string;
}): string {
  const { slide, index, totalSlides, brand, stepPrefix, logoDataUri, slideImageDataUri } = params;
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

  const isFullBleedCover =
    (role === 'cover' || slide.archetype === 'poster') && Boolean(slideImageDataUri);
  const slideArchetype: VisualArchetype | undefined = slide.archetype;
  const proof = slide.proofData;
  const brandDna = resolveBrandVisualDna(brand);
  const isDarkBg = hexLuminance(safeBg) < 0.35;
  const textureBg = buildBrandTextureOverlay(brandDna.texture, safeAccent, isDarkBg);

  let centerMarkup = '';
  const visualMarkup =
    slideImageDataUri && !isFullBleedCover
      ? `<div class="slide-visual"><img src="${slideImageDataUri}" alt="" /></div>`
      : '';
  if (slideArchetype === 'before-after') {
    const beforeLabel = escapeHtml(
      proof?.beforeLabel?.trim() || (brand.outputLanguage === 'TR' ? 'ESKİDEN' : 'BEFORE'),
    );
    const afterLabel = escapeHtml(
      proof?.afterLabel?.trim() || (brand.outputLanguage === 'TR' ? `${brand.name.toUpperCase()} İLE` : `WITH ${brand.name.toUpperCase()}`),
    );
    const beforeText = escapeHtml(proof?.beforeText?.trim() || slide.body || '');
    const afterText = escapeHtml(proof?.afterText?.trim() || slide.footerNote || slide.headline);
    centerMarkup = `
      <div class="body-stage">
        <h1 class="ba-title">${headline}</h1>
        <div class="ba-stack">
          <div class="ba-card ba-before">
            <span class="ba-pill ba-pill-before">${beforeLabel}</span>
            <p class="ba-text">${beforeText}</p>
          </div>
          <div class="ba-card ba-after">
            <span class="ba-pill ba-pill-after">${afterLabel}</span>
            <p class="ba-text">${afterText}</p>
          </div>
        </div>
      </div>
    `;
  } else if (slideArchetype === 'metric-proof') {
    const metricValue = escapeHtml(proof?.metricValue?.trim() || slideNum);
    const metricLabel = escapeHtml(proof?.metricLabel?.trim() || slide.headline);
    const metricDelta = proof?.metricDelta?.trim() ? escapeHtml(proof.metricDelta.trim()) : '';
    centerMarkup = `
      <div class="body-stage metric-stage">
        ${metricDelta ? `<span class="metric-delta">${metricDelta}</span>` : ''}
        <div class="metric-hero">${metricValue}</div>
        <h1 class="metric-label">${metricLabel}</h1>
        ${body ? `<p class="body-copy">${body}</p>` : ''}
      </div>
    `;
  } else if (slideArchetype === 'ui-proof') {
    const domain = escapeHtml(extractBrandDomain(brand, { mainPost: '', thread: [], bioOrReplyNote: '' }));
    centerMarkup = `
      <div class="body-stage">
        <div class="ui-window">
          <div class="ui-chrome">
            <span class="ui-dots"><i></i><i></i><i></i></span>
            <span class="ui-url">${domain}</span>
          </div>
          ${
            slideImageDataUri
              ? `<div class="ui-shot"><img src="${slideImageDataUri}" alt="" /></div>`
              : `<div class="ui-text-frame"><p>${body || headline}</p></div>`
          }
        </div>
        <h1 class="body-headline" style="margin-top:36px;font-size:54px;">${headline}</h1>
        ${slideImageDataUri && body ? `<p class="body-copy" style="margin-top:18px;font-size:32px;">${body}</p>` : ''}
      </div>
    `;
  } else if (role === 'cover') {
    centerMarkup = `
      <div class="cover-stage ${isFullBleedCover ? 'cover-fullbleed' : ''}">
        <div class="accent-bar"></div>
        <h1 class="cover-headline">${headline}</h1>
        ${body ? `<p class="cover-subtitle">${body}</p>` : ''}
      </div>
    `;
  } else if (role === 'cta') {
    centerMarkup = `
      <div class="cta-stage">
        <div class="cta-card">
          ${visualMarkup}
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
        <div class="data-card ${slideImageDataUri ? 'has-visual' : ''}">
          ${visualMarkup}
          <h1 class="body-headline">${headline}</h1>
          ${body ? `<p class="body-copy">${body}</p>` : ''}
        </div>
      </div>
    `;
  } else {
    centerMarkup = `
      <div class="body-stage ${slideImageDataUri ? 'has-visual' : ''}">
        ${visualMarkup}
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
      background: ${
        isFullBleedCover
          ? `linear-gradient(180deg, rgba(10,14,23,0.52) 0%, rgba(10,14,23,0.14) 38%, rgba(10,14,23,0.88) 82%, rgba(10,14,23,0.96) 100%), url("${slideImageDataUri}") center/cover no-repeat`
          : textureBg !== 'none'
            ? `${textureBg}, ${safeBg}`
            : safeBg
      };
      ${!isFullBleedCover && brandDna.texture === 'grid' ? 'background-size: 28px 28px;' : ''}
      color: ${isFullBleedCover ? '#FFFFFF' : safeText};
    }
    .ba-title {
      font-family: ${headingFontCss};
      font-size: 56px;
      line-height: 1.12;
      font-weight: 700;
      letter-spacing: -0.025em;
      margin-bottom: 36px;
    }
    .ba-stack {
      display: flex;
      flex-direction: column;
      gap: 24px;
    }
    .ba-card {
      border-radius: 26px;
      padding: 40px 44px;
      border: 2px solid color-mix(in srgb, currentColor 12%, transparent);
    }
    .ba-before {
      background: color-mix(in srgb, ${safeSurface} 68%, transparent);
      opacity: 0.78;
    }
    .ba-after {
      background: ${safeSurface};
      border-color: ${safeAccent};
      box-shadow: 0 18px 46px color-mix(in srgb, ${safeAccent} 18%, transparent);
    }
    .ba-pill {
      display: inline-block;
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 22px;
      font-weight: 700;
      letter-spacing: 0.08em;
      padding: 8px 18px;
      border-radius: 999px;
      margin-bottom: 20px;
    }
    .ba-pill-before {
      background: rgba(239, 68, 68, 0.14);
      color: #EF4444;
    }
    .ba-pill-after {
      background: ${safeAccent};
      color: ${hexLuminance(safeAccent) > 0.68 ? '#0B0E14' : '#FFFFFF'};
    }
    .ba-text {
      font-size: 36px;
      line-height: 1.42;
      font-weight: 500;
    }
    .metric-stage {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
    }
    .metric-delta {
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 24px;
      font-weight: 700;
      padding: 10px 22px;
      border-radius: 999px;
      background: color-mix(in srgb, ${safeAccent} 16%, transparent);
      color: ${safeAccent};
      margin-bottom: 24px;
    }
    .metric-hero {
      font-family: ${headingFontCss};
      font-size: 164px;
      line-height: 0.98;
      font-weight: 800;
      letter-spacing: -0.04em;
      font-variant-numeric: tabular-nums;
      color: ${safeAccent};
    }
    .metric-label {
      margin-top: 28px;
      font-family: ${headingFontCss};
      font-size: 56px;
      line-height: 1.14;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .ui-window {
      border-radius: 24px;
      overflow: hidden;
      border: 2px solid color-mix(in srgb, currentColor 14%, transparent);
      background: ${safeSurface};
      box-shadow: 0 22px 54px rgba(0,0,0,0.14);
    }
    .ui-chrome {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 18px 24px;
      border-bottom: 1.5px solid color-mix(in srgb, currentColor 10%, transparent);
      background: color-mix(in srgb, ${safeSurface} 92%, ${safeText} 8%);
    }
    .ui-dots { display: flex; gap: 10px; }
    .ui-dots i {
      width: 14px; height: 14px; border-radius: 50%; display: block;
      background: color-mix(in srgb, currentColor 24%, transparent);
    }
    .ui-url {
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 20px;
      opacity: 0.65;
    }
    .ui-shot img {
      width: 100%;
      height: 460px;
      object-fit: cover;
      display: block;
    }
    .ui-text-frame {
      padding: 48px;
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 32px;
      line-height: 1.5;
    }
    .cover-fullbleed {
      margin-top: auto !important;
      margin-bottom: 16px !important;
      padding: 0 !important;
    }
    .cover-fullbleed .cover-headline {
      font-size: ${slide.headline.length <= 36 ? 84 : slide.headline.length <= 58 ? 68 : 56}px;
      line-height: 1.06;
      font-weight: 700;
      text-shadow: 0 6px 28px rgba(0,0,0,0.48);
    }
    .cover-fullbleed .cover-subtitle {
      opacity: 0.92;
      color: rgba(255,255,255,0.9);
      font-size: 34px;
    }
    .header-logo-chip {
      display: inline-flex;
      align-items: center;
      padding: 8px 16px;
      border-radius: 12px;
      background: rgba(255,255,255,0.92);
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
      padding: 28px 0;
    }
    .slide-visual {
      width: 100%;
      height: 440px;
      border-radius: 22px;
      overflow: hidden;
      margin-bottom: 36px;
      border: 2px solid color-mix(in srgb, currentColor 12%, transparent);
      background: color-mix(in srgb, ${safeSurface} 80%, transparent);
    }
    .slide-visual img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .has-visual .cover-headline { font-size: 68px; }
    .has-visual .cover-subtitle { margin-top: 24px; font-size: 32px; }
    .has-visual .body-headline { font-size: 56px; }
    .has-visual .body-copy { margin-top: 24px; font-size: 34px; }
    .has-visual .accent-bar { margin-bottom: 28px; }
    .cta-card .slide-visual { height: 340px; margin-bottom: 28px; }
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
        ${
          logoDataUri
            ? isFullBleedCover
              ? `<span class="header-logo-chip"><img class="header-logo" src="${logoDataUri}" alt="${brandName}" /></span>`
              : `<img class="header-logo" src="${logoDataUri}" alt="${brandName}" />`
            : `<span>${brandName}</span>`
        }
      </span>
      <span>${slideNum} / ${totalNum}</span>
    </header>
    ${centerMarkup}
    ${footerMarkup}
  </main>
</body>
</html>`;
}

function truncateAtWordBoundary(text: string, maxChars: number, ellipsis = ''): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars);
  const lastSpace = cut.lastIndexOf(' ');
  const base = lastSpace > Math.floor(maxChars * 0.5) ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[,;:\-–—]+$/, '').trim()}${ellipsis}`;
}

function ensureReadableAccentOnDark(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#93C5FD';
  let r = parseInt(clean.slice(0, 2), 16);
  let g = parseInt(clean.slice(2, 4), 16);
  let b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  // If accent is too dark for a dark gradient scrim (e.g. royal blue #2B4BFF or ink #16150F),
  // blend it smoothly toward white until it has strong WCAG contrast on dark backgrounds.
  if (lum < 0.52) {
    const mix = lum < 0.25 ? 0.62 : 0.45;
    r = Math.round(r + (255 - r) * mix);
    g = Math.round(g + (255 - g) * mix);
    b = Math.round(b + (255 - b) * mix);
  }
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 0.5;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function extractBrandDomain(brand: BrandProfile, xPost: XPost): string {
  const combined = `${xPost.bioOrReplyNote || ''} ${brand.voiceMarkdown || ''}`;
  const match = combined.match(/\b([a-z0-9-]+\.(?:com|site|space|dev|io|co|app|ai|tr))\b/i);
  if (match) return match[1].toLowerCase();
  if (brand.socialAccounts.xHandle) {
    return `@${brand.socialAccounts.xHandle.replace(/^@/, '')}`;
  }
  return brand.name.toLowerCase().replace(/\s+/g, '');
}

function splitPosterHeadline(rawText: string, fallback: string): {
  lead: string;
  accent: string;
  subcopy: string;
} {
  const clean = rawText.replace(/\s+/g, ' ').trim();
  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  let headlineRaw = sentences[0] || fallback;
  let subcopyRaw = sentences.slice(1).join(' ');

  if (headlineRaw.length > 68) {
    const firstChunk = truncateAtWordBoundary(headlineRaw, 64);
    const remainder = headlineRaw.slice(firstChunk.length).trim();
    headlineRaw = firstChunk;
    if (remainder && !subcopyRaw) {
      subcopyRaw = remainder;
    }
  }

  // Keep subcopy to complete sentence(s) — never chop mid-word!
  if (subcopyRaw.length > 118) {
    const subSentences = subcopyRaw
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (subSentences.length > 0 && subSentences[0].length <= 118) {
      subcopyRaw = subSentences[0];
    } else {
      subcopyRaw = truncateAtWordBoundary(subcopyRaw, 112, '…');
    }
  }

  const hWords = headlineRaw.split(' ');
  if (hWords.length >= 4) {
    const splitAt = Math.max(2, Math.floor(hWords.length * 0.55));
    return {
      lead: hWords.slice(0, splitAt).join(' '),
      accent: hWords.slice(splitAt).join(' '),
      subcopy: subcopyRaw,
    };
  }
  return { lead: headlineRaw, accent: '', subcopy: subcopyRaw };
}

export type DistilledPosterCopy = VisualProofFields;

export function buildXCardPlaywrightHtml(params: {
  xPost: XPost;
  brand: BrandProfile;
  aspectRatio?: '16:9' | '1:1';
  style?: XCardStyle;
  logoDataUri?: string;
  visualImageDataUri?: string;
  distilledCopy?: DistilledPosterCopy;
  angle?: PostAngle;
}): string {
  const { xPost, brand, aspectRatio = '16:9', logoDataUri, visualImageDataUri, distilledCopy } =
    params;
  const mergedCopy: VisualProofFields = {
    ...(distilledCopy ?? {}),
    ...(xPost.posterCopy ?? {}),
  };
  const requestedStyle: XCardStyle =
    params.style ?? xPost.mediaStyle ?? (visualImageDataUri ? 'poster' : 'bold-type');
  const hasMetric = Boolean(mergedCopy.metricValue?.trim());
  const style: XCardStyle =
    (requestedStyle === 'poster' && !visualImageDataUri) ||
    (requestedStyle === 'metric-proof' && !hasMetric)
      ? 'bold-type'
      : requestedStyle;
  const isOffer = params.angle === 'offer';

  const { visualKit } = brand;
  const brandDna = resolveBrandVisualDna(brand);
  const width = aspectRatio === '1:1' ? 1080 : 1600;
  const height = aspectRatio === '1:1' ? 1080 : 900;
  const safeBg = safeColorInputValue(visualKit.bgColor, '#0B0E14');
  const safeSurface = safeColorInputValue(visualKit.surfaceColor, '#121722');
  const safeText = safeColorInputValue(visualKit.textColor, '#F1F5F9');
  const safeAccent = safeColorInputValue(visualKit.accentColor || brand.accentColor, '#2B4BFF');
  const isLightAccent = hexLuminance(safeAccent) > 0.68;
  const onAccentText = isLightAccent ? '#0B0E14' : '#FFFFFF';
  const onAccentContrast = isLightAccent ? '#FFFFFF' : '#0B0E14';
  const isDarkBg = hexLuminance(safeBg) < 0.35;
  const textureBg = buildBrandTextureOverlay(brandDna.texture, safeAccent, isDarkBg);

  const headingFontCss =
    visualKit.fontStyle === 'editorial'
      ? "'Fraunces', Georgia, serif"
      : visualKit.fontStyle === 'tech-mono'
        ? "'JetBrains Mono', ui-monospace, monospace"
        : "'Plus Jakarta Sans', 'DM Sans', sans-serif";

  const brandName = escapeHtml(brand.name);
  const domain = escapeHtml(extractBrandDomain(brand, xPost));
  const locale = brand.outputLanguage === 'TR' ? 'tr-TR' : 'en-US';
  const rawEyebrow =
    mergedCopy.eyebrow?.trim() || (brand.niche.split(/[—(/]/)[0] || brand.name).trim();
  const eyebrow = escapeHtml(truncateAtWordBoundary(rawEyebrow, 24).toLocaleUpperCase(locale));

  const fallbackParts = splitPosterHeadline(xPost.mainPost || '', brand.name);
  const lead = mergedCopy.headlineLead?.trim()
    ? truncateAtWordBoundary(mergedCopy.headlineLead, 32)
    : fallbackParts.lead;
  const accent =
    mergedCopy.headlineAccent !== undefined
      ? truncateAtWordBoundary(mergedCopy.headlineAccent || '', 30)
      : fallbackParts.accent;
  const subcopy = mergedCopy.subcopy?.trim()
    ? truncateAtWordBoundary(mergedCopy.subcopy, 84)
    : truncateAtWordBoundary(fallbackParts.subcopy, 84);

  const isWide = aspectRatio === '16:9';
  const fullHeadlineLen = `${lead} ${accent}`.trim().length;
  const posterAccent = ensureReadableAccentOnDark(safeAccent);
  const posterHeadlinePx = isWide
    ? fullHeadlineLen <= 28
      ? 92
      : fullHeadlineLen <= 42
        ? 78
        : 64
    : fullHeadlineLen <= 26
      ? 80
      : fullHeadlineLen <= 40
        ? 68
        : 56;
  const splitHeadlinePx = isWide
    ? fullHeadlineLen <= 28
      ? 80
      : fullHeadlineLen <= 42
        ? 68
        : 56
    : fullHeadlineLen <= 30
      ? 64
      : 52;
  const boldHeadlinePx = isWide
    ? fullHeadlineLen <= 28
      ? 108
      : fullHeadlineLen <= 42
        ? 92
        : 74
    : fullHeadlineLen <= 28
      ? 92
      : 74;
  const leadEsc = escapeHtml(lead);
  const accentEsc = escapeHtml(accent);
  const subcopyEsc = escapeHtml(subcopy);
  const ctaShort = escapeHtml(
    mergedCopy.ctaLabel?.trim()
      ? truncateAtWordBoundary(mergedCopy.ctaLabel, 30)
      : brand.outputLanguage === 'TR'
        ? 'Detaylar ve erişim'
        : 'Explore more',
  );

  const fontsLink =
    '<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Fraunces:opsz,wght@9..144,600;9..144,700&family=JetBrains+Mono:wght@500;600;700&family=Plus+Jakarta+Sans:wght@700;800&display=swap" rel="stylesheet" />';

  // STYLE 4: BEFORE / AFTER SPLIT COMPARISON (Problem → Proof)
  if (style === 'before-after') {
    const beforeLabel = escapeHtml(
      mergedCopy.beforeLabel?.trim() || (brand.outputLanguage === 'TR' ? 'ESKİ YÖNTEM' : 'BEFORE'),
    );
    const afterLabel = escapeHtml(
      mergedCopy.afterLabel?.trim() ||
        (brand.outputLanguage === 'TR'
          ? `${brand.name.toLocaleUpperCase(locale)} İLE`
          : `WITH ${brand.name.toLocaleUpperCase(locale)}`),
    );
    const beforeText = escapeHtml(
      truncateAtWordBoundary(
        mergedCopy.beforeText?.trim() || fallbackParts.lead + (fallbackParts.accent ? ` ${fallbackParts.accent}` : ''),
        110,
      ),
    );
    const afterText = escapeHtml(
      truncateAtWordBoundary(mergedCopy.afterText?.trim() || subcopy || (isOffer ? ctaShort : ''), 110),
    );
    return `<!doctype html>
<html lang="${brand.outputLanguage === 'TR' ? 'tr' : 'en'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=${width}, initial-scale=1.0" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  ${fontsLink}
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${width}px; height: ${height}px; overflow: hidden;
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      -webkit-font-smoothing: antialiased;
      background: ${safeBg}; color: ${safeText};
    }
    .canvas {
      width: ${width}px; height: ${height}px;
      padding: ${isWide ? '56px 72px' : '64px'};
      display: flex; flex-direction: column; justify-content: space-between;
      background: ${textureBg !== 'none' ? `${textureBg}, ${safeBg}` : safeBg};
      ${brandDna.texture === 'grid' ? 'background-size: 28px 28px;' : ''}
    }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 20px; }
    .logo-chip {
      display: inline-flex; align-items: center; padding: 8px 16px; border-radius: 12px;
      background: ${isDarkBg ? 'rgba(255,255,255,0.94)' : 'transparent'};
    }
    .logo-img { height: 38px; max-width: 170px; width: auto; object-fit: contain; display: block; }
    .eyebrow {
      font-family: 'JetBrains Mono', monospace; font-size: 20px; font-weight: 700;
      letter-spacing: 0.1em; opacity: 0.7;
    }
    .title {
      font-family: ${headingFontCss};
      font-size: ${isWide ? '56px' : '50px'};
      line-height: 1.08; font-weight: 800; letter-spacing: -0.03em;
      margin: 20px 0 28px;
    }
    .grid {
      flex: 1; display: grid;
      grid-template-columns: ${isWide ? '1fr 1fr' : '1fr'};
      gap: 28px; align-items: stretch;
    }
    .panel {
      border-radius: 26px; padding: ${isWide ? '40px 44px' : '34px 38px'};
      display: flex; flex-direction: column; justify-content: space-between;
      border: 2px solid color-mix(in srgb, currentColor 12%, transparent);
    }
    .panel-before {
      background: color-mix(in srgb, ${safeSurface} 70%, transparent);
      opacity: 0.78;
    }
    .panel-after {
      background: ${safeSurface};
      border-color: ${safeAccent};
      box-shadow: 0 20px 54px color-mix(in srgb, ${safeAccent} 20%, transparent);
    }
    .tag {
      display: inline-flex; align-self: flex-start;
      font-family: 'JetBrains Mono', monospace; font-size: 20px; font-weight: 700;
      letter-spacing: 0.08em; padding: 8px 18px; border-radius: 999px;
    }
    .tag-before { background: rgba(239,68,68,0.14); color: #EF4444; }
    .tag-after { background: ${safeAccent}; color: ${onAccentText}; }
    .panel-copy {
      font-size: ${isWide ? '34px' : '30px'}; line-height: 1.4; font-weight: 600;
      margin-top: 22px; margin-bottom: auto;
    }
    .bottom {
      display: flex; align-items: center; justify-content: space-between;
      margin-top: 24px; padding-top: 20px;
      border-top: 1.5px solid color-mix(in srgb, currentColor 10%, transparent);
      font-family: 'JetBrains Mono', monospace; font-size: 22px;
    }
    .domain-pill {
      background: ${safeAccent}; color: ${onAccentText}; font-weight: 700;
      padding: 10px 24px; border-radius: 999px;
    }
  </style>
</head>
<body>
  <main class="canvas">
    <header class="top">
      ${logoDataUri ? `<div class="logo-chip"><img class="logo-img" src="${logoDataUri}" alt="${brandName}" /></div>` : `<span style="font-weight:800;font-size:28px;">${brandName}</span>`}
      <span class="eyebrow">${eyebrow}</span>
    </header>
    <h1 class="title">${leadEsc}${accentEsc ? ` <span style="color:${isDarkBg ? posterAccent : safeAccent};">${accentEsc}</span>` : ''}</h1>
    <section class="grid">
      <div class="panel panel-before">
        <span class="tag tag-before">&#10005; &nbsp;${beforeLabel}</span>
        <p class="panel-copy">${beforeText}</p>
      </div>
      <div class="panel panel-after">
        <span class="tag tag-after">&#10003; &nbsp;${afterLabel}</span>
        <p class="panel-copy">${afterText}</p>
      </div>
    </section>
    ${isOffer ? `<footer class="bottom">
      <span style="opacity:0.75;">${ctaShort}</span>
      <span class="domain-pill">${domain} &#8599;</span>
    </footer>` : ''}
  </main>
</body>
</html>`;
  }

  // STYLE 5: BIG METRIC + 1-LINE CAUSAL PROOF
  if (style === 'metric-proof') {
    const metricVal = escapeHtml(
      truncateAtWordBoundary((mergedCopy.metricValue ?? '').trim(), 14),
    );
    const metricLbl = escapeHtml(
      truncateAtWordBoundary(mergedCopy.metricLabel?.trim() || `${lead} ${accent}`.trim(), 48),
    );
    const metricDelta = escapeHtml(
      truncateAtWordBoundary(mergedCopy.metricDelta?.trim() || eyebrow, 24),
    );
    return `<!doctype html>
<html lang="${brand.outputLanguage === 'TR' ? 'tr' : 'en'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=${width}, initial-scale=1.0" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  ${fontsLink}
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${width}px; height: ${height}px; overflow: hidden;
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      -webkit-font-smoothing: antialiased;
      background: ${safeBg}; color: ${safeText};
    }
    .canvas {
      width: ${width}px; height: ${height}px;
      padding: ${isWide ? '64px 84px' : '72px'};
      display: flex; flex-direction: column; justify-content: space-between;
      background: ${textureBg !== 'none' ? `${textureBg}, ${safeBg}` : safeBg};
      ${brandDna.texture === 'grid' ? 'background-size: 28px 28px;' : ''}
    }
    .top { display: flex; align-items: center; justify-content: space-between; }
    .logo-chip {
      display: inline-flex; align-items: center; padding: 8px 16px; border-radius: 12px;
      background: ${isDarkBg ? 'rgba(255,255,255,0.94)' : 'transparent'};
    }
    .logo-img { height: 40px; max-width: 180px; width: auto; object-fit: contain; display: block; }
    .delta {
      font-family: 'JetBrains Mono', monospace; font-size: 22px; font-weight: 700;
      letter-spacing: 0.08em; padding: 10px 22px; border-radius: 999px;
      background: color-mix(in srgb, ${safeAccent} 16%, transparent);
      color: ${isDarkBg ? posterAccent : safeAccent};
    }
    .center { margin: auto 0; }
    .metric {
      font-family: ${headingFontCss};
      font-size: ${isWide ? '184px' : '156px'};
      line-height: 0.96; font-weight: 800; letter-spacing: -0.045em;
      font-variant-numeric: tabular-nums;
      color: ${isDarkBg ? posterAccent : safeAccent};
    }
    .headline {
      margin-top: 24px; font-family: ${headingFontCss};
      font-size: ${isWide ? '56px' : '50px'};
      line-height: 1.12; font-weight: 700; letter-spacing: -0.025em;
      max-width: 1180px;
    }
    .sub {
      margin-top: 18px; font-size: 30px; line-height: 1.45; opacity: 0.78;
      max-width: 1060px;
    }
    .bottom {
      display: flex; align-items: center; justify-content: space-between;
      padding-top: 24px;
      border-top: 1.5px solid color-mix(in srgb, currentColor 12%, transparent);
      font-family: 'JetBrains Mono', monospace; font-size: 22px;
    }
    .domain-pill {
      background: ${safeAccent}; color: ${onAccentText}; font-weight: 700;
      padding: 10px 26px; border-radius: 999px;
    }
  </style>
</head>
<body>
  <main class="canvas">
    <header class="top">
      ${logoDataUri ? `<div class="logo-chip"><img class="logo-img" src="${logoDataUri}" alt="${brandName}" /></div>` : `<span style="font-weight:800;font-size:28px;">${brandName}</span>`}
      <span class="delta">${metricDelta}</span>
    </header>
    <section class="center">
      <div class="metric">${metricVal}</div>
      <h1 class="headline">${metricLbl}</h1>
      ${subcopyEsc ? `<p class="sub">${subcopyEsc}</p>` : ''}
    </section>
    ${isOffer ? `<footer class="bottom">
      <span style="opacity:0.72;">${ctaShort}</span>
      <span class="domain-pill">${domain} &#8599;</span>
    </footer>` : ''}
  </main>
</body>
</html>`;
  }

  // STYLE 6: REAL PRODUCT UI / TERMINAL PROOF CARD
  if (style === 'ui-proof') {
    return `<!doctype html>
<html lang="${brand.outputLanguage === 'TR' ? 'tr' : 'en'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=${width}, initial-scale=1.0" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  ${fontsLink}
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${width}px; height: ${height}px; overflow: hidden;
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      -webkit-font-smoothing: antialiased;
      background: #0A0D12; color: #F1F5F9;
    }
    .canvas {
      width: ${width}px; height: ${height}px;
      padding: ${isWide ? '52px 68px' : '60px'};
      display: flex; flex-direction: column; justify-content: space-between;
      background:
        radial-gradient(rgba(255,255,255,0.07) 1.5px, transparent 1.5px),
        radial-gradient(circle at 80% 20%, ${safeAccent}28 0%, transparent 50%),
        #0A0D12;
      background-size: 28px 28px, 100% 100%, 100% 100%;
    }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 20px; }
    .logo-chip {
      display: inline-flex; align-items: center; padding: 8px 16px; border-radius: 12px;
      background: rgba(255,255,255,0.94);
    }
    .logo-img { height: 36px; max-width: 170px; width: auto; object-fit: contain; display: block; }
    .eyebrow {
      font-family: 'JetBrains Mono', monospace; font-size: 19px; font-weight: 700;
      letter-spacing: 0.1em; color: ${posterAccent};
    }
    .body {
      flex: 1; display: flex;
      flex-direction: ${isWide ? 'row' : 'column'};
      gap: ${isWide ? '48px' : '32px'}; align-items: center;
      margin: 24px 0;
    }
    .copy { flex: ${isWide ? '0 0 42%' : '0 0 auto'}; }
    .headline {
      font-family: ${headingFontCss};
      font-size: ${isWide ? '54px' : '48px'};
      line-height: 1.1; font-weight: 800; letter-spacing: -0.03em;
    }
    .sub {
      margin-top: 20px; font-size: 26px; line-height: 1.5; color: #CBD5E1;
    }
    .win {
      flex: 1; width: 100%; height: ${isWide ? '100%' : '460px'};
      border-radius: 22px; overflow: hidden;
      border: 1.5px solid rgba(255,255,255,0.14);
      background: #121722;
      box-shadow: 0 28px 70px rgba(0,0,0,0.55);
      display: flex; flex-direction: column;
    }
    .win-bar {
      display: flex; align-items: center; justify-content: space-between;
      padding: 16px 22px; background: #181F2E;
      border-bottom: 1px solid rgba(255,255,255,0.1);
    }
    .dots { display: flex; gap: 9px; }
    .dots i { width: 13px; height: 13px; border-radius: 50%; display: block; }
    .win-url {
      font-family: 'JetBrains Mono', monospace; font-size: 18px; color: #94A3B8;
    }
    .win-body {
      flex: 1; overflow: hidden; display: flex; align-items: center; justify-content: center;
      background: #0F141F;
    }
    .win-body img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .win-fallback {
      padding: 36px; font-family: 'JetBrains Mono', monospace; font-size: 24px;
      line-height: 1.65; color: #E2E8F0; width: 100%;
    }
    .bottom {
      display: flex; align-items: center; justify-content: space-between;
      font-family: 'JetBrains Mono', monospace; font-size: 21px; color: #94A3B8;
      border-top: 1px solid rgba(255,255,255,0.1); padding-top: 20px;
    }
    .domain { color: ${posterAccent}; font-weight: 700; }
  </style>
</head>
<body>
  <main class="canvas">
    <header class="top">
      ${logoDataUri ? `<div class="logo-chip"><img class="logo-img" src="${logoDataUri}" alt="${brandName}" /></div>` : `<span style="font-weight:800;font-size:26px;">${brandName}</span>`}
      <span class="eyebrow">${eyebrow}</span>
    </header>
    <section class="body">
      <div class="copy">
        <h1 class="headline">${leadEsc}${accentEsc ? ` <span style="color:${posterAccent};">${accentEsc}</span>` : ''}</h1>
        ${subcopyEsc ? `<p class="sub">${subcopyEsc}</p>` : ''}
      </div>
      <div class="win">
        <div class="win-bar">
          <span class="dots">
            <i style="background:#EF4444;"></i>
            <i style="background:#F59E0B;"></i>
            <i style="background:#22C55E;"></i>
          </span>
          <span class="win-url">${domain}</span>
          <span style="width:48px;"></span>
        </div>
        <div class="win-body">
          ${
            visualImageDataUri
              ? `<img src="${visualImageDataUri}" alt="" />`
              : `<div class="win-fallback"><div style="color:${posterAccent};margin-bottom:12px;">$ ${domain}</div><div>${subcopyEsc || leadEsc}</div></div>`
          }
        </div>
      </div>
    </section>
    <footer class="bottom">
      <span>${ctaShort}</span>
      <span class="domain">${domain} &#8599;</span>
    </footer>
  </main>
</body>
</html>`;
  }

  // STYLE 1: FULL-BLEED CINEMATIC POSTER
  if (style === 'poster' && visualImageDataUri) {
    return `<!doctype html>
<html lang="${brand.outputLanguage === 'TR' ? 'tr' : 'en'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=${width}, initial-scale=1.0" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  ${fontsLink}
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${width}px; height: ${height}px; overflow: hidden;
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      -webkit-font-smoothing: antialiased;
      background: #0B0E14; color: #FFFFFF;
    }
    .poster {
      position: relative; width: ${width}px; height: ${height}px;
      padding: ${isWide ? '64px 80px' : '72px'};
      display: flex; flex-direction: column; justify-content: space-between;
      background:
        linear-gradient(180deg, rgba(10,14,23,0.62) 0%, rgba(10,14,23,0.18) 36%, rgba(10,14,23,0.78) 72%, rgba(10,14,23,0.95) 100%),
        url("${visualImageDataUri}") center/cover no-repeat;
    }
    .top-bar { display: flex; align-items: center; justify-content: space-between; gap: 24px; }
    .logo-wrap {
      display: inline-flex; align-items: center; padding: 10px 18px; border-radius: 14px;
      background: rgba(255,255,255,0.92); backdrop-filter: blur(8px);
    }
    .logo-img { height: 40px; max-width: 190px; width: auto; object-fit: contain; display: block; }
    .brand-pill {
      font-family: 'JetBrains Mono', monospace; font-size: 24px; font-weight: 700;
      letter-spacing: 0.04em; color: #FFFFFF;
    }
    .eyebrow {
      font-family: 'JetBrains Mono', monospace; font-size: 22px; font-weight: 600;
      letter-spacing: 0.12em; color: ${isLightAccent ? safeAccent : '#FFFFFF'};
      background: rgba(11,14,20,0.65); border: 1.5px solid rgba(255,255,255,0.18);
      padding: 10px 22px; border-radius: 999px;
    }
    .hero { max-width: ${isWide ? '1180px' : '920px'}; margin-top: auto; margin-bottom: 36px; }
    .headline {
      font-family: ${headingFontCss};
      font-size: ${posterHeadlinePx}px;
      line-height: 1.08; font-weight: 800; letter-spacing: -0.03em;
      color: #FFFFFF; text-shadow: 0 8px 32px rgba(0,0,0,0.45);
    }
    .headline-accent { color: ${posterAccent}; }
    .subcopy {
      margin-top: 24px; font-size: ${isWide ? '32px' : '30px'}; line-height: 1.45;
      color: rgba(255,255,255,0.88); max-width: 980px;
    }
    .bottom-bar {
      display: flex; align-items: center; justify-content: space-between;
      border-top: 1.5px solid rgba(255,255,255,0.18); padding-top: 26px;
    }
    .cta-text { font-size: 26px; font-weight: 500; color: rgba(255,255,255,0.82); }
    .domain-pill {
      font-family: 'JetBrains Mono', monospace; font-size: 26px; font-weight: 700;
      color: ${onAccentText}; background: ${safeAccent};
      padding: 12px 30px; border-radius: 999px;
    }
  </style>
</head>
<body>
  <main class="poster">
    <header class="top-bar">
      ${logoDataUri ? `<div class="logo-wrap"><img class="logo-img" src="${logoDataUri}" alt="${brandName}" /></div>` : `<span class="brand-pill">${brandName}</span>`}
      <span class="eyebrow">${eyebrow}</span>
    </header>
    <section class="hero">
      <h1 class="headline">${leadEsc}${accentEsc ? ` <span class="headline-accent">${accentEsc}</span>` : ''}</h1>
      ${subcopyEsc ? `<p class="subcopy">${subcopyEsc}</p>` : ''}
    </section>
    ${isOffer ? `<footer class="bottom-bar">
      <span class="cta-text">${ctaShort}</span>
      <span class="domain-pill">${domain} &#8599;</span>
    </footer>` : ''}
  </main>
</body>
</html>`;
  }

  // STYLE 2: BOLD BRAND-COLOR SPLIT HERO
  if (style === 'split') {
    return `<!doctype html>
<html lang="${brand.outputLanguage === 'TR' ? 'tr' : 'en'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=${width}, initial-scale=1.0" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  ${fontsLink}
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${width}px; height: ${height}px; overflow: hidden;
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      -webkit-font-smoothing: antialiased;
      background: ${safeAccent}; color: ${onAccentText};
    }
    .split {
      width: ${width}px; height: ${height}px;
      padding: ${isWide ? '56px 64px' : '60px'};
      display: flex; flex-direction: ${isWide ? 'row' : 'column'};
      gap: ${isWide ? '56px' : '36px'}; align-items: stretch;
      background: ${safeAccent};
    }
    .left {
      flex: 1; display: flex; flex-direction: column; justify-content: space-between;
      min-width: 0;
    }
    .left-top { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
    .logo-chip {
      display: inline-flex; align-items: center; padding: 8px 16px; border-radius: 12px;
      background: rgba(255,255,255,0.94);
    }
    .logo-img { height: 38px; max-width: 170px; width: auto; object-fit: contain; display: block; }
    .pill-badge {
      font-family: 'JetBrains Mono', monospace; font-size: 20px; font-weight: 700;
      letter-spacing: 0.08em; background: #0B0E14; color: #FFFFFF;
      padding: 12px 24px; border-radius: 999px;
    }
    .copy-block { margin: auto 0; padding: 24px 0; }
    .headline {
      font-family: ${headingFontCss};
      font-size: ${splitHeadlinePx}px;
      line-height: 1.06; font-weight: 800; letter-spacing: -0.035em;
      color: ${onAccentText};
    }
    .subcopy {
      margin-top: 24px; font-size: ${isWide ? '30px' : '26px'}; line-height: 1.45;
      color: ${onAccentText}; opacity: 0.92;
    }
    .cta-bar {
      display: flex; align-items: center; justify-content: space-between;
      background: #0B0E14; color: #FFFFFF; border-radius: 999px;
      padding: 20px 34px; font-size: 26px; font-weight: 700;
    }
    .cta-domain { font-family: 'JetBrains Mono', monospace; color: ${isLightAccent ? safeAccent : '#FBBF24'}; }
    .right {
      ${isWide ? 'width: 40%; height: 100%;' : 'width: 100%; height: 390px;'}
      border-radius: 32px; overflow: hidden; background: #0F131D;
      border: 2px solid rgba(11,14,20,0.22); flex-shrink: 0;
      display: flex; align-items: center; justify-content: center;
    }
    .right img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .right-fallback {
      font-family: ${headingFontCss}; font-size: 56px; font-weight: 800;
      color: ${safeAccent}; text-align: center; padding: 40px;
    }
  </style>
</head>
<body>
  <main class="split">
    <div class="left">
      <div class="left-top">
        ${logoDataUri ? `<div class="logo-chip"><img class="logo-img" src="${logoDataUri}" alt="${brandName}" /></div>` : `<span style="font-weight:800;font-size:30px;">${brandName}</span>`}
        <span class="pill-badge">${eyebrow}</span>
      </div>
      <div class="copy-block">
        <h1 class="headline">${leadEsc}${accentEsc ? ` ${accentEsc}` : ''}</h1>
        ${subcopyEsc ? `<p class="subcopy">${subcopyEsc}</p>` : ''}
      </div>
      ${isOffer ? `<div class="cta-bar">
        <span>${ctaShort}</span>
        <span class="cta-domain">${domain}</span>
      </div>` : ''}
    </div>
    <div class="right">
      ${visualImageDataUri ? `<img src="${visualImageDataUri}" alt="" />` : `<div class="right-fallback">${brandName}</div>`}
    </div>
  </main>
</body>
</html>`;
  }

  // STYLE 3: BOLD BRAND-COLOR TYPOGRAPHY POSTER ($0)
  return `<!doctype html>
<html lang="${brand.outputLanguage === 'TR' ? 'tr' : 'en'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=${width}, initial-scale=1.0" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  ${fontsLink}
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${width}px; height: ${height}px; overflow: hidden;
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      -webkit-font-smoothing: antialiased;
      background: ${safeAccent}; color: ${onAccentText};
    }
    .canvas {
      width: ${width}px; height: ${height}px;
      padding: ${isWide ? '68px 84px' : '76px'};
      display: flex; flex-direction: column; justify-content: space-between;
      background: ${safeAccent};
    }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 24px; }
    .eyebrow {
      font-family: 'JetBrains Mono', monospace; font-size: 24px; font-weight: 700;
      letter-spacing: 0.14em; color: ${onAccentContrast}; opacity: 0.9;
    }
    .logo-chip {
      display: inline-flex; align-items: center; padding: 8px 16px; border-radius: 12px;
      background: rgba(255,255,255,0.92);
    }
    .logo-img { height: 38px; max-width: 170px; width: auto; object-fit: contain; display: block; }
    .center { margin: auto 0; max-width: ${isWide ? '1380px' : '920px'}; }
    .headline {
      font-family: ${headingFontCss};
      font-size: ${boldHeadlinePx}px;
      line-height: 1.06; font-weight: 800; letter-spacing: -0.035em;
      color: ${onAccentText};
    }
    .headline-contrast { color: ${onAccentContrast}; }
    .bottom {
      display: flex; align-items: center; justify-content: space-between; gap: 24px;
      font-size: 30px; font-weight: 700; color: ${onAccentText};
    }
    .domain { font-family: 'JetBrains Mono', monospace; font-size: 28px; font-weight: 700; }
  </style>
</head>
<body>
  <main class="canvas">
    <header class="top">
      <span class="eyebrow">${eyebrow}</span>
      ${logoDataUri ? `<div class="logo-chip"><img class="logo-img" src="${logoDataUri}" alt="${brandName}" /></div>` : `<span class="domain">${brandName}</span>`}
    </header>
    <section class="center">
      <h1 class="headline">${leadEsc}${accentEsc ? ` <span class="headline-contrast">${accentEsc}</span>` : ''}</h1>
    </section>
    <footer class="bottom">
      <span>${isOffer ? subcopyEsc || ctaShort : subcopyEsc}</span>
      ${isOffer ? `<span class="domain">${domain}</span>` : ''}
    </footer>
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
