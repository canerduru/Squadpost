import type { ShortCandidate } from '../src/utils/trendScore.ts';

export class YouTubeQuotaError extends Error {}
export class YouTubeKeyError extends Error {}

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
  items?: Array<{ id: string; statistics?: { subscriberCount?: string; hiddenSubscriberCount?: boolean } }>;
}

export async function fetchShortCandidates(
  apiKey: string,
  keyword: string,
  opts: { days: number; regionCode?: string; relevanceLanguage?: string; fetchImpl?: typeof fetch; now?: Date },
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
    part: 'statistics',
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
      },
    ];
  });
}
