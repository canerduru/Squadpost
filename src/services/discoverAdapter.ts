import type { DiscoverAlert, EpisodeSuggestion, FollowedChannel, PostIdea, SavedItem } from '../types/content';

export interface DiscoverResult {
  videoId: string;
  url: string;
  title: string;
  channelId: string;
  channelTitle: string;
  publishedAt: string;
  durationSec: number;
  views: number | null;
  subscribers: number | null;
  recent: { min: number; max: number; count: number } | null;
}

export interface DiscoverSearchResponse {
  items: DiscoverResult[];
  fetchedAt: string;
  cached: boolean;
  keywords: string[];
  cost: { searches: number; units: number };
}

export interface SavedWithFacts extends SavedItem {
  youtube?: { title: string; channelTitle: string; views: number | null; durationSec: number; publishedAt: string };
}

export type AdaptResult = { kind: 'ideas'; ideas: PostIdea[] } | { kind: 'episodes'; suggestions: EpisodeSuggestion[] };

export async function call<T>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(url, {
    method: init?.method ?? 'GET',
    headers: { 'Content-Type': 'application/json' },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
    throw Object.assign(new Error(payload.error ?? `Discover API error (${response.status})`), { code: payload.code, status: response.status });
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

export const discoverAdapter = {
  search: (body: { brandId: string; query?: string; days: number; regionCode?: string; language?: string; refresh?: boolean }) =>
    call<DiscoverSearchResponse>('/api/discover/search', { method: 'POST', body }),
  listChannels: (brandId: string) => call<FollowedChannel[]>(`/api/discover/channels?brandId=${encodeURIComponent(brandId)}`),
  followChannel: (brandId: string, input: string) => call<FollowedChannel>('/api/discover/channels', { method: 'POST', body: { brandId, input } }),
  unfollowChannel: (brandId: string, channelId: string) =>
    call<void>(`/api/discover/channels/${encodeURIComponent(brandId)}/${encodeURIComponent(channelId)}`, { method: 'DELETE' }),
  listAlerts: () => call<{ alerts: DiscoverAlert[] }>('/api/discover/alerts'),
  checkNow: () => call<{ channels: number; alerts: number }>('/api/discover/check', { method: 'POST', body: {} }),
  listSaved: (brandId: string) =>
    call<{ items: SavedWithFacts[]; fetchedAt?: string; youtubeError?: string }>(`/api/discover/saved?brandId=${encodeURIComponent(brandId)}`),
  save: (body: { brandId: string; url: string; label?: string; note?: string }) => call<SavedItem>('/api/discover/saved', { method: 'POST', body }),
  editSaved: (id: string, body: { label?: string; note?: string }) => call<SavedItem>(`/api/discover/saved/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  removeSaved: (id: string) => call<void>(`/api/discover/saved/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  analyze: (savedId: string) => call<SavedItem>('/api/discover/analyze', { method: 'POST', body: { savedId } }),
  adapt: (savedId: string) => call<AdaptResult>('/api/discover/adapt', { method: 'POST', body: { savedId } }),
};
