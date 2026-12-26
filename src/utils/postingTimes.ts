import type { PlanPlatform } from '../types/content';
import { parseActiveHours, type HourRange } from './activeHours';

export type PostTimeSource = 'yours' | 'general';

export interface PostTimeSuggestion {
  iso: string;
  label: string;
  source: PostTimeSource;
}

// General windows in the audience's local time; Monday-Thursday are strongest in every source, Friday and
// weekends weakest. None of the sources measures carousels and Reels apart: that split is their articles' reading.
// Sources (accessed 2026-12-26):
// - Sprout Social, 2026-03-31: https://sproutsocial.com/insights/best-times-to-post-on-social-media/
// - Buffer Instagram, 2026-09-23: https://buffer.com/resources/when-is-the-best-time-to-post-on-instagram/
// - Buffer X, 2026-03-13: https://buffer.com/resources/best-time-to-post-on-twitter-x/
// - Hootsuite Instagram, 2026-12-04: https://blog.hootsuite.com/best-time-to-post-on-instagram/
// Later (2024 data) disagreed with the others and is not used.
export const GENERAL_WINDOWS: Record<'x' | 'carousel' | 'reels', HourRange[]> = {
  x: [
    { start: '09:00', end: '11:00' }, // Buffer X
    { start: '12:00', end: '15:00' }, // Sprout
    { start: '15:00', end: '17:00' }, // Sprout
  ],
  carousel: [
    { start: '12:00', end: '14:00' }, // Sprout; Buffer IG Wed 12
    { start: '15:00', end: '18:00' }, // Sprout, Hootsuite
  ],
  reels: [
    { start: '15:00', end: '19:00' }, // Hootsuite, Sprout
    { start: '18:00', end: '21:00' }, // Sprout Wed 12-21; Buffer IG Wed 18
  ],
};

export const GENERAL_SOURCES = [
  { name: 'Sprout Social', date: '2026-03-31', url: 'https://sproutsocial.com/insights/best-times-to-post-on-social-media/' },
  { name: 'Buffer (Instagram)', date: '2026-09-23', url: 'https://buffer.com/resources/when-is-the-best-time-to-post-on-instagram/' },
  { name: 'Buffer (X)', date: '2026-03-13', url: 'https://buffer.com/resources/best-time-to-post-on-twitter-x/' },
  { name: 'Hootsuite (Instagram)', date: '2026-12-04', url: 'https://blog.hootsuite.com/best-time-to-post-on-instagram/' },
];

interface BrandTimeFields {
  outputLanguage: 'TR' | 'EN';
  customMetadata?: Record<string, string>;
}

export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function brandTimeZone(brand: BrandTimeFields, fallback = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
  const tz = brand.customMetadata?.timeZone?.trim();
  if (tz && isTimeZone(tz)) return tz;
  return brand.outputLanguage === 'TR' ? 'Europe/Istanbul' : fallback;
}

function wallClock(date: Date, tz: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return { y: get('year'), mo: get('month'), d: get('day'), h: get('hour'), mi: get('minute') };
}

export function dayInZone(date: Date, tz: string): string {
  const w = wallClock(date, tz);
  return `${w.y}-${String(w.mo).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
}

// Guess the instant as if the zone were UTC, then correct by the zone's offset at that instant (twice, for DST edges).
export function zonedTimeToUtc(day: string, time: string, tz: string): Date {
  const [y, mo, d] = day.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const target = Date.UTC(y, mo - 1, d, h, mi);
  let guess = target;
  for (let i = 0; i < 2; i++) {
    const w = wallClock(new Date(guess), tz);
    guess += target - Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi);
  }
  return new Date(guess);
}

export const MAX_TIME_SUGGESTIONS = 3;

export function suggestPostTimes(brand: BrandTimeFields, platform: PlanPlatform, day: string, now: Date): PostTimeSuggestion[] {
  if (platform === 'other') return [];
  const tz = brandTimeZone(brand);
  const field = platform === 'x' ? 'activeHoursX' : 'activeHoursInstagram';
  const parsed = parseActiveHours(brand.customMetadata?.[field] ?? '');
  const yours = 'ranges' in parsed && parsed.ranges.length > 0;
  const ranges = yours ? parsed.ranges : GENERAL_WINDOWS[platform];
  const source: PostTimeSource = yours ? 'yours' : 'general';
  return ranges
    .map((r) => ({ iso: zonedTimeToUtc(day, r.start, tz).toISOString(), label: r.start, source }))
    .filter((s) => Date.parse(s.iso) > now.getTime())
    .slice(0, MAX_TIME_SUGGESTIONS);
}
