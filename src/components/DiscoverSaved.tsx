import { ArrowUpRight, Loader2, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { discoverAdapter, type AdaptResult, type SavedWithFacts } from '../services/discoverAdapter';
import type { BrandProfile, EpisodeSuggestion, PostIdea } from '../types/content';
import { ADAPT_USD_ESTIMATE, estimateAnalyzeUsd } from '../utils/youtubeQuota';
import { ConfirmBox } from './ConfirmBox';
import { PaidTag } from './CostTag';
import { Chip, NEUTRAL_CHIP_CLASS } from './StatusChip';

export interface CreateSeed {
  brandId: string;
  idea?: PostIdea;
  episode?: EpisodeSuggestion;
}

interface DiscoverSavedProps {
  brand: BrandProfile;
  items: SavedWithFacts[];
  fetchedAt?: string;
  onReload: () => Promise<void>;
  onOpenInCreate: (seed: CreateSeed) => void;
  errorText: (err: unknown) => string;
}

const FIELD = 'w-full rounded-lg border border-[#232C3F] bg-[#0B0E14] px-3 py-2 text-sm text-[#F1F5F9] focus:border-[#3B82F6] focus:outline-none';
const SMALL_BUTTON =
  'inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#374561] bg-[#181F2E] px-3 text-[13px] font-medium text-[#F1F5F9] transition-colors hover:border-[#4B5B7C] disabled:opacity-60';

export function DiscoverSaved({ brand, items, fetchedAt, onReload, onOpenInCreate, errorText }: DiscoverSavedProps) {
  const { language, t, fmt } = useLanguage();
  const locale = language === 'TR' ? 'tr-TR' : 'en-US';
  const count = (n: number) => new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  const usd = (n: number) => `$${n.toFixed(n < 0.01 ? 3 : 2)}`;
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; kind: 'analyze' | 'adapt' } | null>(null);
  const [results, setResults] = useState<Record<string, AdaptResult>>({});
  const [editing, setEditing] = useState<{ id: string; label: string; note: string } | null>(null);

  const labels = useMemo(() => [...new Set(items.map((i) => i.label).filter(Boolean))].sort(), [items]);
  const shown = filter ? items.filter((i) => i.label === filter) : items;

  const run = async (key: string, task: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await task();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const addLink = () =>
    run('add', async () => {
      await discoverAdapter.save({ brandId: brand.id, url: url.trim(), label, note });
      setUrl('');
      setLabel('');
      setNote('');
      await onReload();
    });

  const endingLabel = (ending: 'cliffhanger' | 'payoff') => (ending === 'cliffhanger' ? t.discover.endingCliffhanger : t.discover.endingPayoff);

  return (
    <section className="rounded-xl border border-[#232C3F] bg-[#121722]" data-testid="discover-saved">
      <div className="border-b border-[#232C3F] px-4 py-3.5">
        <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">{t.discover.saveBoxHeading}</h2>
        <p className="mt-0.5 text-[13px] text-[#94A3B8]">{t.discover.saveBoxHint}</p>
      </div>

      <form
        className="grid grid-cols-1 gap-2 border-b border-[#232C3F] px-4 py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          void addLink();
        }}
      >
        <input value={url} onChange={(e) => setUrl(e.target.value)} type="url" inputMode="url" maxLength={500} placeholder="https://" aria-label={t.discover.saveUrl} className={`${FIELD} font-mono`} />
        <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder={t.discover.saveLabel} aria-label={t.discover.saveLabel} className={FIELD} />
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder={t.discover.saveNote} aria-label={t.discover.saveNote} className={FIELD} />
        <button type="submit" disabled={!url.trim() || busy === 'add'} className="inline-flex h-9 items-center justify-center rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60">
          {t.discover.saveButton}
        </button>
      </form>

      {labels.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-b border-[#232C3F] px-4 py-2.5">
          {['', ...labels].map((l) => (
            <button
              key={l || 'all'}
              type="button"
              aria-pressed={filter === l}
              onClick={() => setFilter(l)}
              className={`rounded-full border px-2.5 py-0.5 text-[13px] ${filter === l ? 'border-[#3B82F6] bg-[#0F1F3A] text-[#93C5FD]' : 'border-[#232C3F] text-[#94A3B8] hover:text-[#F1F5F9]'}`}
            >
              {l || t.discover.saveFilterAll}
            </button>
          ))}
        </div>
      )}

      {error && (
        <p role="alert" className="px-4 pt-3 text-[13px] text-[#FCA5A5]">
          {error}
        </p>
      )}

      {shown.length === 0 ? (
        <p className="px-4 py-5 text-sm text-[#94A3B8]">{t.discover.saveEmpty}</p>
      ) : (
        <ul className="divide-y divide-[#232C3F]">
          {shown.map((item) => {
            const result = results[item.id];
            const canAdapt = Boolean(item.analysis || item.note);
            return (
              <li key={item.id} className="space-y-2 px-4 py-3.5" data-testid={`saved-${item.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Chip className={NEUTRAL_CHIP_CLASS}>{item.platform}</Chip>
                      {item.label && <Chip className="border-[#1E3F73] bg-[#0F1F3A] text-[#93C5FD]">{item.label}</Chip>}
                    </div>
                    <a href={item.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-sm font-semibold text-[#F1F5F9] hover:text-[#93C5FD]">
                      <span className="truncate">{item.youtube?.title || item.url}</span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                    </a>
                    {item.youtube && (
                      <p className="mt-0.5 font-mono text-xs text-[#94A3B8]">
                        {item.youtube.views !== null ? fmt(t.discover.savedYoutubeFacts, { views: count(item.youtube.views), channel: item.youtube.channelTitle }) : item.youtube.channelTitle}
                        {' · '}
                        <a href={item.url} target="_blank" rel="noopener noreferrer" className="text-[#93C5FD] hover:underline">
                          {t.discover.youtubeData}
                        </a>
                        {fetchedAt && ` · ${new Date(fetchedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false })}`}
                      </p>
                    )}
                    {(item.platform === 'instagram' || item.platform === 'tiktok') && <p className="mt-0.5 text-xs text-[#7C8EA6]">{t.discover.noteOnly}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.videoId && (
                      <button type="button" disabled={busy !== null} onClick={() => setConfirm({ id: item.id, kind: 'analyze' })} className={SMALL_BUTTON}>
                        {busy === `analyze:${item.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        <span>{t.discover.analyze}</span>
                        <PaidTag />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy !== null || !canAdapt}
                      title={canAdapt ? undefined : t.discover.adaptNeedsInput}
                      onClick={() => setConfirm({ id: item.id, kind: 'adapt' })}
                      className={SMALL_BUTTON}
                    >
                      {busy === `adapt:${item.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      <span>{t.discover.adapt}</span>
                      <PaidTag />
                    </button>
                    <button type="button" onClick={() => setEditing({ id: item.id, label: item.label, note: item.note })} className="text-[13px] font-medium text-[#93C5FD] hover:underline">
                      {t.discover.editNote}
                    </button>
                    <button
                      type="button"
                      aria-label={t.discover.deleteItem}
                      onClick={() => void run(`remove:${item.id}`, async () => {
                        await discoverAdapter.removeSaved(item.id);
                        await onReload();
                      })}
                      className="rounded-md p-1.5 text-[#7C8EA6] hover:bg-[#181F2E] hover:text-[#FCA5A5]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {editing?.id === item.id ? (
                  <form
                    className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(`edit:${item.id}`, async () => {
                        await discoverAdapter.editSaved(item.id, { label: editing.label, note: editing.note });
                        setEditing(null);
                        await onReload();
                      });
                    }}
                  >
                    <input value={editing.label} maxLength={60} onChange={(e) => setEditing({ ...editing, label: e.target.value })} aria-label={t.discover.saveLabel} className={FIELD} />
                    <input value={editing.note} maxLength={2000} onChange={(e) => setEditing({ ...editing, note: e.target.value })} aria-label={t.discover.saveNote} className={FIELD} />
                    <button type="submit" className={SMALL_BUTTON}>
                      {t.common.save}
                    </button>
                  </form>
                ) : (
                  item.note && <p className="text-[13px] text-[#CBD5E1]">{item.note}</p>
                )}

                {confirm?.id === item.id && (
                  <ConfirmBox
                    message={
                      confirm.kind === 'analyze'
                        ? fmt(t.discover.analyzeConfirm, { usd: usd(estimateAnalyzeUsd(item.youtube?.durationSec ?? 0)) })
                        : fmt(t.discover.adaptConfirm, { brand: brand.name, usd: usd(ADAPT_USD_ESTIMATE) })
                    }
                    confirmLabel={confirm.kind === 'analyze' ? t.discover.analyzeConfirmButton : t.discover.adaptConfirmButton}
                    onCancel={() => setConfirm(null)}
                    onConfirm={() => {
                      const kind = confirm.kind;
                      setConfirm(null);
                      void run(`${kind}:${item.id}`, async () => {
                        if (kind === 'analyze') {
                          await discoverAdapter.analyze(item.id);
                          await onReload();
                        } else {
                          const adapted = await discoverAdapter.adapt(item.id);
                          setResults((prev) => ({ ...prev, [item.id]: adapted }));
                        }
                      });
                    }}
                  />
                )}

                {item.analysis && (
                  <dl className="grid grid-cols-1 gap-x-4 gap-y-1 rounded-lg border border-[#232C3F] bg-[#0F141F] px-3 py-2.5 text-[13px] sm:grid-cols-[120px_minmax(0,1fr)]">
                    <dt className="text-[#94A3B8]">{t.discover.analysisHook}</dt>
                    <dd className="text-[#F1F5F9]">{item.analysis.hook}</dd>
                    <dt className="text-[#94A3B8]">{t.discover.analysisTurns}</dt>
                    <dd className="text-[#F1F5F9]">
                      {item.analysis.turns} · {t.discover.analysisEnding}: {endingLabel(item.analysis.ending)}
                    </dd>
                    <dt className="text-[#94A3B8]">{t.discover.analysisStructure}</dt>
                    <dd className="text-[#F1F5F9]">{item.analysis.structure}</dd>
                    <dt className="text-[#94A3B8]">{t.discover.analysisWhy}</dt>
                    <dd className="text-[#F1F5F9]">{item.analysis.whyItWorks}</dd>
                  </dl>
                )}

                {result && (
                  <div className="space-y-2 rounded-lg border border-[#1E3F73] bg-[#0F1F3A]/40 px-3 py-2.5">
                    <p className="font-display text-[13px] font-semibold text-[#93C5FD]">{result.kind === 'ideas' ? t.discover.adaptIdeas : t.discover.adaptEpisodes}</p>
                    <ul className="space-y-2">
                      {result.kind === 'ideas'
                        ? result.ideas.map((idea, i) => (
                            <li key={i} className="flex flex-wrap items-start justify-between gap-2">
                              <span className="min-w-0 flex-1 text-[13px] text-[#F1F5F9]">
                                <span className="font-mono text-xs text-[#94A3B8]">{idea.angle}</span> {idea.core}
                              </span>
                              <button type="button" onClick={() => onOpenInCreate({ brandId: brand.id, idea })} className={SMALL_BUTTON}>
                                {t.discover.openInCreate}
                              </button>
                            </li>
                          ))
                        : result.suggestions.map((s, i) => (
                            <li key={i} className="flex flex-wrap items-start justify-between gap-2">
                              <span className="min-w-0 flex-1 text-[13px] text-[#F1F5F9]">
                                <span className="font-semibold">{s.title}</span> {s.story}
                              </span>
                              <button type="button" onClick={() => onOpenInCreate({ brandId: brand.id, episode: s })} className={SMALL_BUTTON}>
                                {t.discover.openInCreate}
                              </button>
                            </li>
                          ))}
                    </ul>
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
