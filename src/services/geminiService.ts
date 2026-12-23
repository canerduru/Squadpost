import type {
  BrandProfile,
  CarouselContent,
  ContentPack,
  FormatSelection,
  HookVariation,
  PlatformTab,
  PackQuality,
  PostAngle,
  PostIdea,
  ReelsBlueprint,
  WorldAsset,
  XPost,
} from '../types/content';
import type { ReviewIssue } from '../utils/publishReview';

/**
 * GeminiService — Client Bridge to Server-Side `@google/genai` Routes
 *
 * All `@google/genai` calls execute on the Express server (`server.ts`) using
 * `gemini-2.5-flash` with strict JSON `responseSchema`, keeping `GEMINI_API_KEY`
 * strictly server-side.
 */

export interface AudioInputPayload {
  base64Data: string;
  mimeType: string;
  fileName: string;
}

export interface GeneratePackParams {
  brand: BrandProfile;
  formats: FormatSelection;
  textInput?: string;
  audioInput?: AudioInputPayload;
  angle?: PostAngle | 'auto';
}

export interface SharpenPlatformParams {
  brand: BrandProfile;
  platform: PlatformTab;
  pack: ContentPack;
}

export interface GeneratedPackResponse {
  title: string;
  sourceSummary: string;
  xPost?: XPost;
  carousel?: CarouselContent;
  reels?: ReelsBlueprint;
  angle?: PostAngle;
  quality?: PackQuality;
}

export async function generateContentPack(
  params: GeneratePackParams,
): Promise<GeneratedPackResponse> {
  const response = await fetch('/api/gemini/generate-pack', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof data?.error === 'string'
        ? data.error
        : 'Failed to generate content pack from Gemini API.',
    );
  }

  return data as GeneratedPackResponse;
}

export async function generatePostIdeas(brand: BrandProfile): Promise<PostIdea[]> {
  const response = await fetch('/api/gemini/ideas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brand }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof data?.error === 'string' ? data.error : 'Failed to fetch post ideas from Gemini API.',
    );
  }

  return Array.isArray(data?.ideas) ? (data.ideas as PostIdea[]) : [];
}

export interface TrendIdeasResult {
  ideas: PostIdea[];
  code?: string;
  searchSuggestionsHtml: string;
}

export async function generateTrendIdeas(brandId: string): Promise<TrendIdeasResult> {
  const response = await fetch('/api/gemini/trend-ideas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brandId }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(typeof data?.error === 'string' ? data.error : 'Failed to fetch trend ideas.'), {
      code: typeof data?.code === 'string' ? data.code : undefined,
    });
  }
  return {
    ideas: Array.isArray(data?.ideas) ? (data.ideas as PostIdea[]) : [],
    ...(typeof data?.code === 'string' ? { code: data.code } : {}),
    searchSuggestionsHtml: typeof data?.searchSuggestionsHtml === 'string' ? data.searchSuggestionsHtml : '',
  };
}

export async function sharpenPlatformCopy(
  params: SharpenPlatformParams,
): Promise<Partial<Pick<ContentPack, 'xPost' | 'carousel' | 'reels'>>> {
  const response = await fetch('/api/gemini/sharpen', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof data?.error === 'string'
        ? data.error
        : 'Failed to sharpen platform copy.',
    );
  }

  return data as Partial<Pick<ContentPack, 'xPost' | 'carousel' | 'reels'>>;
}

export interface GenerateHooksParams {
  brand: BrandProfile;
  platform: 'x' | 'reels' | 'carousel';
  pack: ContentPack;
}

export async function generateHookVariations(
  params: GenerateHooksParams,
): Promise<HookVariation[]> {
  const response = await fetch('/api/gemini/hooks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof data?.error === 'string'
        ? data.error
        : 'Failed to generate hook variations.',
    );
  }

  return Array.isArray(data?.hooks) ? (data.hooks as HookVariation[]) : [];
}

export async function reviewPack(brand: BrandProfile, pack: ContentPack): Promise<ReviewIssue[]> {
  const response = await fetch('/api/gemini/review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brand, pack }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Failed to review the content pack.');
  }
  return Array.isArray(data?.issues) ? (data.issues as ReviewIssue[]) : [];
}

export interface GenerateBrandImageParams {
  brand: BrandProfile;
  prompt?: string;
  contextText?: string;
  aspectRatio?: '16:9' | '1:1' | '4:5' | '9:16';
  target: 'x' | 'carousel' | 'reels';
}

export interface GeneratedBrandImageResult {
  mediaPath: string;
  mediaPublicUrl: string;
  promptUsed: string;
  model: string;
}

export async function generateBrandImage(
  params: GenerateBrandImageParams,
): Promise<GeneratedBrandImageResult> {
  const response = await fetch('/api/gemini/generate-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof data?.error === 'string' ? data.error : 'Failed to generate image with Gemini.',
    );
  }

  return data as GeneratedBrandImageResult;
}

export async function fileToAudioPayload(
  blob: Blob,
  fileName: string,
): Promise<AudioInputPayload> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      const base64Data = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      if (!base64Data) {
        reject(new Error('Could not encode audio data.'));
        return;
      }
      resolve({
        base64Data,
        mimeType: blob.type || 'audio/webm',
        fileName,
      });
    };
    reader.onerror = () => reject(new Error('Failed to read audio file.'));
    reader.readAsDataURL(blob);
  });
}

async function postWorld<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Visual world request failed.');
  }
  return data as T;
}

export const draftVisualWorld = (brandId: string) =>
  postWorld<{ brand: BrandProfile }>('/api/visual-world/draft', { brandId });

export const regenerateWorldSamples = (brandId: string) =>
  postWorld<{ brand: BrandProfile }>('/api/visual-world/samples', { brandId });

export const completeWorldPlates = (brandId: string) =>
  postWorld<{ brand: BrandProfile; requested: number; generated: number }>('/api/visual-world/plates/complete', {
    brandId,
  });

export const approveVisualWorld = (brandId: string) =>
  postWorld<{ brand: BrandProfile }>('/api/visual-world/approve', { brandId });

export const generateWorldScene = (brandId: string, scene: string, framing: 'hero' | 'detail' = 'hero') =>
  postWorld<{ asset: WorldAsset }>('/api/visual-world/scene', { brandId, scene, framing });
