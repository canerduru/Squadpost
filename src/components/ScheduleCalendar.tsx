import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { BrandProfile, ContentPack } from '../types/content';
import { packPublishTime } from '../utils/posting';
import { getWeeklyBrandCoverage } from '../utils/studioHelpers';

interface ScheduleCalendarProps {
  brands: BrandProfile[];
  packs: ContentPack[];
  brandFilter: string;
  onSelectBrandFilter: (brandId: string) => void;
  onSelectScheduledPack: (packId: string) => void;
}

type CalendarRange = 'week' | 'month';

function toDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMondayStart(date: Date): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDay(); // 0 Sun .. 6 Sat
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function buildWeekDays(anchor: Date): Date[] {
  const monday = getMondayStart(anchor);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return d;
  });
}

function buildMonthGridDays(anchor: Date): Date[] {
  const firstOfMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const gridStart = getMondayStart(firstOfMonth);
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    return d;
  });
}

export function ScheduleCalendar({
  brands,
  packs,
  brandFilter,
  onSelectBrandFilter,
  onSelectScheduledPack,
}: ScheduleCalendarProps) {
  const { language, t } = useLanguage();
  const locale = language === 'TR' ? 'tr-TR' : 'en-US';
  const [range, setRange] = useState<CalendarRange>('month');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());

  const brandMap = useMemo(() => {
    const map = new Map<string, BrandProfile>();
    brands.forEach((b) => map.set(b.id, b));
    return map;
  }, [brands]);

  const weeklyCoverage = useMemo(
    () => getWeeklyBrandCoverage(brands, packs),
    [brands, packs],
  );

  // Scheduled packs, and posted ones on the day they went out, so posting does not empty the calendar.
  const calendarPacks = useMemo(() => {
    return packs
      .filter((pack) => {
        const at = packPublishTime(pack);
        if (!at) return false;
        if (brandFilter !== 'all' && pack.brandId !== brandFilter) return false;
        return !Number.isNaN(new Date(at).getTime());
      })
      .sort(
        (a, b) =>
          new Date(packPublishTime(a)!).getTime() - new Date(packPublishTime(b)!).getTime(),
      );
  }, [packs, brandFilter]);

  const packsByDay = useMemo(() => {
    const map = new Map<string, ContentPack[]>();
    for (const pack of calendarPacks) {
      const key = toDayKey(new Date(packPublishTime(pack)!));
      const existing = map.get(key) ?? [];
      existing.push(pack);
      map.set(key, existing);
    }
    return map;
  }, [calendarPacks]);

  const days = useMemo(
    () => (range === 'week' ? buildWeekDays(anchorDate) : buildMonthGridDays(anchorDate)),
    [range, anchorDate],
  );

  const weekdayHeaders = useMemo(() => {
    const refMonday = new Date(2026, 0, 5); // Monday
    return Array.from({ length: 7 }, (_, idx) => {
      const d = new Date(refMonday);
      d.setDate(refMonday.getDate() + idx);
      return d.toLocaleDateString(locale, { weekday: 'short' });
    });
  }, [locale]);

  const periodHeading = useMemo(() => {
    if (range === 'month') {
      return anchorDate.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    }
    const first = days[0];
    const last = days[days.length - 1];
    const startFmt = first.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
    const endFmt = last.toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return `${startFmt} – ${endFmt}`;
  }, [range, anchorDate, days, locale]);

  const shiftPeriod = (delta: number) => {
    setAnchorDate((prev) => {
      const next = new Date(prev);
      if (range === 'week') {
        next.setDate(prev.getDate() + delta * 7);
      } else {
        next.setMonth(prev.getMonth() + delta);
      }
      return next;
    });
  };

  const todayKey = toDayKey(new Date());

  return (
    <div className="space-y-5">
      {/* This Week by Brand Horizontal Coverage Strip */}
      <section className="rounded-xl border border-[#EAEAEA] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="font-display text-xs font-semibold uppercase tracking-wide text-[#666666]">
            {t.queue.calendarWeeklyTitle}
          </h3>
          <span className="font-mono text-[11px] text-[#999999]">
            {t.queue.calendarDraftShort}: {t.queue.statusDraft} · {t.queue.calendarApprovedShort}:{' '}
            {t.queue.statusApproved} · {t.queue.calendarScheduledShort}: {t.queue.statusScheduled}
          </span>
        </div>

        <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
          {weeklyCoverage.map(({ brand, draftCount, approvedCount, scheduledCount, totalActiveCount }) => {
            const isFiltered = brandFilter === brand.id;
            const needsContent = totalActiveCount === 0;
            return (
              <button
                key={brand.id}
                type="button"
                onClick={() => onSelectBrandFilter(isFiltered ? 'all' : brand.id)}
                className={`flex min-w-[205px] shrink-0 flex-col justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                  isFiltered
                    ? 'border-[#111111] bg-[#FAFAFA]'
                    : 'border-[#EAEAEA] bg-white hover:border-[#D4D4D4]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: brand.accentColor }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-xs font-medium text-[#111111]">
                      {brand.name}
                    </span>
                  </span>
                  <span className="font-mono text-[10.5px] text-[#888888] shrink-0">
                    {brand.outputLanguage}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                  {needsContent ? (
                    <span className="text-[#B45309]">{t.queue.calendarNeedsContent}</span>
                  ) : (
                    <div className="flex items-center gap-2.5 text-[#666666]">
                      <span>
                        {t.queue.calendarDraftShort}{' '}
                        <strong className="font-semibold text-[#111111]">{draftCount}</strong>
                      </span>
                      <span>
                        {t.queue.calendarApprovedShort}{' '}
                        <strong className="font-semibold text-[#15803D]">{approvedCount}</strong>
                      </span>
                      <span>
                        {t.queue.calendarScheduledShort}{' '}
                        <strong className="font-semibold text-[#2563EB]">{scheduledCount}</strong>
                      </span>
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Editorial Calendar Grid */}
      <section className="rounded-xl border border-[#EAEAEA] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.03)] overflow-hidden">
        {/* Calendar Header Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAEAEA] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => shiftPeriod(-1)}
              aria-label={t.queue.calendarPrevAria}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#EAEAEA] bg-white text-[#111111] hover:bg-[#FAFAFA] transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setAnchorDate(new Date())}
              className="rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] hover:bg-[#FAFAFA] transition-colors"
            >
              {t.queue.calendarToday}
            </button>
            <button
              type="button"
              onClick={() => shiftPeriod(1)}
              aria-label={t.queue.calendarNextAria}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#EAEAEA] bg-white text-[#111111] hover:bg-[#FAFAFA] transition-colors"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <h3 className="ml-2 font-display text-sm font-semibold text-[#111111] capitalize">
              {periodHeading}
            </h3>
          </div>

          <div
            role="group"
            aria-label={t.queue.calendarViewAria}
            className="inline-flex items-center rounded-lg bg-[#EFEFEF] p-0.5"
          >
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
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  range === opt.id
                    ? 'bg-white text-[#111111] shadow-xs'
                    : 'text-[#666666] hover:text-[#111111]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Horizontally scrollable 7-column editorial calendar grid */}
        <div className="overflow-x-auto">
          <div className="min-w-[640px]">
            {/* Weekday Column Labels */}
            <div className="grid grid-cols-7 border-b border-[#EAEAEA] bg-[#FAFAFA]">
              {weekdayHeaders.map((label) => (
                <div
                  key={label}
                  className="border-r border-[#EAEAEA] last:border-r-0 px-3 py-2 font-mono text-[11px] font-medium text-[#666666] uppercase"
                >
                  {label}
                </div>
              ))}
            </div>

            {/* Calendar Cells */}
            <div className="grid grid-cols-7">
              {days.map((dayDate) => {
                const key = toDayKey(dayDate);
                const isToday = key === todayKey;
                const isCurrentMonth =
                  range === 'week' || dayDate.getMonth() === anchorDate.getMonth();
                const dayPacks = packsByDay.get(key) ?? [];

                return (
                  <div
                    key={key}
                    className={`border-r border-b border-[#EAEAEA] [&:nth-child(7n)]:border-r-0 flex flex-col gap-1.5 ${
                      range === 'week' ? 'min-h-[220px] p-2.5' : 'min-h-[92px] p-2'
                    } ${isCurrentMonth ? 'bg-white' : 'bg-[#FAFAFA]/70'}`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-full font-mono text-[11.5px] tabular-nums ${
                          isToday
                            ? 'bg-[#111111] font-semibold text-white'
                            : isCurrentMonth
                              ? 'text-[#111111]'
                              : 'text-[#AAAAAA]'
                        }`}
                      >
                        {dayDate.getDate()}
                      </span>
                      {dayPacks.length > 0 && (
                        <span className="font-mono text-[10px] text-[#999999] tabular-nums">
                          {dayPacks.length}
                        </span>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      {dayPacks.map((pack) => {
                        const brand = brandMap.get(pack.brandId);
                        const timeStr = new Date(packPublishTime(pack)!).toLocaleTimeString(locale, {
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        });
                        const platformTags = [
                          pack.xPost ? 'X' : null,
                          pack.carousel ? t.queue.calendarPlatformCar : null,
                          pack.reels ? t.queue.reelShort : null,
                        ].filter(Boolean);

                        return (
                          <button
                            key={pack.id}
                            type="button"
                            onClick={() => onSelectScheduledPack(pack.id)}
                            data-testid={`calendar-pill-${pack.id}`}
                            className="w-full rounded-md border border-[#EAEAEA] bg-[#FAFAFA] px-2 py-1.5 text-left transition-colors hover:border-[#111111] hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: brand?.accentColor ?? '#111111' }}
                                  aria-hidden="true"
                                />
                                <span className="font-mono text-[10.5px] font-medium tabular-nums text-[#111111]">
                                  {timeStr}
                                </span>
                              </span>
                              <span className="font-mono text-[9.5px] text-[#666666] whitespace-nowrap truncate">
                                {platformTags.join('·')}
                              </span>
                            </div>
                            {pack.status === 'posted' && (
                              <div className="mt-0.5 font-mono text-[9.5px] font-medium text-[#6D28D9]">
                                {t.queue.statusPosted}
                              </div>
                            )}
                            <div className="mt-0.5 truncate text-[11px] font-medium text-[#111111]">
                              {pack.title}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {calendarPacks.length === 0 && (
          <div className="border-t border-[#EAEAEA] bg-[#FAFAFA]/60 px-5 py-3 text-xs text-[#666666]">
            {t.queue.calendarNoScheduledHint}
          </div>
        )}
      </section>
    </div>
  );
}
