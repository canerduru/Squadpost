import type { ContentPack, PlatformTab } from '../types/content';
import { collectPackTexts, normalizeForLocale } from './contentGuardrails';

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

function words(text: string): Set<string> {
  return new Set(
    normalizeForLocale(text)
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .split(' ')
      .filter((w) => w.length >= 2),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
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
    (other) => other.status === 'scheduled' || other.status === 'approved',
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
