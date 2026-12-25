import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium, type Browser, type Page } from 'playwright-core';
import type { BrandProfile, ContentPack, ReelsScene, RenderAuditFinding, XCardStyle } from '../src/types/content.ts';
import {
  buildWorkerRenderPayload,
  type CarouselRenderResult,
  type ReelsRenderResult,
  type RenderCapabilities,
} from '../src/services/renderAdapter.ts';
import { buildAltTextMarkdown } from '../src/utils/altText.ts';
import { calculateReelsTiming } from '../src/utils/contentGuardrails.ts';
import {
  buildXCardPlaywrightHtml,
  resolveCarouselShowLogo,
  resolveReelsShowLogo,
  resolveXCardShowLogo,
  safeColorInputValue,
  type DistilledPosterCopy,
} from '../src/utils/studioHelpers.ts';
import { assignReelBackgrounds, frameAlignDurations } from '../src/utils/reelsWorld.ts';
import { RENDER_FONT_STYLE } from '../src/utils/renderFonts.ts';
import { worldUsesImages } from '../src/utils/visualWorld.ts';
import { buildCarouselSlideHtml } from '../src/utils/worldSlides.ts';
import { auditRenderedPage } from './renderAudit.ts';
import {
  joinWithCrossfade,
  renderWorldReelSegment,
  resolveWorldAssetPath,
  worldCaptionPosition,
} from './worldReels.ts';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

