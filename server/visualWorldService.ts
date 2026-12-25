import fs from 'node:fs';
import path from 'node:path';
import { Type, type GoogleGenAI } from '@google/genai';
import type { BrandProfile, VisualWorld, WorldAsset, WorldAssetKind } from '../src/types/content.ts';
import {
  buildImageCheckPrompt,
  buildWorldImagePrompt,
  parseImageCheck,
  parseVisualWorldDraft,
  VISUAL_FAMILIES,
  type ImageCheck,
} from '../src/utils/visualWorld.ts';

export type GenAiLike = Pick<GoogleGenAI, 'models'>;

export const PLATE_COUNT = 8;
// Read at call time: server.ts loads .env.local only after its imports (this module) have run.
const defaultCheckModel = () => process.env.GEMINI_LITE_MODEL?.trim() || 'gemini-3.5-flash-lite';

export async function draftVisualWorld(ai: GenAiLike, model: string, brand: BrandProfile): Promise<VisualWorld> {
  const response = await ai.models.generateContent({
    model,
    contents: [
      `You are the art director for "${brand.name}".`,
      `Niche: ${brand.niche}`,
      `Audience: ${brand.targetAudience}`,
      `Brand colors: background ${brand.visualKit.bgColor}, surface ${brand.visualKit.surfaceColor}, text ${brand.visualKit.textColor}, accent ${brand.visualKit.accentColor}.`,
      `Voice guide:\n${brand.voiceMarkdown.slice(0, 1500)}`,
      `Choose ONE visual family that makes this brand's social posts look distinctive to its audience:`,
      `- cinematic-3d: 3D rendered hero object/mascot in a dramatic scene (launches, tech, bold B2C)`,
      `- tactile-craft: handmade paper/clay/fabric objects with real texture and soft light (lifestyle, astrology, calm brands)`,
      `- editorial-photo: realistic documentary photography of places, objects and details, never staged people (real estate, services, B2B)`,
      `- typographic: no imagery, precise typography and data blocks (developer tools, technical products)`,
      `Then define a single recurring motif, materials, lighting and a palette derived from the brand colors. Write all fields in English.`,
    ].join('\n'),
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          family: { type: Type.STRING, enum: VISUAL_FAMILIES },
          motif: { type: Type.STRING },
          materials: { type: Type.STRING },
          lighting: { type: Type.STRING },
          palette: { type: Type.STRING },
          peopleRule: { type: Type.STRING, enum: ['none', 'no-faces', 'allowed'] },
          allowScreens: { type: Type.BOOLEAN },
        },
        required: ['family', 'motif', 'materials', 'lighting', 'palette', 'peopleRule', 'allowScreens'],
      },
    },
  });
  let raw: unknown = null;
  try {
    raw = JSON.parse((response.text ?? '').trim());
  } catch {
    raw = null;
  }
  const world = parseVisualWorldDraft(raw);
  if (!world) throw new Error('Gemini returned an invalid visual world draft.');
  // AI people are what audiences spot as stock imagery first; photo worlds start without them.
  return world.family === 'editorial-photo' ? { ...world, peopleRule: 'none' } : world;
}

export function referencePathsFor(world: VisualWorld): string[] {
  return world.library.filter((a) => a.kind === 'sample').slice(0, 2).map((a) => a.mediaPath);
}

