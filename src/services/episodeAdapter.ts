import type { EpisodeSuggestion, FlowClip, ReelsBlueprint, ShotPlan } from '../types/content';
import type { ReelsRenderResult } from './renderAdapter';

export interface EpisodePlanRequest {
  brandId: string;
  idea: string;
  continueSeries: boolean;
  needsVoice: boolean;
}

export interface EpisodePlanResponse {
  plan: ShotPlan;
  title: string;
  caption: string;
  reels: ReelsBlueprint;
  clips: FlowClip[];
}

async function request<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(typeof data?.error === 'string' ? data.error : 'Episode request failed.'), {
      code: typeof data?.code === 'string' ? data.code : undefined,
      issues: Array.isArray(data?.issues) ? (data.issues as string[]) : undefined,
    });
  }
  return data as T;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export function planEpisode(body: EpisodePlanRequest): Promise<EpisodePlanResponse> {
  return request<EpisodePlanResponse>('/api/episodes/plan', json(body));
}

export function getEpisodeSuggestions(
  brandId: string,
  refresh: boolean,
): Promise<{ suggestions: EpisodeSuggestion[]; createdAt: string | null; cached: boolean }> {
  return request('/api/episodes/suggestions', json({ brandId, refresh }));
}

export async function describeLook(brandId: string, castId: string): Promise<string> {
  const data = await request<{ look: string }>('/api/episodes/look', json({ brandId, castId }));
  return data.look;
}

export function exportBlender(packId: string): Promise<{ relativeDir: string; exportedAt: string }> {
  return request<{ relativeDir: string; exportedAt: string }>(`/api/episodes/${encodeURIComponent(packId)}/export-blender`, {
    method: 'POST',
  });
}

export function uploadEpisodeVideo(packId: string, file: File): Promise<ReelsRenderResult> {
  return request<ReelsRenderResult>(`/api/episodes/${encodeURIComponent(packId)}/video`, {
    method: 'POST',
    headers: { 'Content-Type': 'video/mp4' },
    body: file,
  });
}