// CHROME_EXECUTABLE_PATH is read at call time: server.ts loads .env.local only after its imports have run.
export function resolveChromeExecutable(): string | null {
  for (const candidate of [process.env.CHROME_EXECUTABLE_PATH, ...CHROME_CANDIDATES]) {
    if (!candidate) continue;
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function resolveFfmpegBinary(): string | null {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
    return process.env.FFMPEG_PATH;
  }

  const systemCandidates = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'];
  for (const candidate of systemCandidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  try {
    const staticPath = require('ffmpeg-static') as string | null;
    if (staticPath && fs.existsSync(staticPath)) {
      return staticPath;
    }
  } catch {
    // ffmpeg-static not installed or binary unavailable
  }

  return null;
}

export function detectRenderCapabilities(): RenderCapabilities {
  const chromePath = resolveChromeExecutable();
  const ffmpegPath = resolveFfmpegBinary();
  return {
    chromeAvailable: Boolean(chromePath),
    chromePath,
    ffmpegAvailable: Boolean(ffmpegPath),
    ffmpegPath,
    falConfigured: Boolean(process.env.FAL_KEY),
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toPosixPublicUrl(relativePath: string): string {
  const normalized = relativePath.split(path.sep).join('/').replace(/^\/+/, '');
  return `/${normalized}`;
}

async function detectLogoTone(page: Page, dataUri: string | undefined): Promise<'light' | 'dark' | undefined> {
  if (!dataUri) return undefined;
  const luminance = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(img.naturalWidth, 256);
    canvas.height = Math.max(1, Math.round((canvas.width / img.naturalWidth) * img.naturalHeight));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let sum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      sum += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
      count += 1;
    }
    return count ? sum / count : null;
  }, dataUri);
  if (luminance === null) return undefined;
  return luminance > 0.7 ? 'light' : 'dark';
}

export function resolveInsideRenders(rootDir: string, relativePath?: string): string | null {
  if (!relativePath || typeof relativePath !== 'string') return null;
  const absPath = path.resolve(rootDir, relativePath);
  return absPath.startsWith(`${path.resolve(rootDir, 'renders')}${path.sep}`) ? absPath : null;
}

// Output folders are built from brand and pack ids, which the render routes take from the request body.
function outputPathInsideRenders(rootDir: string, relativePath: string): string {
  const absPath = resolveInsideRenders(rootDir, relativePath);
  if (!absPath) throw new Error(`Refusing to write outside renders/: ${relativePath}`);
  return absPath;
}

function loadLocalImageAsDataUri(rootDir: string, relativePath?: string): string | undefined {
  const absPath = resolveInsideRenders(rootDir, relativePath);
  if (!absPath || !fs.existsSync(absPath)) {
    return undefined;
  }
  const ext = path.extname(absPath).toLowerCase();
  const mime =
    ext === '.svg'
      ? 'image/svg+xml'
      : ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : ext === '.jpg' || ext === '.jpeg'
            ? 'image/jpeg'
            : null;
  if (!mime) return undefined;
  const b64 = fs.readFileSync(absPath).toString('base64');
  return `data:${mime};base64,${b64}`;
}

export function buildReelSceneHtml(params: {
  scene: ReelsScene;
  sceneIndex: number;
  totalScenes: number;
  brand: BrandProfile;
  captionPosition: 'bottom' | 'center';
  elapsedLabel: string;
  screenImageDataUri?: string;
  backgroundImageDataUri?: string;
  transparentOverlay?: boolean;
  logoDataUri?: string;
}): string {
  const {
    scene,
    sceneIndex,
    totalScenes,
    brand,
    captionPosition,
    elapsedLabel,
    screenImageDataUri,
    backgroundImageDataUri,
    transparentOverlay = false,
    logoDataUri,
  } = params;
  const safeAccent = safeColorInputValue(brand.visualKit.accentColor || brand.accentColor, '#111111');
  const headingFontCss =
    brand.visualKit.fontStyle === 'editorial'
      ? "'Fraunces', Georgia, serif"
      : brand.visualKit.fontStyle === 'tech-mono'
        ? "'JetBrains Mono', ui-monospace, monospace"
        : "'Plus Jakarta Sans', 'DM Sans', sans-serif";

  const backgroundCss = transparentOverlay
    ? 'linear-gradient(180deg, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.08) 28%, rgba(0,0,0,0.12) 62%, rgba(0,0,0,0.78) 100%)'
    : backgroundImageDataUri
      ? `linear-gradient(180deg, rgba(11,14,20,0.68) 0%, rgba(11,14,20,0.22) 32%, rgba(11,14,20,0.28) 60%, rgba(11,14,20,0.84) 100%), url("${backgroundImageDataUri}") center/cover no-repeat`
      : scene.type === 'ai_broll_hook'
        ? `linear-gradient(160deg, #18181B 0%, #27272A 52%, ${safeAccent}55 100%)`
        : scene.type === 'screen_demo'
          ? 'linear-gradient(180deg, #111111 0%, #1C1917 100%)'
          : 'linear-gradient(175deg, #141414 0%, #1F1F23 100%)';

  const onScreenText = escapeHtml(scene.onScreenText || '');
  const voiceover = escapeHtml(scene.voiceover || '');
  const brandName = escapeHtml(brand.name);
  const sceneCounter = `${String(sceneIndex + 1).padStart(2, '0')} / ${String(totalScenes).padStart(2, '0')}`;
  const isKineticHero = scene.type === 'kinetic_title' || scene.type === 'data_highlight';
  const progressBars = Array.from({ length: totalScenes }, (_, idx) => {
    const filled = idx <= sceneIndex ? '100%' : '0%';
    return `<div class="bar-track"><div class="bar-fill" style="width:${filled}"></div></div>`;
  }).join('');

  return `<!doctype html>
<html lang="${brand.outputLanguage === 'TR' ? 'tr' : 'en'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=1080, initial-scale=1.0" />
  ${RENDER_FONT_STYLE}
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1080px;
      height: 1920px;
      overflow: hidden;
      background: ${transparentOverlay ? 'transparent' : '#111111'};
      color: #FFFFFF;
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .frame {
      width: 1080px;
      height: 1920px;
      padding: 88px 72px 110px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: ${backgroundCss};
    }
    .top-stack { display: flex; flex-direction: column; gap: 28px; }
    .bars { display: flex; gap: 12px; }
    .bar-track {
      flex: 1;
      height: 8px;
      border-radius: 999px;
      background: rgba(255,255,255,0.22);
      overflow: hidden;
    }
    .bar-fill { height: 100%; background: #FFFFFF; }
    .meta-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 26px;
    }
    .badge {
      padding: 10px 22px;
      border-radius: 12px;
      background: ${safeAccent}CC;
      color: #FFFFFF;
      font-weight: 600;
      letter-spacing: 0.04em;
    }
    .timecode { color: rgba(255,255,255,0.75); font-variant-numeric: tabular-nums; }
    .stage {
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: ${captionPosition === 'bottom' ? 'flex-end' : 'center'};
      gap: 36px;
      padding: 48px 0;
    }
    .kinetic-card {
      background: ${isKineticHero ? 'transparent' : 'rgba(11,14,20,0.62)'};
      border: ${isKineticHero ? 'none' : '1.5px solid rgba(255,255,255,0.16)'};
      border-radius: 28px;
      padding: ${isKineticHero ? '16px 8px' : '44px 48px'};
      backdrop-filter: ${isKineticHero ? 'none' : 'blur(10px)'};
    }
    .kinetic-accent-rule {
      width: 96px;
      height: 8px;
      border-radius: 999px;
      background: ${safeAccent};
      margin-bottom: 28px;
    }
    .kinetic-text {
      font-family: ${headingFontCss};
      font-size: ${scene.type === 'data_highlight' ? '88px' : '74px'};
      line-height: 1.14;
      font-weight: 800;
      letter-spacing: -0.025em;
      color: #FFFFFF;
      text-shadow: 0 8px 30px rgba(0,0,0,0.52);
    }
    .bottom-strip {
      border-top: 2px solid rgba(255,255,255,0.14);
      padding-top: 34px;
      display: flex;
      flex-direction: column;
      gap: 24px;
    }
    .voiceover {
      font-size: 36px;
      line-height: 1.48;
      color: rgba(255,255,255,0.9);
    }
    .footer-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 26px;
      color: rgba(255,255,255,0.68);
    }
    .footer-brand {
      display: flex;
      align-items: center;
      gap: 16px;
    }
    .footer-logo {
      height: 44px;
      max-width: 150px;
      width: auto;
      object-fit: contain;
      border-radius: 8px;
      display: block;
    }
  </style>
</head>
<body>
  <div class="frame">
    <div class="top-stack">
      <div class="bars">${progressBars}</div>
      <div class="meta-row">
        <span class="badge">${brandName}</span>
        <span class="timecode">${sceneCounter}</span>
      </div>
    </div>
    <div class="stage">
      ${
        screenImageDataUri
          ? `<div style="border-radius:24px;overflow:hidden;border:2px solid rgba(255,255,255,0.16);background:#0B0E14;box-shadow:0 20px 50px rgba(0,0,0,0.45);max-height:760px;display:flex;align-items:center;justify-content:center;"><img src="${screenImageDataUri}" style="width:100%;height:auto;max-height:760px;object-fit:contain;display:block;" /></div>`
          : ''
      }
      <div class="kinetic-card">
        ${isKineticHero ? '<div class="kinetic-accent-rule"></div>' : ''}
        <p class="kinetic-text">${onScreenText}</p>
      </div>
    </div>
    <div class="bottom-strip">
      <p class="voiceover">“${voiceover}”</p>
      <div class="footer-meta">
        <span class="footer-brand">
          ${logoDataUri ? `<img class="footer-logo" src="${logoDataUri}" alt="${brandName}" />` : `<span>${brandName}</span>`}
        </span>
        <span>${String(sceneIndex + 1).padStart(2, '0')} / ${String(totalScenes).padStart(2, '0')}</span>
      </div>
    </div>
  </div>
</body>
</html>`;
}

const BROWSER_IDLE_TIMEOUT_MS = 120_000;
let sharedBrowser: Browser | null = null;
let sharedBrowserPromise: Promise<Browser> | null = null;
let browserIdleTimer: ReturnType<typeof setTimeout> | null = null;
let activeBrowserUsers = 0;

function clearBrowserIdleTimer(): void {
  if (browserIdleTimer !== null) {
    clearTimeout(browserIdleTimer);
    browserIdleTimer = null;
  }
}

function scheduleBrowserIdleClose(): void {
  clearBrowserIdleTimer();
  if (activeBrowserUsers > 0 || !sharedBrowser) return;
  browserIdleTimer = setTimeout(() => {
    browserIdleTimer = null;
    if (activeBrowserUsers === 0) {
      void closeSharedBrowser();
    }
  }, BROWSER_IDLE_TIMEOUT_MS);
  browserIdleTimer.unref?.();
}

// Chrome's sandbox works on macOS and Windows; Linux containers running as root need --no-sandbox.
export function chromeLaunchArgs(platform: NodeJS.Platform = process.platform): string[] {
  return [...(platform === 'linux' ? ['--no-sandbox'] : []), '--disable-gpu', '--font-render-hinting=none'];
}

async function launchBrowser(): Promise<Browser> {
  const executablePath = resolveChromeExecutable();
  if (!executablePath) {
    throw new Error(
      'Local Chrome/Chromium executable not found. Install Google Chrome or set CHROME_EXECUTABLE_PATH in .env.local.',
    );
  }
  return chromium.launch({
    executablePath,
    headless: true,
    args: chromeLaunchArgs(),
  });
}

async function acquireSharedBrowser(): Promise<Browser> {
  clearBrowserIdleTimer();
  if (sharedBrowser && sharedBrowser.isConnected()) {
    return sharedBrowser;
  }
  if (!sharedBrowserPromise) {
    sharedBrowserPromise = launchBrowser()
      .then((browser) => {
        sharedBrowser = browser;
        browser.once('disconnected', () => {
          if (sharedBrowser === browser) {
            sharedBrowser = null;
          }
        });
        return browser;
      })
      .finally(() => {
        sharedBrowserPromise = null;
      });
  }
  return sharedBrowserPromise;
}

export async function closeSharedBrowser(): Promise<void> {
  clearBrowserIdleTimer();
  const pending = sharedBrowserPromise;
  const current = sharedBrowser;
  sharedBrowser = null;
  sharedBrowserPromise = null;
  try {
    const resolved = current ?? (pending ? await pending.catch(() => null) : null);
    if (resolved && resolved.isConnected()) {
      await resolved.close();
    }
  } catch {
    // Ignore close errors during shutdown
  }
}

async function withSharedBrowser<T>(fn: (browser: Browser) => Promise<T>): Promise<T> {
  activeBrowserUsers += 1;
  try {
    const browser = await acquireSharedBrowser();
    return await fn(browser);
  } finally {
    activeBrowserUsers = Math.max(0, activeBrowserUsers - 1);
    scheduleBrowserIdleClose();
  }
}

// Fonts are inlined data URIs, so this normally settles at once; the cap only guards a stuck page.
export async function waitForPageFonts(
  page: { evaluate: (fn: () => Promise<void>) => Promise<void> },
  timeoutMs = 5000,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const capped = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs);
  });
  try {
    const ready = page
      .evaluate(async () => {
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }
      })
      .then(() => 'ready' as const);
    if ((await Promise.race([ready, capped])) === 'timeout') {
      console.warn(`Render fonts were not ready after ${timeoutMs} ms; this render may use a fallback font.`);
    }
  } catch (err) {
    console.warn('Could not wait for render fonts; this render may use a fallback font.', err);
  } finally {
    clearTimeout(timer);
  }
}

