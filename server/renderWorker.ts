import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import type { BrandProfile, ContentPack, ReelsScene } from '../src/types/content.ts';
import {
  buildWorkerRenderPayload,
  type CarouselRenderResult,
  type ReelsRenderResult,
  type RenderCapabilities,
} from '../src/services/renderAdapter.ts';
import { calculateReelsTiming } from '../src/utils/contentGuardrails.ts';
import { buildSlidePlaywrightHtml, safeColorInputValue } from '../src/utils/studioHelpers.ts';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

const CHROME_CANDIDATES = [
  process.env.CHROME_EXECUTABLE_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter((candidate): candidate is string => Boolean(candidate));

export function resolveChromeExecutable(): string | null {
  for (const candidate of CHROME_CANDIDATES) {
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

export function buildReelSceneHtml(params: {
  scene: ReelsScene;
  sceneIndex: number;
  totalScenes: number;
  brand: BrandProfile;
  captionPosition: 'bottom' | 'center';
  elapsedLabel: string;
  screenImageDataUri?: string;
}): string {
  const { scene, sceneIndex, totalScenes, brand, captionPosition, elapsedLabel, screenImageDataUri } =
    params;
  const safeAccent = safeColorInputValue(brand.visualKit.accentColor || brand.accentColor, '#111111');
  const headingFontCss =
    brand.visualKit.fontStyle === 'editorial'
      ? "'Fraunces', Georgia, serif"
      : brand.visualKit.fontStyle === 'tech-mono'
        ? "'JetBrains Mono', ui-monospace, monospace"
        : "'Plus Jakarta Sans', 'DM Sans', sans-serif";

  const backgroundCss =
    scene.type === 'ai_broll_hook'
      ? `linear-gradient(160deg, #18181B 0%, #27272A 52%, ${safeAccent}55 100%)`
      : scene.type === 'screen_demo'
        ? 'linear-gradient(180deg, #111111 0%, #1C1917 100%)'
        : 'linear-gradient(175deg, #141414 0%, #1F1F23 100%)';

  const typeBadge = escapeHtml(scene.type.replace(/_/g, ' ').toUpperCase());
  const onScreenText = escapeHtml(scene.onScreenText || '');
  const voiceover = escapeHtml(scene.voiceover || '');
  const brandName = escapeHtml(brand.name);
  const progressBars = Array.from({ length: totalScenes }, (_, idx) => {
    const filled = idx <= sceneIndex ? '100%' : '0%';
    return `<div class="bar-track"><div class="bar-fill" style="width:${filled}"></div></div>`;
  }).join('');

  return `<!doctype html>
<html lang="${brand.outputLanguage === 'TR' ? 'tr' : 'en'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=1080, initial-scale=1.0" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Fraunces:opsz,wght@9..144,600;9..144,700&family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@600;700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1080px;
      height: 1920px;
      overflow: hidden;
      background: #111111;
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
      background: rgba(0,0,0,0.48);
      border: 2px solid rgba(255,255,255,0.14);
      border-radius: 28px;
      padding: 48px 52px;
    }
    .kinetic-text {
      font-family: ${headingFontCss};
      font-size: 74px;
      line-height: 1.18;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: #FFFFFF;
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
      justify-content: space-between;
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 26px;
      color: rgba(255,255,255,0.58);
    }
  </style>
</head>
<body>
  <div class="frame">
    <div class="top-stack">
      <div class="bars">${progressBars}</div>
      <div class="meta-row">
        <span class="badge">${typeBadge}</span>
        <span class="timecode">${escapeHtml(elapsedLabel)}</span>
      </div>
    </div>
    <div class="stage">
      ${
        screenImageDataUri
          ? `<div style="border-radius:24px;overflow:hidden;border:2px solid rgba(255,255,255,0.16);background:#0B0E14;box-shadow:0 20px 50px rgba(0,0,0,0.45);max-height:760px;display:flex;align-items:center;justify-content:center;"><img src="${screenImageDataUri}" style="width:100%;height:auto;max-height:760px;object-fit:contain;display:block;" /></div>`
          : ''
      }
      <div class="kinetic-card">
        <p class="kinetic-text">${onScreenText}</p>
      </div>
    </div>
    <div class="bottom-strip">
      <p class="voiceover">“${voiceover}”</p>
      <div class="footer-meta">
        <span>${brandName}</span>
        <span>${String(sceneIndex + 1).padStart(2, '0')} / ${String(totalScenes).padStart(2, '0')}</span>
      </div>
    </div>
  </div>
</body>
</html>`;
}

async function launchBrowser() {
  const executablePath = resolveChromeExecutable();
  if (!executablePath) {
    throw new Error(
      'Local Chrome/Chromium executable not found. Install Google Chrome or set CHROME_EXECUTABLE_PATH in .env.local.',
    );
  }
  return chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--font-render-hinting=none'],
  });
}

async function waitForPageFonts(page: { evaluate: (fn: () => Promise<void>) => Promise<void> }) {
  try {
    await Promise.race([
      page.evaluate(async () => {
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }
      }),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  } catch {
    // Continue with system fallback fonts if offline
  }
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
  const absOutputDir = path.resolve(rootDir, job.outputDir);
  fs.mkdirSync(absOutputDir, { recursive: true });

  const stepPrefix = brand.outputLanguage === 'TR' ? 'ADIM' : 'STEP';
  const browser = await launchBrowser();

  try {
    const page = await browser.newPage({
      viewport: { width: job.viewport.width, height: job.viewport.height },
      deviceScaleFactor: 1,
    });

    const files: string[] = [];
    const publicUrls: string[] = [];

    for (let idx = 0; idx < job.slides.length; idx++) {
      const slide = job.slides[idx];
      const html = buildSlidePlaywrightHtml({
        slide,
        index: idx,
        totalSlides: job.slides.length,
        brand,
        stepPrefix,
      });

      await page.setContent(html, { waitUntil: 'domcontentloaded' });
      await waitForPageFonts(page);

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

    return {
      status: 'completed',
      packId: pack.id,
      outputDir: job.outputDir,
      files,
      publicUrls,
      slideCount: files.length,
      renderedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };
  } finally {
    await browser.close();
  }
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

export async function renderReelsToMp4(
  pack: ContentPack,
  brand: BrandProfile,
  options?: {
    rootDir?: string;
    includeFal?: boolean;
    falKey?: string;
    fetchImpl?: typeof fetch;
  },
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
  const absOutputFile = path.resolve(rootDir, job.outputFile);
  const workDir = path.dirname(absOutputFile);
  const framesDir = path.join(workDir, 'frames');
  const assetsDir = path.join(workDir, 'assets');
  fs.mkdirSync(framesDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });

  const timing = calculateReelsTiming(job.scenes);
  const sceneDurations = job.scenes.map((scene, idx) => {
    const est = timing.sceneDurations[idx];
    if (Number.isFinite(est) && est >= 1.5) return Number(est.toFixed(2));
    const explicit = scene.endSec - scene.startSec;
    return Number(Math.max(2, explicit > 0 ? explicit : 4).toFixed(2));
  });
  const totalDurationSec = Number(
    sceneDurations.reduce((sum, d) => sum + d, 0).toFixed(2),
  );

  // 1. Optional fal.ai TTS + B-roll generation (only when FAL_KEY is configured)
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
    for (const task of job.falTasks) {
      try {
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
          if (isTts) {
            ttsAudioPath = dest;
          } else {
            brollClipMap.set(task.sceneNumber, dest);
          }
          falUsed = true;
          continue;
        }

        if (isTts) {
          const result = await callFalSyncEndpoint(task.endpoint, task.input, falKey, fetchImpl);
          const audioUrl = extractMediaUrl(result, ['audio', 'audio_url', 'url']);
          if (audioUrl) {
            await downloadFile(audioUrl, cachePath, fetchImpl);
            fs.copyFileSync(cachePath, dest);
            ttsAudioPath = dest;
            falUsed = true;
          }
        } else {
          const result = await callFalSyncEndpoint(task.endpoint, task.input, falKey, fetchImpl);
          const videoUrl = extractMediaUrl(result, ['video', 'video_url', 'url']);
          if (videoUrl) {
            await downloadFile(videoUrl, cachePath, fetchImpl);
            fs.copyFileSync(cachePath, dest);
            brollClipMap.set(task.sceneNumber, dest);
            falUsed = true;
          }
        }
      } catch (err) {
        falWarnings.push(err instanceof Error ? err.message : 'fal.ai task failed');
      }
    }
  } else if (!falKey) {
    falWarnings.push('FAL_KEY not set — rendered local kinetic 1080x1920 preview without AI voiceover/B-roll.');
  }

  // 2. Render each 1080x1920 scene card via Playwright
  const browser = await launchBrowser();
  const segmentFiles: string[] = [];

  try {
    const page = await browser.newPage({
      viewport: { width: job.resolution.width, height: job.resolution.height },
      deviceScaleFactor: 1,
    });

    let cursorSec = 0;
    for (let idx = 0; idx < job.scenes.length; idx++) {
      const scene = job.scenes[idx];
      const dur = sceneDurations[idx];
      const elapsedLabel = `${cursorSec.toFixed(0)}s / ${Math.round(totalDurationSec)}s`;
      cursorSec += dur;

      const brollPath = brollClipMap.get(scene.sceneNumber);
      const uploadedMediaAbs =
        scene.type === 'screen_demo' && scene.mediaPath
          ? path.resolve(rootDir, scene.mediaPath)
          : null;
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

      if (videoSourcePath) {
        // Normalize B-roll or uploaded screen demo video to exact 1080x1920 30fps segment duration
        await execFileAsync(ffmpegBin, [
          '-y',
          '-stream_loop',
          '-1',
          '-i',
          videoSourcePath,
          '-t',
          String(dur),
          '-vf',
          'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,format=yuv420p',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-an',
          segmentPath,
        ]);
      } else {
        let screenImageDataUri: string | undefined;
        if (hasUploadedImage && uploadedMediaAbs) {
          const ext = path.extname(uploadedMediaAbs).toLowerCase().replace('.', '');
          const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
          const b64 = fs.readFileSync(uploadedMediaAbs).toString('base64');
          screenImageDataUri = `data:${mime};base64,${b64}`;
        }

        const html = buildReelSceneHtml({
          scene,
          sceneIndex: idx,
          totalScenes: job.scenes.length,
          brand,
          captionPosition: job.captionPosition,
          elapsedLabel,
          screenImageDataUri,
        });

        await page.setContent(html, { waitUntil: 'domcontentloaded' });
        await waitForPageFonts(page);

        const pngPath = path.join(framesDir, `scene-${String(idx + 1).padStart(2, '0')}.png`);
        await page.screenshot({ path: pngPath, type: 'png' });

        await execFileAsync(ffmpegBin, [
          '-y',
          '-loop',
          '1',
          '-i',
          pngPath,
          '-t',
          String(dur),
          '-vf',
          'fps=30,format=yuv420p',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-tune',
          'stillimage',
          '-an',
          segmentPath,
        ]);
      }

      segmentFiles.push(segmentPath);
    }
  } finally {
    await browser.close();
  }

  // 3. Concatenate timed scene segments + attach voiceover audio (or silent AAC track for IG compatibility)
  const concatListPath = path.join(framesDir, 'concat.txt');
  const concatManifest = segmentFiles
    .map((filePath) => `file '${filePath.replace(/'/g, "'\\''")}'`)
    .join('\n');
  fs.writeFileSync(concatListPath, concatManifest, 'utf8');

  const ffmpegArgs: string[] = ['-y', '-f', 'concat', '-safe', '0', '-i', concatListPath];

  if (ttsAudioPath && fs.existsSync(ttsAudioPath)) {
    ffmpegArgs.push('-i', ttsAudioPath);
  } else {
    ffmpegArgs.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  }

  ffmpegArgs.push(
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-r',
    '30',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-shortest',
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
    renderedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
  };
}
