import type {
  BrandProfile,
  ContentPack,
  RenderAuditFinding,
  VisualArchetype,
  VisualProofFields,
} from '../types/content';
import { calculateReelsTiming, slugifyFilename } from '../utils/contentGuardrails';

/**
 * RenderAdapter — Local Render Worker Bridge (Playwright + FFmpeg + fal.ai)
 *
 * Builds deterministic worker payloads AND invokes the local Express render routes:
 *  - POST /api/render/carousel -> Playwright Chrome 1080x1350 JPEG carousel renderer ($0)
 *  - POST /api/render/reels    -> fal.ai pay-per-use TTS/B-roll + Playwright/FFmpeg 1080x1920 MP4
 *  - GET  /api/render/artifacts/:packId -> Persisted render outputs from SQLite
 */

export interface PlaywrightCarouselJob {
  engine: 'playwright-chromium';
  outputFormat: 'jpeg';
  viewport: { width: 1080; height: 1350 };
  template: BrandProfile['visualKit']['carouselTemplate'];
  visualKit: BrandProfile['visualKit'];
  slides: NonNullable<ContentPack['carousel']>['slides'];
  outputDir: string;
}

export interface FalMediaTask {
  sceneNumber: number;
  provider: 'fal.ai';
  endpoint: string;
  input: Record<string, unknown>;
}

export interface RemotionReelsJob {
  engine: 'remotion-ffmpeg';
  compositionId: 'SquadpostReel9x16';
  resolution: { width: 1080; height: 1920 };
  fps: 30;
  estimatedDurationSec: number;
  captionPosition: 'bottom' | 'center';
  ttsModel: string;
  falTasks: FalMediaTask[];
  scenes: NonNullable<ContentPack['reels']>['scenes'];
  visualKit: BrandProfile['visualKit'];
  outputFile: string;
}

export interface WorkerRenderPayload {
  schemaVersion: '1.0.0';
  generatedAt: string;
  packId: string;
  brand: {
    id: string;
    name: string;
    outputLanguage: BrandProfile['outputLanguage'];
    accentColor: string;
  };
  playwrightCarouselJob: PlaywrightCarouselJob | null;
  remotionReelsJob: RemotionReelsJob | null;
}

export interface RenderCapabilities {
  chromeAvailable: boolean;
  chromePath: string | null;
  ffmpegAvailable: boolean;
  ffmpegPath: string | null;
  falConfigured: boolean;
}

export interface CarouselRenderResult {
  status: 'completed';
  packId: string;
  outputDir: string;
  files: string[];
  publicUrls: string[];
  slideCount: number;
  audit: RenderAuditFinding[];
  renderedAt: string;
  durationMs: number;
}

export interface ReelsRenderResult {
  status: 'completed';
  packId: string;
  outputFile: string;
  publicUrl: string;
  durationSec: number;
  falUsed: boolean;
  falWarnings: string[];
  usedAssetIds?: string[];
  renderedAt: string;
  durationMs: number;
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
  posterCopy?: VisualProofFields;
  audit: RenderAuditFinding[];
  renderedAt: string;
  durationMs: number;
}

export interface PackRenderArtifacts {
  carousel: CarouselRenderResult | null;
  reels: ReelsRenderResult | null;
}

export interface RenderAdapter {
  mode: 'mock-preview' | 'local-worker';
  buildWorkerPayload(pack: ContentPack, brand: BrandProfile): WorkerRenderPayload;
  getCapabilities(): Promise<RenderCapabilities>;
  renderCarousel(pack: ContentPack, brand: BrandProfile): Promise<CarouselRenderResult>;
  renderReels(
    pack: ContentPack,
    brand: BrandProfile,
    options?: { includeFal?: boolean },
  ): Promise<ReelsRenderResult>;
  renderXCard(
    pack: ContentPack,
    brand: BrandProfile,
    options?: { aspectRatio?: '16:9' | '1:1'; style?: VisualArchetype },
  ): Promise<XCardRenderResult>;
  getPackRenderArtifacts(packId: string): Promise<PackRenderArtifacts>;
  listAllRenderArtifacts(): Promise<Record<string, PackRenderArtifacts>>;
  openRenderFolder(relativePath: string): Promise<void>;
  uploadSceneMedia(file: File): Promise<{ mediaPath: string; mediaPublicUrl: string }>;
}

