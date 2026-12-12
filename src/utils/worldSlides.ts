import type { BrandProfile, CarouselSlide, VisualFamily } from '../types/content';
import { resolveSlideVisual, splitExampleMarker } from './slideVisuals';
import {
  buildSlidePlaywrightHtml,
  ensureReadableAccentOnDark,
  escapeHtml,
  hexLuminance,
  resolveSlideRole,
  safeColorInputValue,
} from './studioHelpers';
import { splitEmphasis } from './visualWorld';

export interface SlideHtmlParams {
  slide: CarouselSlide;
  index: number;
  totalSlides: number;
  brand: BrandProfile;
  stepPrefix: string;
  logoDataUri?: string;
  logoTone?: 'light' | 'dark';
  slideImageDataUri?: string;
}

export function buildCarouselSlideHtml(params: SlideHtmlParams): string {
  const world = params.brand.visualWorld;
  return world?.status === 'approved'
    ? buildWorldSlideHtml(params, world.family)
    : buildSlidePlaywrightHtml(params);
}

const SERIF = "'Fraunces', Georgia, serif";
const SANS = "'Plus Jakarta Sans', 'DM Sans', sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, monospace";

export function towardBlack(hex: string, amount: number): string {
  const channels = [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - amount)));
  return `#${channels.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

export function accentOn(surface: string, accent: string): string {
  if (hexLuminance(surface) < 0.35) return ensureReadableAccentOnDark(accent);
  const lum = hexLuminance(accent);
  return lum > 0.5 ? towardBlack(accent, Math.min(0.6, lum - 0.2)) : accent;
}

export function readableOn(surface: string, preferred: string): string {
  if (Math.abs(hexLuminance(surface) - hexLuminance(preferred)) >= 0.4) return preferred;
  return hexLuminance(surface) > 0.5 ? '#141414' : '#FFFFFF';
}

function buildWorldSlideHtml(params: SlideHtmlParams, family: VisualFamily): string {
  const { brand, index, totalSlides, logoDataUri, logoTone } = params;
  const slide = resolveSlideVisual(params.slide);
  const role = resolveSlideRole(slide, index, totalSlides);
  const kit = brand.visualKit;
  const bg = safeColorInputValue(kit.bgColor, '#0B0E14');
  const surface = safeColorInputValue(kit.surfaceColor, '#FFFFFF');
  const text = safeColorInputValue(kit.textColor, '#111111');
  const accent = safeColorInputValue(kit.accentColor || brand.accentColor, '#2B4BFF');
  const locale = brand.outputLanguage === 'TR' ? 'tr-TR' : 'en-US';
  const exampleLabel = brand.outputLanguage === 'TR' ? 'ÖRNEK' : 'EXAMPLE';

  const image = family === 'typographic' ? undefined : params.slideImageDataUri;
  const forcedDark = family === 'cinematic-3d' || family === 'editorial-photo';
  const stage = forcedDark && hexLuminance(bg) >= 0.35 ? towardBlack(bg, 0.88) : bg;
  const ink = forcedDark ? '#FFFFFF' : readableOn(bg, text);
  const muted = forcedDark ? 'rgba(255,255,255,0.8)' : `${ink}B8`;
  const darkStage = forcedDark || hexLuminance(bg) < 0.35;
  const accentInk = darkStage ? ensureReadableAccentOnDark(accent) : accentOn(bg, accent);
  const craftInk = readableOn(surface, text);
  const craftAccent = accentOn(surface, accent);
  const onAccent = hexLuminance(accent) > 0.62 ? '#141414' : '#FFFFFF';
  const serif = family === 'tactile-craft' || family === 'editorial-photo';
  const proof = slide.proofData;
  const isChat = slide.archetype === 'chat' && Boolean(proof?.chatItems);
  const isSteps = slide.archetype === 'steps' && Boolean(proof?.steps);
  const isMetric = slide.archetype === 'metric-proof' && Boolean(proof?.metricValue);
  const isBa = slide.archetype === 'before-after' && Boolean(proof?.beforeText && proof?.afterText);
  const hasComponent = isChat || isSteps || isMetric || isBa;
  const isCover = role === 'cover' && !hasComponent;
  const isCta = role === 'cta' && !hasComponent;

  const fullScrim = hasComponent || isCta;
  const darkTop =
    family === 'editorial-photo'
      ? 'rgba(5,7,12,1) 0%, rgba(5,7,12,1) 40%, rgba(5,7,12,0.55) 50%, rgba(5,7,12,0) 68%'
      : 'rgba(5,7,12,0.92) 0%, rgba(5,7,12,0.8) 30%, rgba(5,7,12,0.45) 46%, rgba(5,7,12,0) 66%';
  const scrim = !image
    ? 'none'
    : isCta
      ? forcedDark
        ? family === 'editorial-photo'
          ? 'linear-gradient(180deg, rgba(5,7,12,1) 0%, rgba(5,7,12,1) 38%, rgba(5,7,12,0.8) 52%, rgba(5,7,12,0.8) 100%)'
          : 'rgba(5,7,12,0.8)'
        : `${bg}E0`
    : forcedDark
      ? fullScrim
        ? family === 'editorial-photo'
          ? 'linear-gradient(180deg, rgba(5,7,12,1) 0%, rgba(5,7,12,1) 36%, rgba(5,7,12,0.7) 48%, rgba(5,7,12,0.78) 100%)'
          : 'linear-gradient(180deg, rgba(5,7,12,0.92) 0%, rgba(5,7,12,0.66) 40%, rgba(5,7,12,0.78) 100%)'
        : `linear-gradient(180deg, ${darkTop}), linear-gradient(0deg, rgba(5,7,12,0.8) 0%, rgba(5,7,12,0) 24%)`
      : fullScrim
        ? `linear-gradient(180deg, ${bg}F5 0%, ${bg}BF 40%, ${bg}99 100%)`
        : `linear-gradient(180deg, ${bg}F5 0%, ${bg}E6 32%, ${bg}A6 48%, ${bg}00 70%), linear-gradient(0deg, ${bg}D9 0%, ${bg}00 22%)`;

  const panelCss: Record<VisualFamily, string> = {
    'cinematic-3d':
      'background: rgba(14,18,28,0.62); border: 1px solid rgba(255,255,255,0.16); backdrop-filter: blur(16px); box-shadow: 0 20px 50px rgba(0,0,0,0.35);',
    'editorial-photo':
      'background: rgba(8,10,16,0.66); border: 1px solid rgba(255,255,255,0.12); backdrop-filter: blur(12px);',
    'tactile-craft': `background: ${surface}; color: ${craftInk}; box-shadow: 0 22px 44px rgba(0,0,0,0.18), 0 3px 8px rgba(0,0,0,0.12);`,
    typographic: `background: ${ink}0A; border: 2px solid ${ink}2E;`,
  };
  const panelAccent = family === 'tactile-craft' ? craftAccent : accentInk;

  const headline = slide.headline || '';
  const parts = splitEmphasis(headline, slide.emphasis);
  const headlineHtml = `${escapeHtml(parts.before)}${parts.em ? `<span class="em">${escapeHtml(parts.em)}</span>` : ''}${escapeHtml(parts.after)}`;
  const eyebrow = slide.eyebrow?.trim()
    ? `<div class="eyebrow">${escapeHtml(slide.eyebrow.trim().toLocaleUpperCase(locale))}</div>`
    : '';
  const body = slide.body?.trim() ? `<p class="sub">${escapeHtml(slide.body.trim())}</p>` : '';
  const long = headline.length > 40;
  const headlineSize =
    family === 'typographic'
      ? isCover ? (long ? 96 : 124) : hasComponent ? (long ? 58 : 70) : long ? 80 : 100
      : isCover ? (long ? 78 : 96) : hasComponent ? (long ? 54 : 64) : long ? 68 : 80;

  let content = '';
  let dense = false;
  if (isChat && proof?.chatItems) {
    dense = proof.chatItems.length >= 4;
    content = `
      <div class="chat">
        ${proof.chatItems
          .map(
            (item, i) => `
          <div class="panel bubble${i % 2 === 1 ? ' right' : ''}">
            <div class="who">${escapeHtml(item.who)}</div>
            <div class="said">${escapeHtml(item.text)}${item.value ? ` <span class="value">${escapeHtml(item.value)}</span>` : ''}</div>
          </div>`,
          )
          .join('')}
        <span class="tag">${exampleLabel}</span>
      </div>`;
  } else if (isSteps && proof?.steps) {
    dense = proof.steps.reduce((sum, step) => sum + step.title.length + (step.detail?.length ?? 0), 0) > 260;
    content = `
      <div class="steps">
        ${proof.steps
          .map(
            (step, i) => `
          <div class="panel step">
            <div class="num">${i + 1}</div>
            <div class="step-copy"><div class="step-title">${escapeHtml(step.title)}</div>${step.detail ? `<div class="step-detail">${escapeHtml(step.detail)}</div>` : ''}</div>
          </div>`,
          )
          .join('')}
      </div>`;
  } else if (isMetric && proof?.metricValue) {
    const metric = splitExampleMarker(proof.metricValue);
    const metricLabel = proof.metricLabel?.trim() || slide.body?.trim();
    content = `
      <div class="panel metric">
        ${metric.isExample ? `<span class="tag">${exampleLabel}</span>` : ''}
        <div class="metric-value${metric.text.length > 7 ? ' long' : ''}">${escapeHtml(metric.text)}</div>
        ${metricLabel ? `<div class="metric-label">${escapeHtml(metricLabel)}</div>` : ''}
      </div>`;
  } else if (isBa && proof?.beforeText && proof.afterText) {
    const beforeLabel = proof.beforeLabel?.trim() || (brand.outputLanguage === 'TR' ? 'ESKİDEN' : 'BEFORE');
    const afterLabel = proof.afterLabel?.trim() || (brand.outputLanguage === 'TR' ? 'DOĞRUSU' : 'BETTER');
    content = `
      <div class="ba">
        <div class="panel ba-card"><span class="pill">${escapeHtml(beforeLabel.toLocaleUpperCase(locale))}</span><p>${escapeHtml(proof.beforeText)}</p></div>
        <div class="panel ba-card after"><span class="pill">${escapeHtml(afterLabel.toLocaleUpperCase(locale))}</span><p>${escapeHtml(proof.afterText)}</p></div>
      </div>`;
  }

  const counter = `${String(slide.slideNumber).padStart(2, '0')} / ${String(totalSlides).padStart(2, '0')}`;
  const chipClass = logoTone === 'light' ? 'chip chip-dark' : 'chip';
  const chip =
    family === 'tactile-craft' || family === 'editorial-photo' || (family === 'typographic' && darkStage);
  const logoInHeader = isCta && Boolean(logoDataUri);
  const logo = logoInHeader
    ? '<span></span>'
    : logoDataUri
      ? `<span class="logo${chip ? ` ${chipClass}` : ''}"><img src="${logoDataUri}" alt="" /></span>`
      : `<span class="brand-name">${escapeHtml(brand.name.split('—')[0].trim())}</span>`;
  const ctaLogo = logoInHeader ? `<span class="cta-logo${chip ? ` ${chipClass}` : ''}"><img src="${logoDataUri}" alt="" /></span>` : '';

  return `<!doctype html>
