import type { ContentPack, PlatformTab, PostedLinks, TrendSource } from '../types/content';

const POSTED_LINK_KEYS: PlatformTab[] = ['x', 'carousel', 'reels'];
export const MAX_POSTED_LINK_LENGTH = 500;

export function isHttpUrl(value: string): boolean {
  if (!value || value !== value.trim()) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0;
  } catch {
    return false;
  }
}

// Links come from the founder's input; only http(s) URLs may be stored or rendered as href.
export function sanitizePostedLinks(raw: unknown): PostedLinks | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const links: PostedLinks = {};
  for (const key of POSTED_LINK_KEYS) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (trimmed.length <= MAX_POSTED_LINK_LENGTH && isHttpUrl(trimmed)) links[key] = trimmed;
  }
  return Object.keys(links).length > 0 ? links : undefined;
}

export function sanitizeTrendSource(raw: unknown): TrendSource | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const field = (key: string, max: number) => {
    const value = (raw as Record<string, unknown>)[key];
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
  };
  const url = field('url', 2000);
  const topic = field('topic', 300);
  const title = field('title', 200);
  const domain = field('domain', 100);
  if (!topic || !title || !isHttpUrl(url)) return undefined;
  return { topic, title, url, ...(domain ? { domain } : {}) };
}

// When a pack goes (or went) out: the planned time, or for a pack posted without a plan, when it was marked.
export function packPublishTime(pack: Pick<ContentPack, 'status' | 'scheduledFor' | 'postedAt'>): string | undefined {
  if (pack.status === 'scheduled') return pack.scheduledFor;
  if (pack.status === 'posted') return pack.scheduledFor ?? pack.postedAt;
  return undefined;
}
