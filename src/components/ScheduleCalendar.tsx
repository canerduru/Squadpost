import { ChevronLeft, ChevronRight, Info } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { BrandProfile, ContentPack, QueueStatus } from '../types/content';
import { packsInScope } from '../utils/brandScope';
import { monthSummary, unplannedPacks, weeksWithPacks } from '../utils/calendarView';
import { packPublishTime } from '../utils/posting';
import { getWeeklyBrandCoverage } from '../utils/studioHelpers';
import { dayKey } from '../utils/todayView';
import { Chip, STATUS_CHIP_CLASS, StatusChip } from './StatusChip';

interface ScheduleCalendarProps {
  brands: BrandProfile[];
  packs: ContentPack[];
  brandFilter: string;
  onSelectBrandFilter: (brandId: string) => void;
  onSelectScheduledPack: (packId: string) => void;
  // From /api/health; the manual posting note shows only when Zernio is known to be off.
  zernioConfigured?: boolean;
}

type CalendarRange = 'week' | 'month';

function getMondayStart(date: Date): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDay(); // 0 Sun .. 6 Sat
  copy.setDate(copy.getDate() + (day === 0 ? -6 : 1 - day));
  return copy;
}

function buildDays(anchor: Date, count: number): Date[] {
  const start = getMondayStart(count === 7 ? anchor : new Date(anchor.getFullYear(), anchor.getMonth(), 1));
  return Array.from({ length: count }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

const PILL_CLASS: Partial<Record<QueueStatus, string>> = {
  scheduled: 'border-[#1E3F73] bg-[#0F1F3A] hover:border-[#3B82F6]',
  posted: 'border-[#3D2F6E] bg-[#1F1838] hover:border-[#8B5CF6]',
};

export function ScheduleCalendar({
  brands,
  packs,
  brandFilter,
  onSelectBrandFilter,
  onSelectScheduledPack,
  zernioConfigured,
}: ScheduleCalendarProps) {
  const { language, t, fmt } = useLanguage();
  const locale = language === 'TR' ? 'tr-TR' : 'en-US';
  const [range, setRange] = useState<CalendarRange>('month');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());

  const brandMap = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands]);
  const weeklyCoverage = useMemo(() => getWeeklyBrandCoverage(brands, packs), [brands, packs]);
  const unplanned = useMemo(() => unplannedPacks(packs, brandFilter), [packs, brandFilter]);
  const summary = useMemo(() => monthSummary(packs, brandFilter, anchorDate), [packs, brandFilter, anchorDate]);

  // Scheduled packs, and posted ones on the day they went out, so posting does not empty the calendar.
  const packsByDay = useMemo(() => {
    const map = new Map<string, ContentPack[]>();
    const dated = packsInScope(packs, brandFilter)
      .filter((pack) => {
        const at = packPublishTime(pack);
        return Boolean(at) && !Number.isNaN(new Date(at!).getTime());
      })
      .sort((a, b) => new Date(packPublishTime(a)!).getTime() - new Date(packPublishTime(b)!).getTime());
    for (const pack of dated) {
      const key = dayKey(new Date(packPublishTime(pack)!));
      map.set(key, [...(map.get(key) ?? []), pack]);
    }
    return map;
  }, [packs, brandFilter]);

  const days = useMemo(() => buildDays(anchorDate, range === 'week' ? 7 : 42), [range, anchorDate]);
  const busyWeeks = useMemo(() => weeksWithPacks(days, new Set(packsByDay.keys())), [days, packsByDay]);
  const periodHasPacks = busyWeeks.some(Boolean);

  const weekdayHeaders = useMemo(
    () =>
      Array.from({ length: 7 }, (_, idx) =>
        new Date(2026, 0, 5 + idx).toLocaleDateString(locale, { weekday: 'short' }),
      ),
    [locale],
  );

  const periodHeading =
    range === 'month'
      ? anchorDate.toLocaleDateString(locale, { month: 'long', year: 'numeric' })
      : `${days[0].toLocaleDateString(locale, { month: 'short', day: 'numeric' })} – ${days[6].toLocaleDateString(locale, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })}`;

  const shiftPeriod = (delta: number) => {
    setAnchorDate((prev) =>
      range === 'week'
        ? new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + delta * 7)
        : new Date(prev.getFullYear(), prev.getMonth() + delta, 1),
    );
  };

  const todayKey = dayKey(new Date());
  const formatLetters = (pack: ContentPack) =>
    [pack.xPost ? 'X' : null, pack.carousel ? t.queue.calendarPlatformCar : null, pack.reels ? t.queue.calendarPlatformReels : null]
      .filter(Boolean)
      .join('+');
  const statusLabels: Record<QueueStatus, string> = {
    draft: t.queue.statusDraft,
    approved: t.queue.statusApproved,
    scheduled: t.queue.statusScheduled,
    posted: t.queue.statusPosted,
    rejected: t.queue.statusRejected,
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[260px_minmax(0,1fr)]">
        {/* Not planned yet + legend */}
        <aside className="space-y-4">
          <section className="rounded-xl border border-[#232C3F] bg-[#121722] p-4">
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
              {t.queue.calendarUnplannedHeading} <span className="font-mono text-sm font-normal text-[#7C8EA6]">{unplanned.length}</span>
            </h2>
            <p className="mt-1 text-[13px] text-[#94A3B8]">{t.queue.calendarUnplannedBody}</p>
            {unplanned.length === 0 ? (
              <p className="mt-3 text-[13px] text-[#94A3B8]">{t.queue.calendarUnplannedEmpty}</p>
            ) : (
              <ul className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-0.5">
                {unplanned.map((pack) => {
                  const brand = brandMap.get(pack.brandId);
                  return (
                    <li key={pack.id}>
                      <button
                        type="button"
                        onClick={() => onSelectScheduledPack(pack.id)}
                        className="w-full rounded-lg border border-dashed border-[#374561] px-3 py-2.5 text-left transition-colors hover:border-[#4B5B7C] hover:bg-[#181F2E]"
                      >
                        <span className="flex items-center gap-1.5 text-[13px] text-[#CBD5E1]">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-[#374561]"
                            style={{ backgroundColor: brand?.accentColor ?? '#7C8EA6' }}
                            aria-hidden="true"
                          />
                          <span className="truncate">{brand?.name ?? t.common.unknownBrand}</span>
                        </span>
                        <span className="mt-1 block line-clamp-2 text-sm font-semibold leading-snug text-[#F1F5F9]">{pack.title}</span>
                        <span className="mt-1.5 flex items-center gap-1.5">
                          <span className="font-mono text-xs text-[#94A3B8]">{formatLetters(pack)}</span>
                          <StatusChip status={pack.status} />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-[#232C3F] bg-[#121722] p-4">
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">{t.queue.calendarLegendHeading}</h2>
            <dl className="mt-3 space-y-2 text-[13px]">
              {(
                [
                  ['draft', t.queue.calendarLegendDraft],
                  ['approved', t.queue.calendarLegendApproved],
                  ['scheduled', t.queue.calendarLegendScheduled],
                  ['posted', t.queue.calendarLegendPosted],
                ] as const
              ).map(([status, meaning]) => (
                <div key={status} className="flex items-center gap-2.5">
                  <dt>
                    <StatusChip status={status} />
                  </dt>
                  <dd className="text-[#94A3B8]">{meaning}</dd>
                </div>
              ))}
            </dl>
          </section>

          {zernioConfigured === false && (
            <section className="flex gap-2.5 rounded-xl border border-[#232C3F] bg-[#121722] p-4 text-[13px] text-[#94A3B8]">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{t.queue.calendarManualNote}</p>
            </section>
          )}
        </aside>

        {/* Calendar grid */}
        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => shiftPeriod(-1)}
                aria-label={t.queue.calendarPrevAria}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#232C3F] text-[#CBD5E1] hover:bg-[#181F2E]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setAnchorDate(new Date())}
                className="h-8 rounded-lg border border-[#374561] bg-[#181F2E] px-3 text-[13px] font-medium text-[#F1F5F9] hover:border-[#4B5B7C]"
              >
                {t.queue.calendarToday}
              </button>
              <button
                type="button"
                onClick={() => shiftPeriod(1)}
                aria-label={t.queue.calendarNextAria}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#232C3F] text-[#CBD5E1] hover:bg-[#181F2E]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <h2 className="ml-2 font-display text-lg font-semibold capitalize text-[#F1F5F9]">{periodHeading}</h2>
            </div>
            <div role="group" aria-label={t.queue.calendarViewAria} className="inline-flex items-center rounded-lg border border-[#232C3F] bg-[#0B0E14] p-0.5">
              {(
                [
                  { id: 'week' as const, label: t.queue.calendarWeek },
                  { id: 'month' as const, label: t.queue.calendarMonth },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={range === opt.id}
                  onClick={() => setRange(opt.id)}
                  className={`rounded-md px-3 py-1 text-[13px] font-medium transition-colors ${
                    range === opt.id ? 'bg-[#232C3F] text-[#F1F5F9]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {range === 'month' ? (
              <Chip className="border-[#232C3F] bg-[#181F2E] text-[#CBD5E1]">{fmt(t.queue.calendarMonthSummary, { ...summary })}</Chip>
            ) : (
              <span />
            )}
            <span className="font-mono text-xs text-[#94A3B8]">{t.queue.calendarFormatLegend}</span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#232C3F] bg-[#121722]">
            <div className="min-w-[640px]">
              <div className="grid grid-cols-7 border-b border-[#232C3F]">
                {weekdayHeaders.map((label) => (
                  <div key={label} className="px-3 py-2 text-[13px] font-medium text-[#94A3B8]">
                    {label}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7">
                {days.map((dayDate, idx) => {
                  const key = dayKey(dayDate);
                  const isToday = key === todayKey;
                  const isCurrentMonth = range === 'week' || dayDate.getMonth() === anchorDate.getMonth();
                  const dayPacks = packsByDay.get(key) ?? [];
                  // Empty weeks are drawn shorter so the busy ones stay readable.
                  const height = range === 'week' ? 'min-h-[220px]' : busyWeeks[Math.floor(idx / 7)] ? 'min-h-[104px]' : 'min-h-[56px]';
                  return (
                    <div
                      key={key}
                      className={`flex flex-col gap-1.5 border-b border-r border-[#232C3F] p-2 [&:nth-child(7n)]:border-r-0 ${height} ${
                        isCurrentMonth ? '' : 'bg-[#0E121A]'
                      }`}
                    >
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-full font-mono text-[13px] tabular-nums ${
                          isToday ? 'bg-[#2563EB] font-semibold text-white' : isCurrentMonth ? 'text-[#CBD5E1]' : 'text-[#7C8EA6]'
                        }`}
                      >
                        {dayDate.getDate()}
                      </span>
                      {dayPacks.map((pack) => {
                        const brand = brandMap.get(pack.brandId);
                        const time = new Date(packPublishTime(pack)!).toLocaleTimeString(locale, {
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        });
                        return (
                          <button
                            key={pack.id}
                            type="button"
                            onClick={() => onSelectScheduledPack(pack.id)}
                            data-testid={`calendar-pill-${pack.id}`}
                            title={`${statusLabels[pack.status]} · ${pack.title}`}
                            className={`w-full rounded-lg border px-2 py-1.5 text-left transition-colors ${PILL_CLASS[pack.status] ?? STATUS_CHIP_CLASS[pack.status]}`}
                          >
                            <span className="flex items-center justify-between gap-1.5">
                              <span className="flex items-center gap-1.5 whitespace-nowrap">
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full ring-1 ring-[#374561]"
                                  style={{ backgroundColor: brand?.accentColor ?? '#7C8EA6' }}
                                  aria-hidden="true"
                                />
                                <span className="font-mono text-xs tabular-nums text-[#F1F5F9]">{time}</span>
                              </span>
                              <span className="font-mono text-xs text-[#94A3B8]">{formatLetters(pack)}</span>
                            </span>
                            <span className="mt-0.5 block truncate text-[13px] font-medium text-[#F1F5F9]">{pack.title}</span>
                            <span className="sr-only">{statusLabels[pack.status]}</span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
            {!periodHasPacks && (
              <p className="border-t border-[#232C3F] px-4 py-3 text-[13px] text-[#94A3B8]">{t.queue.calendarNoScheduledHint}</p>
            )}
          </div>
        </section>
      </div>

      {/* Active packs by brand (picking one filters like the sidebar picker) */}
      <section className="rounded-xl border border-[#232C3F] bg-[#121722] p-4">
        <h2 className="mb-3 font-display text-base font-semibold text-[#F1F5F9]">{t.queue.calendarWeeklyTitle}</h2>
        <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
          {weeklyCoverage.map(({ brand, draftCount, approvedCount, scheduledCount, totalActiveCount }) => {
            const isFiltered = brandFilter === brand.id;
            return (
              <button
                key={brand.id}
                type="button"
                aria-pressed={isFiltered}
                onClick={() => onSelectBrandFilter(isFiltered ? 'all' : brand.id)}
                className={`flex min-w-[220px] shrink-0 flex-col gap-1.5 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                  isFiltered ? 'border-[#3B82F6] bg-[#151C2B]' : 'border-[#232C3F] bg-[#0F141F] hover:border-[#374561]'
                }`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-[#374561]"
                      style={{ backgroundColor: brand.accentColor }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-[13px] font-medium text-[#F1F5F9]">{brand.name}</span>
                  </span>
                  <span className="font-mono text-xs text-[#7C8EA6]">{brand.outputLanguage}</span>
                </span>
                <span className={`text-[13px] ${totalActiveCount === 0 ? 'text-[#FBBF24]' : 'text-[#94A3B8]'}`}>
                  {totalActiveCount === 0
                    ? t.queue.calendarNeedsContent
                    : fmt(t.queue.calendarBrandCounts, { drafts: draftCount, approved: approvedCount, scheduled: scheduledCount })}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
