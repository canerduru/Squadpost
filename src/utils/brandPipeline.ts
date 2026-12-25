import type { BrandProfile, ContentPack } from '../types/content';
import { evaluatePackGuardrails } from './contentGuardrails';

export type PipelineTone = 'live' | 'warn' | 'danger' | 'idle';
export type PipelineStep = 'empty' | 'flagged' | 'draft' | 'scheduled' | 'rendered' | 'needsRender' | 'posted';

export interface BrandPipeline {
  brand: BrandProfile;
  total: number;
  drafts: number;
  approved: number;
  scheduled: number;
  flagCount: number;
  renderedCount: number;
  daysSinceActivity: number | null;
  step: PipelineStep;
  tone: PipelineTone;
  latest: ContentPack | null;
  nextSchedule: ContentPack | undefined;
  needsVisualRender: boolean;
  // Input, drafts, checks, render, schedule.
  stageTones: PipelineTone[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const STEP_TONE: Record<PipelineStep, PipelineTone> = {
  empty: 'idle',
  flagged: 'danger',
  draft: 'warn',
  scheduled: 'live',
  rendered: 'live',
  needsRender: 'warn',
  posted: 'live',
};

export function summarizeBrandPipeline(
  brand: BrandProfile,
  packs: ContentPack[],
  renderedPackIds: Set<string>,
  nowMs: number,
): BrandPipeline {
  const brandPacks = packs.filter((p) => p.brandId === brand.id);
  const total = brandPacks.length;
  const drafts = brandPacks.filter((p) => p.status === 'draft').length;
  const approved = brandPacks.filter((p) => p.status === 'approved').length;
  const scheduledPacks = brandPacks.filter((p) => p.status === 'scheduled');
  const scheduled = scheduledPacks.length;
  const posted = brandPacks.some((p) => p.status === 'posted');

  let flagCount = 0;
  let renderedCount = 0;
  for (const p of brandPacks) {
    const g = evaluatePackGuardrails(p, brand.forbiddenWords);
    if (g.hasLinkInMainXPost || g.isXOverLimit || g.forbiddenMatches.length > 0) flagCount += 1;
    if (renderedPackIds.has(p.id)) renderedCount += 1;
  }

  const latest = brandPacks[0] ?? null;
  const nextSchedule = scheduledPacks
    .filter((p) => p.scheduledFor)
    .sort((a, b) => new Date(a.scheduledFor!).getTime() - new Date(b.scheduledFor!).getTime())[0];
  const latestMs = latest ? new Date(latest.updatedAt).getTime() : 0;
  const daysSinceActivity = latestMs ? Math.max(0, Math.floor((nowMs - latestMs) / DAY_MS)) : null;
  const needsVisualRender = brand.defaultFormats
    ? brand.defaultFormats.carousel || brand.defaultFormats.reels
    : brand.projectType !== 'x_only';

  let step: PipelineStep = 'empty';
  if (total === 0) step = 'empty';
  else if (flagCount > 0) step = 'flagged';
  else if (drafts > 0) step = 'draft';
  else if (scheduled > 0) step = 'scheduled';
  else if (renderedCount > 0) step = 'rendered';
  else if (approved > 0) step = 'needsRender';
  else if (posted) step = 'posted';

  const active: PipelineTone = total > 0 ? 'live' : 'idle';
  const stageTones: PipelineTone[] = [
    active,
    drafts > 0 ? 'warn' : active,
    flagCount > 0 ? 'danger' : active,
    !needsVisualRender ? 'idle' : renderedCount > 0 ? 'live' : approved > 0 ? 'warn' : 'idle',
    scheduled > 0 ? 'live' : 'idle',
  ];

  return {
    brand,
    total,
    drafts,
    approved,
    scheduled,
    flagCount,
    renderedCount,
    daysSinceActivity,
    step,
    tone: STEP_TONE[step],
    latest,
    nextSchedule,
    needsVisualRender,
    stageTones,
  };
}
