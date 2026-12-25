import type { BrandProfile, ContentPack } from '../types/content';
import { packsInScope, type BrandScope } from './brandScope';
import { evaluatePackGuardrails } from './contentGuardrails';
import { countGuardrailWarnings } from './packOverview';
import { packPublishTime } from './posting';
import { assessContentRisks } from './publishRisk';
import { estimatePackCost } from './studioHelpers';

export type CheckState = 'clean' | 'warn' | 'risk';

export interface ReviewItem {
  pack: ContentPack;
  checks: CheckState;
  issueCount: number;
  costUsd: number;
}

export type NextStep =
  | { kind: 'addGeminiKey' }
  | { kind: 'createBrand' }
  | { kind: 'postToday'; count: number; packId: string; at: string }
  | { kind: 'reviewDrafts'; count: number; packId: string; title: string }
  | { kind: 'scheduleApproved'; count: number; packId: string; title: string }
  | { kind: 'newIdea' };

export interface WeekDay {
  key: string;
  date: Date;
  count: number;
  brandIds: string[];
  isToday: boolean;
}

export interface TodayView {
  nextStep: NextStep;
  review: ReviewItem[];
  plannedToday: ContentPack[];
  week: WeekDay[];
  monthCost: { totalUsd: number; byBrand: Array<{ brandId: string; usd: number }> };
  draftCount: number;
}

export interface TodayInput {
  packs: ContentPack[];
  brands: BrandProfile[];
  scope: BrandScope;
  now: Date;
  // undefined: the health check did not answer, so the rules that need it are skipped.
  geminiConfigured?: boolean;
  zernioConfigured?: boolean;
}

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const ms = (iso: string | undefined) => (iso ? new Date(iso).getTime() : Number.NaN);
const byUpdatedAsc = (a: ContentPack, b: ContentPack) => ms(a.updatedAt) - ms(b.updatedAt);

function guardrailsFor(pack: ContentPack, brand: BrandProfile | undefined) {
  return evaluatePackGuardrails(
    pack,
    brand?.forbiddenWords ?? [],
    brand ? { angle: pack.angle, outputLanguage: brand.outputLanguage } : undefined,
  );
}

// Same checks the queue's Checks panel counts: guardrail warnings plus content risks; any red risk wins.
function reviewItem(pack: ContentPack, brand: BrandProfile | undefined, allPacks: ContentPack[]): ReviewItem {
  const guardrails = guardrailsFor(pack, brand);
  const risks = assessContentRisks(pack, allPacks);
  const issueCount = countGuardrailWarnings(guardrails) + risks.length;
  const checks: CheckState = risks.some((r) => r.severity === 'red') ? 'risk' : issueCount > 0 ? 'warn' : 'clean';
  return { pack, checks, issueCount, costUsd: estimatePackCost(pack, guardrails).totalUsd };
}

export function buildTodayView({ packs, brands, scope, now, geminiConfigured, zernioConfigured }: TodayInput): TodayView {
  const brandById = new Map(brands.map((b) => [b.id, b]));
  const scoped = packsInScope(packs, scope);
  const todayKey = dayKey(now);
  const publishDay = new Map<string, string>();
  for (const pack of scoped) {
    const at = packPublishTime(pack);
    if (at && !Number.isNaN(ms(at))) publishDay.set(pack.id, dayKey(new Date(at)));
  }

  const review = scoped
    .filter((p) => p.status === 'draft')
    .sort(byUpdatedAsc)
    .map((pack) => reviewItem(pack, brandById.get(pack.brandId), packs));

  const plannedToday = scoped
    .filter((p) => publishDay.get(p.id) === todayKey)
    .sort((a, b) => ms(packPublishTime(a)) - ms(packPublishTime(b)));

  const approved = scoped.filter((p) => p.status === 'approved').sort(byUpdatedAsc);
  const toPostByHand = plannedToday.filter((p) => p.status === 'scheduled');

  let nextStep: NextStep = { kind: 'newIdea' };
  if (geminiConfigured === false) nextStep = { kind: 'addGeminiKey' };
  else if (brands.length === 0) nextStep = { kind: 'createBrand' };
  else if (zernioConfigured === false && toPostByHand.length > 0)
    nextStep = { kind: 'postToday', count: toPostByHand.length, packId: toPostByHand[0].id, at: toPostByHand[0].scheduledFor! };
  else if (review.length > 0)
    nextStep = { kind: 'reviewDrafts', count: review.length, packId: review[0].pack.id, title: review[0].pack.title };
  else if (approved.length > 0)
    nextStep = { kind: 'scheduleApproved', count: approved.length, packId: approved[0].id, title: approved[0].title };

  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const key = dayKey(date);
    const dayPacks = scoped.filter((p) => publishDay.get(p.id) === key);
    return {
      key,
      date,
      count: dayPacks.length,
      brandIds: [...new Set(dayPacks.map((p) => p.brandId))].slice(0, 3),
      isToday: key === todayKey,
    };
  });

  const usdByBrand = new Map<string, number>();
  for (const pack of scoped) {
    const created = new Date(pack.createdAt);
    if (created.getFullYear() !== now.getFullYear() || created.getMonth() !== now.getMonth()) continue;
    const usd = estimatePackCost(pack, guardrailsFor(pack, brandById.get(pack.brandId))).totalUsd;
    usdByBrand.set(pack.brandId, (usdByBrand.get(pack.brandId) ?? 0) + usd);
  }
  const byBrand = [...usdByBrand].map(([brandId, usd]) => ({ brandId, usd })).sort((a, b) => b.usd - a.usd);

  return {
    nextStep,
    review,
    plannedToday,
    week,
    monthCost: { totalUsd: byBrand.reduce((sum, b) => sum + b.usd, 0), byBrand },
    draftCount: review.length,
  };
}
