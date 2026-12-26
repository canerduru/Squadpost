import type { BrandProfile, ContentPack, PlanEntry } from '../types/content';
import { packsInScope, type BrandScope } from './brandScope';
import { evaluatePackGuardrails } from './contentGuardrails';
import { countGuardrailWarnings } from './packOverview';
import { entryTime } from './planEntries';
import { packPublishTime } from './posting';
import { assessContentRisks } from './publishRisk';

export type CheckState = 'clean' | 'warn' | 'risk';

export interface ReviewItem {
  pack: ContentPack;
  checks: CheckState;
  issueCount: number;
}

export type NextStep =
  | { kind: 'addGeminiKey' }
  | { kind: 'createBrand' }
  | { kind: 'postToday'; count: number; at: string; packId?: string; entryId?: string }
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
  entriesToday: PlanEntry[];
  week: WeekDay[];
  draftCount: number;
}

export interface TodayInput {
  packs: ContentPack[];
  brands: BrandProfile[];
  scope: BrandScope;
  now: Date;
  entries?: PlanEntry[];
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
  return { pack, checks, issueCount };
}

export function buildTodayView({ packs, brands, scope, now, entries = [], geminiConfigured, zernioConfigured }: TodayInput): TodayView {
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

  const scopedEntries = entries.filter((e) => scope === 'all' || e.brandId === scope);
  const entryDay = (e: PlanEntry) => {
    const at = entryTime(e);
    return at && !Number.isNaN(ms(at)) ? dayKey(new Date(at)) : undefined;
  };
  const entriesToday = scopedEntries
    .filter((e) => entryDay(e) === todayKey)
    .sort((a, b) => ms(entryTime(a)) - ms(entryTime(b)));

  const approved = scoped.filter((p) => p.status === 'approved').sort(byUpdatedAsc);
  // Packs and plan entries still to post today by hand, earliest first.
  const toPostByHand = [
    ...plannedToday.filter((p) => p.status === 'scheduled').map((p) => ({ at: p.scheduledFor!, packId: p.id })),
    ...entriesToday.filter((e) => e.status === 'planned').map((e) => ({ at: e.plannedFor!, entryId: e.id })),
  ].sort((a, b) => ms(a.at) - ms(b.at));

  let nextStep: NextStep = { kind: 'newIdea' };
  if (geminiConfigured === false) nextStep = { kind: 'addGeminiKey' };
  else if (brands.length === 0) nextStep = { kind: 'createBrand' };
  else if (zernioConfigured === false && toPostByHand.length > 0)
    nextStep = { kind: 'postToday', count: toPostByHand.length, ...toPostByHand[0] };
  else if (review.length > 0)
    nextStep = { kind: 'reviewDrafts', count: review.length, packId: review[0].pack.id, title: review[0].pack.title };
  else if (approved.length > 0)
    nextStep = { kind: 'scheduleApproved', count: approved.length, packId: approved[0].id, title: approved[0].title };

  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const key = dayKey(date);
    const dayPacks = scoped.filter((p) => publishDay.get(p.id) === key);
    const dayEntries = scopedEntries.filter((e) => entryDay(e) === key);
    return {
      key,
      date,
      count: dayPacks.length + dayEntries.length,
      brandIds: [...new Set([...dayPacks, ...dayEntries].map((p) => p.brandId))].slice(0, 3),
      isToday: key === todayKey,
    };
  });

  return {
    nextStep,
    review,
    plannedToday,
    entriesToday,
    week,
    draftCount: review.length,
  };
}
