// YouTube Data API v3 quota (developers.google.com/youtube/v3/determine_quota_cost, read 2026-12-26):
// search.list has its own bucket of 100 calls a day; videos, channels and playlistItems cost 1 unit
// per call from 10,000 units a day. These are upper bounds for one action.
export const SEARCHES_PER_DAY = 100;
export const UNITS_PER_DAY = 10_000;

export type YoutubeAction = 'search' | 'followCheck' | 'followAdd' | 'savedRefresh';

// search: videos + channels + (playlistItems + videos) for up to 25 channels; follow check: the same pair per channel.
export function estimateYoutubeCost(action: YoutubeAction, n: number): { searches: number; units: number } {
  switch (action) {
    case 'search':
      return { searches: n, units: n * (1 + 1 + 25 * 2) };
    case 'followCheck':
      return { searches: 0, units: n * 2 };
    case 'followAdd':
      return { searches: 0, units: n };
    case 'savedRefresh':
      return { searches: 0, units: Math.ceil(n / 50) };
  }
}

// Gemini Flash after 1 Jan 2027: $1.50 input, $7.50 output (thinking included) per 1M tokens;
// video at default (low) resolution is ~100 tokens a second. Assumes ~300 prompt and ~2,500 output tokens.
const INPUT_USD = 1.5 / 1_000_000;
const OUTPUT_USD = 7.5 / 1_000_000;

export function estimateAnalyzeUsd(durationSec: number): number {
  const seconds = durationSec > 0 ? durationSec : 60;
  return (seconds * 100 + 300) * INPUT_USD + 2_500 * OUTPUT_USD;
}

// Lite model, ~2,000 input and ~1,000 output tokens at $0.30 / $2.50 per 1M, rounded up.
export const ADAPT_USD_ESTIMATE = 0.003;
