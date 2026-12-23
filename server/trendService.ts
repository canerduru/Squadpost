import type { GroundingMetadata } from '@google/genai';
import type { BrandProfile, PostIdea, TrendSource } from '../src/types/content.ts';
import { POST_ANGLES, isPostAngle } from '../src/utils/postAngles.ts';
import { jaccard, words } from '../src/utils/publishRisk.ts';

export interface TrendItem {
  index: number;
  date?: string;
  summary: string;
  source: Omit<TrendSource, 'topic'>;
}

const MAX_KEYWORDS = 8;
const MAX_KEYWORD_LENGTH = 60;
const USED_TOPIC_OVERLAP = 0.6;
// How far back the search looks, and how long a used news item stays off other brands' lists.
export const TREND_WINDOW_DAYS = 30;

export function parseTrendKeywords(raw?: string): string[] {
  return (raw ?? '')
    .split(/[,\n]/)
    .map((k) => k.trim().slice(0, MAX_KEYWORD_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_KEYWORDS);
}

export function buildTrendSearchPrompt(brand: BrandProfile, keywords: string[], today: string): string {
  const sources =
    brand.outputLanguage === 'TR'
      ? 'Search Turkish-language sources and developments in Turkey.'
      : 'Search English-language sources.';
  return `Today is ${today}. Use Google Search to find the most important developments of the last ${TREND_WINDOW_DAYS} days about: ${keywords.join(', ')}.
Field: ${brand.niche}. Audience: ${brand.targetAudience}. ${sources}
List 3 to 8 distinct, real news items or discussions that this audience would care about, one per line, exactly as:
N. [YYYY-MM-DD] One factual sentence in ${brand.outputLanguage === 'TR' ? 'Turkish' : 'English'} saying what happened.
- Only items dated within the last ${TREND_WINDOW_DAYS} days; give the date the item was published. Prefer the most significant items over minor ones.
- Leave out deaths, disasters, crime, elections, political parties and politicians, health or medical claims, and unconfirmed rumors.
- For economy news, state only the fact and its effect on this audience; no political commentary.
- No opinions, no advice, nothing beyond the list.
If nothing qualifies, answer only: NONE`;
}

const ITEM_LINE = /^\s*(\d+)[.)]\s*(?:\[(\d{4}-\d{2}-\d{2})\]\s*)?(.+)$/;

// Supports are matched by text: their offsets may count bytes, and Turkish letters take two.
export function parseTrendItems(text: string, meta?: GroundingMetadata): TrendItem[] {
  const chunks = meta?.groundingChunks ?? [];
  const supports = meta?.groundingSupports ?? [];
  const items: TrendItem[] = [];
  for (const line of text.split('\n')) {
    const match = ITEM_LINE.exec(line);
    if (!match) continue;
    const summary = match[3].trim();
    let source: TrendItem['source'] | undefined;
    for (const support of supports) {
      const segment = support.segment?.text?.trim();
      if (!segment || !line.includes(segment)) continue;
      const web = (support.groundingChunkIndices ?? []).map((i) => chunks[i]?.web).find((w) => w?.uri);
      if (web?.uri) {
        source = {
          title: web.title || web.domain || web.uri,
          url: web.uri,
          ...(web.domain ? { domain: web.domain } : {}),
        };
        break;
      }
    }
    if (!source) continue;
    items.push({ index: Number(match[1]), ...(match[2] ? { date: match[2] } : {}), summary, source });
  }
  return items;
}

export function dropUsedTrendItems(items: TrendItem[], usedTopics: string[]): TrendItem[] {
  const used = usedTopics.map(words);
  return items.filter((item) => {
    const own = words(item.summary);
    return !used.some((topic) => jaccard(own, topic) >= USED_TOPIC_OVERLAP);
  });
}

export function buildTrendIdeasPrompt(items: TrendItem[]): string {
  const list = items
    .map((item) => `${item.index}. ${item.date ? `[${item.date}] ` : ''}${item.summary} (${item.source.title})`)
    .join('\n');
  return `TASK: Propose 3 to 5 distinct post ideas for this brand's own account, each reacting to one of the numbered news items below. Set "item" to that item's number.
- Each idea has an "angle" (one of: ${POST_ANGLES.join(', ')}) and a "core": one concrete sentence in the brand output language stating the idea.
- Look at the news from the brand's own field and speak to the brand's target audience; skip an item rather than force it.
- Never claim the brand tested, measured or verified anything unless the voice guide says so.
- Use no numbers except those in the item or the voice guide; never invent customers or results. No hashtags.
- Use "offer" for at most 1 idea.

News items:
${list}`;
}

export function parseTrendIdeasResponse(raw: unknown, items: TrendItem[]): PostIdea[] {
  const list = (raw as { ideas?: unknown } | null)?.ideas;
  if (!Array.isArray(list)) return [];
  const ideas: PostIdea[] = [];
  for (const entry of list) {
    const { angle, core, item } = (entry ?? {}) as { angle?: unknown; core?: unknown; item?: unknown };
    const news = items.find((i) => i.index === item);
    if (!news || !isPostAngle(angle) || typeof core !== 'string' || !core.trim()) continue;
    ideas.push({ angle, core: core.trim(), source: { ...news.source, topic: news.summary } });
    if (ideas.length === 5) break;
  }
  return ideas;
}
