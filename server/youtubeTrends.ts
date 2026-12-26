import { SHORTS_MAX_SEC, type ShortCandidate } from '../src/utils/trendScore.ts';

export class YouTubeQuotaError extends Error {}
export class YouTubeKeyError extends Error {}
export class YouTubeNotFoundError extends Error {}

const API = 'https://www.googleapis.com/youtube/v3';

export function parseIsoDuration(value: string): number {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value);
  if (!match) return 0;
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
}

interface QuotaProbe {
  error?: { status?: string; message?: string; errors?: Array<{ reason?: string }> };
}

async function getJson<T>(fetchImpl: typeof fetch, path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`${API}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(30_000) }).catch(() => {
    throw new Error('youtube_network');
  });
  if (response.ok) return (await response.json()) as T;
  if (response.status === 403) {
    const body = (await response.json().catch(() => ({}))) as QuotaProbe;
    const quota =
      body.error?.errors?.some((e) => e.reason === 'quotaExceeded') ||
      /quota/i.test(`${body.error?.status ?? ''} ${body.error?.message ?? ''}`);
    if (quota) throw new YouTubeQuotaError('youtube_quota_exceeded');
    throw new YouTubeKeyError('youtube_key_invalid');
  }
  if (response.status === 400) throw new YouTubeKeyError('youtube_key_invalid');
  if (response.status === 404) throw new YouTubeNotFoundError('youtube_not_found');
  throw new Error(`youtube_http_${response.status}`);
}

interface SearchResponse {
  items?: Array<{
    id?: { videoId?: string };
    snippet?: { title?: string; channelId?: string; channelTitle?: string; publishedAt?: string };
  }>;
}
interface VideosResponse {
  items?: Array<{ id: string; contentDetails?: { duration?: string }; statistics?: { viewCount?: string } }>;
}
interface ChannelsResponse {
  items?: Array<{
    id: string;
    snippet?: { title?: string; customUrl?: string };
    statistics?: { subscriberCount?: string; hiddenSubscriberCount?: boolean };
    contentDetails?: { relatedPlaylists?: { uploads?: string } };
  }>;
}
interface PlaylistItemsResponse {
  items?: Array<{ snippet?: { title?: string }; contentDetails?: { videoId?: string; videoPublishedAt?: string } }>;
}
interface FullVideosResponse {
  items?: Array<{
    id: string;
    snippet?: { title?: string; channelId?: string; channelTitle?: string; publishedAt?: string };
    contentDetails?: { duration?: string };
    statistics?: { viewCount?: string };
  }>;
}

export interface RecentShort {
  videoId: string;
  title: string;
  publishedAt: string;
  durationSec: number;
  views: number | null;
}

const viewsOf = (v?: { viewCount?: string }) => (v?.viewCount === undefined ? null : Number(v.viewCount));

// The channel's latest 50 uploads (2 units), Shorts only, newest first. A deleted playlist gives none.
export async function fetchRecentShorts(
  apiKey: string,
  uploadsPlaylistId: string,
  opts: { fetchImpl?: typeof fetch } = {},
): Promise<RecentShort[]> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  let playlist: PlaylistItemsResponse;
  try {
    playlist = await getJson<PlaylistItemsResponse>(fetchImpl, 'playlistItems', {
      part: 'snippet,contentDetails',
      playlistId: uploadsPlaylistId,
      maxResults: '50',
      key: apiKey,
    });
  } catch (err) {
    if (err instanceof YouTubeNotFoundError) return [];
    throw err;
  }
  const entries = (playlist.items ?? []).filter((item) => item.contentDetails?.videoId);
  if (!entries.length) return [];
  const videos = await getJson<VideosResponse>(fetchImpl, 'videos', {
    part: 'contentDetails,statistics',
    id: entries.map((item) => item.contentDetails!.videoId).join(','),
    key: apiKey,
  });
  const byId = new Map((videos.items ?? []).map((video) => [video.id, video]));
  return entries.flatMap((item) => {
    const video = byId.get(item.contentDetails!.videoId!);
    const durationSec = parseIsoDuration(video?.contentDetails?.duration ?? '');
    if (!video || durationSec <= 0 || durationSec > SHORTS_MAX_SEC) return [];
    return [
      {
        videoId: video.id,
        title: item.snippet?.title ?? '',
        publishedAt: item.contentDetails?.videoPublishedAt ?? '',
        durationSec,
        views: viewsOf(video.statistics),
      },
    ];
  });
}

export async function resolveChannel(
  apiKey: string,
  input: { kind: 'handle' | 'id'; value: string },
  opts: { fetchImpl?: typeof fetch } = {},
): Promise<{ channelId: string; title: string; handle?: string; uploadsPlaylistId: string } | null> {
  const body = await getJson<ChannelsResponse>(opts.fetchImpl ?? fetch, 'channels', {
    part: 'snippet,contentDetails',
    ...(input.kind === 'handle' ? { forHandle: input.value } : { id: input.value }),
    key: apiKey,
  });
  const channel = body.items?.[0];
  const uploads = channel?.contentDetails?.relatedPlaylists?.uploads;
  if (!channel || !uploads) return null;
  return {
    channelId: channel.id,
    title: channel.snippet?.title ?? '',
    ...(channel.snippet?.customUrl ? { handle: channel.snippet.customUrl } : {}),
    uploadsPlaylistId: uploads,
  };
}

export async function fetchChannelTitles(
  apiKey: string,
  ids: string[],
  opts: { fetchImpl?: typeof fetch } = {},
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 50) {
    const body = await getJson<ChannelsResponse>(opts.fetchImpl ?? fetch, 'channels', { part: 'snippet', id: ids.slice(i, i + 50).join(','), key: apiKey });
    for (const c of body.items ?? []) if (c.snippet?.title) out.set(c.id, c.snippet.title);
  }
  return out;
}

export interface VideoFacts {
  videoId: string;
  title: string;
  channelId: string;
  channelTitle: string;
  publishedAt: string;
  durationSec: number;
  views: number | null;
}

export async function fetchVideosByIds(
  apiKey: string,
  ids: string[],
  opts: { fetchImpl?: typeof fetch } = {},
): Promise<Map<string, VideoFacts>> {
  const out = new Map<string, VideoFacts>();
  for (let i = 0; i < ids.length; i += 50) {
    const body = await getJson<FullVideosResponse>(opts.fetchImpl ?? fetch, 'videos', {
      part: 'snippet,contentDetails,statistics',
      id: ids.slice(i, i + 50).join(','),
      key: apiKey,
    });
    for (const v of body.items ?? []) {
      out.set(v.id, {
        videoId: v.id,
        title: v.snippet?.title ?? '',
        channelId: v.snippet?.channelId ?? '',
        channelTitle: v.snippet?.channelTitle ?? '',
        publishedAt: v.snippet?.publishedAt ?? '',
        durationSec: parseIsoDuration(v.contentDetails?.duration ?? ''),
        views: viewsOf(v.statistics),
      });
    }
  }
  return out;
}

export async function fetchShortCandidates(
  apiKey: string,
  keyword: string,
  opts: {
    days: number;
    regionCode?: string;
    relevanceLanguage?: string;
    fetchImpl?: typeof fetch;
    now?: Date;
    // Also read each channel's earlier Shorts (2 units a channel) for the raw "last 20 Shorts" range.
    withUploads?: boolean;
  },
): Promise<ShortCandidate[]> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const now = opts.now ?? new Date();
  const searchParams: Record<string, string> = {
    part: 'snippet',
    type: 'video',
    videoDuration: 'short',
    order: 'viewCount',
    maxResults: '25',
    publishedAfter: new Date(now.getTime() - opts.days * 86_400_000).toISOString(),
    q: keyword,
    key: apiKey,
  };
  if (opts.regionCode) searchParams.regionCode = opts.regionCode;
  if (opts.relevanceLanguage) searchParams.relevanceLanguage = opts.relevanceLanguage;

  const search = await getJson<SearchResponse>(fetchImpl, 'search', searchParams);
  const found = (search.items ?? []).filter((item) => item.id?.videoId && item.snippet);
  if (!found.length) return [];

  const videos = await getJson<VideosResponse>(fetchImpl, 'videos', {
    part: 'contentDetails,statistics',
    id: found.map((item) => item.id!.videoId).join(','),
    key: apiKey,
  });
  const videoById = new Map((videos.items ?? []).map((video) => [video.id, video]));

  const channelIds = [...new Set(found.map((item) => item.snippet!.channelId ?? ''))];
  const channels = await getJson<ChannelsResponse>(fetchImpl, 'channels', {
    part: opts.withUploads ? 'statistics,contentDetails' : 'statistics',
    id: channelIds.join(','),
    key: apiKey,
  });
  const subscribersById = new Map(
    (channels.items ?? []).map((channel) => [
      channel.id,
      channel.statistics?.hiddenSubscriberCount || channel.statistics?.subscriberCount === undefined
        ? null
        : Number(channel.statistics.subscriberCount),
    ]),
  );

  const recentByChannel = new Map<string, RecentShort[]>();
  if (opts.withUploads) {
    for (const channel of channels.items ?? []) {
      const uploads = channel.contentDetails?.relatedPlaylists?.uploads;
      if (uploads) recentByChannel.set(channel.id, await fetchRecentShorts(apiKey, uploads, { fetchImpl }));
    }
  }

  return found.flatMap((item) => {
    const video = videoById.get(item.id!.videoId!);
    if (!video) return [];
    const snippet = item.snippet!;
    const viewCount = video.statistics?.viewCount;
    return [
      {
        videoId: video.id,
        title: snippet.title ?? '',
        channelId: snippet.channelId ?? '',
        channelTitle: snippet.channelTitle ?? '',
        publishedAt: snippet.publishedAt ?? '',
        durationSec: parseIsoDuration(video.contentDetails?.duration ?? ''),
        views: viewCount === undefined ? null : Number(viewCount),
        subscribers: subscribersById.get(snippet.channelId ?? '') ?? null,
        ...(opts.withUploads ? { recentViews: earlierViews(recentByChannel.get(snippet.channelId ?? '') ?? [], video.id, snippet.publishedAt ?? '') } : {}),
      },
    ];
  });
}

// Views of the channel's Shorts published before this one, newest first, at most 20.
export function earlierViews(shorts: RecentShort[], videoId: string, publishedAt: string): Array<number | null> {
  const at = Date.parse(publishedAt);
  return shorts
    .filter((s) => s.videoId !== videoId && (Number.isNaN(at) || Date.parse(s.publishedAt) < at))
    .slice(0, 20)
    .map((s) => s.views);
}