const RENDER_FONTS_DIR = path.resolve(import.meta.dirname, '..', 'public', 'render-fonts');
const fontDataUris = new Map<string, string>();

// page.setContent runs on about:blank, where the preview's /render-fonts/ URLs cannot resolve.
export function inlineRenderFonts(html: string): string {
  return html.replace(/url\(\/render-fonts\/([a-z0-9-]+\.woff2)\)/g, (_match, file: string) => {
    let uri = fontDataUris.get(file);
    if (!uri) {
      uri = `data:font/woff2;base64,${fs.readFileSync(path.join(RENDER_FONTS_DIR, file)).toString('base64')}`;
      fontDataUris.set(file, uri);
    }
    return `url(${uri})`;
  });
}

export async function setPageHtml(page: Page, html: string) {
  await page.setContent(inlineRenderFonts(html), { waitUntil: 'load' });
  await waitForPageFonts(page);
}

export async function renderCarouselToJpegs(
  pack: ContentPack,
  brand: BrandProfile,
  options?: { rootDir?: string },
): Promise<CarouselRenderResult> {
  const startedAt = Date.now();
  const payload = buildWorkerRenderPayload(pack, brand);
  const job = payload.playwrightCarouselJob;
  if (!job || job.slides.length === 0) {
    throw new Error('This content pack does not contain any Carousel slides to render.');
  }

  const rootDir = options?.rootDir ?? process.cwd();
  const absOutputDir = outputPathInsideRenders(rootDir, job.outputDir);
  fs.mkdirSync(absOutputDir, { recursive: true });

  const stepPrefix = brand.outputLanguage === 'TR' ? 'ADIM' : 'STEP';
  const logoDataUri = resolveCarouselShowLogo(pack.carousel, brand)
    ? loadLocalImageAsDataUri(rootDir, brand.visualKit.logoPath)
    : undefined;

  return withSharedBrowser(async (browser) => {
    const page = await browser.newPage({
      viewport: { width: job.viewport.width, height: job.viewport.height },
      deviceScaleFactor: 1,
    });

    try {
      const files: string[] = [];
      const publicUrls: string[] = [];
      const audit: RenderAuditFinding[] = [];
      const logoTone = await detectLogoTone(page, logoDataUri);

      for (let idx = 0; idx < job.slides.length; idx++) {
        const slide = job.slides[idx];
        const slideImageDataUri = loadLocalImageAsDataUri(rootDir, slide.mediaPath);
        const html = buildCarouselSlideHtml({
          slide,
          index: idx,
          totalSlides: job.slides.length,
          brand,
          stepPrefix,
          logoDataUri,
          logoTone,
          slideImageDataUri,
        });

        await setPageHtml(page, html);

        const slideAudit = await auditRenderedPage(page, undefined, `slide-${idx + 1}`);
        audit.push(...slideAudit.findings);

        const fileName = `slide-${String(idx + 1).padStart(2, '0')}.jpg`;
        const absFilePath = path.join(absOutputDir, fileName);
        await page.screenshot({
          path: absFilePath,
          type: 'jpeg',
          quality: 92,
        });

        const relFilePath = path.join(job.outputDir, fileName);
        files.push(relFilePath);
        publicUrls.push(toPosixPublicUrl(relFilePath));
      }

      fs.writeFileSync(
        path.join(absOutputDir, 'alt-text.md'),
        buildAltTextMarkdown(job.slides, files.map((file) => path.basename(file))),
        'utf8',
      );

      return {
        status: 'completed',
        packId: pack.id,
        outputDir: job.outputDir,
        files,
        publicUrls,
        slideCount: files.length,
        audit,
        renderedAt: new Date().toISOString(),
        durationMs: Date.now() - startedAt,
      };
    } finally {
      await page.close();
    }
  });
}

