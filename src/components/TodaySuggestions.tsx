import { ArrowUpRight, CalendarPlus, Loader2, PenLine, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { BrandProfile, DailySuggestion, DailySuggestionSet, PlanEntry } from '../types/content';
import { brandTimeZone, dayInZone, suggestPostTimes } from '../utils/postingTimes';
import { DAILY_SUGGESTION_USD_ESTIMATE } from '../utils/studioHelpers';
import { PaidTag } from './CostTag';
import { PlanEntryForm } from './PlanEntryForm';

export type SuggestionsNote = { kind: 'keyMissing' } | { kind: 'creditsDepleted' } | { kind: 'failed'; brandIds: string[] } | null;

interface TodaySuggestionsProps {
  brands: BrandProfile[];
  sets: DailySuggestionSet[];
  enabledCount: number;
  // Brands switched on that have no suggestions yet today: the ones a click would pay for.
  dueCount: number;
  busy: boolean;
  note: SuggestionsNote;
  now: Date;
  onGenerate: () => void;
  onStatus: (brandId: string, itemId: string, status: 'skipped' | 'planned' | 'opened') => Promise<void>;
  onOpenInCreate: (brandId: string, item: DailySuggestion) => void;
  onSaveEntry: (entry: Partial<PlanEntry>) => Promise<PlanEntry>;
}

const ACTION = 'inline-flex items-center gap-1.5 rounded-md border border-[#232C3F] px-2.5 py-1 text-[13px] text-[#CBD5E1] hover:border-[#3B82F6] hover:text-[#F1F5F9]';

export function TodaySuggestions({ brands, sets, enabledCount, dueCount, busy, note, now, onGenerate, onStatus, onOpenInCreate, onSaveEntry }: TodaySuggestionsProps) {
  const { t, fmt } = useLanguage();
  const [planning, setPlanning] = useState<{ brandId: string; item: DailySuggestion; plannedFor?: string } | null>(null);
  const brandOf = (id: string) => brands.find((b) => b.id === id);
  const platformLabel = { x: t.journal.platformX, carousel: t.journal.platformCarousel, reels: t.journal.platformReels };
  const items = sets.flatMap((s) => s.items.map((item) => ({ brandId: s.brandId, item })));

  const firstTime = (brand: BrandProfile, item: DailySuggestion) => {
    const tz = brandTimeZone(brand);
    const today = suggestPostTimes(brand, item.platform, dayInZone(now, tz), now)[0];
    if (today) return { ...today, tomorrow: false };
    const next = suggestPostTimes(brand, item.platform, dayInZone(new Date(now.getTime() + 86_400_000), tz), now)[0];
    return next ? { ...next, tomorrow: true } : undefined;
  };

  return (
    <section className="rounded-xl border border-[#232C3F] bg-[#121722]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232C3F] px-4 py-3.5">
        <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">{t.suggestions.heading}</h2>
        {enabledCount > 0 && (
          <button type="button" disabled={busy} onClick={onGenerate} className={`${ACTION} disabled:opacity-60`}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {t.suggestions.generate}
            {dueCount > 0 && <PaidTag usd={DAILY_SUGGESTION_USD_ESTIMATE * dueCount} />}
          </button>
        )}
      </div>
      {note && (
        <p role="alert" className="border-b border-[#232C3F] px-4 py-2.5 text-[13px] text-[#FCD34D]">
          {note.kind === 'keyMissing'
            ? t.suggestions.keyMissing
            : note.kind === 'creditsDepleted'
              ? t.suggestions.creditsDepleted
              : fmt(t.suggestions.failed, { brands: note.brandIds.map((id) => brandOf(id)?.name ?? id).join(', ') })}
        </p>
      )}
      {planning && (
        <div className="border-b border-[#232C3F] p-4">
          <PlanEntryForm
            mode="plan"
            brands={brands}
            defaultBrandId={planning.brandId}
            initial={{
              brandId: planning.brandId,
              platform: planning.item.platform,
              title: planning.item.topic,
              note: [planning.item.hook, planning.item.why, planning.item.sourceUrl].filter(Boolean).join('\n'),
              plannedFor: planning.plannedFor,
              source: 'suggestion',
            }}
            onSubmit={async (entry) => {
              const saved = await onSaveEntry(entry);
              await onStatus(planning.brandId, planning.item.id, 'planned').catch(() => {});
              return saved;
            }}
            onClose={() => setPlanning(null)}
          />
        </div>
      )}
      {enabledCount === 0 && items.length === 0 ? (
        <p className="px-4 py-4 text-sm text-[#94A3B8]">{t.suggestions.allOff}</p>
      ) : items.length === 0 ? (
        <p className="px-4 py-4 text-sm text-[#94A3B8]">{t.suggestions.empty}</p>
      ) : (
        <ul className="divide-y divide-[#232C3F]">
          {items.map(({ brandId, item }) => {
            const brand = brandOf(brandId);
            if (!brand) return null;
            const time = firstTime(brand, item);
            const done = item.status !== 'open';
            return (
              <li key={item.id} className={`space-y-1.5 px-4 py-3.5 ${done ? 'opacity-60' : ''}`}>
                <div className="flex flex-wrap items-center gap-2 text-[13px] text-[#94A3B8]">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: brand.accentColor }} aria-hidden="true" />
                  <span className="font-medium text-[#CBD5E1]">{brand.name}</span>
                  <span>· {platformLabel[item.platform]}</span>
                  {time && (
                    <span>
                      · {t.suggestions.suggestedTime} {time.tomorrow && `${t.timing.tomorrow} `}<span className="font-mono text-[#CBD5E1]">{time.label}</span> ({time.source === 'yours' ? t.timing.yours : t.timing.general})
                    </span>
                  )}
                  {done && <span className="rounded border border-[#374561] px-1.5 text-xs text-[#CBD5E1]">{t.suggestions[`status_${item.status}` as 'status_skipped']}</span>}
                </div>
                <p className="font-display text-base font-semibold text-[#F1F5F9]">{item.topic}</p>
                <p className="text-sm text-[#CBD5E1]">
                  <span className="text-[#94A3B8]">{t.suggestions.hook}: </span>
                  {item.hook}
                </p>
                <p className="text-sm text-[#CBD5E1]">
                  <span className="text-[#94A3B8]">{t.suggestions.why}: </span>
                  {item.why}
                </p>
                {item.sourceUrl && (
                  <a href={item.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[13px] text-[#93C5FD] hover:underline">
                    {t.suggestions.source} <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                )}
                {!done && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button type="button" className={ACTION} onClick={() => onOpenInCreate(brandId, item)}>
                      <PenLine className="h-3.5 w-3.5" />
                      {t.suggestions.openInCreate}
                    </button>
                    <button type="button" className={ACTION} onClick={() => setPlanning({ brandId, item, plannedFor: time?.iso })}>
                      <CalendarPlus className="h-3.5 w-3.5" />
                      {t.suggestions.addToPlan}
                    </button>
                    <button type="button" className="rounded-md px-2.5 py-1 text-[13px] text-[#94A3B8] hover:text-[#F1F5F9]" onClick={() => void onStatus(brandId, item.id, 'skipped')}>
                      {t.suggestions.skip}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
