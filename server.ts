import dotenv from 'dotenv';
import express from 'express';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import type { NextFunction, Request, Response } from 'express';
import { createBrandDb, VALID_QUEUE_STATUSES, type BrandDb } from './server/db.ts';
import { backupBeforeReset, DEFAULT_BACKUP_DIR, startDailyBackups } from './server/backup.ts';
import { localRequestGuard } from './server/localGuard.ts';
import { GEMINI_TIMEOUT_MS, installModelFallback, isGeminiCreditsDepleted, isGeminiTimeout } from './server/modelFallback.ts';
import {
  closeSharedBrowser,
  detectRenderCapabilities,
  isReelsRenderBusy,
  removableXCardDir,
  renderCarouselToJpegs,
  RenderBusyError,
  renderReelsToMp4,
  renderXCardToJpeg,
} from './server/renderWorker.ts';
import {
  buildTrendIdeasPrompt,
  buildTrendSearchPrompt,
  dropUsedTrendItems,
  parseTrendIdeasResponse,
  parseTrendItems,
  parseTrendKeywords,
  TREND_WINDOW_DAYS,
} from './server/trendService.ts';
import { getZernioStatus, ZernioError, zernioClientFromEnv, type ZernioClient } from './server/zernioService.ts';
import { cancelScheduledRemotePosts, checkHardGuardrails, dispatchPosts, syncRemotePosts } from './server/publishService.ts';
import { createTelegramBridge, type TelegramBridge } from './server/telegramBridge.ts';
import {
  draftVisualWorld,
  generateSceneAsset,
  generateWorldPlates,
  PLATE_COUNT,
  generateWorldSamples,
  worldAssetDir,
} from './server/visualWorldService.ts';
import {
  buildAngleDirective,
  buildBrandSystemInstruction,
  buildHookPlatformRules,
  buildIdeasPrompt,
  buildPromoRestriction,
  parseIdeasResponse,
  parseRequestedAngle,
  resolveGeneratedAngle,
  acceptShortenedXPost,
  buildXShortenPrompt,
  shouldAvoidPromo,
} from './server/promptRules.ts';
import { buildCriticPrompt, buildRevisionNotes, parseCriticResponse, runQualityGate, type CriticScores } from './server/packCritic.ts';
import { POST_ANGLES } from './src/utils/postAngles.ts';
import { analyzeShort, describeLook, generateEpisodePlan, PlanInvalidError, recentEpisodes, suggestEpisodes } from './server/episodeService.ts';
import { fetchShortCandidates, fetchVideosByIds, resolveChannel, YouTubeKeyError, YouTubeQuotaError } from './server/youtubeTrends.ts';
import { linkPlatform, parseChannelInput, parseYoutubeVideoId, rankShorts, uploadsRange, type ShortCandidate } from './src/utils/trendScore.ts';
import { estimateYoutubeCost } from './src/utils/youtubeQuota.ts';
import { adaptToIdeas, followCheckDue, runFollowCheck, suggestEpisodesFromNote } from './server/discoverService.ts';
import { runYoutubeRetention } from './server/youtubeRetention.ts';
import { isHttpUrl, MAX_POSTED_LINK_LENGTH } from './src/utils/posting.ts';
import { nextEpisodeNumber, planToReels } from './src/utils/episodeRules.ts';
import { castBySlot, splitIntoClips } from './src/utils/flowClips.ts';
import { packRenderSlug } from './src/utils/contentGuardrails.ts';
import { evaluateScheduleGate } from './src/utils/publishRisk.ts';
import { canChangeEntryStatus, sanitizePlanEntry } from './src/utils/planEntries.ts';
import { brandTimeZone, dayInZone } from './src/utils/postingTimes.ts';
import { fetchSiteText, SiteFetchError, type SiteFetchOptions } from './server/siteFetch.ts';
import { draftAudience, generateDailySuggestions, type DailyInputs } from './server/suggestionService.ts';
import { randomUUID } from 'node:crypto';
import { availableTargets, buildPublishPlan, toZernioBody, type PlanArtifacts } from './src/utils/publishPlan.ts';
import { markAssetsUsed } from './src/utils/reelsWorld.ts';
import {
  buildPackReviewText,
  buildReviewPrompt,
  mergeReviewIssues,
  parseReviewResponse,
  type ReviewIssue,
} from './src/utils/publishReview.ts';
import { ensureCoverTemplate, mergeSharpenedSlides, resolveSlideVisual } from './src/utils/slideVisuals.ts';
import {
  MAX_X_CHARS,
  evaluatePackGuardrails,
  extractAndMoveXLinks,
} from './src/utils/contentGuardrails.ts';
import { resolveBrandVisualDna } from './src/utils/studioHelpers.ts';
import { assignPlates, limitScenes, mergeClientWorld, worldUsesImages } from './src/utils/visualWorld.ts';
import type {
  BrandProfile,
  CarouselSlide,
  ContentPack,
  FormatSelection,
  PlatformTab,
  PostAngle,
  QueueStatus,
  SavedItem,
  VisualWorld,
  XCardStyle,
} from './src/types/content.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const envLocalPath = path.resolve(__dirname, '.env.local');
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
}
const envPath = path.resolve(__dirname, '.env');
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
}

const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash';
const GEMINI_LITE_MODEL = process.env.GEMINI_LITE_MODEL?.trim() || 'gemini-3.5-flash-lite';
const GEMINI_IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL?.trim() || 'gemini-3.1-flash-image';
const GEMINI_FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL?.trim() || 'gemini-3.8-flash';
const GEMINI_LITE_FALLBACK_MODEL = process.env.GEMINI_LITE_FALLBACK_MODEL?.trim() || 'gemini-3.1-flash-lite';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY to your local .env.local file and restart the server.',
    );
  }
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: GEMINI_TIMEOUT_MS,
    },
  });
  return installModelFallback(client, {
    [GEMINI_MODEL]: GEMINI_FALLBACK_MODEL,
    [GEMINI_LITE_MODEL]: GEMINI_LITE_FALLBACK_MODEL,
  });
}

function buildPackResponseSchema(formats: FormatSelection, options: { includeAngle?: boolean } = {}) {
  const properties: Record<string, unknown> = {
    title: {
      type: Type.STRING,
      description: 'Short, specific editorial working title for this content pack (4–9 words).',
    },
    sourceSummary: {
      type: Type.STRING,
      description:
        'Concise 1–2 sentence summary of the founder input (or audio note transcript gist) in the brand output language.',
    },
  };

  const required = ['title', 'sourceSummary'];

  if (options.includeAngle) {
    properties.angle = {
      type: Type.STRING,
      enum: [...POST_ANGLES],
      description: 'The post angle used for this pack.',
    };
    required.push('angle');
  }

  if (formats.xPost) {
    properties.xPost = {
      type: Type.OBJECT,
      properties: {
        mainPost: {
          type: Type.STRING,
          description: 'Main X post strictly under 270 characters and strictly free of external URLs.',
        },
        thread: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Optional 1–3 follow-up thread posts expanding with concrete detail.',
        },
        bioOrReplyNote: {
          type: Type.STRING,
          description: 'Separate note for any link/CTA to place in bio or a delayed reply.',
        },
      },
      required: ['mainPost', 'thread', 'bioOrReplyNote'],
    };
    required.push('xPost');
  }

  if (formats.carousel) {
    properties.carousel = {
      type: Type.OBJECT,
      properties: {
        caption: {
          type: Type.STRING,
          description: 'Clean editorial Instagram carousel caption without hashtag spam.',
        },
        slides: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              slideNumber: { type: Type.INTEGER },
              role: {
                type: Type.STRING,
                enum: ['cover', 'body', 'cta'],
                description: 'Slide layout role: slide 1 is cover, middle slides are body, final slide is cta.',
              },
              headline: {
                type: Type.STRING,
                description:
                  'Punchy billboard headline: STRICTLY 3–6 words (<= 40 chars). Outcome-focused, never a long sentence.',
              },
              body: {
                type: Type.STRING,
                description:
                  'Concise supporting copy: 1 short complete sentence for cover (<= 75 chars), 1–2 crisp sentences for body slides (<= 115 chars). Never overflow.',
              },
              footerNote: {
                type: Type.STRING,
                description: 'Short 2–4 word pill or cue (<= 28 chars).',
              },
              eyebrow: { type: Type.STRING, description: '2–3 word topic label, <= 24 chars.' },
              emphasis: {
                type: Type.STRING,
                description: '2–4 consecutive words copied exactly from the headline to highlight.',
              },
              visualPrompt: {
                type: Type.STRING,
                description: 'English scene description for the brand visual world, or empty string.',
              },
              archetype: {
                type: Type.STRING,
                enum: ['none', 'chat', 'steps', 'quote', 'metric-proof', 'before-after'],
                description: 'Visual template for this slide (see carousel rule).',
              },
              proofData: {
                type: Type.OBJECT,
                properties: {
                  chatItems: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        who: { type: Type.STRING },
                        text: { type: Type.STRING },
                        value: { type: Type.STRING },
                      },
                      required: ['who', 'text'],
                    },
                  },
                  steps: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        title: { type: Type.STRING },
                        detail: { type: Type.STRING },
                      },
                      required: ['title'],
                    },
                  },
                  metricValue: { type: Type.STRING },
                  metricLabel: { type: Type.STRING },
                  metricDelta: { type: Type.STRING },
                  beforeLabel: { type: Type.STRING },
                  beforeText: { type: Type.STRING },
                  afterLabel: { type: Type.STRING },
                  afterText: { type: Type.STRING },
                },
              },
            },
            required: ['slideNumber', 'role', 'headline', 'body', 'footerNote', 'archetype'],
          },
          description: '5 to 7 structured editorial carousel slides.',
        },
      },
      required: ['caption', 'slides'],
    };
    required.push('carousel');
  }

  if (formats.reels) {
    properties.reels = {
      type: Type.OBJECT,
      properties: {
        hookTitle: { type: Type.STRING },
        caption: { type: Type.STRING },
        targetDurationSec: { type: Type.INTEGER },
        scenes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              sceneNumber: { type: Type.INTEGER },
              startSec: { type: Type.NUMBER },
              endSec: { type: Type.NUMBER },
              type: {
                type: Type.STRING,
                enum: [
                  'ai_broll_hook',
                  'kinetic_title',
                  'screen_demo',
                  'kinetic_typography',
                  'data_highlight',
                ],
              },
              onScreenText: { type: Type.STRING },
              voiceover: { type: Type.STRING },
              visualPrompt: {
                type: Type.STRING,
                description: 'Required when type is ai_broll_hook: concise 9:16 prompt for fal.ai / Wan 3.0.',
              },
            },
            required: ['sceneNumber', 'startSec', 'endSec', 'type', 'onScreenText', 'voiceover'],
          },
        },
      },
      required: ['hookTitle', 'caption', 'targetDurationSec', 'scenes'],
    };
    required.push('reels');
  }

  return {
    type: Type.OBJECT,
    properties,
    required,
  };
}

function formatGeminiError(err: unknown): { status: number; message: string; code?: string } {
  if (isGeminiTimeout(err)) {
    return { status: 504, message: 'Gemini did not answer in time. Please try again.' };
  }
  const message = err instanceof Error ? err.message : 'Unexpected Gemini API error.';
  if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED') || message.includes('GEMINI_API_KEY')) {
    return {
      status: 400,
      message: 'Gemini API key issue. Verify GEMINI_API_KEY in your local .env.local file.',
    };
  }
  if (isGeminiCreditsDepleted(err)) {
    return {
      status: 402,
      code: 'gemini_credits_depleted',
      message: 'Gemini prepaid credits are used up. Add funds in AI Studio > Billing, then try again.',
    };
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    return {
      status: 429,
      message: 'Gemini API rate limit reached. Please wait a moment and try again.',
    };
  }
  return { status: 500, message };
}

async function critiquePack(brand: BrandProfile, draft: Partial<ContentPack>, sourceInput: string): Promise<CriticScores | null> {
  const packText = buildPackReviewText(draft as ContentPack);
  if (!packText) return null;
  const response = await getAiClient().models.generateContent({
    model: GEMINI_LITE_MODEL,
    contents: buildCriticPrompt({
      brandName: brand.name,
      niche: brand.niche,
      targetAudience: brand.targetAudience,
      language: brand.outputLanguage,
      sourceInput,
      packText,
    }),
    config: {
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          hook: { type: Type.INTEGER },
          specificity: { type: Type.INTEGER },
          value: { type: Type.INTEGER },
          shareability: { type: Type.INTEGER },
          notes: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['hook', 'specificity', 'value', 'shareability', 'notes'],
      },
    },
  });
  return parseCriticResponse(JSON.parse((response.text ?? '').trim() || '{}'));
}