const FAL_REQUEST_TIMEOUT_MS = 120_000;

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalizeValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function buildFalCacheKey(
  endpoint: string,
  input: Record<string, unknown>,
): string {
  const normalized = JSON.stringify({
    endpoint: endpoint.trim().replace(/^\/+/, ''),
    input: canonicalizeValue(input),
  });
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 32);
}

async function callFalSyncEndpoint(
  endpoint: string,
  input: Record<string, unknown>,
  falKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, unknown>> {
  const response = await fetchImpl(`https://fal.run/${endpoint.replace(/^\/+/, '')}`, {
    method: 'POST',
    headers: {
      Authorization: `Key ${falKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(FAL_REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`fal.ai ${endpoint} failed (${response.status}): ${errText.slice(0, 200)}`);
  }

  return (await response.json()) as Record<string, unknown>;
}

async function downloadFile(
  url: string,
  destinationPath: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const res = await fetchImpl(url, {
    signal: AbortSignal.timeout(FAL_REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Failed to download fal.ai media (${res.status})`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  const tmpPath = `${destinationPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, buffer);
  fs.renameSync(tmpPath, destinationPath);
}

function extractMediaUrl(payload: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = payload[key];
    if (typeof value === 'string' && value.startsWith('http')) {
      return value;
    }
    if (value && typeof value === 'object' && 'url' in value) {
      const nested = (value as { url?: unknown }).url;
      if (typeof nested === 'string' && nested.startsWith('http')) {
        return nested;
      }
    }
  }
  return null;
}

export function parseFfmpegDurationSec(stderr: string): number | null {
  const match = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const total = hours * 3600 + minutes * 60 + seconds;
  return Number.isFinite(total) && total > 0 ? Number(total.toFixed(2)) : null;
}

export async function probeMediaDurationSec(
  ffmpegBin: string,
  mediaPath: string,
): Promise<number | null> {
  try {
    const { stderr } = await execFileAsync(ffmpegBin, ['-hide_banner', '-i', mediaPath]);
    return parseFfmpegDurationSec(stderr || '');
  } catch (err) {
    const stderr =
      err && typeof err === 'object' && 'stderr' in err
        ? String((err as { stderr?: unknown }).stderr ?? '')
        : '';
    return parseFfmpegDurationSec(stderr);
  }
}

export function scaleSceneDurationsToAudio(
  baseDurations: number[],
  actualAudioSec: number,
  tailPadSec = 0.15,
): number[] {
  if (baseDurations.length === 0 || !Number.isFinite(actualAudioSec) || actualAudioSec <= 0.3) {
    return baseDurations;
  }
  const baseSum = baseDurations.reduce((sum, d) => sum + Math.max(0.5, d), 0);
  if (baseSum <= 0) return baseDurations;

  const targetTotal = Number((actualAudioSec + Math.max(0, tailPadSec)).toFixed(2));
  const ratio = targetTotal / baseSum;
  const scaled = baseDurations.map((d) =>
    Number(Math.max(0.8, Math.max(0.5, d) * ratio).toFixed(2)),
  );

  // Absorb rounding drift on the last scene so total segment length matches targetTotal closely
  const currentSum = scaled.reduce((sum, d) => sum + d, 0);
  const delta = Number((targetTotal - currentSum).toFixed(2));
  const lastIdx = scaled.length - 1;
  if (scaled[lastIdx] + delta >= 0.8) {
    scaled[lastIdx] = Number((scaled[lastIdx] + delta).toFixed(2));
  }

  return scaled;
}

export const SEGMENT_H264_ARGS = [
  '-c:v',
  'libx264',
  '-preset',
  'veryfast',
  '-profile:v',
  'high',
  '-level',
  '4.1',
  '-pix_fmt',
  'yuv420p',
  '-r',
  '30',
  '-video_track_timescale',
  '30000',
  '-an',
] as const;

export class RenderBusyError extends Error {}

// Keyed by the Reels work folder (frames/, assets/, the MP4): packs whose brand and title give the
// same slug share it too.
const reelsRendersInProgress = new Set<string>();

export const isReelsRenderBusy = (workDir: string) => reelsRendersInProgress.has(path.resolve(workDir));

type ReelsRenderOptions = {
  rootDir?: string;
  includeFal?: boolean;
  falKey?: string;
  fetchImpl?: typeof fetch;
};

export async function renderReelsToMp4(
  pack: ContentPack,
  brand: BrandProfile,
  options?: ReelsRenderOptions,
): Promise<ReelsRenderResult> {
  const job = buildWorkerRenderPayload(pack, brand).remotionReelsJob;
  if (!job) return renderReelsToMp4Unlocked(pack, brand, options);
  const workDir = path.dirname(path.resolve(options?.rootDir ?? process.cwd(), job.outputFile));
  if (reelsRendersInProgress.has(workDir)) {
    throw new RenderBusyError('A Reels render of this pack is already running. Wait for it to finish.');
  }
  reelsRendersInProgress.add(workDir);
  try {
    return await renderReelsToMp4Unlocked(pack, brand, options);
  } finally {
    reelsRendersInProgress.delete(workDir);
  }
}

async function renderReelsToMp4Unlocked(
  pack: ContentPack,
  brand: BrandProfile,
  options?: ReelsRenderOptions,
): Promise<ReelsRenderResult> {
  const startedAt = Date.now();
  const payload = buildWorkerRenderPayload(pack, brand);
  const job = payload.remotionReelsJob;
  if (!job || job.scenes.length === 0) {
    throw new Error('This content pack does not contain any Reels scenes to render.');
  }

  const ffmpegBin = resolveFfmpegBinary();
  if (!ffmpegBin) {
    throw new Error(
      'FFmpeg binary not found. Install ffmpeg or set FFMPEG_PATH in .env.local.',
    );
  }

  const rootDir = options?.rootDir ?? process.cwd();
  const absOutputFile = outputPathInsideRenders(rootDir, job.outputFile);
  const workDir = path.dirname(absOutputFile);
  const framesDir = path.join(workDir, 'frames');
  const assetsDir = path.join(workDir, 'assets');
  fs.mkdirSync(framesDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });

  const timing = calculateReelsTiming(job.scenes);
  const baseSceneDurations = job.scenes.map((scene, idx) => {
    const est = timing.sceneDurations[idx];
    if (Number.isFinite(est) && est >= 1.5) return Number(est.toFixed(2));
    const explicit = scene.endSec - scene.startSec;
    return Number(Math.max(2, explicit > 0 ? explicit : 4).toFixed(2));
  });

  // 1. Optional fal.ai TTS + B-roll generation in parallel (only when FAL_KEY is configured)
  //    Uses content-hash caching in renders/.cache so re-rendering after copy/layout tweaks costs $0.
  const falKey = (options?.falKey ?? process.env.FAL_KEY ?? '').trim();
  const fetchImpl = options?.fetchImpl ?? fetch;
  const shouldUseFal = Boolean(falKey) && options?.includeFal !== false;
  const falCacheDir = path.join(rootDir, 'renders', '.cache');
  let falUsed = false;
  let ttsAudioPath: string | null = null;
  const brollClipMap = new Map<number, string>();
  const falWarnings: string[] = [];

  if (shouldUseFal && falKey) {
    fs.mkdirSync(falCacheDir, { recursive: true });
    const settled = await Promise.allSettled(
      job.falTasks.map(async (task) => {
        const isTts = task.sceneNumber === 0;
        const cacheKey = buildFalCacheKey(task.endpoint, task.input);
        const cachePath = path.join(
          falCacheDir,
          isTts ? `tts-${cacheKey}.mp3` : `broll-${cacheKey}.mp4`,
        );
        const dest = isTts
          ? path.join(assetsDir, 'voiceover.mp3')
          : path.join(assetsDir, `broll-scene-${task.sceneNumber}.mp4`);

        const hasValidCache = fs.existsSync(cachePath) && fs.statSync(cachePath).size > 0;
        if (hasValidCache) {
          fs.copyFileSync(cachePath, dest);
          return { isTts, sceneNumber: task.sceneNumber, dest };
        }

        const result = await callFalSyncEndpoint(task.endpoint, task.input, falKey, fetchImpl);
        const mediaUrl = extractMediaUrl(
          result,
          isTts ? ['audio', 'audio_url', 'url'] : ['video', 'video_url', 'url'],
        );
        if (!mediaUrl) {
          return null;
        }
        await downloadFile(mediaUrl, cachePath, fetchImpl);
        fs.copyFileSync(cachePath, dest);
        return { isTts, sceneNumber: task.sceneNumber, dest };
      }),
    );

    for (const outcome of settled) {
      if (outcome.status === 'rejected') {
        falWarnings.push(
          outcome.reason instanceof Error ? outcome.reason.message : 'fal.ai task failed',
        );
      } else if (outcome.value) {
        falUsed = true;
        if (outcome.value.isTts) {
          ttsAudioPath = outcome.value.dest;
        } else {
          brollClipMap.set(outcome.value.sceneNumber, outcome.value.dest);
        }
      }
    }
  } else if (!falKey) {
    falWarnings.push('FAL_KEY not set — rendered local kinetic 1080x1920 preview without AI voiceover/B-roll.');
  }

  // Sync scene durations to actual spoken TTS length so voiceover is never clipped
  let sceneDurations = baseSceneDurations;
  if (ttsAudioPath && fs.existsSync(ttsAudioPath)) {
    const probedSec = await probeMediaDurationSec(ffmpegBin, ttsAudioPath);
    if (probedSec) {
      sceneDurations = scaleSceneDurationsToAudio(baseSceneDurations, probedSec);
    }
  }
  const totalDurationSec = Number(
    sceneDurations.reduce((sum, d) => sum + d, 0).toFixed(2),
  );

  // 2. Render each 1080x1920 scene card/overlay via shared Playwright browser
  const segmentFiles: string[] = [];
  const logoDataUri = resolveReelsShowLogo(pack.reels, brand)
    ? loadLocalImageAsDataUri(rootDir, brand.visualKit.logoPath)
    : undefined;
  const world = brand.visualWorld?.status === 'approved' ? brand.visualWorld : undefined;
  const worldBackgrounds = world
    ? assignReelBackgrounds(job.scenes, { ...world, library: world.library.filter((asset) => resolveWorldAssetPath(rootDir, asset)) })
    : [];
  const worldSceneSecs = frameAlignDurations(sceneDurations, 30);
  const worldSegmentSecs: number[] = [];
  const usedAssetIds = new Set<string>();

  await withSharedBrowser(async (browser) => {
    const page = await browser.newPage({
      viewport: { width: job.resolution.width, height: job.resolution.height },
      deviceScaleFactor: 1,
    });

    try {
      let cursorSec = 0;
      for (let idx = 0; idx < job.scenes.length; idx++) {
        const scene = job.scenes[idx];
        const dur = sceneDurations[idx];
        const elapsedLabel = `${cursorSec.toFixed(0)}s / ${Math.round(totalDurationSec)}s`;
        cursorSec += dur;

        const brollPath = brollClipMap.get(scene.sceneNumber);
        const uploadedMediaAbs = resolveInsideRenders(rootDir, scene.mediaPath);
        const hasUploadedVideo =
          Boolean(uploadedMediaAbs && fs.existsSync(uploadedMediaAbs)) &&
          /\.(mp4|mov|webm|m4v)$/i.test(uploadedMediaAbs!);
        const hasUploadedImage =
          Boolean(uploadedMediaAbs && fs.existsSync(uploadedMediaAbs)) &&
          /\.(png|jpe?g|webp)$/i.test(uploadedMediaAbs!);
        const segmentPath = path.join(framesDir, `segment-${String(idx + 1).padStart(2, '0')}.mp4`);

        const videoSourcePath =
          brollPath && fs.existsSync(brollPath)
            ? brollPath
            : hasUploadedVideo
              ? uploadedMediaAbs!
              : null;

        if (world) {
          const asset = worldBackgrounds[idx];
          const assetPath = resolveWorldAssetPath(rootDir, asset);
          const backgroundImage = hasUploadedImage ? uploadedMediaAbs! : assetPath;
          if (!videoSourcePath && !backgroundImage && world.family !== 'typographic') {
            falWarnings.push(`Scene ${scene.sceneNumber}: no world background image available, used a solid colour.`);
          }
          const segment = await renderWorldReelSegment({
            page,
            ffmpegBin,
            scene,
            sceneIndex: idx,
            isLast: idx === job.scenes.length - 1,
            sceneSec: worldSceneSecs[idx],
            brand,
            family: world.family,
            logoDataUri,
            backgroundVideo: videoSourcePath ?? undefined,
            backgroundImage,
            fitBackground: hasUploadedImage && scene.type === 'screen_demo',
            captionPosition: worldCaptionPosition(pack.reels?.captionPosition),
            framesDir,
            outputPath: segmentPath,
          });
          if (segment.warning) falWarnings.push(segment.warning);
          else if (asset && !videoSourcePath && !hasUploadedImage) usedAssetIds.add(asset.id);
          worldSegmentSecs.push(segment.segmentSec);
          segmentFiles.push(segmentPath);
          continue;
        }

        if (videoSourcePath) {
          // Render transparent PNG overlay (progress bars, kinetic card, voiceover captions)
          // and composite onto the normalized 1080x1920 30fps B-roll or uploaded screen demo video
          const overlayHtml = buildReelSceneHtml({
            scene,
            sceneIndex: idx,
            totalScenes: job.scenes.length,
            brand,
            captionPosition: job.captionPosition,
            elapsedLabel,
            transparentOverlay: true,
            logoDataUri,
          });
          await setPageHtml(page, overlayHtml);

          const overlayPngPath = path.join(
            framesDir,
            `overlay-${String(idx + 1).padStart(2, '0')}.png`,
          );
          await page.screenshot({
            path: overlayPngPath,
            type: 'png',
            omitBackground: true,
          });

          const fadeSec = Math.min(0.2, Number((dur / 5).toFixed(2)));
          const fadeOutStart = Math.max(0, Number((dur - fadeSec).toFixed(2)));
          await execFileAsync(ffmpegBin, [
            '-y',
            '-stream_loop',
            '-1',
            '-i',
            videoSourcePath,
            '-i',
            overlayPngPath,
            '-t',
            String(dur),
            '-filter_complex',
            `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1[bg];[bg][1:v]overlay=0:0:shortest=0,fade=t=in:st=0:d=${fadeSec},fade=t=out:st=${fadeOutStart}:d=${fadeSec},format=yuv420p[out]`,
            '-map',
            '[out]',
            ...SEGMENT_H264_ARGS,
            segmentPath,
          ]);
        } else {
          let screenImageDataUri: string | undefined;
          let backgroundImageDataUri: string | undefined;
          if (hasUploadedImage && uploadedMediaAbs) {
            const ext = path.extname(uploadedMediaAbs).toLowerCase().replace('.', '');
            const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
            const b64 = fs.readFileSync(uploadedMediaAbs).toString('base64');
            const dataUri = `data:${mime};base64,${b64}`;
            if (scene.type === 'screen_demo') {
              screenImageDataUri = dataUri;
            } else {
              backgroundImageDataUri = dataUri;
            }
          }

          const html = buildReelSceneHtml({
            scene,
            sceneIndex: idx,
            totalScenes: job.scenes.length,
            brand,
            captionPosition: job.captionPosition,
            elapsedLabel,
            screenImageDataUri,
            backgroundImageDataUri,
            logoDataUri,
          });

          await setPageHtml(page, html);

          const pngPath = path.join(framesDir, `scene-${String(idx + 1).padStart(2, '0')}.png`);
          await page.screenshot({ path: pngPath, type: 'png' });

          // $0 Ken Burns subtle zoom + smooth fade transitions (single-frame decode into zoompan)
          const frames = Math.max(15, Math.round(dur * 30));
          const fadeSec = Math.min(0.2, Number((dur / 5).toFixed(2)));
          const fadeOutStart = Math.max(0, Number((dur - fadeSec).toFixed(2)));
          const isZoomIn = idx % 2 === 0;
          const maxZoom = scene.type === 'screen_demo' ? 1.025 : 1.055;
          const deltaZoom = (maxZoom - 1).toFixed(3);
          const zoomExpr = isZoomIn
            ? `1+${deltaZoom}*on/${frames}`
            : `${maxZoom.toFixed(3)}-${deltaZoom}*on/${frames}`;
          const vf = [
            'scale=1296:2304:flags=bilinear',
            `zoompan=z='${zoomExpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=30`,
            `fade=t=in:st=0:d=${fadeSec}`,
            `fade=t=out:st=${fadeOutStart}:d=${fadeSec}`,
            'setsar=1',
            'format=yuv420p',
          ].join(',');

          await execFileAsync(ffmpegBin, [
            '-y',
            '-i',
            pngPath,
            '-t',
            String(dur),
            '-vf',
            vf,
            ...SEGMENT_H264_ARGS,
            segmentPath,
          ]);
        }

        segmentFiles.push(segmentPath);
      }
    } finally {
      await page.close();
    }
  });

  if (world && segmentFiles.length > 1) {
    const joinedPath = path.join(framesDir, 'world-joined.mp4');
    await joinWithCrossfade(ffmpegBin, segmentFiles, worldSegmentSecs, joinedPath);
    segmentFiles.splice(0, segmentFiles.length, joinedPath);
  }

  // 3. Stream-copy concatenate identical H.264 scene segments (-c:v copy) + attach voiceover audio
  const concatListPath = path.join(framesDir, 'concat.txt');
  const concatManifest = segmentFiles
    .map((filePath) => `file '${filePath.replace(/'/g, "'\\''")}'`)
    .join('\n');
  fs.writeFileSync(concatListPath, concatManifest, 'utf8');

  const ffmpegArgs: string[] = ['-y', '-f', 'concat', '-safe', '0', '-i', concatListPath];

  if (ttsAudioPath && fs.existsSync(ttsAudioPath)) {
    ffmpegArgs.push('-i', ttsAudioPath, '-af', 'apad');
  } else {
    ffmpegArgs.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  }

  ffmpegArgs.push(
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-t',
    String(totalDurationSec),
    '-movflags',
    '+faststart',
    absOutputFile,
  );

  await execFileAsync(ffmpegBin, ffmpegArgs);

  return {
    status: 'completed',
    packId: pack.id,
    outputFile: job.outputFile,
    publicUrl: toPosixPublicUrl(job.outputFile),
    durationSec: totalDurationSec,
    falUsed,
    falWarnings,
    ...(world ? { usedAssetIds: [...usedAssetIds] } : {}),
    renderedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
  };
}

