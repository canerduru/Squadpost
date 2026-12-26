export interface ShortCandidate {
  videoId: string;
  title: string;
  channelId: string;
  channelTitle: string;
  publishedAt: string;
  durationSec: number;
  views: number | null;
  subscribers: number | null;
  // Raw view counts of the channel's latest Shorts before this one (newest first), when fetched.
  recentViews?: Array<number | null>;
}

// YouTube Help: Shorts can be up to three minutes long (uploads from 15 Oct 2024 on).
export const SHORTS_MAX_SEC = 180;

// YouTube API Developer Policies III.E.4.h forbid metrics derived from API data,
// so candidates are ordered by YouTube's own view count, never by a computed ratio.
export function rankShorts(items: ShortCandidate[], limit = 3): ShortCandidate[] {
  const ranked = items
    .filter((s) => s.durationSec > 0 && s.durationSec <= SHORTS_MAX_SEC && s.views !== null)
    .sort((a, b) => b.views! - a.views!);
  const seen = new Set<string>();
  return ranked.filter((s) => !seen.has(s.channelId) && seen.add(s.channelId)).slice(0, limit);
}

export function uploadsRange(views: Array<number | null>): { min: number; max: number; count: number } | null {
  const known = views.filter((v): v is number => typeof v === 'number');
  if (known.length === 0) return null;
  return { min: Math.min(...known), max: Math.max(...known), count: known.length };
}

// The follow alert compares raw numbers only: more views than every earlier Short of the channel.
export function beatsChannelMax(views: number | null, earlier: Array<number | null>): boolean {
  const range = uploadsRange(earlier);
  return views !== null && range !== null && views > range.max;
}

const HANDLE = /^@[A-Za-z0-9._-]{3,30}$/;
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);

export function parseChannelInput(raw: string): { kind: 'handle' | 'id'; value: string } | null {
  const input = raw.trim();
  if (HANDLE.test(input)) return { kind: 'handle', value: input };
  if (CHANNEL_ID.test(input)) return { kind: 'id', value: input };
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!YOUTUBE_HOSTS.has(url.hostname)) return null;
  const [first, second] = url.pathname.split('/').filter(Boolean);
  if (first && HANDLE.test(first)) return { kind: 'handle', value: first };
  if (first === 'channel' && second && CHANNEL_ID.test(second)) return { kind: 'id', value: second };
  return null;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export function parseYoutubeVideoId(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  let id: string | null = null;
  if (url.hostname === 'youtu.be') id = url.pathname.slice(1);
  else if (YOUTUBE_HOSTS.has(url.hostname)) {
    const [first, second] = url.pathname.split('/').filter(Boolean);
    if (first === 'watch') id = url.searchParams.get('v');
    else if (first === 'shorts') id = second ?? null;
  }
  return id && VIDEO_ID.test(id) ? id : null;
}

export type LinkPlatform = 'youtube' | 'instagram' | 'tiktok' | 'other';

const hostIs = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

export function linkPlatform(raw: string): LinkPlatform {
  let host: string;
  try {
    host = new URL(raw).hostname.toLowerCase();
  } catch {
    return 'other';
  }
  if (hostIs(host, 'youtube.com') || host === 'youtu.be') return 'youtube';
  if (hostIs(host, 'instagram.com')) return 'instagram';
  if (hostIs(host, 'tiktok.com')) return 'tiktok';
  return 'other';
}
