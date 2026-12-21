import type { OutputLanguage, PackQuality } from '../src/types/content.ts';

export type CriticScores = Omit<PackQuality, 'revised'>;

const SCORE_KEYS = ['hook', 'specificity', 'value', 'shareability'] as const;
const MAX_NOTES = 3;

export function buildCriticPrompt(params: {
  brandName: string;
  niche: string;
  targetAudience: string;
  language: OutputLanguage;
  sourceInput: string;
  packText: string;
}): string {
  const language = params.language === 'TR' ? 'Turkish' : 'English';
  return `You are a demanding social media editor for the brand "${params.brandName}" (${params.niche}).
Audience: ${params.targetAudience}

The founder's raw note for this pack:
"""
${params.sourceInput || '(none)'}
"""

The drafted posts (each line is "location: text"):
"""
${params.packText}
"""

Score the pack from 1 (poor) to 5 (excellent) on:
- hook: would the first sentence of the X post and the first carousel slide stop someone scrolling? Vague teasers and rhetorical "are you ready?" questions score low.
- specificity: does it use a real scene, number, name or detail from the founder's note instead of generic statements?
- value: does a reader gain something useful even if they never use the product? A product announcement with nothing to learn scores low.
- shareability: would someone from the audience send this to a colleague or save it?

Then give at most ${MAX_NOTES} concrete fixes in ${language}, most important first, each one sentence that says exactly what to change. Never suggest adding product or brand mentions, features or calls to action: the post earns attention by being useful to the audience, not by promoting. If the pack is strong, return an empty list.`;
}

function clampScore(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(5, Math.max(1, Math.round(value)));
}

export function parseCriticResponse(raw: unknown): CriticScores | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const scores: Partial<Record<(typeof SCORE_KEYS)[number], number>> = {};
  for (const key of SCORE_KEYS) {
    const score = clampScore(data[key]);
    if (score === null) return null;
    scores[key] = score;
  }
  const notes = Array.isArray(data.notes)
    ? data.notes
        .filter((note): note is string => typeof note === 'string')
        .map((note) => note.replace(/\s+/g, ' ').trim().slice(0, 240))
        .filter(Boolean)
        .slice(0, MAX_NOTES)
    : [];
  return { ...(scores as Record<(typeof SCORE_KEYS)[number], number>), notes };
}

function totalScore(scores: CriticScores): number {
  return SCORE_KEYS.reduce((sum, key) => sum + scores[key], 0);
}

// 3 means "generic": live runs showed generic hooks scoring 3 with useful notes that were never applied.
export function needsRevision(scores: CriticScores): boolean {
  return SCORE_KEYS.some((key) => scores[key] <= 3);
}

export function buildRevisionNotes(notes: string[]): string {
  return `EDITOR NOTES ON YOUR PREVIOUS DRAFT (fix all of them, keep every other rule):\n${notes
    .map((note) => `- ${note}`)
    .join('\n')}`;
}

// The gate never blocks generation: a failing critic or rewrite falls back to what already exists.
export async function runQualityGate<T>(deps: {
  generate: (revisionNotes?: string[]) => Promise<T>;
  critique: (pack: T) => Promise<CriticScores | null>;
}): Promise<{ pack: T; quality: PackQuality | undefined }> {
  const first = await deps.generate();
  const firstScores = await deps.critique(first).catch(() => null);
  if (!firstScores) return { pack: first, quality: undefined };
  if (!needsRevision(firstScores)) return { pack: first, quality: { ...firstScores, revised: false } };

  let second: T;
  try {
    second = await deps.generate(firstScores.notes);
  } catch {
    return { pack: first, quality: { ...firstScores, revised: false } };
  }
  const secondScores = await deps.critique(second).catch(() => null);
  if (secondScores && totalScore(secondScores) < totalScore(firstScores)) {
    return { pack: first, quality: { ...firstScores, revised: false } };
  }
  return { pack: second, quality: secondScores ? { ...secondScores, revised: true } : undefined };
}

export function parseStoredQuality(raw: unknown): PackQuality | undefined {
  const scores = parseCriticResponse(raw);
  return scores ? { ...scores, revised: (raw as { revised?: unknown }).revised === true } : undefined;
}