async function generatePackFromInput(params: {
  brand: BrandProfile;
  formats: FormatSelection;
  textInput?: string;
  audioInput?: { base64Data: string; mimeType: string; fileName?: string };
  angle?: PostAngle | 'auto';
  avoidPromo?: boolean;
  revisionNotes?: string[];
}) {
  const { brand, formats, textInput, audioInput } = params;
  const requestedAngle = params.angle ?? 'auto';
  const trimmedText = (textInput ?? '').trim();

  const ai = getAiClient();
  const systemInstruction = buildBrandSystemInstruction(brand);
  const responseSchema = buildPackResponseSchema(formats, { includeAngle: true });

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (audioInput?.base64Data) {
    parts.push({
      inlineData: {
        mimeType: audioInput.mimeType || 'audio/webm',
        data: audioInput.base64Data,
      },
    });
  }

  const requestedList = [
    formats.xPost ? 'X (Twitter) Post + Optional Thread' : null,
    formats.carousel ? 'Instagram Carousel (5–7 slides + caption)' : null,
    formats.reels
      ? 'Instagram Reels 20–30s Storyboard & Remotion Blueprint (~55–75 spoken words)'
      : null,
  ]
    .filter(Boolean)
    .join(', ');

  parts.push({
    text: `${
      audioInput?.base64Data
        ? 'Listen carefully to the attached founder voice note and preserve their exact insights, tone, and specific examples.'
        : 'Transform the founder raw note below into a sharp, human multi-platform content pack.'
    }

${trimmedText ? `FOUNDER RAW INPUT:\n${trimmedText}\n` : ''}
REQUESTED FORMATS: ${requestedList}

${buildAngleDirective(requestedAngle, { avoidPromo: params.avoidPromo })}
${params.revisionNotes?.length ? `\n${buildRevisionNotes(params.revisionNotes)}\n` : ''}
Return valid JSON matching the exact schema.`,
  });

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: { parts },
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema,
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response.');
  }

  const parsed = JSON.parse(rawText);
  parsed.angle = resolveGeneratedAngle(requestedAngle, parsed.angle);

  if (parsed.carousel?.slides && Array.isArray(parsed.carousel.slides)) {
    const total = parsed.carousel.slides.length;
    parsed.carousel.slides = parsed.carousel.slides.map(
      (slide: Record<string, unknown>, idx: number) => ({
        id: `slide-${Date.now()}-${idx + 1}`,
        slideNumber: idx + 1,
        role:
          slide.role === 'cover' || slide.role === 'body' || slide.role === 'cta'
            ? slide.role
            : idx === 0
              ? 'cover'
              : total > 1 && idx === total - 1
                ? 'cta'
                : 'body',
        headline: String(slide.headline ?? ''),
        body: String(slide.body ?? ''),
        footerNote: String(slide.footerNote ?? ''),
        ...(typeof slide.eyebrow === 'string' && slide.eyebrow.trim()
          ? { eyebrow: slide.eyebrow.trim().slice(0, 24) }
          : {}),
        ...(typeof slide.emphasis === 'string' && slide.emphasis.trim()
          ? { emphasis: slide.emphasis.trim() }
          : {}),
        ...(typeof slide.visualPrompt === 'string' && slide.visualPrompt.trim()
          ? { visualPrompt: slide.visualPrompt.trim().slice(0, 400) }
          : {}),
        ...(typeof slide.archetype === 'string' ? { archetype: slide.archetype } : {}),
        ...(slide.proofData && typeof slide.proofData === 'object' ? { proofData: slide.proofData } : {}),
      }),
    ).map((slide: CarouselSlide) => resolveSlideVisual(slide));
    parsed.carousel.slides = ensureCoverTemplate(parsed.carousel.slides);
  }

  const mainPost = typeof parsed.xPost?.mainPost === 'string' ? parsed.xPost.mainPost : '';
  if (mainPost.length > MAX_X_CHARS) {
    try {
      const shortened = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: buildXShortenPrompt(mainPost),
        config: { systemInstruction },
      });
      const accepted = acceptShortenedXPost(shortened.text);
      if (accepted) parsed.xPost.mainPost = accepted;
    } catch (error) {
      console.warn('X post shorten failed; keeping the original.', error);
    }
  }

  if (parsed.reels?.scenes && Array.isArray(parsed.reels.scenes)) {
    parsed.reels = {
      hookTitle: String(parsed.reels.hookTitle ?? parsed.title ?? 'Reel Concept'),
      ttsModel: 'fal-ai/elevenlabs/tts/eleven-v3',
      ttsVoiceLabel: 'fal-ai/elevenlabs/tts/eleven-v3',
      caption: String(parsed.reels.caption ?? ''),
      aspectRatio: '9:16',
      targetDurationSec: Number(parsed.reels.targetDurationSec ?? 25),
      scenes: parsed.reels.scenes.map((scene: Record<string, unknown>, idx: number) => ({
        id: `scene-${Date.now()}-${idx + 1}`,
        sceneNumber: idx + 1,
        startSec: Number(scene.startSec ?? idx * 6),
        endSec: Number(scene.endSec ?? (idx + 1) * 6),
        type: scene.type || 'kinetic_typography',
        onScreenText: String(scene.onScreenText ?? ''),
        voiceover: String(scene.voiceover ?? ''),
        visualPrompt: scene.visualPrompt ? String(scene.visualPrompt) : undefined,
      })),
    };
  }

  return parsed;
}

function createPackGenerator(db: BrandDb): typeof generatePackFromInput {
  return async (params) => {
    const stored = db.getBrand(params.brand.id);
    const world = stored?.visualWorld;
    const brandWithWorld = { ...params.brand, visualWorld: world };
    const avoidPromo = shouldAvoidPromo(db.listPacks({ brandId: params.brand.id }));
    const { pack: parsed, quality } = await runQualityGate({
      generate: (revisionNotes) =>
        generatePackFromInput({ ...params, brand: brandWithWorld, avoidPromo, revisionNotes }),
      critique: (draft) => critiquePack(brandWithWorld, draft, params.textInput ?? ''),
    });
    if (quality) parsed.quality = quality;
    if (!Array.isArray(parsed.carousel?.slides)) return parsed;
    if (stored && world && worldUsesImages(world)) {
      const scened = limitScenes(parsed.carousel.slides, `Signature hero shot of ${world.motif}.`);
      const { slides, world: nextWorld } = assignPlates(scened, world, new Date().toISOString());
      parsed.carousel.slides = slides;
      const latest = db.getBrand(stored.id) ?? stored;
      const latestWorld = latest.visualWorld ?? nextWorld;
      const usedAt = new Map(nextWorld.library.map((asset) => [asset.id, asset.lastUsedAt]));
      db.saveBrand({
        ...latest,
        visualWorld: {
          ...latestWorld,
          library: latestWorld.library.map((asset) =>
            usedAt.get(asset.id) ? { ...asset, lastUsedAt: usedAt.get(asset.id) } : asset,
          ),
        },
      });
    } else {
      parsed.carousel.slides = parsed.carousel.slides.map(
        ({ visualPrompt: _drop, ...slide }: CarouselSlide) => slide,
      );
    }
    return parsed;
  };
}