export async function generateWorldImage(
  ai: GenAiLike,
  model: string,
  params: { prompt: string; referencePaths: string[]; rootDir: string; aspectRatio: '3:4' },
): Promise<{ data: Buffer; mimeType: string }> {
  const rendersRoot = path.resolve(params.rootDir, 'renders') + path.sep;
  const refParts = params.referencePaths
    .map((rel) => path.resolve(params.rootDir, rel))
    .filter((abs) => abs.startsWith(rendersRoot) && fs.existsSync(abs))
    .map((abs) => ({
      inlineData: {
        data: fs.readFileSync(abs).toString('base64'),
        mimeType: abs.endsWith('.png') ? 'image/png' : abs.endsWith('.webp') ? 'image/webp' : 'image/jpeg',
      },
    }));
  const response = await ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts: [...refParts, { text: params.prompt }] }],
    config: {
      responseModalities: ['IMAGE'],
      imageConfig: { aspectRatio: params.aspectRatio, imageSize: '1K' },
    },
  });
  const parts = response.candidates?.[0]?.content?.parts ?? [];
  const image = parts.find((p) => p.inlineData?.data);
  if (!image?.inlineData?.data) throw new Error('Gemini did not return an image.');
  return {
    data: Buffer.from(image.inlineData.data, 'base64'),
    mimeType: image.inlineData.mimeType || 'image/png',
  };
}

type GeneratedImage = { data: Buffer; mimeType: string };

export async function checkWorldImage(
  ai: GenAiLike,
  model: string,
  image: GeneratedImage,
  world: VisualWorld,
): Promise<ImageCheck | null> {
  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { data: image.data.toString('base64'), mimeType: image.mimeType } },
          { text: buildImageCheckPrompt(world) },
        ],
      },
    ],
    config: {
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: { ok: { type: Type.BOOLEAN }, problems: { type: Type.ARRAY, items: { type: Type.STRING } } },
        required: ['ok', 'problems'],
      },
    },
  });
  return parseImageCheck(JSON.parse((response.text ?? '').trim() || '{}'));
}

// A failed or unreadable check passes the image: the check must never block generation.
export async function produceCheckedImage(deps: {
  generate: () => Promise<GeneratedImage>;
  check: (image: GeneratedImage) => Promise<ImageCheck | null>;
}): Promise<{ image: GeneratedImage; qaIssues?: string[] }> {
  const inspect = (image: GeneratedImage) => deps.check(image).catch(() => null);
  const first = await deps.generate();
  const firstCheck = await inspect(first);
  if (!firstCheck || firstCheck.ok) return { image: first };
  let second: GeneratedImage;
  try {
    second = await deps.generate();
  } catch {
    return { image: first, qaIssues: firstCheck.problems };
  }
  const secondCheck = await inspect(second);
  return !secondCheck || secondCheck.ok ? { image: second } : { image: second, qaIssues: secondCheck.problems };
}

export function worldAssetDir(brandId: string): string {
  return path.join('renders', `brand-${brandId.replace(/[^a-z0-9-]+/gi, '-').toLowerCase().slice(0, 40)}`);
}