<html lang="${brand.outputLanguage === 'TR' ? 'tr' : 'en'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=1080, initial-scale=1.0" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,700&family=Fraunces:opsz,wght@9..144,600;9..144,700&family=JetBrains+Mono:wght@500;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 1080px; height: 1350px; overflow: hidden; background: ${stage}; }
    .world { position: relative; width: 1080px; height: 1350px; overflow: hidden; color: ${ink}; font-family: 'DM Sans', sans-serif; -webkit-font-smoothing: antialiased; display: flex; flex-direction: column; padding: 84px; overflow-wrap: anywhere; }
    .bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .scrim { position: absolute; inset: 0; background: ${scrim}; }
    .top, .content, .foot { position: relative; z-index: 1; }
    .top { display: flex; flex-direction: column; gap: 24px; max-width: 880px; }
    .family-cinematic-3d .top { align-items: center; text-align: center; align-self: center; max-width: 100%; }
    .cta .top { flex: 1; justify-content: center; align-items: center; text-align: center; align-self: center; max-width: 100%; }
    .cta .content { display: none; }
    .eyebrow { font-family: ${SANS}; font-weight: 800; font-size: 26px; letter-spacing: 0.16em; color: ${accentInk}; }
    .headline { font-family: ${serif ? SERIF : SANS}; font-weight: ${serif ? 700 : 800}; font-size: ${headlineSize}px; line-height: ${serif ? 1.08 : 1.1}; letter-spacing: ${serif ? '-0.015em' : '-0.035em'}; text-wrap: balance; }
    .em { color: ${accentInk}; }
    .family-cinematic-3d .top, .family-editorial-photo .top { text-shadow: 0 2px 28px rgba(0,0,0,0.45); }
    .family-typographic .headline { letter-spacing: -0.045em; }
    .family-typographic .headline.two-tone { color: ${ink}73; }
    .family-typographic .em { color: ${ink}; }
    .sub { font-size: ${isCover ? 38 : 36}px; line-height: 1.34; color: ${muted}; max-width: 860px; text-wrap: pretty; }
    .family-cinematic-3d .sub { max-width: 820px; }
    .content { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: flex-end; padding: 44px 0 40px; }
    .panel { border-radius: 24px; padding: 26px 32px; ${panelCss[family]} }
    .value { display: inline-block; vertical-align: 0.08em; margin-left: 6px; background: ${accent}; color: ${onAccent}; font-family: ${SANS}; font-weight: 800; font-size: 0.82em; line-height: 1.2; padding: 4px 14px; border-radius: 999px; white-space: nowrap; }
    .chat { display: flex; flex-direction: column; gap: 22px; }
    .bubble { width: 78%; position: relative; }
    .bubble.right { margin-left: auto; }
    .family-tactile-craft .chat { padding: 0 6px; }
    .family-tactile-craft .bubble { border-radius: 30px 30px 30px 8px; }
    .family-tactile-craft .bubble.right { border-radius: 30px 30px 8px 30px; }
    .family-tactile-craft .bubble:nth-child(odd) { transform: rotate(-0.6deg); }
    .family-tactile-craft .bubble:nth-child(even) { transform: rotate(0.6deg); }
    .who { font-family: ${MONO}; font-weight: 700; font-size: 22px; letter-spacing: 0.04em; opacity: 0.66; margin-bottom: 8px; }
    .said { font-size: 36px; line-height: 1.3; }
    .tag { align-self: flex-start; font-family: ${MONO}; font-weight: 700; font-size: 22px; letter-spacing: 0.1em; background: #FEF3C7; color: #92400E; padding: 8px 18px; border-radius: 999px; }
    .steps { display: flex; flex-direction: column; gap: 16px; }
    .step { display: flex; gap: 26px; align-items: flex-start; padding: 24px 30px; }
    .num { flex-shrink: 0; width: 56px; height: 56px; border-radius: 50%; background: ${accent}; color: ${onAccent}; font-family: ${SANS}; font-weight: 800; font-size: 28px; display: flex; align-items: center; justify-content: center; }
    .family-typographic .num { border-radius: 12px; font-family: ${MONO}; }
    .step-copy { min-width: 0; padding-top: 4px; }
    .step-title { font-family: ${SANS}; font-weight: 800; font-size: 34px; line-height: 1.18; }
    .step-detail { font-size: 27px; line-height: 1.35; opacity: 0.8; margin-top: 6px; }
    .dense .bubble { padding: 20px 28px; }
    .dense .chat { gap: 16px; }
    .dense .said { font-size: 32px; }
    .dense .steps { gap: 12px; }
    .dense .step { padding: 18px 26px; gap: 22px; }
    .dense .num { width: 48px; height: 48px; font-size: 24px; }
    .dense .step-title { font-size: 32px; }
    .dense .step-detail { font-size: 26px; margin-top: 4px; }
    .metric { display: flex; flex-direction: column; gap: 16px; align-items: flex-start; padding: 40px 44px; }
    .metric-value { font-family: ${SANS}; font-weight: 800; font-size: 180px; line-height: 0.95; letter-spacing: -0.045em; color: ${panelAccent}; }
    .metric-value.long { font-size: 116px; }
    .metric-label { font-size: 40px; line-height: 1.25; }
    .ba { display: flex; flex-direction: column; gap: 18px; }
    .ba-card p { font-size: 33px; line-height: 1.34; margin-top: 12px; }
    .pill { font-family: ${MONO}; font-weight: 700; font-size: 22px; letter-spacing: 0.1em; opacity: 0.7; }
    .ba-card.after { box-shadow: inset 6px 0 0 ${panelAccent}${family === 'tactile-craft' ? ', 0 22px 44px rgba(0,0,0,0.18)' : ''}; }
    .ba-card.after .pill { color: ${panelAccent}; opacity: 1; }
    .family-typographic .panel, .family-typographic .who, .family-typographic .pill { font-family: ${MONO}; }
    .family-typographic .said, .family-typographic .ba-card p { font-size: 32px; }
    .foot { display: flex; align-items: center; justify-content: space-between; gap: 24px; min-height: 64px; }
    .family-cinematic-3d .foot { justify-content: center; }
    .family-cinematic-3d .counter { position: absolute; right: 0; }
    .logo img { height: 56px; width: auto; max-width: 360px; object-fit: contain; display: block; }
    .chip { background: #FFFFFF; border-radius: 999px; padding: 12px 26px; box-shadow: 0 8px 24px rgba(0,0,0,0.16); }
    .chip-dark { background: #14161C; box-shadow: 0 8px 24px rgba(0,0,0,0.3); }
    .logo.chip img { height: 40px; }
    .cta-logo { display: inline-flex; margin-bottom: 12px; }
    .cta-logo img { height: 120px; width: auto; max-width: 560px; object-fit: contain; display: block; }
    .cta-logo.chip { padding: 24px 44px; border-radius: 36px; }
    .cta-logo.chip img { height: 96px; }
    .brand-name { font-family: ${SANS}; font-weight: 800; font-size: 32px; letter-spacing: -0.01em; }
    .counter { font-family: ${MONO}; font-weight: 700; font-size: 26px; letter-spacing: 0.04em; color: ${accentInk}; }
    .counter-chip { background: rgba(20,22,28,0.78); border-radius: 999px; padding: 10px 22px; }
    .counter-chip .counter { color: #F8FAFC; }
  </style>
</head>
<body>
  <div class="world family-${family}${isCta ? ' cta' : ''}${dense ? ' dense' : ''}">
    ${image ? `<img class="bg" src="${image}" alt="" />` : ''}
    <div class="scrim"></div>
    <header class="top">${ctaLogo}${eyebrow}<h1 class="headline${parts.em ? ' two-tone' : ''}">${headlineHtml}</h1>${hasComponent ? '' : body}</header>
    <main class="content">${content}</main>
    <footer class="foot">${logo}${chip ? `<span class="counter-chip"><span class="counter">${counter}</span></span>` : `<span class="counter">${counter}</span>`}</footer>
  </div>
</body>
</html>`;
}
