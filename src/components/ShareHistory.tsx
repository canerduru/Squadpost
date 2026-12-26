import { ArrowUpRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { BrandProfile, ContentPack, PlanEntry, PlanPlatform } from '../types/content';
import type { BrandScope } from '../utils/brandScope';
import { buildHistory } from '../utils/shareHistory';
import { Chip, NEUTRAL_CHIP_CLASS } from './StatusChip';

interface ShareHistoryProps {
  brands: BrandProfile[];
  packs: ContentPack[];
  entries: PlanEntry[];
  scope: BrandScope;
  onOpenPack: (packId: string) => void;
  onOpenEntry: (entryId: string) => void;
}

const FIELD = 'rounded-lg border border-[#232C3F] bg-[#0B0E14] px-2.5 py-1.5 font-mono text-sm text-[#F1F5F9] focus:border-[#3B82F6] focus:outline-none';

export function ShareHistory({ brands, packs, entries, scope, onOpenPack, onOpenEntry }: ShareHistoryProps) {
  const { language, t, fmt } = useLanguage();
  const locale = language === 'TR' ? 'tr-TR' : 'en-US';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const rows = useMemo(() => buildHistory(packs, entries, { scope, from: from || undefined, to: to || undefined }), [packs, entries, scope, from, to]);
  const brandById = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands]);
  const platformLabels: Record<PlanPlatform, string> = {
    x: t.journal.platformX,
    carousel: t.journal.platformCarousel,
    reels: t.journal.platformReels,
    other: t.journal.platformOther,
  };

  return (
    <section className="rounded-xl border border-[#232C3F] bg-[#121722]">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#232C3F] px-4 py-3.5">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">
            {t.journal.historyTab} <span className="font-mono text-sm font-normal text-[#7C8EA6]">{fmt(t.journal.historyCount, { count: rows.length })}</span>
          </h2>
          <p className="mt-0.5 text-[13px] text-[#94A3B8]">{t.journal.historyHint}</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1">
            <span className="block text-xs text-[#94A3B8]">{t.journal.historyFrom}</span>
            <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={FIELD} />
          </label>
          <label className="space-y-1">
            <span className="block text-xs text-[#94A3B8]">{t.journal.historyTo}</span>
            <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={FIELD} />
          </label>
          {(from || to) && (
            <button
              type="button"
              onClick={() => {
                setFrom('');
                setTo('');
              }}
              className="h-9 text-[13px] font-medium text-[#93C5FD] hover:underline"
            >
              {t.journal.historyClear}
            </button>
          )}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-5 text-sm text-[#94A3B8]">{t.journal.historyEmpty}</p>
      ) : (
        <ul className="divide-y divide-[#232C3F]">
          {rows.map((row) => {
            const brand = brandById.get(row.brandId);
            return (
              <li key={`${row.kind}:${row.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <span className="w-[120px] shrink-0 font-mono text-[13px] text-[#CBD5E1]">
                  {new Date(row.at).toLocaleString(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-[13px]">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-[#374561]" style={{ backgroundColor: brand?.accentColor ?? '#7C8EA6' }} aria-hidden="true" />
                    <span className="text-[#CBD5E1]">{brand?.name ?? t.common.unknownBrand}</span>
                    <Chip className={row.kind === 'entry' ? 'border-dashed border-[#64748B] text-[#CBD5E1]' : NEUTRAL_CHIP_CLASS}>
                      {row.kind === 'entry' ? t.journal.historyKindEntry : t.journal.historyKindPack}
                    </Chip>
                    {row.platforms.map((p) => (
                      <span key={p} className="font-mono text-xs text-[#94A3B8]">
                        {platformLabels[p]}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => (row.kind === 'pack' ? onOpenPack(row.id) : onOpenEntry(row.id))}
                    className="mt-0.5 block max-w-full truncate text-left text-sm font-semibold text-[#F1F5F9] hover:text-[#93C5FD]"
                  >
                    {row.title}
                  </button>
                </div>
                <div className="flex flex-wrap gap-3">
                  {row.links.map((url) => (
                    <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[13px] font-medium text-[#93C5FD] hover:underline">
                      <span className="max-w-[180px] truncate">{new URL(url).hostname.replace(/^www\./, '')}</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
