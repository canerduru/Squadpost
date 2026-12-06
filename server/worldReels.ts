import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Page } from 'playwright-core';
import type { BrandProfile, ReelsScene, VisualFamily, WorldAsset } from '../src/types/content.ts';
import {
  buildCaptionTimeline,
  buildXfadeOffsets,
  chunkWords,
  deriveReelEmphasis,
  splitCaptionWords,
} from '../src/utils/reelsWorld.ts';
import { ensureReadableAccentOnDark, escapeHtml, hexLuminance, safeColorInputValue } from '../src/utils/studioHelpers.ts';
import { accentOn, readableOn, towardBlack } from '../src/utils/worldSlides.ts';
import { SEGMENT_H264_ARGS, waitForPageFonts } from './renderWorker.ts';

const execFileAsync = promisify(execFile);

export const REEL_SAFE_AREA = { top: 150, bottom: 250 } as const;
export const CAPTION_BOX = { y: 1170, height: 340 } as const;
const FPS = 30;
export const WORLD_XFADE_SEC = 8 / FPS;
const HEADLINE_IN_SEC = 0.35;
const HEADLINE_OUT_SEC = 0.25;
const HEADLINE_RISE_PX = 50;
const CAPTION_CHUNK = 4;
const SCREEN_FIT_MARGIN = 48;

export function worldCaptionPosition(explicit: 'bottom' | 'center' | undefined): 'bottom' | 'center' {
  return explicit ?? 'bottom';
}

export function captionBoxY(position: 'bottom' | 'center'): number {
  return position === 'center' ? (1920 - CAPTION_BOX.height) / 2 : CAPTION_BOX.y;
}

const SERIF = "'Fraunces', Georgia, serif";
const SANS = "'Plus Jakarta Sans', 'DM Sans', sans-serif";
const FONT_LINK =
  '<link href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,700&family=Fraunces:opsz,wght@9..144,600;9..144,700&family=JetBrains+Mono:wght@500;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet" />';

export interface WorldReelPalette {
  stage: string;
  ink: string;
  darkStage: boolean;
  accentInk: string;
  pill: string;
  onPill: string;
}

export function worldReelPalette(brand: BrandProfile, family: VisualFamily): WorldReelPalette {
  const kit = brand.visualKit;
  const bg = safeColorInputValue(kit.bgColor, '#0B0E14');
  const text = safeColorInputValue(kit.textColor, '#111111');
  const accent = safeColorInputValue(kit.accentColor || brand.accentColor, '#2B4BFF');
  const forcedDark = family === 'cinematic-3d' || family === 'editorial-photo';
  const stage = forcedDark && hexLuminance(bg) >= 0.35 ? towardBlack(bg, 0.88) : bg;
  const darkStage = hexLuminance(stage) < 0.35;
  const ink = forcedDark ? '#FFFFFF' : readableOn(stage, text);
  const accentInk = darkStage ? ensureReadableAccentOnDark(accent) : accentOn(stage, accent);
  const pill = darkStage ? accent : accentOn(stage, accent);
  return { stage, ink, darkStage, accentInk, pill, onPill: hexLuminance(pill) > 0.62 ? '#141414' : '#FFFFFF' };
}

