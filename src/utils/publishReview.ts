import type { ContentPack, OutputLanguage } from '../types/content';

export type ReviewIssueKind = 'typo' | 'unsupported';

export interface ReviewIssue {
  kind: ReviewIssueKind;
  location: string;
  quote: string;
  suggestion: string;
}

const MAX_ISSUES = 8;

export function buildPackReviewText(pack: ContentPack): string {
  const lines: string[] = [];
  const add = (label: string, value: string | undefined) => {
    const text = value?.replace(/\s+/g, ' ').trim();
    if (text) lines.push(`${label}: ${text}`);
  };

  if (pack.xPost) {
    add('X ana post', pack.xPost.mainPost);
    pack.xPost.thread.forEach((reply, idx) => add(`X flood ${idx + 2}`, reply));
    add('X yanıt notu', pack.xPost.bioOrReplyNote);
  }

  if (pack.carousel) {
    for (const slide of pack.carousel.slides) {
      const n = slide.slideNumber;
      add(`Slayt ${n} etiket`, slide.eyebrow);
      add(`Slayt ${n} başlık`, slide.headline);
      add(`Slayt ${n} metin`, slide.body);
      add(`Slayt ${n} alt not`, slide.footerNote);
      const proof = slide.proofData;
      proof?.steps?.forEach((step, idx) =>
        add(`Slayt ${n} adım ${idx + 1}`, step.detail ? `${step.title} — ${step.detail}` : step.title),
      );
      proof?.chatItems?.forEach((item, idx) =>
        add(`Slayt ${n} mesaj ${idx + 1}`, `${item.who}: ${item.text}${item.value ? ` ${item.value}` : ''}`),
      );
      add(`Slayt ${n} önce`, proof?.beforeText);
      add(`Slayt ${n} sonra`, proof?.afterText);
      add(`Slayt ${n} rakam`, proof?.metricValue);
      add(`Slayt ${n} rakam açıklaması`, proof?.metricLabel);
    }
    add('IG açıklaması', pack.carousel.caption);
  }

  if (pack.reels) {
    add('Reels başlık', pack.reels.hookTitle);
    add('Reels açıklaması', pack.reels.caption);
    for (const scene of pack.reels.scenes) {
      add(`Reels sahne ${scene.sceneNumber} seslendirme`, scene.voiceover);
      add(`Reels sahne ${scene.sceneNumber} ekran yazısı`, scene.onScreenText);
    }
  }

  return lines.join('\n');
}

export function buildReviewPrompt(params: {
  voiceMarkdown: string;
  examplePosts: string[];
  sourceInput: string;
  packText: string;
  language: OutputLanguage;
}): string {
  const examples = params.examplePosts.length > 0 ? params.examplePosts.map((p) => `- ${p}`).join('\n') : '(none)';
  return `You are a careful proofreader and fact-checker for a brand's social posts. The posts are written in ${
    params.language === 'TR' ? 'Turkish' : 'English'
  }.

SOURCES OF TRUTH (the only facts you may treat as true):
1. Brand voice guide:
"""
${params.voiceMarkdown}
"""
2. Example posts:
${examples}
3. The founder's raw note for this pack:
"""
${params.sourceInput || '(none)'}
"""

POST TEXT TO CHECK (each line is "location: text"):
"""
${params.packText}
"""

Report two kinds of issues:
- "typo": a misspelled word, wrong suffix or clear grammar mistake. Quote the wrong text and give the corrected text as the suggestion.
- "unsupported": a concrete claim that no source supports: a product feature, step, number, date, price, name, customer or result. Quote the claim; the suggestion may be empty or a safer rewording.

Do not report: rhetorical questions, calls to action, general marketing phrasing, brand tone choices, figures labeled as example data (örnek/example), or anything the sources support. When unsure, do not report it. Report at most 8 issues, most serious first. If everything is fine, return an empty list. "location" must be copied from the line labels above, but never report the location labels themselves; only check the text after the colon.`;
}

function cleanField(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

export function parseReviewResponse(raw: unknown): ReviewIssue[] {
  const list = (raw as { issues?: unknown } | null)?.issues;
  if (!Array.isArray(list)) return [];
  const issues: ReviewIssue[] = [];
  for (const item of list) {
    const data = (item ?? {}) as Record<string, unknown>;
    const kind = data.kind;
    if (kind !== 'typo' && kind !== 'unsupported') continue;
    const location = cleanField(data.location, 80);
    const quote = cleanField(data.quote, 240);
    if (!location || !quote) continue;
    const suggestion = cleanField(data.suggestion, 240);
    if (suggestion && suggestion.toLocaleLowerCase('tr-TR') === quote.toLocaleLowerCase('tr-TR')) continue;
    issues.push({ kind, location, quote, suggestion });
    if (issues.length === MAX_ISSUES) break;
  }
  return issues;
}

export function mergeReviewIssues(first: ReviewIssue[], second: ReviewIssue[]): ReviewIssue[] {
  const seen = new Set<string>();
  const merged: ReviewIssue[] = [];
  for (const issue of [...first, ...second]) {
    const key = `${issue.location}|${issue.quote}`.toLocaleLowerCase('tr-TR');
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(issue);
    if (merged.length === MAX_ISSUES) break;
  }
  return merged;
}