export function createApp({
  db,
  rootDir,
  backupDir,
  telegramBridge,
  zernioClient = zernioClientFromEnv,
  aiClient = getAiClient,
  youtubeFetch = fetch,
  siteFetchOptions,
}: {
  db: BrandDb;
  rootDir: string;
  backupDir: string;
  telegramBridge: Pick<TelegramBridge, 'getStatus'>;
  zernioClient?: () => ZernioClient | null;
  aiClient?: () => Pick<GoogleGenAI, 'models'>;
  youtubeFetch?: typeof fetch;
  siteFetchOptions?: SiteFetchOptions;
}): express.Express {
  const app = express();
  const generatePackWithPlates = createPackGenerator(db);

  app.use(localRequestGuard);
  app.use(express.json({ limit: '25mb' }));

  const rendersDir = path.resolve(rootDir, 'renders');
  fs.mkdirSync(rendersDir, { recursive: true });
  const isInsideRenders = (abs: string) => abs.startsWith(rendersDir + path.sep);
  app.use(
    '/renders',
    express.static(rendersDir, {
      // An uploaded SVG opened on its own would run its scripts as this app; <img> use is unaffected.
      setHeaders: (res, filePath) => {
        if (path.extname(filePath).toLowerCase() !== '.svg') return;
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");
        res.setHeader('X-Content-Type-Options', 'nosniff');
      },
    }),
  );

  const safeRemoveRenderDir = (relTarget: string | undefined) => {
    if (!relTarget || typeof relTarget !== 'string') return;
    const resolvedRenders = path.resolve(rendersDir);
    const absTarget = path.resolve(rootDir, relTarget);
    const isInside = absTarget.startsWith(`${resolvedRenders}${path.sep}`);
    if (!isInside) return;
    const relFromRenders = path.relative(resolvedRenders, absTarget);
    const topSegment = relFromRenders.split(path.sep)[0];
    // Never remove shared cache or user media uploads automatically
    if (!topSegment || topSegment === '.cache' || topSegment === 'uploads') return;
    try {
      if (fs.existsSync(absTarget)) {
        fs.rmSync(absTarget, { recursive: true, force: true });
      }
    } catch {
      // Best-effort local disk cleanup
    }
  };

  const cleanupRenderDirsForPack = (packId: string) => {
    const artifacts = db.getRenderArtifacts(packId) as {
      carousel?: { outputDir?: string } | null;
      reels?: { outputFile?: string } | null;
    };
    const dirsToRemove = new Set<string>();
    if (artifacts.carousel?.outputDir) {
      // carousel outputDir is renders/<brandId>/<slug>/carousel -> remove parent pack folder
      dirsToRemove.add(path.dirname(artifacts.carousel.outputDir));
    }
    if (artifacts.reels?.outputFile) {
      dirsToRemove.add(path.dirname(artifacts.reels.outputFile));
    }
    dirsToRemove.forEach((dir) => safeRemoveRenderDir(dir));
    try {
      const xCardDir = removableXCardDir(rootDir, packId);
      if (xCardDir) fs.rmSync(xCardDir, { recursive: true, force: true });
    } catch {
      // Best-effort local disk cleanup
    }
  };

  // A pack leaving 'scheduled' (status change or delete) must not still go out from Zernio. Answers the
  // request and returns false when a pending post could not be cancelled.
  const cancelPendingRemotePosts = async (res: Response, packIds: string[]): Promise<boolean> => {
    const pending = packIds.filter((id) => db.listRemotePosts(id).some((row) => row.status === 'scheduled'));
    if (pending.length === 0) return true;
    const client = zernioClient();
    if (!client) {
      res.status(409).json({
        code: 'zernio_not_configured',
        error: 'This pack has posts scheduled on Zernio, but ZERNIO_API_KEY is not set to cancel them.',
      });
      return false;
    }
    try {
      for (const id of pending) await cancelScheduledRemotePosts(db, client, id);
      return true;
    } catch (err) {
      res.status(502).json({
        code: 'remote_cancel_failed',
        error: `Could not cancel the scheduled Zernio posts: ${err instanceof Error ? err.message : 'unknown error'}`,
      });
      return false;
    }
  };

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      model: GEMINI_MODEL,
      liteModel: GEMINI_LITE_MODEL,
      fallbackModel: GEMINI_FALLBACK_MODEL,
      liteFallbackModel: GEMINI_LITE_FALLBACK_MODEL,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      youtubeConfigured: Boolean(process.env.YOUTUBE_API_KEY),
      database: {
        engine: 'sqlite',
        path: path.relative(rootDir, db.dbPath),
        journalMode: db.getJournalMode(),
      },
      render: detectRenderCapabilities(),
      publish: getZernioStatus(),
      telegram: telegramBridge.getStatus(),
    });
  });

  app.get('/api/telegram/status', (_req: Request, res: Response) => {
    res.json(telegramBridge.getStatus());
  });

  // =========================================================================
  // Publishing REST API: Zernio API v2 when ZERNIO_API_KEY is set, local-only scheduling otherwise
  // =========================================================================

  app.get('/api/publish/status', (_req: Request, res: Response) => {
    res.json(getZernioStatus());
  });

  app.get('/api/publish/accounts', async (_req: Request, res: Response) => {
    const client = zernioClient();
    if (!client) {
      res.status(400).json({ code: 'zernio_not_configured', error: 'ZERNIO_API_KEY is not configured in .env.local.' });
      return;
    }
    try {
      res.json({ accounts: await client.listAccounts() });
    } catch (err) {
      res.status(502).json({
        code: err instanceof ZernioError ? err.code : 'zernio_error',
        error: err instanceof Error ? err.message : 'Failed to fetch Zernio accounts.',
      });
    }
  });

  app.get('/api/publish/logs/:packId', (req: Request, res: Response) => {
    res.json(db.listPublishLogs(req.params.packId));
  });

  app.get('/api/publish/remote/:packId', (req: Request, res: Response) => {
    res.json(db.listRemotePosts(req.params.packId));
  });

  app.post('/api/publish/sync', async (_req: Request, res: Response) => {
    const client = zernioClient();
    if (!client) {
      res.status(400).json({ code: 'zernio_not_configured', error: 'ZERNIO_API_KEY is not configured in .env.local.' });
      return;
    }
    try {
      const packIds = await syncRemotePosts(db, client);
      res.json({ packs: packIds.map((id) => db.getPack(id)).filter(Boolean) });
    } catch (err) {
      res.status(500).json({ code: 'sync_failed', error: err instanceof Error ? err.message : 'Status sync failed.' });
    }
  });

  app.post('/api/publish/schedule', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      packId?: unknown;
      pack?: ContentPack;
      scheduledFor?: unknown;
      dryRun?: unknown;
      acceptRisks?: unknown;
      targets?: unknown;
    };
    const fail = (status: number, code: string, error: string, extra: Record<string, unknown> = {}) =>
      res.status(status).json({ code, error, ...extra });
    try {
      const packId =
        typeof body.packId === 'string' ? body.packId : typeof body.pack?.id === 'string' ? body.pack.id : '';
      // The pack and brand always come from SQLite. A sent pack is saved first, as a normal content save
      // (status untouched), so an edit still waiting in the client's debounce is what gets checked and posted.
      if (packId && body.pack?.id === packId && body.pack.brandId && body.pack.title && db.getPack(packId)) {
        db.savePack({ ...body.pack, id: packId });
      }
      const pack = packId ? db.getPack(packId) : null;
      if (!pack) return fail(404, 'pack_not_found', 'Content pack not found for publishing.');
      const brand = db.getBrand(pack.brandId);
      if (!brand) return fail(400, 'brand_not_found', 'Brand profile not found for publishing.');
      if (pack.status !== 'approved' && pack.status !== 'scheduled') {
        return fail(409, 'pack_not_approved', 'Approve the pack before scheduling it.');
      }

      const scheduledFor =
        typeof body.scheduledFor === 'string' && body.scheduledFor
          ? body.scheduledFor
          : new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      if (Number.isNaN(Date.parse(scheduledFor))) return fail(400, 'invalid_schedule_time', 'Invalid schedule time.');
      const requested = Array.isArray(body.targets) ? (body.targets as unknown[]) : null;
      const targets = availableTargets(pack).filter((target) => !requested || requested.includes(target));
      if (targets.length === 0) return fail(400, 'no_targets', 'Choose at least one post to schedule.');

      const plan = buildPublishPlan(pack, brand, db.getRenderArtifacts(pack.id) as PlanArtifacts, targets);
      const gate = evaluateScheduleGate(
        pack,
        db.listPacks({ brandId: pack.brandId }),
        scheduledFor,
        body.acceptRisks === true,
        targets,
        db.listPlanEntries({ brandId: pack.brandId }),
      );
      const guardrailError = checkHardGuardrails(pack, brand, targets);
      const client = zernioClient();

      if (body.dryRun === true) {
        res.json({
          mode: 'dry-run',
          live: Boolean(client),
          scheduledFor,
          bodies: plan.posts.map((post) =>
            toZernioBody(post, post.media.map((media) => `local:${media.path}`), {
              packId: pack.id,
              brandId: brand.id,
              scheduledFor,
            }),
          ),
          problems: plan.problems,
          warnings: plan.warnings,
          risks: gate.risks,
          guardrailError,
        });
        return;
      }
      if (gate.blocked) return fail(409, 'publish_risks', 'Publish risks need confirmation.', { risks: gate.risks });
      if (guardrailError) return fail(400, 'guardrail_blocked', guardrailError);

      const remotePosts = db.listRemotePosts(pack.id);
      const pendingRemote = remotePosts.filter((row) => row.status === 'scheduled');
      if (pendingRemote.length > 0 && !client) {
        return fail(409, 'zernio_not_configured', 'This pack has posts scheduled on Zernio, but ZERNIO_API_KEY is not set to cancel them.');
      }
      const notConnected = new Set(plan.problems.filter((p) => p.code === 'not_connected').map((p) => p.target));
      const published = new Set(remotePosts.filter((row) => row.status === 'published').map((row) => row.target));
      const livePosts = client
        ? plan.posts.filter((post) => !notConnected.has(post.target) && !published.has(post.target))
        : [];
      const warnings: string[] = [
        ...plan.warnings,
        ...plan.problems.filter((p) => p.code === 'trend_manual').map((p) => `trend_manual:${p.target}`),
        ...(client ? targets.filter((t) => notConnected.has(t)).map((t) => `not_connected:${t}`) : []),
        ...targets.filter((t) => published.has(t)).map((t) => `already_published:${t}`),
      ];

      if (!client || livePosts.length === 0) {
        db.updatePackStatus(pack.id, 'scheduled', scheduledFor);
        db.recordPublishLog({ packId: pack.id, mode: 'local-schedule-only', scheduledFor, response: { targets, warnings } });
        res.json({ mode: 'local-schedule-only', scheduledFor, dispatchedTargets: 0, skippedTargets: plan.posts.length, warnings, results: [] });
        return;
      }

      const blocking = plan.problems.filter(
        (p) => p.code !== 'not_connected' && livePosts.some((post) => post.target === p.target),
      );
      if (blocking.length > 0) {
        return fail(409, blocking[0].code, 'Render the posts again before scheduling them on Zernio.', { problems: blocking });
      }

      try {
        await cancelScheduledRemotePosts(db, client, pack.id);
      } catch (err) {
        return fail(502, 'remote_cancel_failed', `Could not cancel the earlier Zernio posts: ${err instanceof Error ? err.message : 'unknown error'}`);
      }

      db.recordPublishLog({
        packId: pack.id,
        mode: 'zernio-attempt',
        scheduledFor,
        response: { targets: livePosts.map((post) => post.target) },
      });
      const results = await dispatchPosts({
        db,
        client,
        rootDir,
        packId: pack.id,
        brandId: brand.id,
        posts: livePosts,
        scheduledFor,
      });
      const dispatched = results.filter((r) => r.ok).length;
      db.recordPublishLog({
        packId: pack.id,
        mode: dispatched > 0 ? 'zernio-live' : 'zernio-failed',
        scheduledFor,
        remotePostId: results.find((r) => r.ok)?.remoteId,
        response: { results, warnings },
      });
      if (dispatched === 0) {
        // Earlier posts were cancelled above, so nothing is scheduled anywhere now.
        if (pack.status === 'scheduled') db.updatePackStatus(pack.id, 'approved');
        return fail(502, 'publish_failed', results[0]?.error ?? 'Zernio refused every post.', { results });
      }
      db.updatePackStatus(pack.id, 'scheduled', scheduledFor);
      res.json({
        mode: 'zernio-live',
        scheduledFor,
        dispatchedTargets: dispatched,
        skippedTargets: plan.posts.length - livePosts.length,
        warnings,
        results,
      });
    } catch (err) {
      fail(500, 'publish_error', err instanceof Error ? err.message : 'Scheduling failed.');
    }
  });

  // =========================================================================
  // Local Render Worker REST API (Playwright 1080x1350 + FFmpeg 1080x1920 + fal.ai)
  // =========================================================================

  app.get('/api/render/capabilities', (_req: Request, res: Response) => {
    res.json(detectRenderCapabilities());
  });

  app.get('/api/render/artifacts', (_req: Request, res: Response) => {
    res.json(db.listAllRenderArtifacts());
  });

  app.get('/api/render/artifacts/:packId', (req: Request, res: Response) => {
    res.json(db.getRenderArtifacts(req.params.packId));
  });

  app.post('/api/render/open-folder', (req: Request, res: Response) => {
    const { relativePath } = (req.body ?? {}) as { relativePath?: string };
    if (!relativePath || typeof relativePath !== 'string') {
      res.status(400).json({ error: 'relativePath is required.' });
      return;
    }
    const targetAbs = path.resolve(rootDir, relativePath);
    const dirToOpen = fs.existsSync(targetAbs) && fs.statSync(targetAbs).isFile()
      ? path.dirname(targetAbs)
      : targetAbs;

    // Security: strictly restrict opening to inside local renders/ directory
    const resolvedRendersDir = path.resolve(rendersDir);
    const isInsideRenders =
      dirToOpen === resolvedRendersDir ||
      dirToOpen.startsWith(`${resolvedRendersDir}${path.sep}`);
    if (!isInsideRenders) {
      res.status(403).json({ error: 'Access denied outside renders/ directory.' });
      return;
    }
    if (!fs.existsSync(dirToOpen)) {
      res.status(404).json({ error: 'Render folder not found yet.' });
      return;
    }

    const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
    execFile(cmd, [dirToOpen], (err) => {
      if (err) {
        res.status(500).json({ error: `Could not open folder: ${err.message}` });
        return;
      }
      res.json({ ok: true });
    });
  });

  app.post('/api/render/upload-scene-media', (req: Request, res: Response) => {
    try {
      const { fileName, base64Data } = (req.body ?? {}) as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
      };
      if (!fileName || !base64Data) {
        res.status(400).json({ error: 'fileName and base64Data are required.' });
        return;
      }
      const ext = path.extname(fileName).toLowerCase();
      const allowedExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.mp4', '.mov', '.webm']);
      if (!allowedExts.has(ext)) {
        res.status(400).json({ error: 'Unsupported media type. Use PNG, JPG, WEBP, SVG, MP4, MOV, or WEBM.' });
        return;
      }
      const safeBase = path
        .basename(fileName, ext)
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, '-')
        .slice(0, 48);
      const uploadsDir = path.join(rendersDir, 'uploads');
      fs.mkdirSync(uploadsDir, { recursive: true });
      const finalName = `${Date.now()}-${safeBase || 'capture'}${ext}`;
      const absPath = path.join(uploadsDir, finalName);
      fs.writeFileSync(absPath, Buffer.from(base64Data, 'base64'));
      const mediaPath = path.join('renders', 'uploads', finalName);
      res.json({
        mediaPath,
        mediaPublicUrl: `/renders/uploads/${finalName}`,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save scene media.',
      });
    }
  });

  app.post('/api/render/carousel', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        packId?: string;
        pack?: ContentPack;
        brand?: BrandProfile;
      };
      const pack = body.pack ?? (body.packId ? db.getPack(body.packId) : null);
      if (!pack) {
        res.status(400).json({ error: 'Content pack not found for carousel render.' });
        return;
      }
      const brand = body.brand ?? db.getBrand(pack.brandId);
      if (!brand) {
        res.status(400).json({ error: 'Brand profile not found for carousel render.' });
        return;
      }
      const result = await renderCarouselToJpegs(pack, brand, { rootDir });
      db.saveRenderArtifact(pack.id, 'carousel', result);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Carousel render failed.',
      });
    }
  });

  app.post('/api/render/reels', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        packId?: string;
        pack?: ContentPack;
        brand?: BrandProfile;
        includeFal?: boolean;
      };
      const pack = body.pack ?? (body.packId ? db.getPack(body.packId) : null);
      if (!pack) {
        res.status(400).json({ error: 'Content pack not found for Reels render.' });
        return;
      }
      const brand = body.brand ?? db.getBrand(pack.brandId);
      if (!brand) {
        res.status(400).json({ error: 'Brand profile not found for Reels render.' });
        return;
      }
      const result = await renderReelsToMp4(pack, brand, {
        includeFal: body.includeFal,
        rootDir,
      });
      const latest = result.usedAssetIds?.length ? db.getBrand(brand.id) : null;
      if (latest?.visualWorld) {
        db.saveBrand({
          ...latest,
          visualWorld: markAssetsUsed(latest.visualWorld, result.usedAssetIds!, new Date().toISOString()),
        });
      }
      db.saveRenderArtifact(pack.id, 'reels', result);
      res.json(result);
    } catch (err) {
      res.status(err instanceof RenderBusyError ? 409 : 500).json({
        error: err instanceof Error ? err.message : 'Reels render failed.',
      });
    }
  });

  app.post('/api/render/x-card', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        packId?: string;
        pack?: ContentPack;
        brand?: BrandProfile;
        aspectRatio?: '16:9' | '1:1';
        style?: XCardStyle;
      };
      const pack = body.pack ?? (body.packId ? db.getPack(body.packId) : null);
      if (!pack) {
        res.status(400).json({ error: 'Content pack not found for X card render.' });
        return;
      }
      const brand = body.brand ?? db.getBrand(pack.brandId);
      if (!brand) {
        res.status(400).json({ error: 'Brand profile not found for X card render.' });
        return;
      }

      // Skip LLM distillation if user already has edited/saved posterCopy for this style
      const existingCopy = pack.xPost?.posterCopy;
      const needsBeforeAfter = body.style === 'before-after' && !existingCopy?.beforeText;
      const needsMetric = body.style === 'metric-proof' && existingCopy?.metricValue === undefined;
      const shouldDistill =
        Boolean(process.env.GEMINI_API_KEY && pack.xPost?.mainPost) &&
        (!existingCopy?.headlineLead || needsBeforeAfter || needsMetric);

      let distilledCopy:
        | {
            eyebrow?: string;
            headlineLead?: string;
            headlineAccent?: string;
            subcopy?: string;
            ctaLabel?: string;
            beforeLabel?: string;
            beforeText?: string;
            afterLabel?: string;
            afterText?: string;
            metricValue?: string;
            metricLabel?: string;
            metricDelta?: string;
          }
        | undefined;
      if (shouldDistill && pack.xPost?.mainPost) {
        try {
          const ai = getAiClient();
          const resp = await ai.models.generateContent({
            model: GEMINI_LITE_MODEL,
            contents: [
              pack.angle === 'offer'
                ? `You are a conversion copywriter distilling a social post into a scroll-stopping visual card.`
                : `You are an editorial designer distilling the single idea of a social post into a calm, scroll-stopping visual card. No sales language.`,
              `Output language MUST be strictly: ${brand.outputLanguage === 'TR' ? 'Turkish (TR)' : 'English (EN)'}.`,
              `Brand: ${brand.name} — ${brand.niche}`,
              `Forbidden words (NEVER use): ${brand.forbiddenWords.join(', ')}`,
              `Brand example posts for tone: ${(brand.examplePosts || []).slice(0, 2).join(' | ')}`,
              `Example posts are for tone only: never copy facts, names or numbers from them. Use facts and numbers only from the source post.`,
              pack.angle === 'offer' ? `Strict Conversion Copywriting Rules:` : `Strict Editorial Copy Rules:`,
              `- SPECIFICITY BEATS BUZZWORDS: NEVER write generic slogans like "Doğru Meslektaş Hızlı Eşleşme" or "Grow your business". Name the concrete pain or concrete outcome (e.g. "Grup kaosu yerine tek eşleşme.", "60 saniyede markalı PDF sunum.").`,
              `- eyebrow: 2–3 uppercase words MAX (<= 22 chars).`,
              `- headlineLead + headlineAccent: TOGETHER strictly 4–6 words MAX (<= 38 chars total!) so it fits in 2 bold lines. Split cleanly into 2 parts.`,
              `- subcopy: ONE complete, concrete outcome sentence (<= 70 chars). Must end cleanly with a period.`,
              pack.angle === 'offer'
                ? `- ctaLabel: 2–4 short words (<= 26 chars).`
                : `- ctaLabel: empty string (this post is not an offer).`,
              `- beforeLabel / beforeText: Short contrast label (e.g. "ESKİ YÖNTEM") + 1 concrete pain line (<= 85 chars) from the post.`,
              `- afterLabel / afterText: Short contrast label (e.g. "${brand.outputLanguage === 'TR' ? 'DOĞRUSU' : 'BETTER'}") + 1 concrete outcome line (<= 85 chars).`,
              `- metricValue / metricLabel / metricDelta: the single sharpest REAL number stated in the post (e.g. "60 sn", "3 Adım", "24 saat") + 4–6 word metric label + 2–3 word delta pill. If the post states no real number, return empty strings for all three. Never fabricate.`,
              `Source post: """${pack.xPost.mainPost}\n${(pack.xPost.thread || []).join(' ')}"""`,
            ].join('\n'),
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  eyebrow: { type: Type.STRING },
                  headlineLead: { type: Type.STRING },
                  headlineAccent: { type: Type.STRING },
                  subcopy: { type: Type.STRING },
                  ctaLabel: { type: Type.STRING },
                  beforeLabel: { type: Type.STRING },
                  beforeText: { type: Type.STRING },
                  afterLabel: { type: Type.STRING },
                  afterText: { type: Type.STRING },
                  metricValue: { type: Type.STRING },
                  metricLabel: { type: Type.STRING },
                  metricDelta: { type: Type.STRING },
                },
                required: [
                  'eyebrow',
                  'headlineLead',
                  'headlineAccent',
                  'subcopy',
                  'beforeLabel',
                  'beforeText',
                  'afterLabel',
                  'afterText',
                ],
              },
            },
          });
          const parsed = JSON.parse(resp.text || '{}');
          if (parsed && typeof parsed.headlineLead === 'string' && parsed.headlineLead.trim()) {
            distilledCopy = { ctaLabel: '', metricValue: '', metricLabel: '', metricDelta: '', ...parsed };
          }
        } catch {
          // Fallback to deterministic splitter in studioHelpers if LLM fails
        }
      }

      const result = await renderXCardToJpeg(pack, brand, {
        aspectRatio: body.aspectRatio,
        style: body.style,
        distilledCopy,
        rootDir,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'X card render failed.',
      });
    }
  });

  app.post('/api/gemini/generate-image', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        brand?: BrandProfile;
        brandId?: string;
        prompt?: string;
        contextText?: string;
        aspectRatio?: '16:9' | '1:1' | '4:5' | '9:16';
        target?: 'x' | 'carousel' | 'reels';
      };
      const brand = body.brand ?? (body.brandId ? db.getBrand(body.brandId) : null);
      if (!brand) {
        res.status(400).json({ error: 'Brand profile is required for image generation.' });
        return;
      }
      const target = body.target ?? 'carousel';
      const aspectRatio =
        body.aspectRatio ??
        (target === 'reels' ? '9:16' : target === 'x' ? '16:9' : '4:5');

      const orientationHint =
        aspectRatio === '9:16'
          ? 'vertical 9:16 portrait composition'
          : aspectRatio === '16:9'
            ? 'wide 16:9 horizontal composition'
            : aspectRatio === '1:1'
              ? 'balanced 1:1 square composition'
              : 'editorial 4:3 horizontal-inset composition';

      const userConcept = (body.prompt || body.contextText || brand.niche).trim().slice(0, 700);
      const isFacelessBrand = /yüzsüz|ai karaktersiz|faceless|no people|no faces/i.test(
        `${brand.voiceMarkdown} ${brand.niche}`,
      );
      const brandDna = resolveBrandVisualDna(brand);

      const ai = getAiClient();

      // Step 1: Turn raw post copy into a concrete, literal, non-abstract visual scene description
      // infused with the brand's signature art-direction DNA.
      let artDirection = userConcept;
      try {
        const directorResp = await ai.models.generateContent({
          model: GEMINI_LITE_MODEL,
          contents: [
            `You are a senior art director creating a single crystal-clear visual brief for an image generation model.`,
            `Brand: "${brand.name}" — ${brand.niche}`,
            `Brand Visual DNA: ${brandDna.artDirectionPrompt}`,
            `Target format: ${target} (${orientationHint})`,
            `Brand colors: bg ${brand.visualKit.bgColor}, surface ${brand.visualKit.surfaceColor}, accent ${brand.visualKit.accentColor}, ink ${brand.visualKit.textColor}.`,
            isFacelessBrand
              ? `STRICT BRAND RULE: This is a FACELESS brand. NEVER include any human faces, people, or characters — use clean architectural scenes, objects, clean minimal geometric visuals, or crisp studio photography.`
              : `Avoid cheesy stock-photo smiling people.`,
            target === 'x' || target === 'carousel'
              ? `Composition note: leave clean, calmer negative space in the lower third so crisp overlay typography reads effortlessly.`
              : `Composition note: vertical 9:16 framing with strong focal depth in the middle third.`,
            `Post text / user direction: """${userConcept}"""`,
            `Write ONE concise, concrete, literal English visual scene description (2–3 sentences max) that immediately communicates the idea at a glance without any text/words inside the image. Avoid surreal/abstract metaphors or random objects.`,
          ].join('\n'),
        });
        const refined = (directorResp.text || '').trim();
        if (refined.length > 20) {
          artDirection = refined;
        }
      } catch {
        // Fall back to userConcept if director step fails
      }

      const imagePrompt = [
        `Create a high-craft editorial visual for "${brand.name}" (${brand.niche}).`,
        `Scene: ${artDirection}`,
        `Composition: ${orientationHint}.`,
        `Signature Brand Art Direction: ${brandDna.artDirectionPrompt}`,
        `Brand color palette: background ${brand.visualKit.bgColor}, surface ${brand.visualKit.surfaceColor}, accent ${brand.visualKit.accentColor}, ink ${brand.visualKit.textColor}.`,
        `Exclusions: ${brandDna.negativePrompt}`,
        isFacelessBrand
          ? `STRICT RULES: ZERO people, ZERO human faces, ZERO text, ZERO letters, ZERO numbers, ZERO logos, ZERO watermarks, ZERO UI gibberish. ZERO hands or body parts. ZERO phones, tablets or monitors displaying UI screens.`
          : `STRICT RULES: ZERO text, ZERO letters, ZERO numbers, ZERO logos, ZERO watermarks, ZERO UI gibberish. ZERO hands or body parts. ZERO phones, tablets or monitors displaying UI screens. Pure clean visual artwork only.`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: GEMINI_IMAGE_MODEL,
        contents: imagePrompt,
        config: {
          responseModalities: ['IMAGE'],
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const imgPart = parts.find(
        (part): part is { inlineData: { data: string; mimeType?: string } } =>
          Boolean((part as { inlineData?: { data?: string } })?.inlineData?.data),
      );
      if (!imgPart) {
        res.status(502).json({ error: 'Gemini did not return an image. Please refine the prompt and retry.' });
        return;
      }

      const mimeType = imgPart.inlineData.mimeType || 'image/jpeg';
      const ext = mimeType.includes('png') ? '.png' : mimeType.includes('webp') ? '.webp' : '.jpg';
      const safeBrand = brand.id.replace(/[^a-z0-9-]+/gi, '-').toLowerCase().slice(0, 32);
      const uploadsDir = path.join(rendersDir, 'uploads');
      fs.mkdirSync(uploadsDir, { recursive: true });
      const fileName = `${Date.now()}-${safeBrand}-${target}-ai${ext}`;
      const absPath = path.join(uploadsDir, fileName);
      fs.writeFileSync(absPath, Buffer.from(imgPart.inlineData.data, 'base64'));

      const mediaPath = path.join('renders', 'uploads', fileName);
      res.json({
        mediaPath,
        mediaPublicUrl: `/renders/uploads/${fileName}`,
        promptUsed: userConcept,
        model: GEMINI_IMAGE_MODEL,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const worldBrandOr400 = (req: Request, res: Response): BrandProfile | null => {
    const brandId = typeof req.body?.brandId === 'string' ? req.body.brandId : '';
    const brand = brandId ? db.getBrand(brandId) : null;
    if (!brand) res.status(400).json({ error: 'Unknown brand.' });
    return brand;
  };

  const saveLatestWorld = (brand: BrandProfile, visualWorld: VisualWorld) =>
    db.saveBrand({ ...(db.getBrand(brand.id) ?? brand), visualWorld });

  const sendWorldError = (res: Response, err: unknown) => {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  };

  app.post('/api/visual-world/draft', async (req: Request, res: Response) => {
    const brand = worldBrandOr400(req, res);
    if (!brand) return;
    try {
      const ai = getAiClient();
      const draft = await draftVisualWorld(ai, GEMINI_MODEL, brand);
      const samples =
        draft.family === 'typographic'
          ? []
          : await generateWorldSamples(ai, GEMINI_IMAGE_MODEL, brand, draft, rootDir);
      const saved = saveLatestWorld(brand, { ...draft, library: samples });
      res.json({ brand: saved });
    } catch (err) {
      sendWorldError(res, err);
    }
  });

  app.post('/api/visual-world/samples', async (req: Request, res: Response) => {
    const brand = worldBrandOr400(req, res);
    if (!brand) return;
    const world = brand.visualWorld;
    if (!world || world.family === 'typographic') {
      res.status(400).json({ error: 'This brand has no image-based visual world.' });
      return;
    }
    try {
      const samples = await generateWorldSamples(getAiClient(), GEMINI_IMAGE_MODEL, brand, world, rootDir);
      const latestWorld = db.getBrand(brand.id)?.visualWorld ?? world;
      const library = [...latestWorld.library.filter((a) => a.kind !== 'sample'), ...samples];
      const saved = saveLatestWorld(brand, { ...latestWorld, status: 'draft', library });
      res.json({ brand: saved });
    } catch (err) {
      sendWorldError(res, err);
    }
  });

  app.post('/api/visual-world/approve', async (req: Request, res: Response) => {
    const brand = worldBrandOr400(req, res);
    if (!brand) return;
    const world = brand.visualWorld;
    if (!world) {
      res.status(400).json({ error: 'Create a visual world first.' });
      return;
    }
    try {
      const plates =
        world.family === 'typographic'
          ? []
          : await generateWorldPlates(getAiClient(), GEMINI_MODEL, GEMINI_IMAGE_MODEL, brand, world, rootDir);
      const latestWorld = db.getBrand(brand.id)?.visualWorld ?? world;
      const library = [...latestWorld.library.filter((a) => a.kind !== 'plate'), ...plates];
      const saved = saveLatestWorld(brand, { ...latestWorld, status: 'approved', library });
      res.json({ brand: saved });
    } catch (err) {
      sendWorldError(res, err);
    }
  });

  app.post('/api/visual-world/plates/complete', async (req: Request, res: Response) => {
    const brand = worldBrandOr400(req, res);
    if (!brand) return;
    const world = brand.visualWorld;
    if (!world || !worldUsesImages(world)) {
      res.status(400).json({ error: 'An approved image world is required.' });
      return;
    }
    const existing = world.library.filter((a) => a.kind === 'plate');
    const missing = PLATE_COUNT - existing.length;
    if (missing <= 0) {
      res.json({ brand, requested: 0, generated: 0 });
      return;
    }
    try {
      const plates = await generateWorldPlates(
        getAiClient(),
        GEMINI_MODEL,
        GEMINI_IMAGE_MODEL,
        brand,
        world,
        rootDir,
        { count: missing, avoid: existing.map((a) => a.description) },
      );
      const latestWorld = db.getBrand(brand.id)?.visualWorld ?? world;
      const saved = saveLatestWorld(brand, { ...latestWorld, library: [...latestWorld.library, ...plates] });
      res.json({ brand: saved, requested: missing, generated: plates.length });
    } catch (err) {
      sendWorldError(res, err);
    }
  });

  app.post('/api/visual-world/scene', async (req: Request, res: Response) => {
    const brand = worldBrandOr400(req, res);
    if (!brand) return;
    const world = brand.visualWorld;
    const scene = typeof req.body?.scene === 'string' ? req.body.scene.trim().slice(0, 400) : '';
    const framing = req.body?.framing === 'detail' ? 'detail' : 'hero';
    if (!world || !worldUsesImages(world) || !scene) {
      res.status(400).json({ error: 'An approved image world and a scene are required.' });
      return;
    }
    try {
      const asset = await generateSceneAsset(getAiClient(), GEMINI_IMAGE_MODEL, brand, world, scene, rootDir, framing);
      const latestWorld = db.getBrand(brand.id)?.visualWorld ?? world;
      saveLatestWorld(brand, { ...latestWorld, library: [...latestWorld.library, asset] });
      res.json({ asset });
    } catch (err) {
      sendWorldError(res, err);
    }
  });

  // =========================================================================
  // Local SQLite Persistence REST API (Brands, Packs, Workspace Meta)
  // =========================================================================

  app.get('/api/brands', (_req: Request, res: Response) => {
    res.json(db.listBrands());
  });

  app.post('/api/brands', (req: Request, res: Response) => {
    const brand = req.body as Partial<BrandProfile> | undefined;
    if (!brand?.id || !brand?.name) {
      res.status(400).json({ error: 'Brand id and name are required.' });
      return;
    }
    const existing = db.getBrand(brand.id);
    const visualWorld = mergeClientWorld(existing?.visualWorld, (brand as BrandProfile).visualWorld);
    res.json(db.saveBrand({ ...(brand as BrandProfile), visualWorld }));
  });

  app.put('/api/brands/:id', (req: Request, res: Response) => {
    const brand = req.body as Partial<BrandProfile> | undefined;
    const id = req.params.id;
    if (!id || !brand?.name) {
      res.status(400).json({ error: 'Brand id and name are required.' });
      return;
    }
    const existing = db.getBrand(id);
    const visualWorld = mergeClientWorld(existing?.visualWorld, (brand as BrandProfile).visualWorld);
    res.json(db.saveBrand({ ...(brand as BrandProfile), id, visualWorld }));
  });

  app.delete('/api/brands/:id', async (req: Request, res: Response) => {
    const brandId = req.params.id;
    const brandPacks = db.listPacks({ brandId });
    if (!(await cancelPendingRemotePosts(res, brandPacks.map((pack) => pack.id)))) return;
    for (const pack of brandPacks) {
      cleanupRenderDirsForPack(pack.id);
    }
    safeRemoveRenderDir(path.join('renders', brandId));
    safeRemoveRenderDir(worldAssetDir(brandId));
    db.deleteBrand(brandId);
    res.status(204).end();
  });

  app.get('/api/workspace/active-brand', (_req: Request, res: Response) => {
    res.json({ activeBrandId: db.getActiveBrandId() });
  });

  app.put('/api/workspace/active-brand', (req: Request, res: Response) => {
    const { brandId } = (req.body ?? {}) as { brandId?: string };
    if (!brandId || typeof brandId !== 'string') {
      res.status(400).json({ error: 'brandId is required.' });
      return;
    }
    db.setActiveBrandId(brandId);
    res.json({ activeBrandId: brandId });
  });

  app.post('/api/workspace/reset-demo', async (_req: Request, res: Response) => {
    if (!(await cancelPendingRemotePosts(res, db.listPacks().map((pack) => pack.id)))) return;
    try {
      backupBeforeReset(db, backupDir);
    } catch (err) {
      res.status(500).json({
        error: `Reset cancelled: the database backup failed (${err instanceof Error ? err.message : 'unknown error'}).`,
      });
      return;
    }
    res.json(db.resetDemoData());
  });

  app.get('/api/workspace/backup', (_req: Request, res: Response) => {
    try {
      db.checkpointWal();
      if (!fs.existsSync(db.dbPath)) {
        res.status(404).json({ error: 'SQLite database file not found.' });
        return;
      }
      const dateStamp = new Date().toISOString().slice(0, 10);
      res.download(db.dbPath, `squadpost-backup-${dateStamp}.db`);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to export SQLite backup.',
      });
    }
  });

  app.get('/api/packs', (req: Request, res: Response) => {
    const brandId = typeof req.query.brandId === 'string' ? req.query.brandId : undefined;
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
    const status =
      rawStatus && VALID_QUEUE_STATUSES.has(rawStatus as QueueStatus)
        ? (rawStatus as QueueStatus)
        : undefined;
    res.json(db.listPacks({ brandId, status }));
  });

  app.post('/api/packs', (req: Request, res: Response) => {
    const pack = req.body as Partial<ContentPack> | undefined;
    if (!pack?.id || !pack?.brandId || !pack?.title) {
      res.status(400).json({ error: 'Pack id, brandId, and title are required.' });
      return;
    }
    res.json(db.savePack(pack as ContentPack));
  });

  app.put('/api/packs/:id', (req: Request, res: Response) => {
    const pack = req.body as Partial<ContentPack> | undefined;
    const id = req.params.id;
    if (!id || !pack?.brandId || !pack?.title) {
      res.status(400).json({ error: 'Pack id, brandId, and title are required.' });
      return;
    }
    // A save still in flight when the pack was deleted must not recreate it; new packs use POST.
    if (!db.getPack(id)) {
      res.status(404).json({ error: 'Content pack not found.' });
      return;
    }
    res.json(db.savePack({ ...(pack as ContentPack), id }));
  });

  app.patch('/api/packs/:id/status', async (req: Request, res: Response) => {
    const { status } = (req.body ?? {}) as { status?: QueueStatus };
    if (!status || !VALID_QUEUE_STATUSES.has(status)) {
      res.status(400).json({
        error: 'Valid status (draft | approved | scheduled | posted | rejected) is required.',
      });
      return;
    }
    const current = db.getPack(req.params.id)?.status;
    if (!current) {
      res.status(404).json({ error: 'Content pack not found.' });
      return;
    }
    // Scheduling goes through /api/publish/schedule (risk gate, guardrails); posted needs an approved pack;
    // a posted pack only goes back to approved (the founder undoes the posted mark).
    const refused =
      (current === 'posted' && status !== 'approved') ||
      (status === 'scheduled' && current !== 'scheduled') ||
      (status === 'posted' && !['approved', 'scheduled'].includes(current));
    if (refused) {
      res.status(409).json({ error: `A ${current} pack cannot be marked ${status}.`, code: 'invalid_status_change' });
      return;
    }
    if (status !== 'scheduled' && !(await cancelPendingRemotePosts(res, [req.params.id]))) return;
    const updated = db.updatePackStatus(req.params.id, status);
    if (!updated) {
      res.status(404).json({ error: 'Content pack not found.' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/packs/:id', async (req: Request, res: Response) => {
    if (!(await cancelPendingRemotePosts(res, [req.params.id]))) return;
    cleanupRenderDirsForPack(req.params.id);
    db.deletePack(req.params.id);
    res.status(204).end();
  });

  app.get('/api/plan-entries', (req: Request, res: Response) => {
    const brandId = typeof req.query.brandId === 'string' ? req.query.brandId : undefined;
    res.json(db.listPlanEntries({ brandId }));
  });

  app.post('/api/plan-entries', (req: Request, res: Response) => {
    const result = sanitizePlanEntry({ ...(req.body ?? {}), id: randomUUID(), createdAt: undefined }, new Date().toISOString());
    if ('error' in result) {
      res.status(400).json({ error: `Invalid plan entry (${result.error}).`, code: result.error });
      return;
    }
    if (!db.getBrand(result.entry.brandId)) {
      res.status(404).json({ error: 'Brand not found.', code: 'brand_not_found' });
      return;
    }
    res.json(db.savePlanEntry(result.entry));
  });

  app.put('/api/plan-entries/:id', (req: Request, res: Response) => {
    const current = db.getPlanEntry(req.params.id);
    if (!current) {
      res.status(404).json({ error: 'Plan entry not found.', code: 'entry_not_found' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = sanitizePlanEntry({ ...body, id: current.id, createdAt: current.createdAt }, new Date().toISOString());
    if ('error' in result) {
      res.status(400).json({ error: `Invalid plan entry (${result.error}).`, code: result.error });
      return;
    }
    if (!canChangeEntryStatus(current.status, result.entry.status)) {
      res.status(409).json({
        error: `A ${current.status} entry cannot be marked ${result.entry.status}.`,
        code: 'invalid_status_change',
      });
      return;
    }
    if (!db.getBrand(result.entry.brandId)) {
      res.status(404).json({ error: 'Brand not found.', code: 'brand_not_found' });
      return;
    }
    // A posted entry keeps the time it was first marked unless the founder sends a new one.
    const keepPostedAt = result.entry.status === 'posted' && current.status === 'posted' && !body.postedAt;
    res.json(db.savePlanEntry(keepPostedAt && current.postedAt ? { ...result.entry, postedAt: current.postedAt } : result.entry));
  });

  app.delete('/api/plan-entries/:id', (req: Request, res: Response) => {
    if (!db.deletePlanEntry(req.params.id)) {
      res.status(404).json({ error: 'Plan entry not found.', code: 'entry_not_found' });
      return;
    }
    res.status(204).end();
  });

  app.get('/api/notifications/reads', (_req: Request, res: Response) => {
    res.json({ keys: db.getNotificationReads() });
  });

  app.post('/api/notifications/reads', (req: Request, res: Response) => {
    const raw = ((req.body ?? {}) as { keys?: unknown }).keys;
    const keys = (Array.isArray(raw) ? raw : []).filter((k): k is string => typeof k === 'string' && k.length <= 300).slice(0, 500);
    db.addNotificationReads(keys);
    res.json({ keys: db.getNotificationReads() });
  });

  app.post('/api/gemini/generate-pack', async (req: Request, res: Response) => {
    try {
      const { brand, formats, textInput, audioInput, angle } = req.body as {
        brand?: BrandProfile;
        formats?: FormatSelection;
        textInput?: string;
        audioInput?: { base64Data: string; mimeType: string; fileName?: string };
        angle?: unknown;
      };

      if (!brand || !formats) {
        res.status(400).json({ error: 'Missing brand profile or format selection.' });
        return;
      }

      if (!formats.xPost && !formats.carousel && !formats.reels) {
        res.status(400).json({ error: 'Select at least one output format.' });
        return;
      }

      const trimmedText = (textInput ?? '').trim();
      if (!trimmedText && !audioInput?.base64Data) {
        res.status(400).json({ error: 'Provide either a text note or a voice audio note.' });
        return;
      }

      const parsed = await generatePackWithPlates({
        brand,
        formats,
        textInput: trimmedText,
        audioInput,
        angle: parseRequestedAngle(angle),
      });

      res.json(parsed);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/gemini/ideas', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as { brand?: BrandProfile; brandId?: string };
      const brand = body.brand ?? (body.brandId ? db.getBrand(body.brandId) : null);
      if (!brand) {
        res.status(400).json({ error: 'Brand profile is required for post ideas.' });
        return;
      }
      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: GEMINI_LITE_MODEL,
        contents: buildIdeasPrompt(brand.customMetadata?.currentFocus),
        config: {
          systemInstruction: buildBrandSystemInstruction(brand),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              ideas: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    angle: { type: Type.STRING, enum: [...POST_ANGLES] },
                    core: { type: Type.STRING },
                  },
                  required: ['angle', 'core'],
                },
              },
            },
            required: ['ideas'],
          },
        },
      });
      let rawIdeas: unknown = {};
      try {
        rawIdeas = JSON.parse((response.text ?? '').trim() || '{}');
      } catch {
        rawIdeas = {};
      }
      const ideas = parseIdeasResponse(rawIdeas);
      if (ideas.length === 0) {
        res.status(502).json({ error: 'Gemini returned no usable post ideas. Please try again.' });
        return;
      }
      res.json({ ideas });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/episodes/plan', async (req: Request, res: Response) => {
    const { brandId, idea, continueSeries, needsVoice } = (req.body ?? {}) as Record<string, unknown>;
    const brand = typeof brandId === 'string' && brandId ? db.getBrand(brandId) : null;
    if (!brand) {
      res.status(404).json({ error: 'Brand not found.', code: 'brand_not_found' });
      return;
    }
    const ideaText = typeof idea === 'string' ? idea.trim() : '';
    if (!ideaText) {
      res.status(400).json({ error: 'Idea is required.', code: 'idea_missing' });
      return;
    }
    if (ideaText.length > 2000) {
      res.status(400).json({ error: 'Idea is too long (2000 characters max).', code: 'idea_too_long' });
      return;
    }
    if (!brand.cast?.length) {
      res.status(400).json({ error: 'Add characters to this brand first.', code: 'cast_missing' });
      return;
    }
    const voice = needsVoice === true;
    try {
      const packs = db.listPacks({ brandId: brand.id });
      const recent = continueSeries === true ? recentEpisodes(packs, brand.id) : [];
      const { plan, title: generatedTitle, caption } = await generateEpisodePlan(aiClient(), GEMINI_MODEL, brand, {
        idea: ideaText,
        continueSeries: continueSeries === true,
        needsVoice: voice,
        recent,
      });
      let title = generatedTitle.trim();
      if (plan.episode && recent.length > 0) {
        plan.episode.series = recent[0].series;
        plan.episode.n = nextEpisodeNumber(packs, brand.id, plan.episode.series);
        title = `${plan.episode.series} · ${brand.outputLanguage === 'TR' ? 'Bölüm' : 'Part'} ${plan.episode.n}`;
      }
      if (!title) title = ideaText.slice(0, 60);
      res.json({ plan, title, caption, reels: planToReels(plan, caption), clips: splitIntoClips(plan, voice) });
    } catch (err) {
      if (err instanceof PlanInvalidError) {
        res.status(502).json({ error: 'Gemini returned an invalid episode plan. Please try again.', code: 'plan_invalid', issues: err.issues });
        return;
      }
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/episodes/suggestions', async (req: Request, res: Response) => {
    const { brandId, refresh } = (req.body ?? {}) as Record<string, unknown>;
    const brand = typeof brandId === 'string' && brandId ? db.getBrand(brandId) : null;
    if (!brand) {
      res.status(404).json({ error: 'Brand not found.', code: 'brand_not_found' });
      return;
    }
    const key = process.env.YOUTUBE_API_KEY ?? '';
    if (!key) {
      res.status(400).json({ error: 'Set YOUTUBE_API_KEY in .env.local first.', code: 'youtube_key_missing' });
      return;
    }
    const keywords = parseTrendKeywords(brand.customMetadata?.trendKeywords).slice(0, 8);
    if (keywords.length === 0) {
      res.status(400).json({ error: 'Add trend topics to this brand first.', code: 'trend_keywords_missing' });
      return;
    }
    if (!brand.cast?.length) {
      res.status(400).json({ error: 'Add characters to this brand first.', code: 'cast_missing' });
      return;
    }
    const inputKey = JSON.stringify([keywords, brand.cast.map((member) => member.name).sort()]);
    const cached = db.getEpisodeSuggestions(brand.id);
    if (cached && refresh !== true && cached.inputKey === inputKey && new Date(cached.createdAt).toDateString() === new Date().toDateString()) {
      res.json({ suggestions: cached.suggestions, createdAt: cached.createdAt, cached: true });
      return;
    }
    try {
      const region = brand.outputLanguage === 'TR' ? { regionCode: 'TR', relevanceLanguage: 'tr' } : {};
      const pool = new Map<string, ShortCandidate>();
      for (const keyword of keywords) {
        for (const short of await fetchShortCandidates(key, keyword, { days: 14, fetchImpl: youtubeFetch, ...region })) {
          pool.set(short.videoId, short);
        }
      }
      const ai = aiClient();
      const items = [];
      let analysisError: unknown = null;
      for (const short of rankShorts([...pool.values()], 3)) {
        const url = `https://www.youtube.com/shorts/${short.videoId}`;
        const analysis = await analyzeShort(ai, GEMINI_MODEL, url).catch((err) => {
          analysisError = err;
          return null;
        });
        if (!analysis) continue;
        items.push({
          analysis,
          evidence: { url, title: short.title, channel: short.channelTitle, publishedAt: short.publishedAt, views: short.views, subscribers: short.subscribers },
        });
      }
      if (items.length === 0 && analysisError) throw analysisError;
      const suggestions = await suggestEpisodes(ai, GEMINI_LITE_MODEL, brand, items);
      res.json({ suggestions, createdAt: db.saveEpisodeSuggestions(brand.id, suggestions, inputKey), cached: false });
    } catch (err) {
      if (err instanceof YouTubeQuotaError) {
        res.status(429).json({ error: 'YouTube API daily quota reached. Try again tomorrow.', code: 'youtube_quota' });
        return;
      }
      if (err instanceof YouTubeKeyError) {
        res.status(400).json({
          error: 'YouTube rejected the API key. Check the key and that YouTube Data API v3 is enabled.',
          code: 'youtube_key_invalid',
        });
        return;
      }
      if (err instanceof Error && (err.message === 'youtube_network' || err.message.startsWith('youtube_http_'))) {
        res.status(502).json({ error: 'YouTube search failed. Please try again.', code: 'youtube_failed' });
        return;
      }
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // YouTube errors from Discover and episode suggestions answer with the same codes.
  function sendYoutubeError(res: Response, err: unknown): boolean {
    if (err instanceof YouTubeQuotaError) {
      res.status(429).json({ error: 'YouTube API daily quota reached. Try again tomorrow.', code: 'youtube_quota' });
      return true;
    }
    if (err instanceof YouTubeKeyError) {
      res.status(400).json({ error: 'YouTube rejected the API key. Check the key and that YouTube Data API v3 is enabled.', code: 'youtube_key_invalid' });
      return true;
    }
    if (err instanceof Error && (err.message === 'youtube_network' || err.message.startsWith('youtube_http_'))) {
      res.status(502).json({ error: 'YouTube request failed. Please try again.', code: 'youtube_failed' });
      return true;
    }
    return false;
  }

  const youtubeKey = () => process.env.YOUTUBE_API_KEY ?? '';
  const refuseWithoutYoutubeKey = (res: Response): boolean => {
    if (youtubeKey()) return false;
    res.status(400).json({ error: 'Set YOUTUBE_API_KEY in .env.local first.', code: 'youtube_key_missing' });
    return true;
  };
  const localDay = (d = new Date()) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  app.post('/api/discover/search', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (refuseWithoutYoutubeKey(res)) return;
    const brand = typeof body.brandId === 'string' ? db.getBrand(body.brandId) : null;
    if (!brand) {
      res.status(404).json({ error: 'Brand not found.', code: 'brand_not_found' });
      return;
    }
    const days = Number(body.days);
    if (![7, 14, 30].includes(days)) {
      res.status(400).json({ error: 'days must be 7, 14 or 30.', code: 'invalid_days' });
      return;
    }
    const tr = brand.outputLanguage === 'TR';
    const regionCode = typeof body.regionCode === 'string' ? body.regionCode.trim().toUpperCase() : tr ? 'TR' : '';
    const language = typeof body.language === 'string' ? body.language.trim().toLowerCase() : tr ? 'tr' : 'en';
    if (regionCode && !/^[A-Z]{2}$/.test(regionCode)) {
      res.status(400).json({ error: 'Region must be a two-letter country code.', code: 'invalid_region' });
      return;
    }
    if (language && !/^[a-z]{2}$/.test(language)) {
      res.status(400).json({ error: 'Language must be a two-letter code.', code: 'invalid_language' });
      return;
    }
    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 100) : '';
    const keywords = query ? [query] : parseTrendKeywords(brand.customMetadata?.trendKeywords).slice(0, 8);
    if (keywords.length === 0) {
      res.status(400).json({ error: 'Type a topic or add trend topics to this brand.', code: 'trend_keywords_missing' });
      return;
    }
    const cost = estimateYoutubeCost('search', keywords.length);
    const cacheKey = `search:${JSON.stringify([keywords, days, regionCode, language])}`;
    const day = localDay();
    const cached = body.refresh === true ? null : (db.getYoutubeCache(cacheKey, day) as { items: unknown[]; fetchedAt: string } | null);
    if (cached) {
      res.json({ ...cached, keywords, cost, cached: true });
      return;
    }
    try {
      const pool = new Map<string, ShortCandidate>();
      for (const keyword of keywords) {
        const found = await fetchShortCandidates(youtubeKey(), keyword, {
          days,
          fetchImpl: youtubeFetch,
          withUploads: true,
          ...(regionCode ? { regionCode } : {}),
          ...(language ? { relevanceLanguage: language } : {}),
        });
        for (const short of found) if (!pool.has(short.videoId)) pool.set(short.videoId, short);
      }
      const items = rankShorts([...pool.values()], Infinity).map((s) => ({
        videoId: s.videoId,
        url: `https://www.youtube.com/shorts/${s.videoId}`,
        title: s.title,
        channelId: s.channelId,
        channelTitle: s.channelTitle,
        publishedAt: s.publishedAt,
        durationSec: s.durationSec,
        views: s.views,
        subscribers: s.subscribers,
        recent: uploadsRange(s.recentViews ?? []),
      }));
      const payload = { items, fetchedAt: new Date().toISOString() };
      db.setYoutubeCache(cacheKey, day, payload);
      res.json({ ...payload, keywords, cost, cached: false });
    } catch (err) {
      if (!sendYoutubeError(res, err)) res.status(500).json({ error: 'Search failed.', code: 'youtube_failed' });
    }
  });

  app.get('/api/discover/channels', (req: Request, res: Response) => {
    res.json(db.listFollowedChannels(typeof req.query.brandId === 'string' ? req.query.brandId : undefined));
  });

  app.post('/api/discover/channels', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (refuseWithoutYoutubeKey(res)) return;
    const brand = typeof body.brandId === 'string' ? db.getBrand(body.brandId) : null;
    if (!brand) {
      res.status(404).json({ error: 'Brand not found.', code: 'brand_not_found' });
      return;
    }
    const input = parseChannelInput(typeof body.input === 'string' ? body.input : '');
    if (!input) {
      res.status(400).json({ error: 'Paste a youtube.com channel link or an @handle.', code: 'invalid_channel' });
      return;
    }
    try {
      const channel = await resolveChannel(youtubeKey(), input, { fetchImpl: youtubeFetch });
      if (!channel) {
        res.status(404).json({ error: 'YouTube has no channel with that handle or id.', code: 'channel_not_found' });
        return;
      }
      res.json(db.saveFollowedChannel({ brandId: brand.id, ...channel, addedAt: new Date().toISOString() }));
    } catch (err) {
      if (!sendYoutubeError(res, err)) res.status(500).json({ error: 'Could not add the channel.', code: 'youtube_failed' });
    }
  });

  app.delete('/api/discover/channels/:brandId/:channelId', (req: Request, res: Response) => {
    if (!db.deleteFollowedChannel(req.params.brandId, req.params.channelId)) {
      res.status(404).json({ error: 'Channel not followed.', code: 'channel_not_found' });
      return;
    }
    res.status(204).end();
  });

  app.get('/api/discover/alerts', (_req: Request, res: Response) => {
    res.json({ alerts: db.listDiscoverAlerts() });
  });

  app.post('/api/discover/check', async (_req: Request, res: Response) => {
    if (refuseWithoutYoutubeKey(res)) return;
    try {
      res.json(await runFollowCheck(db, youtubeKey(), { fetchImpl: youtubeFetch }));
    } catch (err) {
      if (!sendYoutubeError(res, err)) res.status(500).json({ error: 'Follow check failed.', code: 'youtube_failed' });
    }
  });

  // Titles and view counts are fetched when needed and cached for the day; only video ids are stored.
  async function savedYoutubeFacts(items: SavedItem[]): Promise<{ byId: Record<string, unknown>; fetchedAt: string } | null> {
    const ids = [...new Set(items.flatMap((i) => (i.videoId ? [i.videoId] : [])))].sort();
    if (!youtubeKey() || ids.length === 0) return null;
    const cacheKey = `videos:${ids.join(',')}`;
    const day = localDay();
    let facts = db.getYoutubeCache(cacheKey, day) as { byId: Record<string, unknown>; fetchedAt: string } | null;
    if (!facts) {
      const map = await fetchVideosByIds(youtubeKey(), ids, { fetchImpl: youtubeFetch });
      facts = { byId: Object.fromEntries(map), fetchedAt: new Date().toISOString() };
      db.setYoutubeCache(cacheKey, day, facts);
    }
    return facts;
  }

  app.get('/api/discover/saved', async (req: Request, res: Response) => {
    const items = db.listSavedItems(typeof req.query.brandId === 'string' ? req.query.brandId : undefined);
    try {
      const facts = await savedYoutubeFacts(items);
      if (!facts) {
        res.json({ items });
        return;
      }
      res.json({ items: items.map((i) => (i.videoId && facts.byId[i.videoId] ? { ...i, youtube: facts.byId[i.videoId] } : i)), fetchedAt: facts.fetchedAt });
    } catch (err) {
      const code = err instanceof YouTubeQuotaError ? 'youtube_quota' : err instanceof YouTubeKeyError ? 'youtube_key_invalid' : 'youtube_failed';
      res.json({ items, youtubeError: code });
    }
  });

  app.post('/api/discover/saved', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const brand = typeof body.brandId === 'string' ? db.getBrand(body.brandId) : null;
    if (!brand) {
      res.status(404).json({ error: 'Brand not found.', code: 'brand_not_found' });
      return;
    }
    const url = typeof body.url === 'string' ? body.url.trim() : '';
    if (!isHttpUrl(url) || url.length > MAX_POSTED_LINK_LENGTH) {
      res.status(400).json({ error: 'The link must start with http:// or https://.', code: 'invalid_link' });
      return;
    }
    const platform = linkPlatform(url);
    const videoId = platform === 'youtube' ? parseYoutubeVideoId(url) : null;
    res.json(
      db.saveSavedItem({
        id: randomUUID(),
        brandId: brand.id,
        url,
        platform,
        ...(videoId ? { videoId } : {}),
        label: typeof body.label === 'string' ? body.label.trim().slice(0, 60) : '',
        note: typeof body.note === 'string' ? body.note.trim().slice(0, 2000) : '',
        createdAt: new Date().toISOString(),
      }),
    );
  });

  app.put('/api/discover/saved/:id', (req: Request, res: Response) => {
    const item = db.getSavedItem(req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Saved item not found.', code: 'saved_not_found' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    res.json(
      db.saveSavedItem({
        ...item,
        label: typeof body.label === 'string' ? body.label.trim().slice(0, 60) : item.label,
        note: typeof body.note === 'string' ? body.note.trim().slice(0, 2000) : item.note,
      }),
    );
  });

  app.delete('/api/discover/saved/:id', (req: Request, res: Response) => {
    if (!db.deleteSavedItem(req.params.id)) {
      res.status(404).json({ error: 'Saved item not found.', code: 'saved_not_found' });
      return;
    }
    res.status(204).end();
  });

  // A missing GEMINI_API_KEY makes getAiClient throw; an injected client never does.
  const aiOrRefuse = (res: Response): Pick<GoogleGenAI, 'models'> | null => {
    try {
      return aiClient();
    } catch {
      res.status(400).json({ error: 'Set GEMINI_API_KEY in .env.local first.', code: 'gemini_key_missing' });
      return null;
    }
  };

  app.post('/api/brands/:id/audience-draft', async (req: Request, res: Response) => {
    const brand = db.getBrand(req.params.id);
    if (!brand) {
      res.status(404).json({ error: 'Brand not found.', code: 'brand_not_found' });
      return;
    }
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (url && (!isHttpUrl(url) || url.length > MAX_POSTED_LINK_LENGTH)) {
      res.status(400).json({ error: 'The link must start with http:// or https://.', code: 'invalid_url' });
      return;
    }
    let siteText: string | undefined;
    if (url) {
      try {
        siteText = await fetchSiteText(url, siteFetchOptions);
      } catch (err) {
        const code = err instanceof SiteFetchError ? err.code : 'network';
        if (code === 'blocked' || code === 'invalid_url') {
          res.status(400).json({ error: 'That address points to a private or local network and is not read.', code: code === 'blocked' ? 'site_blocked' : 'invalid_url' });
        } else {
          res.status(502).json({ error: 'The website could not be read.', code: 'site_unreadable', reason: code });
        }
        return;
      }
    }
    const ai = aiOrRefuse(res);
    if (!ai) return;
    try {
      res.json({ summary: await draftAudience(ai, GEMINI_LITE_MODEL, brand, siteText || undefined), siteUsed: Boolean(siteText) });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message, ...(formatted.code ? { code: formatted.code } : {}) });
    }
  });

  const brandToday = (brand: BrandProfile, now = new Date()) => dayInZone(now, brandTimeZone(brand));
  const todaysSets = () =>
    db.listBrands().flatMap((b) => {
      const set = db.getDailySuggestions(b.id, brandToday(b));
      return set ? [set] : [];
    });

  function dailyInputs(brand: BrandProfile, facts: { byId: Record<string, unknown> } | null): DailyInputs {
    const saved = db.listSavedItems(brand.id).slice(0, 10);
    const titleOf = (videoId?: string) => (videoId ? (facts?.byId[videoId] as { title?: string } | undefined)?.title : undefined);
    const packTitles = db.listPacks().filter((p) => p.brandId === brand.id).slice(0, 15).map((p) => p.title);
    const entryTitles = db.listPlanEntries({ brandId: brand.id }).slice(0, 15).map((e) => e.title);
    return {
      saved: saved.map((i) => ({ url: i.url, label: i.label, note: i.note, title: titleOf(i.videoId), analysis: i.analysis })),
      alerts: db
        .listDiscoverAlerts()
        .filter((a) => a.brandId === brand.id)
        .slice(0, 5)
        .map((a) => ({ title: a.title, url: `https://www.youtube.com/shorts/${a.videoId}` })),
      recentTitles: [...new Set([...packTitles, ...entryTitles])].slice(0, 15),
    };
  }

  app.get('/api/suggestions/daily', (_req: Request, res: Response) => {
    res.json({ sets: todaysSets() });
  });

  // At most one generation per brand and day (in the brand's time zone); only brands switched on are generated.
  app.post('/api/suggestions/daily', async (req: Request, res: Response) => {
    const wanted = Array.isArray(req.body?.brandIds) ? new Set((req.body.brandIds as unknown[]).filter((x): x is string => typeof x === 'string')) : null;
    const due = db
      .listBrands()
      .filter((b) => b.customMetadata?.dailySuggestions === 'on' && (!wanted || wanted.has(b.id)) && !db.getDailySuggestions(b.id, brandToday(b)));
    if (due.length === 0) {
      res.json({ sets: todaysSets(), failed: [] });
      return;
    }
    const ai = aiOrRefuse(res);
    if (!ai) return;
    const failed: Array<{ brandId: string; code: string }> = [];
    for (const brand of due) {
      try {
        let facts: { byId: Record<string, unknown> } | null = null;
        try {
          facts = await savedYoutubeFacts(db.listSavedItems(brand.id).slice(0, 10));
        } catch {
          facts = null;
        }
        const items = await generateDailySuggestions(ai, GEMINI_LITE_MODEL, brand, dailyInputs(brand, facts), randomUUID);
        db.insertDailySuggestions({ brandId: brand.id, day: brandToday(brand), createdAt: new Date().toISOString(), items });
      } catch (err) {
        console.warn(`Daily suggestions failed for ${brand.id}.`, err instanceof Error ? err.message : err);
        failed.push({ brandId: brand.id, code: isGeminiCreditsDepleted(err) ? 'gemini_credits_depleted' : 'generation_failed' });
      }
    }
    res.json({ sets: todaysSets(), failed });
  });

  app.patch('/api/suggestions/daily/:brandId/:itemId', (req: Request, res: Response) => {
    const status = req.body?.status;
    if (status !== 'skipped' && status !== 'planned' && status !== 'opened') {
      res.status(400).json({ error: 'Unknown status.', code: 'invalid_status' });
      return;
    }
    const brand = db.getBrand(req.params.brandId);
    const set = brand ? db.getDailySuggestions(brand.id, brandToday(brand)) : null;
    if (!brand || !set || !set.items.some((i) => i.id === req.params.itemId)) {
      res.status(404).json({ error: 'Suggestion not found.', code: 'suggestion_not_found' });
      return;
    }
    const items = set.items.map((i) => (i.id === req.params.itemId ? { ...i, status } : i));
    db.updateDailySuggestionItems(brand.id, set.day, items);
    res.json({ ...set, items });
  });

  app.post('/api/discover/analyze', async (req: Request, res: Response) => {
    const { savedId } = (req.body ?? {}) as { savedId?: unknown };
    const item = typeof savedId === 'string' ? db.getSavedItem(savedId) : null;
    if (!item) {
      res.status(404).json({ error: 'Saved item not found.', code: 'saved_not_found' });
      return;
    }
    if (!item.videoId) {
      res.status(400).json({ error: 'Only YouTube videos can be analyzed; Instagram and TikTok links are never opened.', code: 'analysis_youtube_only' });
      return;
    }
    try {
      const analysis = await analyzeShort(aiClient(), GEMINI_MODEL, `https://www.youtube.com/watch?v=${item.videoId}`);
      if (!analysis) {
        res.status(502).json({ error: 'Gemini returned an unusable analysis. Please try again.', code: 'analysis_invalid' });
        return;
      }
      res.json(db.saveSavedItem({ ...item, analysis }));
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/discover/adapt', async (req: Request, res: Response) => {
    const { savedId } = (req.body ?? {}) as { savedId?: unknown };
    const item = typeof savedId === 'string' ? db.getSavedItem(savedId) : null;
    const brand = item ? db.getBrand(item.brandId) : null;
    if (!item || !brand) {
      res.status(404).json({ error: 'Saved item not found.', code: 'saved_not_found' });
      return;
    }
    if (!item.analysis && !item.note) {
      res.status(400).json({ error: 'Analyze the video or write a note about it first.', code: 'adapt_input_missing' });
      return;
    }
    const influencer = brand.projectType === 'ai_influencer';
    if (influencer && !brand.cast?.length) {
      res.status(400).json({ error: 'Add characters to this brand first.', code: 'cast_missing' });
      return;
    }
    try {
      const ai = aiClient();
      const label = item.label || undefined;
      if (influencer) {
        const evidence = { url: item.url, title: label ?? item.url, channel: '', publishedAt: '', views: null, subscribers: null };
        const suggestions = item.analysis
          ? await suggestEpisodes(ai, GEMINI_LITE_MODEL, brand, [{ analysis: item.analysis, evidence }])
          : await suggestEpisodesFromNote(ai, GEMINI_LITE_MODEL, brand, { note: item.note, url: item.url, label });
        res.json({ kind: 'episodes', suggestions });
        return;
      }
      const ideas = await adaptToIdeas(ai, GEMINI_LITE_MODEL, brand, { analysis: item.analysis, note: item.note || undefined, url: item.url, label });
      if (ideas.length === 0) {
        res.status(502).json({ error: 'Gemini returned no usable ideas. Please try again.', code: 'adapt_empty' });
        return;
      }
      res.json({ kind: 'ideas', ideas });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const IMAGE_MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

  app.post('/api/episodes/look', async (req: Request, res: Response) => {
    const { brandId, castId } = (req.body ?? {}) as Record<string, unknown>;
    const brand = typeof brandId === 'string' && brandId ? db.getBrand(brandId) : null;
    if (!brand) {
      res.status(404).json({ error: 'Brand not found.', code: 'brand_not_found' });
      return;
    }
    const member = brand.cast?.find((m) => m.id === castId);
    if (!member) {
      res.status(404).json({ error: 'Character not found.', code: 'cast_not_found' });
      return;
    }
    if (member.references.length === 0) {
      res.status(400).json({ error: 'Add reference images to this character first.', code: 'references_missing' });
      return;
    }
    if (member.references.length > 4) {
      res.status(400).json({ error: 'A character can have at most 4 reference images.', code: 'too_many_references' });
      return;
    }
    const files: { abs: string; mimeType: string }[] = [];
    for (const ref of member.references) {
      if (typeof ref?.path !== 'string') {
        res.status(400).json({ error: 'Reference has no file path.', code: 'bad_reference' });
        return;
      }
      const abs = path.resolve(rootDir, ref.path);
      if (!isInsideRenders(abs)) {
        res.status(403).json({ error: 'Reference path is outside the renders folder.', code: 'path_outside_renders' });
        return;
      }
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        res.status(404).json({ error: 'Reference file not found.', code: 'reference_file_missing' });
        return;
      }
      const mimeType = IMAGE_MIME[path.extname(abs).toLowerCase()];
      if (!mimeType) {
        res.status(400).json({ error: 'Reference must be a PNG, JPEG or WebP image.', code: 'unsupported_image' });
        return;
      }
      files.push({ abs, mimeType });
    }
    try {
      const images = files.map((f) => ({ mimeType: f.mimeType, data: fs.readFileSync(f.abs).toString('base64') }));
      res.json({ look: await describeLook(aiClient(), GEMINI_LITE_MODEL, images) });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const episodeFolder = (packId: string, res: Response) => {
    const pack = db.getPack(packId);
    const brand = pack ? db.getBrand(pack.brandId) : null;
    if (!pack || !brand) {
      res.status(404).json({ error: 'Pack not found.', code: 'pack_not_found' });
      return null;
    }
    const relativeDir = `renders/${brand.id}/${packRenderSlug(brand, pack)}`;
    const dir = path.resolve(rootDir, relativeDir);
    if (!isInsideRenders(dir)) {
      res.status(400).json({ error: 'Brand id is not safe to use as a folder name.', code: 'bad_brand_id' });
      return null;
    }
    return { pack, brand, relativeDir, dir };
  };

  app.post('/api/episodes/:packId/export-blender', (req: Request, res: Response) => {
    const found = episodeFolder(req.params.packId, res);
    if (!found) return;
    const { pack, brand, relativeDir, dir } = found;
    const { production } = pack;
    if (!production) {
      res.status(400).json({ error: 'This pack has no production plan.', code: 'no_production' });
      return;
    }
    const { plan } = production;
    const tr = brand.outputLanguage === 'TR';
    const bySlot = castBySlot(plan, brand.cast);
    const cast = plan.characters.map((c) => {
      const member = bySlot[c.slot];
      return { slot: c.slot, name: member?.name ?? c.slot, look: member?.look ?? c.description, references: member?.references.map((r) => r.path) ?? [] };
    });
    const nameOf = (slot: string) => cast.find((c) => c.slot === slot)?.name ?? slot;
    const range = (a: number, b: number) => `${a}-${b} s`;
    const clean = (text: string) => text.replace(/[|\r\n]/g, ' ');
    const brief = [
      `# ${pack.title}`,
      '',
      tr
        ? `Süre: ${plan.durationSec} s · 30 fps · 1080×1920`
        : `Duration: ${plan.durationSec} s · 30 fps · 1080×1920`,
      '',
      tr ? '## Karakterler' : '## Characters',
      ...cast.flatMap((c) => [`- ${c.name} (${c.slot}): ${c.look}`, ...c.references.map((r) => `  - ${r}`)]),
      '',
      tr ? '## Sahneler' : '## Shots',
      ...[...plan.shots].sort((a, b) => a.startSec - b.startSec).map((shot) =>
        [
          `${shot.n}. ${range(shot.startSec, shot.endSec)} | ${clean(shot.camera)} | ${clean(shot.action)}`,
          ...shot.dialogue.map((d) => `${clean(nameOf(d.slot))}: ${clean(d.line)}`),
          shot.onScreenText ? `${tr ? 'Ekran yazısı' : 'On-screen text'}: ${clean(shot.onScreenText)}` : '',
        ].filter(Boolean).join(' | '),
      ),
      '',
      tr
        ? "Her sahneyi 1080×1920, 30 fps render edip tek bir MP4 olarak dışa aktar. Sonra Squadpost'ta yükle (paket → Prodüksiyon → Videoyu yükle)."
        : 'Render each shot at 1080×1920, 30 fps, and export one MP4. Then upload it in Squadpost (pack → Production → Upload video).',
      '',
    ].join('\n');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'shot-plan.json'), JSON.stringify({ plan, cast, fps: 30, width: 1080, height: 1920 }, null, 2));
    fs.writeFileSync(path.join(dir, 'brief.md'), brief);
    const exportedAt = new Date().toISOString();
    db.savePack({ ...pack, production: { ...production, exportedAt } });
    res.json({ relativeDir, exportedAt });
  });

  app.post(
    '/api/episodes/:packId/video',
    (req: Request, res: Response, next: NextFunction) => {
      const found = episodeFolder(req.params.packId, res);
      if (!found) return;
      if (!req.is('video/mp4')) {
        res.status(415).json({ error: 'Send the video as video/mp4.', code: 'unsupported_media_type' });
        return;
      }
      res.locals.episode = found;
      next();
    },
    express.raw({ type: 'video/mp4', limit: '200mb' }),
    (err: { type?: string }, _req: Request, res: Response, next: NextFunction) => {
      if (err?.type === 'entity.too.large') {
        res.status(413).json({ error: 'The video is larger than 200 MB.', code: 'video_too_large' });
        return;
      }
      next(err);
    },
    (req: Request, res: Response) => {
      const { pack, relativeDir, dir } = res.locals.episode as NonNullable<ReturnType<typeof episodeFolder>>;
      if (!Buffer.isBuffer(req.body) || req.body.subarray(4, 8).toString('latin1') !== 'ftyp') {
        res.status(400).json({ error: 'The file is not an MP4 video.', code: 'not_mp4' });
        return;
      }
      if (isReelsRenderBusy(dir)) {
        res.status(409).json({ error: 'A Reels render of this pack is running. Wait for it to finish.', code: 'render_busy' });
        return;
      }
      fs.mkdirSync(dir, { recursive: true });
      const target = path.join(dir, 'reel-1080p.mp4');
      fs.writeFileSync(`${target}.tmp`, req.body);
      fs.renameSync(`${target}.tmp`, target);
      const artifact = {
        status: 'completed',
        packId: pack.id,
        outputFile: `${relativeDir}/reel-1080p.mp4`,
        publicUrl: `/${relativeDir}/reel-1080p.mp4`,
        durationSec: pack.production?.plan.durationSec ?? 0,
        falUsed: false,
        falWarnings: [],
        renderedAt: new Date().toISOString(),
        durationMs: 0,
        external: true,
      };
      db.saveRenderArtifact(pack.id, 'reels', artifact);
      res.json(artifact);
    },
  );

  app.post('/api/gemini/trend-ideas', async (req: Request, res: Response) => {
    const brandId = typeof req.body?.brandId === 'string' ? req.body.brandId : '';
    const brand = brandId ? db.getBrand(brandId) : null;
    if (!brand) {
      res.status(404).json({ error: 'Brand not found.', code: 'brand_not_found' });
      return;
    }
    const keywords = parseTrendKeywords(brand.customMetadata?.trendKeywords);
    if (keywords.length === 0) {
      res.status(400).json({ error: 'Add trend topics to this brand first.', code: 'trend_keywords_missing' });
      return;
    }
    try {
      const ai = aiClient();
      const search = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: buildTrendSearchPrompt(brand, keywords, new Date().toISOString().slice(0, 10)),
        config: { systemInstruction: buildBrandSystemInstruction(brand), tools: [{ googleSearch: {} }] },
      });
      const grounding = search.candidates?.[0]?.groundingMetadata;
      const searchSuggestionsHtml = grounding?.searchEntryPoint?.renderedContent ?? '';
      const windowStart = Date.now() - TREND_WINDOW_DAYS * 24 * 60 * 60 * 1000;
      const usedTopics = db
        .listPacks()
        .filter((pack) => pack.trendSource && Date.parse(pack.createdAt) >= windowStart)
        .map((pack) => pack.trendSource!.topic);
      const items = dropUsedTrendItems(parseTrendItems(search.text ?? '', grounding), usedTopics);
      if (items.length === 0) {
        res.json({ ideas: [], code: 'no_trends', searchSuggestionsHtml });
        return;
      }
      const response = await ai.models.generateContent({
        model: GEMINI_LITE_MODEL,
        contents: buildTrendIdeasPrompt(items),
        config: {
          systemInstruction: buildBrandSystemInstruction(brand),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              ideas: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    angle: { type: Type.STRING, enum: [...POST_ANGLES] },
                    core: { type: Type.STRING },
                    item: { type: Type.INTEGER },
                  },
                  required: ['angle', 'core', 'item'],
                },
              },
            },
            required: ['ideas'],
          },
        },
      });
      let raw: unknown = {};
      try {
        raw = JSON.parse((response.text ?? '').trim() || '{}');
      } catch {
        raw = {};
      }
      const ideas = parseTrendIdeasResponse(raw, items);
      if (ideas.length === 0) {
        res.status(502).json({ error: 'Gemini returned no usable trend ideas. Please try again.' });
        return;
      }
      res.json({ ideas, searchSuggestionsHtml });
    } catch (err) {
      // ponytail: matched on the error text; the exact free-tier wording is unconfirmed until a real call.
      if (err instanceof Error && /google[_ ]?search|grounding/i.test(err.message)) {
        res.status(400).json({ error: 'Google search grounding needs a paid-tier Gemini API key.', code: 'grounding_unavailable' });
        return;
      }
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/gemini/sharpen', async (req: Request, res: Response) => {
    try {
      const { brand, platform, pack } = req.body as {
        brand?: BrandProfile;
        platform?: PlatformTab;
        pack?: ContentPack;
      };

      if (!brand || !platform || !pack) {
        res.status(400).json({ error: 'Missing brand, platform, or content pack.' });
        return;
      }

      // Deterministic zero-cost pre-cleanup for X posts: move URLs before calling Gemini.
      // If moving links resolves all guardrail issues, skip the LLM call completely ($0).
      let effectivePack = pack;
      if (platform === 'x' && pack.xPost) {
        const before = evaluatePackGuardrails(pack, brand.forbiddenWords);
        if (before.hasLinkInMainXPost) {
          const { xPost: cleanedXPost } = extractAndMoveXLinks(pack.xPost);
          const candidatePack: ContentPack = { ...pack, xPost: cleanedXPost };
          const after = evaluatePackGuardrails(candidatePack, brand.forbiddenWords);
          if (
            after.forbiddenMatches.length === 0 &&
            !after.isXOverLimit &&
            after.xThreadOverLimitIndices.length === 0
          ) {
            res.json({ xPost: cleanedXPost });
            return;
          }
          effectivePack = candidatePack;
        }
      }

      const ai = getAiClient();
      const systemInstruction = `${buildBrandSystemInstruction(brand)}

ADDITIONAL SHARPENING DIRECTIVE:
Rewrite the provided ${platform} draft to eliminate every forbidden word, strip AI clichés, tighten sentences, and sound unmistakably like this brand's own voice. For X, remove any external URLs from the main post and relocate them to \`bioOrReplyNote\`. For Reels, tighten the voiceover so total spoken words stay between 55 and 75 words (20–30 seconds).
${buildPromoRestriction(pack.angle)}`;

      const formats: FormatSelection = {
        xPost: platform === 'x',
        carousel: platform === 'carousel',
        reels: platform === 'reels',
      };

      const targetPayload =
        platform === 'x'
          ? effectivePack.xPost
          : platform === 'carousel'
            ? effectivePack.carousel
            : effectivePack.reels;

      const responseSchema = buildPackResponseSchema(formats);

      const response = await ai.models.generateContent({
        model: GEMINI_LITE_MODEL,
        contents: `CURRENT ${platform.toUpperCase()} DRAFT JSON:\n${JSON.stringify(targetPayload, null, 2)}\n\nRewrite and sharpen strictly in JSON matching the schema.`,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema,
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('Gemini returned an empty response while sharpening.');
      }

      const parsed = JSON.parse(rawText);
      const result: Partial<Pick<ContentPack, 'xPost' | 'carousel' | 'reels'>> = {};

      if (platform === 'x' && parsed.xPost) {
        result.xPost = parsed.xPost;
      }
      if (platform === 'carousel' && parsed.carousel) {
        const rawSlides = Array.isArray(parsed.carousel.slides) ? parsed.carousel.slides : [];
        result.carousel = {
          caption: String(parsed.carousel.caption ?? ''),
          slides: mergeSharpenedSlides(pack.carousel?.slides ?? [], rawSlides),
        };
      }
      if (platform === 'reels' && parsed.reels) {
        result.reels = {
          hookTitle: String(parsed.reels.hookTitle ?? pack.reels?.hookTitle ?? ''),
          ttsModel: 'fal-ai/elevenlabs/tts/eleven-v3',
          ttsVoiceLabel: 'fal-ai/elevenlabs/tts/eleven-v3',
          caption: String(parsed.reels.caption ?? ''),
          aspectRatio: '9:16',
          targetDurationSec: Number(parsed.reels.targetDurationSec ?? 25),
          ...(pack.reels?.captionPosition ? { captionPosition: pack.reels.captionPosition } : {}),
          scenes: (parsed.reels.scenes ?? []).map(
            (scene: Record<string, unknown>, idx: number) => ({
              id: pack.reels?.scenes[idx]?.id ?? `scene-sharp-${Date.now()}-${idx + 1}`,
              sceneNumber: idx + 1,
              startSec: Number(scene.startSec ?? idx * 6),
              endSec: Number(scene.endSec ?? (idx + 1) * 6),
              type: scene.type || 'kinetic_typography',
              onScreenText: String(scene.onScreenText ?? ''),
              voiceover: String(scene.voiceover ?? ''),
              visualPrompt: scene.visualPrompt ? String(scene.visualPrompt) : undefined,
            }),
          ),
        };
      }

      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/gemini/review', async (req: Request, res: Response) => {
    try {
      const { brand, pack } = req.body as { brand?: BrandProfile; pack?: ContentPack };
      if (!brand || !pack) {
        res.status(400).json({ error: 'Brand profile and content pack are required for review.' });
        return;
      }
      const packText = buildPackReviewText(pack);
      if (!packText) {
        res.json({ issues: [] });
        return;
      }
      const reviewPrompt = buildReviewPrompt({
        voiceMarkdown: brand.voiceMarkdown,
        examplePosts: brand.examplePosts,
        sourceInput: pack.sourceInput,
        packText,
        language: brand.outputLanguage,
      });
      const runReview = async () => {
        const response = await getAiClient().models.generateContent({
          model: GEMINI_MODEL,
          contents: reviewPrompt,
          config: {
            temperature: 0,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                issues: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      kind: { type: Type.STRING, enum: ['typo', 'unsupported'] },
                      location: { type: Type.STRING },
                      quote: { type: Type.STRING },
                      suggestion: { type: Type.STRING },
                    },
                    required: ['kind', 'location', 'quote', 'suggestion'],
                  },
                },
              },
              required: ['issues'],
            },
          },
        });
        return parseReviewResponse(JSON.parse((response.text ?? '').trim() || '{}'));
      };
      let passes: ReviewIssue[][];
      try {
        passes = await Promise.all([runReview(), runReview()]);
      } catch (err) {
        if (err instanceof SyntaxError) {
          res.status(502).json({ error: 'Gemini returned an unreadable review. Please try again.' });
          return;
        }
        throw err;
      }
      res.json({ issues: mergeReviewIssues(passes[0], passes[1]) });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/gemini/hooks', async (req: Request, res: Response) => {
    try {
      const { brand, platform, pack } = req.body as {
        brand?: BrandProfile;
        platform?: 'x' | 'reels' | 'carousel';
        pack?: ContentPack;
      };

      if (!brand || (platform !== 'x' && platform !== 'reels' && platform !== 'carousel') || !pack) {
        res.status(400).json({ error: 'Missing brand, supported platform (x | reels | carousel), or content pack.' });
        return;
      }
      if (platform === 'carousel' && !pack.carousel?.slides.length) {
        res.status(400).json({ error: 'This content pack has no carousel slides.' });
        return;
      }

      const ai = getAiClient();
      const platformRules = buildHookPlatformRules(platform);

      const systemInstruction = `${buildBrandSystemInstruction(brand)}

HOOK VARIATIONS TASK:
Produce exactly 3 distinct hooks covering these 3 angles (one per angle, in order):
1. "contrarian": sharp counter-intuitive angle that challenges conventional wisdom.
2. "metric": concrete number, delta, or hard constraint-first opening.
3. "story": brief, grounded field observation from the brand's audience.

${platformRules}
- Every word must strictly follow the brand outputLanguage (${brand.outputLanguage}) and contain ZERO forbidden words.
${buildPromoRestriction(pack.angle)}`;

      const hookResponseSchema = {
        type: Type.OBJECT,
        properties: {
          hooks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                angle: {
                  type: Type.STRING,
                  enum: ['contrarian', 'metric', 'story'],
                },
                text: {
                  type: Type.STRING,
                  description:
                    platform === 'x'
                      ? 'Complete drop-in main X post under 270 characters with zero URLs.'
                      : platform === 'reels'
                        ? 'Sharp 4–10 word on-screen kinetic text for Reels Scene 1.'
                        : 'Instagram carousel cover headline, 3–6 words, max 40 characters.',
                },
                voiceover: {
                  type: Type.STRING,
                  description:
                    platform === 'reels'
                      ? 'Spoken opening voiceover for Reels Scene 1 (10–22 words).'
                      : 'Empty string for X posts.',
                },
                rationale: {
                  type: Type.STRING,
                  description: 'Concise 1-sentence editorial note explaining why this angle works.',
                },
              },
              required:
                platform === 'reels'
                  ? ['angle', 'text', 'voiceover', 'rationale']
                  : ['angle', 'text', 'rationale'],
            },
          },
        },
        required: ['hooks'],
      };

      const contextPayload = {
        title: pack.title,
        sourceInput: pack.sourceInput,
        currentDraft:
          platform === 'x'
            ? pack.xPost
            : platform === 'reels'
              ? pack.reels?.scenes[0] ?? pack.reels
              : (() => {
                  const slides = pack.carousel?.slides ?? [];
                  const cover = slides.find((s) => s.role === 'cover') ?? slides[0];
                  return { headline: cover?.headline, body: cover?.body };
                })(),
      };

      const response = await ai.models.generateContent({
        model: GEMINI_LITE_MODEL,
        contents: `CONTENT PACK CONTEXT:\n${JSON.stringify(contextPayload, null, 2)}\n\nReturn exactly 3 hook variations (contrarian, metric, story) in JSON matching the schema.`,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: hookResponseSchema,
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('Gemini returned an empty response while generating hooks.');
      }

      const parsed = JSON.parse(rawText);
      const rawHooks = Array.isArray(parsed.hooks) ? parsed.hooks : [];
      const fallbackAngles = ['contrarian', 'metric', 'story'] as const;

      const hooks = rawHooks.slice(0, 3).map((item: Record<string, unknown>, idx: number) => ({
        angle:
          item.angle === 'contrarian' || item.angle === 'metric' || item.angle === 'story'
            ? item.angle
            : fallbackAngles[idx % 3],
        text: String(item.text ?? '').trim(),
        voiceover:
          platform === 'reels' && typeof item.voiceover === 'string' && item.voiceover.trim()
            ? item.voiceover.trim()
            : undefined,
        rationale: String(item.rationale ?? '').trim(),
      }));

      res.json({ hooks });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  return app;
}

