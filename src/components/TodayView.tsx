import { ArrowRight, ArrowUpRight, CheckCircle2, Info, Map as MapIcon, Plus } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { ActiveSection, BrandProfile, ContentPack, QueueStatus } from '../types/content';
import { packsInScope, type BrandScope } from '../utils/brandScope';
import { localMonth, monthlyBudget, monthlyCreditEstimate } from '../utils/flowClips';
import { isHttpUrl } from '../utils/posting';
import { buildTodayView, type CheckState, type NextStep } from '../utils/todayView';

export interface HealthFlags {
  geminiConfigured?: boolean;
  zernioConfigured?: boolean;
}

interface TodayViewProps {
  brands: BrandProfile[];
  packs: ContentPack[];
  brandScope: BrandScope;
  health: HealthFlags;
  onOpenPack: (packId: string) => void;
  onQuickApprove: (packId: string) => void;
  onNavigate: (section: ActiveSection) => void;
}

const STATUS_CHIP: Record<QueueStatus, string> = {
  draft: 'border-dashed border-[#64748B] text-[#CBD5E1]',
  approved: 'border-[#1E5133] bg-[#0F2A1A] text-[#86EFAC]',
  scheduled: 'border-[#1E3F73] bg-[#0F1F3A] text-[#93C5FD]',
  posted: 'border-[#3D2F6E] bg-[#1F1838] text-[#C4B5FD]',
  rejected: 'border-[#6B2125] bg-[#2E1214] text-[#FCA5A5]',
};

const CHECK_CHIP: Record<CheckState, string> = {
  clean: 'border-[#1E5133] text-[#86EFAC]',
  warn: 'border-[#5C4510] bg-[#2A2008] text-[#FCD34D]',
  risk: 'border-[#6B2125] bg-[#2E1214] text-[#FCA5A5]',
};

function Chip({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className={`inline-flex h-[22px] items-center whitespace-nowrap rounded-full border px-2 text-xs font-semibold ${className}`}>
      {children}
    </span>
  );
}

