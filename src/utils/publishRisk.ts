import type { ContentPack, PlanEntry, PlatformTab } from '../types/content';
import { collectPackTexts, normalizeForLocale } from './contentGuardrails';
import { entryTime } from './planEntries';
import { packPublishTime } from './posting';

export type PublishRiskRule = 'duplicate' | 'cadence' | 'hashtags' | 'engagementBait' | 'promptLeak';

export interface PublishRisk {
  rule: PublishRiskRule;
  severity: 'red' | 'yellow';
  platform: PlatformTab;
  match?: string;
  similarity?: number;
  otherTitle?: string;
  count?: number;
  limit?: number;
}

// ponytail: conservative fixed thresholds, not platform-published limits; make them per-brand if a brand needs different cadence.
const DUPLICATE_RED = 0.8;
const DUPLICATE_YELLOW = 0.6;
const MIN_WORDS_FOR_SIMILARITY = 5;
const MAX_IG_HASHTAGS = 2;
const CADENCE_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_X_POSTS_PER_DAY = 3;
const MAX_IG_POSTS_PER_DAY = 2;

const HASHTAG = /(^|\s)(#[\p{N}_]*\p{L}[\p{L}\p{N}_]*)/gu;

const ENGAGEMENT_BAIT = [
  /\bcomment\b[^.!?\n]{0,40}\bbelow\b/,
  /\btype\b[^.!?\n]{0,40}\bin the comments\b/,
  /\blike\s*(?:and|&)\s*(?:follow|share)\b/,
  /\btag\s+(?:a|your)\s+friend/,
  /\bshare\s+(?:this\s+)?if\b/,
  /\byorum(?:lar)?a\b[^.!?\n]{0,40}\byaz/,
  /\bbeğen\s+ve\s+takip\s+et/,
  /\barkadaşını\s+etiketle/,
];

const PROMPT_LEAK = [
  /\bas an ai\b/,
  /\blanguage model\b/,
  /yapay zek[aâ] olarak/,
  /\{\{|\}\}/,
  /\[(?:insert|placeholder)[^\]]*\]/,
  /\blorem ipsum\b/,
  /```/,
  /\b(?:outputlanguage|forbiddenwords|voicemarkdown|systeminstruction)\b/,
];

export function words(text: string): Set<string> {
  return new Set(
    normalizeForLocale(text)
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .split(' ')
      .filter((w) => w.length >= 2),
  );
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / (a.size + b.size - shared);
}

function platformTexts(pack: ContentPack): Array<[PlatformTab, string]> {
  const out: Array<[PlatformTab, string]> = [];
  if (pack.xPost?.mainPost) out.push(['x', pack.xPost.mainPost]);
  if (pack.carousel) out.push(['carousel', [pack.carousel.caption, ...pack.carousel.slides.map((s) => s.headline)].join(' ')]);
  if (pack.reels) out.push(['reels', [pack.reels.caption, ...pack.reels.scenes.map((s) => s.onScreenText)].join(' ')]);
  return out;
}

export function sameBrandOthers(pack: ContentPack, others: ContentPack[]): ContentPack[] {
  return others.filter((other) => other.brandId === pack.brandId && other.id !== pack.id);
}

function duplicateRisks(pack: ContentPack, others: ContentPack[]): PublishRisk[] {
  const candidates = sameBrandOthers(pack, others).filter(
    (other) => other.status === 'scheduled' || other.status === 'approved' || other.status === 'posted',
  );
  const risks: PublishRisk[] = [];
  for (const [platform, text] of platformTexts(pack)) {
    const mine = words(text);
    if (mine.size < MIN_WORDS_FOR_SIMILARITY) continue;
    let best: { similarity: number; title: string } | null = null;
    for (const other of candidates) {
      const theirs = platformTexts(other).find(([p]) => p === platform)?.[1];
      if (!theirs) continue;
      const theirWords = words(theirs);
      if (theirWords.size < MIN_WORDS_FOR_SIMILARITY) continue;
      const similarity = jaccard(mine, theirWords);
      if (!best || similarity > best.similarity) best = { similarity, title: other.title };
    }
    if (best && best.similarity >= DUPLICATE_YELLOW) {
      risks.push({
        rule: 'duplicate',
        severity: best.similarity >= DUPLICATE_RED ? 'red' : 'yellow',
        platform,
        similarity: best.similarity,
        otherTitle: best.title,
      });
    }
  }
  return risks;
}

function hashtagsIn(text: string): string[] {
  return [...text.matchAll(HASHTAG)].map((m) => m[2]);
}

function hashtagRisks(pack: ContentPack): PublishRisk[] {
  const risks: PublishRisk[] = [];
  const xTags = collectPackTexts(pack)
    .filter((t) => t.platform === 'x')
    .flatMap((t) => hashtagsIn(t.text));
  if (xTags.length > 0) {
    risks.push({ rule: 'hashtags', severity: 'red', platform: 'x', match: [...new Set(xTags)].join(', ') });
  }
  const captions: Array<[PlatformTab, string | undefined]> = [
    ['carousel', pack.carousel?.caption],
    ['reels', pack.reels?.caption],
  ];
  for (const [platform, caption] of captions) {
    const count = caption ? hashtagsIn(caption).length : 0;
    if (count > MAX_IG_HASHTAGS) {
      risks.push({ rule: 'hashtags', severity: 'yellow', platform, count, limit: MAX_IG_HASHTAGS });
    }
  }
  return risks;
}

function patternRisks(
  pack: ContentPack,
  patterns: RegExp[],
  rule: PublishRiskRule,
  severity: PublishRisk['severity'],
): PublishRisk[] {
  const risks: PublishRisk[] = [];
  const seen = new Set<string>();
  for (const { text, platform } of collectPackTexts(pack)) {
    const normalized = normalizeForLocale(text);
    for (const pattern of patterns) {
      const match = normalized.match(pattern)?.[0];
      if (!match) continue;
      const key = `${platform}:${match}`;
      if (seen.has(key)) continue;
      seen.add(key);
      risks.push({ rule, severity, platform, match });
    }
  }
  return risks;
}

export function assessContentRisks(pack: ContentPack, others: ContentPack[]): PublishRisk[] {
  return [
    ...duplicateRisks(pack, others),
    ...hashtagRisks(pack),
    ...patternRisks(pack, ENGAGEMENT_BAIT, 'engagementBait', 'yellow'),
    ...patternRisks(pack, PROMPT_LEAK, 'promptLeak', 'red'),
  ];
}

const xPosts = (p: ContentPack) => (p.xPost ? 1 : 0);
const igPosts = (p: ContentPack) => (p.carousel ? 1 : 0) + (p.reels ? 1 : 0);

// Plan entries planned or posted for the same brand within the window, per platform group; 'other' is not counted.
function nearbyEntryCounts(brandId: string, entries: PlanEntry[], when: number) {
  let x = 0;
  let ig = 0;
  for (const e of entries) {
    if (e.brandId !== brandId) continue;
    const at = entryTime(e);
    if (!at || Math.abs(Date.parse(at) - when) >= CADENCE_WINDOW_MS) continue;
    if (e.platform === 'x') x++;
    else if (e.platform === 'carousel' || e.platform === 'reels') ig++;
  }
  return { x, ig };
}

export function assessCadenceRisks(
  pack: ContentPack,
  others: ContentPack[],
  scheduledForIso: string,
  entries: PlanEntry[] = [],
): PublishRisk[] {
  const when = Date.parse(scheduledForIso);
  if (Number.isNaN(when)) return [];
  const fromEntries = nearbyEntryCounts(pack.brandId, entries, when);
  const nearby = sameBrandOthers(pack, others).filter((other) => {
    const at = packPublishTime(other);
    return at !== undefined && Math.abs(Date.parse(at) - when) < CADENCE_WINDOW_MS;
  });
  const risks: PublishRisk[] = [];
  if (xPosts(pack) > 0) {
    const count = nearby.reduce((sum, other) => sum + xPosts(other), xPosts(pack)) + fromEntries.x;
    if (count > MAX_X_POSTS_PER_DAY) {
      risks.push({ rule: 'cadence', severity: 'red', platform: 'x', count, limit: MAX_X_POSTS_PER_DAY });
    }
  }
  if (igPosts(pack) > 0) {
    const count = nearby.reduce((sum, other) => sum + igPosts(other), igPosts(pack)) + fromEntries.ig;
    if (count > MAX_IG_POSTS_PER_DAY) {
      risks.push({
        rule: 'cadence',
        severity: 'red',
        platform: pack.carousel ? 'carousel' : 'reels',
        count,
        limit: MAX_IG_POSTS_PER_DAY,
      });
    }
  }
  return risks;
}

// Only the posts being scheduled are weighed: a carousel-only schedule ignores the pack's X post.
export function evaluateScheduleGate(
  pack: ContentPack,
  others: ContentPack[],
  scheduledForIso: string,
  acceptRisks: boolean,
  targets: PlatformTab[] = ['x', 'carousel', 'reels'],
  entries: PlanEntry[] = [],
): { blocked: boolean; risks: PublishRisk[] } {
  const scoped: ContentPack = {
    ...pack,
    xPost: targets.includes('x') ? pack.xPost : undefined,
    carousel: targets.includes('carousel') ? pack.carousel : undefined,
    reels: targets.includes('reels') ? pack.reels : undefined,
  };
  const risks = [...assessContentRisks(scoped, others), ...assessCadenceRisks(scoped, others, scheduledForIso, entries)];
  return { risks, blocked: !acceptRisks && risks.some((risk) => risk.severity === 'red') };
}