export interface XCardRenderResult {
  status: 'completed';
  packId: string;
  outputDir: string;
  mediaPath: string;
  mediaPublicUrl: string;
  width: number;
  height: number;
  aspectRatio: '16:9' | '1:1';
  posterCopy?: DistilledPosterCopy;
  audit: RenderAuditFinding[];
  renderedAt: string;
  durationMs: number;
}

function xCardOutputDir(packId: string): string {
  return path.join('renders', packId);
}

// X card renders are not in render_artifacts, so pack deletion finds them here. Only a direct child of
// renders/ holding nothing but x-card JPEGs qualifies, so a bad id can never reach brand, upload or cache folders.
export function removableXCardDir(rootDir: string, packId: string): string | null {
  const absDir = resolveInsideRenders(rootDir, xCardOutputDir(packId));
  if (!absDir || path.dirname(absDir) !== path.resolve(rootDir, 'renders') || !fs.existsSync(absDir)) return null;
  if (!fs.statSync(absDir).isDirectory()) return null;
  return fs.readdirSync(absDir).every((name) => /^x-card-[\w-]+\.jpg$/.test(name)) ? absDir : null;
}

export function pickXCardVisualPath(pack: ContentPack, brand: BrandProfile): string | undefined {
  const own =
    pack.xPost?.rawMediaPath ||
    (pack.xPost?.mediaPath && !pack.xPost.mediaPath.includes('x-card-') ? pack.xPost.mediaPath : undefined);
  if (own) return own;
  return worldUsesImages(brand.visualWorld) ? pack.carousel?.slides[0]?.mediaPath : undefined;
}