function BrandDot({ color }: { color?: string }) {
  return (
    <span
      className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-[#374561]"
      style={{ backgroundColor: color ?? '#7C8EA6' }}
      aria-hidden="true"
    />
  );
}

function Card({ title, aside, children }: { title: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-[#232C3F] bg-[#121722]">
      <div className="flex items-center justify-between gap-3 border-b border-[#232C3F] px-4 py-3.5">
        <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const firstPostedLink = (pack: ContentPack) =>
  [pack.postedLinks?.x, pack.postedLinks?.carousel, pack.postedLinks?.reels].find(
    (url): url is string => Boolean(url && isHttpUrl(url)),
  );

export function TodayView({ brands, packs, brandScope, health, onOpenPack, onQuickApprove, onNavigate }: TodayViewProps) {
  const { language, t, fmt } = useLanguage();
  const locale = language === 'TR' ? 'tr-TR' : 'en-US';
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const view = useMemo(
    () => buildTodayView({ packs, brands, scope: brandScope, now, ...health }),
    [packs, brands, brandScope, now, health],
  );
  const brandMap = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands]);
  const scopedPacks = useMemo(() => packsInScope(packs, brandScope), [packs, brandScope]);
  const month = localMonth(now);
  const hasFlowPacks = scopedPacks.some((p) => p.production);
  const statusLabels: Record<QueueStatus, string> = {
    draft: t.queue.statusDraft,
    approved: t.queue.statusApproved,
    scheduled: t.queue.statusScheduled,
    posted: t.queue.statusPosted,
    rejected: t.queue.statusRejected,
  };
  const time = (iso: string) => new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const usd = (value: number) => value.toFixed(3);
  const brandCount = brandScope === 'all' ? brands.length : 1;

  const formatChips = (pack: ContentPack) =>
    [
      pack.xPost ? t.today.formatX : null,
      pack.carousel ? fmt(t.today.formatCarousel, { count: pack.carousel.slides.length }) : null,
      pack.reels ? fmt(t.today.formatReels, { count: pack.reels.scenes.length }) : null,
    ].filter((label): label is string => label !== null);

  const nextStep = (step: NextStep): { title: string; body: string; action: string; run: () => void } => {
    switch (step.kind) {
      case 'addGeminiKey':
        return { title: t.today.nextAddKeyTitle, body: t.today.nextAddKeyBody, action: t.today.nextAddKeyAction, run: () => onNavigate('system') };
      case 'createBrand':
        return { title: t.today.nextCreateBrandTitle, body: t.today.nextCreateBrandBody, action: t.today.nextCreateBrandAction, run: () => onNavigate('brands') };
      case 'postToday':
        return {
          title: fmt(t.today.nextPostTodayTitle, { count: step.count, time: time(step.at) }),
          body: t.today.nextPostTodayBody,
          action: t.today.nextPostTodayAction,
          run: () => onOpenPack(step.packId),
        };
      case 'reviewDrafts':
        return {
          title: fmt(t.today.nextReviewTitle, { count: step.count }),
          body: fmt(t.today.nextReviewBody, { title: step.title }),
          action: t.today.nextReviewAction,
          run: () => onOpenPack(step.packId),
        };
      case 'scheduleApproved':
        return {
          title: fmt(t.today.nextScheduleTitle, { count: step.count }),
          body: fmt(t.today.nextScheduleBody, { title: step.title }),
          action: t.today.nextScheduleAction,
          run: () => onOpenPack(step.packId),
        };
      case 'newIdea':
        return { title: t.today.nextNewIdeaTitle, body: t.today.nextNewIdeaBody, action: t.today.newIdea, run: () => onNavigate('create') };
    }
  };
  const next = nextStep(view.nextStep);

  const checkLabel = (checks: CheckState, count: number) =>
    checks === 'clean' ? t.today.checksClean : checks === 'risk' ? t.today.checksRisk : fmt(t.today.checksWarn, { count });

  const maxBrandUsd = Math.max(...view.monthCost.byBrand.map((b) => b.usd), 0);

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold leading-tight tracking-tight text-[#F1F5F9]">{t.today.title}</h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            {fmt(t.today.summary, {
              date: now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' }),
              brands: brandCount,
              drafts: view.draftCount,
            })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('cockpit')}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#374561] bg-[#181F2E] px-3.5 text-sm font-medium text-[#F1F5F9] transition-colors hover:border-[#4B5B7C]"
          >
            <MapIcon className="h-4 w-4" />
            <span>{t.today.openMap}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('create')}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8]"
          >
            <Plus className="h-4 w-4" />
            <span>{t.today.newIdea}</span>
          </button>
        </div>
      </div>

      <section className="flex flex-wrap items-center gap-4 rounded-xl border border-[#1E3F73] bg-gradient-to-b from-[#121B2E] to-[#111827] px-5 py-4">
        <span className="rounded-md border border-[#1E3F73] px-2 py-0.5 font-mono text-xs text-[#93C5FD]">{t.today.nextStepTag}</span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg font-semibold leading-snug text-[#F1F5F9]">{next.title}</h2>
          <p className="mt-0.5 text-sm text-[#94A3B8]">{next.body}</p>
        </div>
        <button
          type="button"
          onClick={next.run}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 text-[15px] font-semibold text-white transition-colors hover:bg-[#1D4ED8]"
        >
          <span>{next.action}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </section>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5 min-w-0">
          <Card
            title={
              <>
                {t.today.reviewHeading} <span className="font-mono text-sm font-normal text-[#7C8EA6]">{view.review.length}</span>
              </>
            }
          >
            {view.review.length === 0 ? (
              <p className="px-4 py-5 text-sm text-[#94A3B8]">{t.today.reviewEmpty}</p>
            ) : (
              <ul className="divide-y divide-[#232C3F]">
                {view.review.map(({ pack, checks, issueCount, costUsd }) => {
                  const brand = brandMap.get(pack.brandId);
                  return (
                    <li key={pack.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm text-[#94A3B8]">
                          <BrandDot color={brand?.accentColor} />
                          <span className="text-[#CBD5E1]">{brand?.name ?? t.common.unknownBrand}</span>
                          <Chip className={STATUS_CHIP[pack.status]}>{statusLabels[pack.status]}</Chip>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenPack(pack.id)}
                          className="mt-1 block max-w-full text-left line-clamp-2 text-[15px] font-semibold text-[#F1F5F9] hover:text-[#93C5FD]"
                        >
                          {pack.title}
                        </button>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {formatChips(pack).map((label) => (
                            <Chip key={label} className="border-[#232C3F] bg-[#181F2E] text-[#CBD5E1]">
                              {label}
                            </Chip>
                          ))}
                          <Chip className={CHECK_CHIP[checks]}>{checkLabel(checks, issueCount)}</Chip>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono text-[13px] text-[#94A3B8]" title={t.today.costHint}>
                          {fmt(t.today.costEstimate, { usd: usd(costUsd) })}
                        </span>
                        {checks === 'clean' && (
                          <button
                            type="button"
                            onClick={() => onQuickApprove(pack.id)}
                            title={t.today.approveHint}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#1E5133] px-2.5 text-[13px] font-semibold text-[#86EFAC] transition-colors hover:bg-[#0F2A1A]"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>{t.today.approveAction}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenPack(pack.id)}
                          className="inline-flex h-8 items-center rounded-lg border border-[#374561] bg-[#181F2E] px-3 text-[13px] font-semibold text-[#F1F5F9] transition-colors hover:border-[#4B5B7C]"
                        >
                          {t.today.reviewAction}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card
            title={
              <>
                {t.today.plannedHeading} <span className="font-mono text-sm font-normal text-[#7C8EA6]">{view.plannedToday.length}</span>
              </>
            }
            aside={
              health.zernioConfigured !== undefined && (
                <span className="text-right text-[13px] text-[#94A3B8]">
                  {health.zernioConfigured ? t.today.plannedAutoNote : t.today.plannedManualNote}
                </span>
              )
            }
          >
            {view.plannedToday.length === 0 ? (
              <p className="px-4 py-5 text-sm text-[#94A3B8]">{t.today.plannedEmpty}</p>
            ) : (
              <ul className="divide-y divide-[#232C3F]">
                {view.plannedToday.map((pack) => {
                  const brand = brandMap.get(pack.brandId);
                  const at = pack.scheduledFor ?? pack.postedAt;
                  const link = pack.status === 'posted' ? firstPostedLink(pack) : undefined;
                  return (
                    <li key={pack.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5">
                      <span className="rounded-md border border-[#232C3F] bg-[#0B0E14] px-2 py-1 font-mono text-sm text-[#F1F5F9]">
                        {at ? time(at) : '--:--'}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <BrandDot color={brand?.accentColor} />
                          <span className="text-[#CBD5E1]">{brand?.name ?? t.common.unknownBrand}</span>
                          <Chip className={STATUS_CHIP[pack.status]}>{statusLabels[pack.status]}</Chip>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenPack(pack.id)}
                          className="mt-1 block max-w-full text-left line-clamp-2 text-[15px] font-semibold text-[#F1F5F9] hover:text-[#93C5FD]"
                        >
                          {pack.title}
                        </button>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {formatChips(pack).map((label) => (
                            <Chip key={label} className="border-[#232C3F] bg-[#181F2E] text-[#CBD5E1]">
                              {label}
                            </Chip>
                          ))}
                        </div>
                      </div>
                      {link && (
                        <a
                          href={link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[13px] font-medium text-[#93C5FD] hover:underline"
                        >
                          <span>{t.today.viewPost}</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card
            title={t.today.weekHeading}
            aside={
              <button type="button" onClick={() => onNavigate('calendar')} className="text-[13px] font-medium text-[#93C5FD] hover:underline">
                {t.today.openCalendar}
              </button>
            }
          >
            <div className="px-4 py-4">
              <div className="grid grid-cols-7 gap-1.5">
                {view.week.map((day) => {
                  const weekday = day.date.toLocaleDateString(locale, { weekday: 'short' });
                  return (
                    <button
                      key={day.key}
                      type="button"
                      onClick={() => onNavigate('calendar')}
                      aria-label={fmt(t.today.weekDayAria, { day: weekday, count: day.count })}
                      className={`flex flex-col items-center gap-1 rounded-lg border py-2 transition-colors hover:border-[#4B5B7C] ${
                        day.isToday ? 'border-[#3B82F6] bg-[#0F1F3A]' : 'border-[#232C3F] bg-[#0F141F]'
                      }`}
                    >
                      <span className="text-xs font-medium text-[#94A3B8]">{weekday}</span>
                      <span className={`font-mono text-base ${day.count > 0 ? 'text-[#F1F5F9]' : 'text-[#7C8EA6]'}`}>{day.count}</span>
                      <span className="flex h-1.5 gap-0.5">
                        {day.brandIds.map((id) => (
                          <span key={id} className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: brandMap.get(id)?.accentColor ?? '#7C8EA6' }} />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
              {view.week.every((day) => day.count === 0) && <p className="mt-3 text-[13px] text-[#94A3B8]">{t.today.weekEmpty}</p>}
            </div>
          </Card>

          <Card title={t.today.costHeading}>
            <div className="space-y-3 px-4 py-4">
              <div className="font-mono text-2xl text-[#F1F5F9]">${view.monthCost.totalUsd.toFixed(2)}</div>
              <p className="text-[13px] text-[#94A3B8]">{t.today.costScope}</p>
              {view.monthCost.byBrand.length === 0 ? (
                <p className="text-[13px] text-[#94A3B8]">{t.today.costEmpty}</p>
              ) : (
                <ul className="space-y-2">
                  {view.monthCost.byBrand.map(({ brandId, usd: brandUsd }) => {
                    const brand = brandMap.get(brandId);
                    const width = maxBrandUsd > 0 ? Math.max(4, (brandUsd / maxBrandUsd) * 100) : 0;
                    return (
                      <li key={brandId} className="grid grid-cols-[minmax(0,7rem)_1fr_auto] items-center gap-3 text-sm">
                        <span className="truncate text-[#CBD5E1]">{brand?.name ?? brandId}</span>
                        <span className="h-1.5 overflow-hidden rounded-full bg-[#181F2E]">
                          <span className="block h-full rounded-full" style={{ width: `${width}%`, backgroundColor: brand?.accentColor ?? '#3B82F6' }} />
                        </span>
                        <span className="font-mono text-[13px] text-[#F1F5F9]">${brandUsd.toFixed(2)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {hasFlowPacks && (
                <p className="border-t border-[#232C3F] pt-3 font-mono text-[13px] text-[#93C5FD]" title={t.cockpit.flowCreditsHint}>
                  {fmt(t.cockpit.flowCredits, {
                    used: Math.round(monthlyCreditEstimate(scopedPacks, month)),
                    budget: monthlyBudget(month),
                  })}
                </p>
              )}
            </div>
          </Card>

          {health.zernioConfigured === false && (
            <section className="flex gap-3 rounded-xl border border-[#232C3F] bg-[#121722] px-4 py-3.5">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#94A3B8]" />
              <p className="text-sm text-[#94A3B8]">
                <span className="font-semibold text-[#F1F5F9]">{t.today.noAccountTitle}</span> {t.today.noAccountBody}{' '}
                <button type="button" onClick={() => onNavigate('system')} className="font-medium text-[#93C5FD] hover:underline">
                  {t.today.noAccountAction}
                </button>
              </p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