async function startServer() {
  const db = createBrandDb();
  const stopBackups = startDailyBackups(db, DEFAULT_BACKUP_DIR);
  const telegramBridge = createTelegramBridge({
    db,
    generatePack: createPackGenerator(db),
  });
  telegramBridge.start();

  const handleShutdown = () => {
    stopBackups();
    telegramBridge.stop();
    db.close();
    void closeSharedBrowser().finally(() => {
      process.exit(0);
    });
  };
  process.once('SIGINT', handleShutdown);
  process.once('SIGTERM', handleShutdown);

  // Zernio publishes on its side while the Mac may be off; on start and hourly, mirror what happened.
  const syncPublished = () => {
    const client = zernioClientFromEnv();
    if (!client) return;
    syncRemotePosts(db, client).catch((err) => console.warn('Zernio status sync failed.', err));
  };
  syncPublished();
  setInterval(syncPublished, 60 * 60 * 1000).unref();

  // Hourly: drop YouTube data past its retention and daily suggestions older than 30 days; once a local day check followed channels.
  const discoverHousekeeping = () => {
    try {
      const result = runYoutubeRetention(db, DEFAULT_BACKUP_DIR);
      if (result.backupFile) console.log(`Database backup written to ${path.relative(process.cwd(), result.backupFile)}`);
      if (result.packsCleared) console.log(`Cleared YouTube view counts older than 30 days from ${result.packsCleared} pack(s).`);
    } catch (err) {
      console.warn('YouTube data clean-up failed.', err);
    }
    db.purgeDailySuggestions(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
    const key = process.env.YOUTUBE_API_KEY;
    if (key && followCheckDue(db, new Date())) {
      runFollowCheck(db, key).catch((err) => console.warn('Discover follow check failed.', err));
    }
  };
  discoverHousekeeping();
  setInterval(discoverHousekeeping, 60 * 60 * 1000).unref();

  await mountFrontendAndListen(
    createApp({ db, rootDir: process.cwd(), backupDir: DEFAULT_BACKUP_DIR, telegramBridge }),
  );
}

function resolveCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  return inline ? inline.slice(prefix.length) : undefined;
}

function resolvePort(): number {
  const cliPort = Number(resolveCliArg('--port'));
  if (Number.isFinite(cliPort) && cliPort > 0) {
    return cliPort;
  }
  const envPort = Number(process.env.PORT);
  if (Number.isFinite(envPort) && envPort > 0) {
    return envPort;
  }
  return 3000;
}

function resolveHost(): string {
  return resolveCliArg('--host') || process.env.HOST || '127.0.0.1';
}

async function mountFrontendAndListen(app: express.Express) {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const port = resolvePort();
  const host = resolveHost();
  app.listen(port, host, () => {
    console.log(`Squadpost server running on http://${host}:${port}`);
  });
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === __filename) {
  startServer().catch((err) => {
    console.error('Failed to start Squadpost server:', err);
    process.exit(1);
  });
}