export function saveWorldAsset(params: {
  rootDir: string;
  brandId: string;
  kind: WorldAssetKind;
  image: { data: Buffer; mimeType: string };
  description: string;
  qaIssues?: string[];
}): WorldAsset {
  const ext = params.image.mimeType.includes('png') ? '.png' : params.image.mimeType.includes('webp') ? '.webp' : '.jpg';
  const id = `${params.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const relDir = path.join(worldAssetDir(params.brandId), 'world');
  fs.mkdirSync(path.resolve(params.rootDir, relDir), { recursive: true });
  const mediaPath = path.join(relDir, `${id}${ext}`);
  fs.writeFileSync(path.resolve(params.rootDir, mediaPath), params.image.data);
  return {
    id,
    kind: params.kind,
    mediaPath,
    mediaPublicUrl: `/${mediaPath.split(path.sep).join('/')}`,
    description: params.description,
    ...(params.qaIssues?.length ? { qaIssues: params.qaIssues } : {}),
  };
}

async function renderAssets(
  ai: GenAiLike,
  imageModel: string,
  brand: BrandProfile,
  world: VisualWorld,
  rootDir: string,
  kind: WorldAssetKind,
  scenes: string[],
  options: { checkModel?: string; framing?: 'hero' | 'detail' } = {},
): Promise<WorldAsset[]> {
  const references = kind === 'sample' ? [] : referencePathsFor(world);
  const role = kind === 'plate' ? 'background' : (options.framing ?? 'hero');
  const results = await Promise.allSettled(
    scenes.map(async (scene) => {
      const prompt = buildWorldImagePrompt({
        world,
        scene,
        brandName: brand.name,
        niche: brand.niche,
        hasReferences: references.length > 0,
        role,
      });
      const { image, qaIssues } = await produceCheckedImage({
        generate: () => generateWorldImage(ai, imageModel, { prompt, referencePaths: references, rootDir, aspectRatio: '3:4' }),
        check: (candidate) => checkWorldImage(ai, options.checkModel ?? defaultCheckModel(), candidate, world),
      });
      return saveWorldAsset({ rootDir, brandId: brand.id, kind, image, description: scene, qaIssues });
    }),
  );
  const assets: WorldAsset[] = [];
  const errors: unknown[] = [];
  for (const r of results) {
    if (r.status === 'fulfilled') assets.push(r.value);
    else {
      console.warn('World image generation failed:', r.reason);
      errors.push(r.reason);
    }
  }
  if (assets.length === 0) throw errors[0] instanceof Error ? errors[0] : new Error('No world images could be generated.');
  return assets;
}

export async function generateWorldSamples(
  ai: GenAiLike,
  imageModel: string,
  brand: BrandProfile,
  world: VisualWorld,
  rootDir: string,
): Promise<WorldAsset[]> {
  const scenes = [
    `Signature hero shot of ${world.motif}.`,
    `Wide establishing scene that places ${world.motif} in its world.`,
    `Close-up detail of ${world.motif} with generous empty space.`,
  ];
  return renderAssets(ai, imageModel, brand, world, rootDir, 'sample', scenes);
}

export async function generateWorldPlates(
  ai: GenAiLike,
  textModel: string,
  imageModel: string,
  brand: BrandProfile,
  world: VisualWorld,
  rootDir: string,
  options: { count?: number; avoid?: string[] } = {},
): Promise<WorldAsset[]> {
  const count = options.count ?? PLATE_COUNT;
  const avoid = (options.avoid ?? []).filter(Boolean);
  const response = await ai.models.generateContent({
    model: textModel,
    contents: [
      `Brand "${brand.name}" (${brand.niche}). Visual world motif: ${world.motif}; materials: ${world.materials}; lighting: ${world.lighting}; palette: ${world.palette}.`,
      `Write ${count} distinct background plate descriptions (1 sentence each, English) for social post slides.`,
      `Each plate is mostly calm, empty surface or backdrop with a small variation of the motif or its world, leaving large empty areas for text. Vary angle, scale and setting.`,
      avoid.length > 0
        ? `These plates already exist; every new plate must differ clearly in subject, angle and setting:\n${avoid.map((d) => `- ${d}`).join('\n')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n'),
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: { plates: { type: Type.ARRAY, items: { type: Type.STRING } } },
        required: ['plates'],
      },
    },
  });
  let plates: string[] = [];
  try {
    const parsed = JSON.parse((response.text ?? '').trim()) as { plates?: unknown };
    plates = Array.isArray(parsed.plates)
      ? parsed.plates.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).slice(0, count)
      : [];
  } catch {
    plates = [];
  }
  if (plates.length === 0) throw new Error('Gemini returned no plate descriptions.');
  return renderAssets(ai, imageModel, brand, world, rootDir, 'plate', plates);
}

export async function generateSceneAsset(
  ai: GenAiLike,
  imageModel: string,
  brand: BrandProfile,
  world: VisualWorld,
  scene: string,
  rootDir: string,
  framing: 'hero' | 'detail' = 'hero',
): Promise<WorldAsset> {
  const [asset] = await renderAssets(ai, imageModel, brand, world, rootDir, 'scene', [scene], { framing });
  return asset;
}