export async function renderXCardToJpeg(
  pack: ContentPack,
  brand: BrandProfile,
  options?: {
    rootDir?: string;
    aspectRatio?: '16:9' | '1:1';
    style?: XCardStyle;
    distilledCopy?: DistilledPosterCopy;
  },
): Promise<XCardRenderResult> {
  const startedAt = Date.now();
  if (!pack.xPost) {
    throw new Error('This content pack does not contain an X post to render.');
  }

  const aspectRatio: '16:9' | '1:1' = options?.aspectRatio ?? pack.xPost.mediaAspectRatio ?? '16:9';
  const width = aspectRatio === '1:1' ? 1080 : 1600;
  const height = aspectRatio === '1:1' ? 1080 : 900;
  const rootDir = options?.rootDir ?? process.cwd();
  const outputDir = xCardOutputDir(pack.id);
  const absOutputDir = outputPathInsideRenders(rootDir, outputDir);
  fs.mkdirSync(absOutputDir, { recursive: true });

  const logoDataUri = resolveXCardShowLogo(pack.xPost, brand)
    ? loadLocalImageAsDataUri(rootDir, brand.visualKit.logoPath)
    : undefined;
  const existingVisualPath = pickXCardVisualPath(pack, brand);
  const visualImageDataUri = loadLocalImageAsDataUri(rootDir, existingVisualPath);

  const html = buildXCardPlaywrightHtml({
    xPost: pack.xPost,
    brand,
    aspectRatio,
    style: options?.style ?? (worldUsesImages(brand.visualWorld) && visualImageDataUri ? 'poster' : pack.xPost.mediaStyle),
    logoDataUri,
    visualImageDataUri,
    distilledCopy: options?.distilledCopy,
    angle: pack.angle,
  });

  const fileName = `x-card-${aspectRatio === '1:1' ? '1x1' : '16x9'}-${Date.now()}.jpg`;
  const absFilePath = path.join(absOutputDir, fileName);

  let audit: RenderAuditFinding[] = [];
  await withSharedBrowser(async (browser) => {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1,
    });
    try {
      await setPageHtml(page, html);
      const result = await auditRenderedPage(page, undefined, 'x');
      audit = result.findings;
      await page.screenshot({
        path: absFilePath,
        type: 'jpeg',
        quality: 92,
      });
    } finally {
      await page.close();
    }
  });

  const mediaPath = path.join(outputDir, fileName);
  return {
    status: 'completed',
    packId: pack.id,
    outputDir,
    mediaPath,
    mediaPublicUrl: toPosixPublicUrl(mediaPath),
    width,
    height,
    audit,
    aspectRatio,
    posterCopy: { ...(options?.distilledCopy ?? {}), ...(pack.xPost.posterCopy ?? {}) },
    renderedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
  };
}