function pageHead(lang: string, css: string): string {
  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=1080, initial-scale=1.0" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  ${FONT_LINK}
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    ${css}
  </style>
</head>`;
}

export function buildWorldReelHeadlineHtml(params: {
  scene: ReelsScene;
  brand: BrandProfile;
  family: VisualFamily;
  logoDataUri?: string;
}): string {
  const { scene, brand, family, logoDataUri } = params;
  const p = worldReelPalette(brand, family);
  const typographic = family === 'typographic';
  const serif = family === 'tactile-craft' || family === 'editorial-photo';
  const locale = brand.outputLanguage === 'TR' ? 'tr-TR' : 'en-US';
  const text = scene.onScreenText || '';
  const parts = deriveReelEmphasis(text);
  const headlineHtml = `${escapeHtml(parts.before)}${parts.em ? `<span class="em">${escapeHtml(parts.em)}</span>` : ''}${escapeHtml(parts.after)}`;
  const long = text.length > 40;
  const size = typographic ? (long ? 108 : 132) : serif ? (long ? 80 : 96) : long ? 76 : 92;

  const shade = p.darkStage ? '5,7,12' : null;
  const tint = (alpha: number) =>
    shade ? `rgba(${shade},${alpha})` : `${p.stage}${Math.round(alpha * 255).toString(16).padStart(2, '0').toUpperCase()}`;
  const scrim = typographic
    ? 'none'
    : `linear-gradient(180deg, ${tint(0.9)} 0%, ${tint(0.72)} 22%, ${tint(0)} 46%), linear-gradient(0deg, ${tint(0.92)} 0%, ${tint(0.78)} 22%, ${tint(0.45)} 40%, ${tint(0)} 58%)`;

  const brandName = escapeHtml(brand.name.split('—')[0].trim());
  const chip = family === 'tactile-craft' || family === 'editorial-photo' || (typographic && p.darkStage);
  const logo = logoDataUri
    ? `<span class="logo${chip ? ' chip' : ''}"><img src="${logoDataUri}" alt="" /></span>`
    : `<span class="brand-name">${brandName}</span>`;
  const label =
    family === 'tactile-craft'
      ? `<div class="label">${escapeHtml(brand.name.split('—')[0].trim().toLocaleUpperCase(locale))}</div>`
      : '';

  const css = `
    html, body { width: 1080px; height: 1920px; overflow: hidden; background: transparent; }
    .world { position: relative; width: 1080px; height: 1920px; color: ${p.ink}; font-family: 'DM Sans', sans-serif; -webkit-font-smoothing: antialiased; overflow-wrap: anywhere; }
    .scrim { position: absolute; inset: 0; background: ${scrim}; }
    .top { position: absolute; left: 84px; right: 84px; top: ${typographic ? 190 : 230}px; display: flex; flex-direction: column; gap: 28px; }
    .family-cinematic-3d .top { align-items: center; text-align: center; }
    .label { font-family: ${SANS}; font-weight: 800; font-size: 26px; letter-spacing: 0.16em; color: ${p.accentInk}; }
    .headline { font-family: ${serif ? SERIF : SANS}; font-weight: ${serif ? 700 : 800}; font-size: ${size}px; line-height: ${serif ? 1.06 : 1.04}; letter-spacing: ${serif ? '-0.015em' : '-0.035em'}; text-wrap: balance; white-space: pre-line; }
    .em { color: ${p.accentInk}; }
    .family-cinematic-3d .headline, .family-editorial-photo .headline { text-shadow: 0 2px 28px rgba(0,0,0,0.5); }
    .family-typographic .headline { letter-spacing: -0.05em; }
    .family-typographic .headline.two-tone { color: ${p.ink}80; }
    .family-typographic .em { color: ${p.ink}; }
    .foot { position: absolute; left: 84px; right: 84px; bottom: ${REEL_SAFE_AREA.bottom + 20}px; display: flex; align-items: center; }
    .family-cinematic-3d .foot { justify-content: center; }
    .logo img { height: 64px; width: auto; max-width: 360px; object-fit: contain; display: block; }
    .chip { background: #FFFFFF; border-radius: 999px; padding: 12px 26px; box-shadow: 0 8px 24px rgba(0,0,0,0.18); }
    .logo.chip img { height: 44px; }
    .brand-name { font-family: ${SANS}; font-weight: 800; font-size: 40px; letter-spacing: -0.01em; }`;

  const logoBlock = typographic ? '' : `<footer class="foot">${logo}</footer>`;
  return `${pageHead(brand.outputLanguage === 'TR' ? 'tr' : 'en', css)}
<body>
  <div class="world family-${family}">
    <div class="scrim"></div>
    <header class="top">${typographic ? logo : ''}${label}<h1 class="headline${parts.em ? ' two-tone' : ''}">${headlineHtml}</h1></header>
    ${logoBlock}
  </div>
</body>
</html>`;
}

export function buildWorldReelCaptionHtml(params: {
  words: string[];
  activeIndex: number;
  brand: BrandProfile;
  family: VisualFamily;
}): string {
  const { words, activeIndex, brand, family } = params;
  const p = worldReelPalette(brand, family);
  const shadow = p.darkStage ? '0 4px 18px rgba(0,0,0,0.8), 0 1px 3px rgba(0,0,0,0.6)' : `0 0 22px ${p.stage}, 0 0 6px ${p.stage}`;
  const css = `
    html, body { width: 1080px; height: ${CAPTION_BOX.height}px; overflow: hidden; background: transparent; }
    .cap { width: 1080px; height: ${CAPTION_BOX.height}px; padding: 0 84px; display: flex; flex-wrap: wrap; align-content: center; justify-content: center; gap: 6px 0; -webkit-font-smoothing: antialiased; }
    .w { font-family: ${SANS}; font-weight: 800; font-size: 68px; line-height: 1.2; letter-spacing: -0.02em; color: ${p.ink}; padding: 0 12px; border-radius: 14px; text-shadow: ${shadow}; }
    .w.active { background: ${p.pill}; color: ${p.onPill}; text-shadow: none; box-shadow: 0 8px 24px rgba(0,0,0,0.28); }`;
  const spans = words
    .map((word, i) => `<span class="w${i === activeIndex ? ' active' : ''}">${escapeHtml(word)}</span>`)
    .join('');
  return `${pageHead(brand.outputLanguage === 'TR' ? 'tr' : 'en', css)}
<body><div class="cap family-${family}">${spans}</div></body>
</html>`;
}

export function resolveWorldAssetPath(rootDir: string, asset: WorldAsset | undefined): string | undefined {
  if (!asset) return undefined;
  const abs = path.resolve(rootDir, asset.mediaPath);
  const renders = path.resolve(rootDir, 'renders');
  return abs.startsWith(`${renders}${path.sep}`) && fs.existsSync(abs) ? abs : undefined;
}

function frameAligned(sec: number): number {
  return Math.round(sec * FPS) / FPS;
}

function motionFilter(motionIndex: number, frames: number): string {
  const zoom = 0.07;
  const center = `x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`;
  const moves = [
    `z='1+${zoom}*on/${frames}':${center}`,
    `z='${1 + zoom}-${zoom}*on/${frames}':${center}`,
    `z='${1 + zoom}':x='(iw-iw/zoom)*on/${frames}':y='ih/2-(ih/zoom/2)'`,
    `z='${1 + zoom}':x='(iw-iw/zoom)*(1-on/${frames})':y='ih/2-(ih/zoom/2)'`,
  ];
  return `scale=2160:3840:force_original_aspect_ratio=increase,crop=2160:3840,setsar=1,zoompan=${moves[motionIndex % 4]}:d=${frames}:s=1080x1920:fps=${FPS}`;
}

export type WorldBackgroundKind = 'image' | 'fit' | 'video' | 'color';

export function buildBackgroundFilter(params: {
  kind: WorldBackgroundKind;
  sceneIndex: number;
  frames: number;
  stage: string;
}): string {
  const { kind, sceneIndex, frames, stage } = params;
  if (kind === 'image') return motionFilter(sceneIndex, frames);
  if (kind === 'fit') {
    const m = SCREEN_FIT_MARGIN * 2;
    return `scale=${1080 - m}:${1920 - m}:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=${stage.replace('#', '0x')},fps=${FPS},setsar=1`;
  }
  if (kind === 'video') return `scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=${FPS},setsar=1`;
  return 'setsar=1';
}

async function screenshotCaptions(params: {
  page: Page;
  scene: ReelsScene;
  sceneSec: number;
  brand: BrandProfile;
  family: VisualFamily;
  prefix: string;
}): Promise<string | undefined> {
  const { page, scene, sceneSec, brand, family, prefix } = params;
  const words = splitCaptionWords(scene.voiceover || '');
  if (words.length === 0) return undefined;
  const files: string[] = [];
  for (const chunk of chunkWords(words, CAPTION_CHUNK)) {
    await page.setContent(buildWorldReelCaptionHtml({ words: chunk, activeIndex: 0, brand, family }), { waitUntil: 'load' });
    await waitForPageFonts(page);
    for (let active = 0; active < chunk.length; active++) {
      await page.evaluate((idx) => {
        document.querySelectorAll('.w').forEach((el, j) => el.classList.toggle('active', j === idx));
      }, active);
      const file = `${prefix}-cap-${String(files.length).padStart(3, '0')}.png`;
      await page.screenshot({ path: file, type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: 1080, height: CAPTION_BOX.height } });
      files.push(file);
    }
  }
  const quote = (file: string) => `file '${file.replace(/'/g, "'\\''")}'`;
  const lines = buildCaptionTimeline(words, sceneSec).flatMap((slice) => [
    quote(files[slice.wordIndex]),
    `duration ${(slice.endSec - slice.startSec).toFixed(4)}`,
  ]);
  lines.push(quote(files[files.length - 1]));
  const listPath = `${prefix}-captions.txt`;
  fs.writeFileSync(listPath, lines.join('\n'), 'utf8');
  return listPath;
}