export function buildWorkerRenderPayload(
  pack: ContentPack,
  brand: BrandProfile,
): WorkerRenderPayload {
  // The pack id keeps folders apart: the title slug is cut at 48 characters and titles can repeat.
  const slug = `${slugifyFilename(`${brand.name}-${pack.title}`)}-${slugifyFilename(pack.id)}`;

  const playwrightCarouselJob: PlaywrightCarouselJob | null = pack.carousel
    ? {
        engine: 'playwright-chromium',
        outputFormat: 'jpeg',
        viewport: { width: 1080, height: 1350 },
        template: brand.visualKit.carouselTemplate,
        visualKit: brand.visualKit,
        slides: pack.carousel.slides,
        outputDir: `renders/${brand.id}/${slug}/carousel`,
      }
    : null;

  let remotionReelsJob: RemotionReelsJob | null = null;
  if (pack.reels) {
    const timing = calculateReelsTiming(pack.reels.scenes);
    const persona = brand.storyPersona?.enabled ? brand.storyPersona : undefined;
    const mainLook = persona ? brand.cast?.[0]?.look : undefined;
    const mainRefPath = persona ? brand.cast?.[0]?.references[0]?.path : undefined;
    const falTasks: FalMediaTask[] = [
      {
        sceneNumber: 0,
        provider: 'fal.ai',
        endpoint: pack.reels.ttsModel || 'fal-ai/elevenlabs/tts/eleven-v3',
        input: {
          text: pack.reels.scenes.map((s) => s.voiceover).join(' '),
          language: brand.outputLanguage,
          ...(persona?.ttsVoiceId ? { voice: persona.ttsVoiceId } : {}),
        },
      },
      ...pack.reels.scenes
        .filter((scene) => scene.type === 'ai_broll_hook' && scene.visualPrompt)
        .map((scene) => ({
          sceneNumber: scene.sceneNumber,
          provider: 'fal.ai' as const,
          endpoint: 'fal-ai/wan/v3/text-to-video',
          input: {
            prompt: mainLook
              ? `${mainLook}. ${scene.visualPrompt}`
              : scene.visualPrompt,
            aspect_ratio: '9:16',
            duration_sec: Math.max(3, Math.min(5, scene.endSec - scene.startSec)),
            ...(mainRefPath ? { reference_image_path: mainRefPath } : {}),
          },
        })),
    ];

    remotionReelsJob = {
      engine: 'remotion-ffmpeg',
      compositionId: 'SquadpostReel9x16',
      resolution: { width: 1080, height: 1920 },
      fps: 30,
      estimatedDurationSec: timing.estimatedSeconds,
      captionPosition: pack.reels.captionPosition ?? 'center',
      ttsModel: pack.reels.ttsModel || 'fal-ai/elevenlabs/tts/eleven-v3',
      falTasks,
      scenes: pack.reels.scenes,
      visualKit: brand.visualKit,
      outputFile: `renders/${brand.id}/${slug}/reel-1080p.mp4`,
    };
  }

  return {
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    packId: pack.id,
    brand: {
      id: brand.id,
      name: brand.name,
      outputLanguage: brand.outputLanguage,
      accentColor: brand.accentColor,
    },
    playwrightCarouselJob,
    remotionReelsJob,
  };
}

async function requestRenderJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = `Render worker error (${response.status})`;
    try {
      const data = (await response.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // ignore non-JSON body
    }
    throw Object.assign(new Error(message), { status: response.status });
  }

  return (await response.json()) as T;
}

export const renderAdapter: RenderAdapter = {
  mode: 'local-worker',
  buildWorkerPayload: buildWorkerRenderPayload,

  async getCapabilities(): Promise<RenderCapabilities> {
    return requestRenderJson<RenderCapabilities>('/api/render/capabilities');
  },

  async renderCarousel(pack: ContentPack, brand: BrandProfile): Promise<CarouselRenderResult> {
    return requestRenderJson<CarouselRenderResult>('/api/render/carousel', {
      method: 'POST',
      body: JSON.stringify({ pack, brand }),
    });
  },

  async renderReels(
    pack: ContentPack,
    brand: BrandProfile,
    options?: { includeFal?: boolean },
  ): Promise<ReelsRenderResult> {
    return requestRenderJson<ReelsRenderResult>('/api/render/reels', {
      method: 'POST',
      body: JSON.stringify({ pack, brand, includeFal: options?.includeFal ?? true }),
    });
  },

  async renderXCard(
    pack: ContentPack,
    brand: BrandProfile,
    options?: { aspectRatio?: '16:9' | '1:1'; style?: VisualArchetype },
  ): Promise<XCardRenderResult> {
    return requestRenderJson<XCardRenderResult>('/api/render/x-card', {
      method: 'POST',
      body: JSON.stringify({
        pack,
        brand,
        aspectRatio: options?.aspectRatio,
        style: options?.style,
      }),
    });
  },

  async getPackRenderArtifacts(packId: string): Promise<PackRenderArtifacts> {
    return requestRenderJson<PackRenderArtifacts>(
      `/api/render/artifacts/${encodeURIComponent(packId)}`,
    );
  },

  async listAllRenderArtifacts(): Promise<Record<string, PackRenderArtifacts>> {
    return requestRenderJson<Record<string, PackRenderArtifacts>>('/api/render/artifacts');
  },

  async openRenderFolder(relativePath: string): Promise<void> {
    await requestRenderJson<{ ok: boolean }>('/api/render/open-folder', {
      method: 'POST',
      body: JSON.stringify({ relativePath }),
    });
  },

  async uploadSceneMedia(file: File): Promise<{ mediaPath: string; mediaPublicUrl: string }> {
    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const raw = typeof reader.result === 'string' ? reader.result : '';
        const comma = raw.indexOf(',');
        resolve(comma >= 0 ? raw.slice(comma + 1) : raw);
      };
      reader.onerror = () => reject(new Error('Failed to read media file.'));
      reader.readAsDataURL(file);
    });
    return requestRenderJson<{ mediaPath: string; mediaPublicUrl: string }>(
      '/api/render/upload-scene-media',
      {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64Data,
        }),
      },
    );
  },
};
