export interface ShortCandidate {
  videoId: string;
  title: string;
  channelId: string;
  channelTitle: string;
  publishedAt: string;
  durationSec: number;
  views: number | null;
  subscribers: number | null;
}

const score = (s: ShortCandidate) =>
  s.subscribers === null ? s.views! / 1_000_000 : s.views! / Math.max(s.subscribers, 1000);

const isSmall = (s: ShortCandidate) => s.subscribers !== null && s.subscribers < 50_000;

export function rankShorts(items: ShortCandidate[], limit = 3): ShortCandidate[] {
  const ranked = items
    .filter((s) => s.durationSec > 0 && s.durationSec <= 60 && s.views !== null)
    .sort((a, b) => score(b) - score(a) || Number(isSmall(b)) - Number(isSmall(a)));
  const seen = new Set<string>();
  return ranked
    .filter((s) => !seen.has(s.channelId) && seen.add(s.channelId))
    .slice(0, limit);
}