export async function renderWorldReelSegment(params: {
  page: Page;
  ffmpegBin: string;
  scene: ReelsScene;
  sceneIndex: number;
  isLast: boolean;
  sceneSec: number;
  brand: BrandProfile;
  family: VisualFamily;
  logoDataUri?: string;
  backgroundImage?: string;
  backgroundVideo?: string;
  fitBackground?: boolean;
  captionPosition: 'bottom' | 'center';
  framesDir: string;
  outputPath: string;
}): Promise<{ segmentSec: number; warning?: string }> {
  const { page, ffmpegBin, scene, sceneIndex, isLast, sceneSec, brand, family, framesDir, outputPath } = params;
  const segmentSec = frameAligned(sceneSec + (isLast ? 0 : WORLD_XFADE_SEC));
  const prefix = path.join(framesDir, `world-${String(sceneIndex + 1).padStart(2, '0')}`);

  await page.setContent(buildWorldReelHeadlineHtml({ scene, brand, family, logoDataUri: params.logoDataUri }), { waitUntil: 'load' });
  await waitForPageFonts(page);
  const headlinePng = `${prefix}-headline.png`;
  await page.screenshot({ path: headlinePng, type: 'png', omitBackground: true });
  const captionList = await screenshotCaptions({ page, scene, sceneSec, brand, family, prefix });

  const headlineFade = [
    'format=rgba',
    `fade=t=in:st=0:d=${HEADLINE_IN_SEC}:alpha=1`,
    ...(isLast ? [] : [`fade=t=out:st=${(segmentSec - HEADLINE_OUT_SEC).toFixed(3)}:d=${HEADLINE_OUT_SEC}:alpha=1`]),
  ].join(',');
  const rise = `y='${HEADLINE_RISE_PX}*pow(1-min(t/${HEADLINE_IN_SEC},1),3)'`;

  const stage = worldReelPalette(brand, family).stage;
  const encode = async (background: WorldBackgroundKind) => {
    const bgInput =
      background === 'image'
        ? ['-i', params.backgroundImage!]
        : background === 'fit'
          ? ['-loop', '1', '-framerate', String(FPS), '-i', params.backgroundImage!]
          : background === 'video'
            ? ['-stream_loop', '-1', '-i', params.backgroundVideo!]
            : ['-f', 'lavfi', '-i', `color=c=${stage.replace('#', '0x')}:s=1080x1920:r=${FPS}`];
    const bgFilter = buildBackgroundFilter({ kind: background, sceneIndex, frames: Math.round(segmentSec * FPS), stage });
    const graph = [
      `[0:v]${bgFilter}[bg]`,
      `[1:v]${headlineFade}[h]`,
      `[bg][h]overlay=x=0:${rise}:eof_action=repeat${captionList ? '[v1]' : ',format=yuv420p[out]'}`,
      ...(captionList
        ? [`[2:v]format=rgba[c]`, `[v1][c]overlay=x=0:y=${captionBoxY(params.captionPosition)}:eof_action=repeat,format=yuv420p[out]`]
        : []),
    ].join(';');
    await execFileAsync(ffmpegBin, [
      '-y',
      ...bgInput,
      '-loop', '1', '-framerate', String(FPS), '-i', headlinePng,
      ...(captionList ? ['-f', 'concat', '-safe', '0', '-i', captionList] : []),
      '-filter_complex', graph,
      '-map', '[out]',
      '-t', segmentSec.toFixed(3),
      ...SEGMENT_H264_ARGS,
      outputPath,
    ]);
  };

  const background: WorldBackgroundKind = params.backgroundVideo
    ? 'video'
    : params.backgroundImage
      ? params.fitBackground ? 'fit' : 'image'
      : 'color';
  try {
    await encode(background);
  } catch (err) {
    if (background === 'color') throw err;
    await encode('color');
    return { segmentSec, warning: `Scene ${scene.sceneNumber}: background ${background === 'video' ? 'video' : 'image'} could not be decoded, used a solid colour.` };
  }
  return { segmentSec };
}

export async function joinWithCrossfade(
  ffmpegBin: string,
  segments: string[],
  segmentSecs: number[],
  outputPath: string,
): Promise<void> {
  const offsets = buildXfadeOffsets(segmentSecs, WORLD_XFADE_SEC);
  const graph = offsets
    .map((offset, i) => {
      const left = i === 0 ? '[0:v]' : `[x${i}]`;
      return `${left}[${i + 1}:v]xfade=transition=fade:duration=${WORLD_XFADE_SEC}:offset=${offset}[x${i + 1}]`;
    })
    .join(';');
  await execFileAsync(ffmpegBin, [
    '-y',
    ...segments.flatMap((file) => ['-i', file]),
    '-filter_complex', graph,
    '-map', `[x${offsets.length}]`,
    ...SEGMENT_H264_ARGS,
    outputPath,
  ]);
}
