import { ArrowUpRight, Bell, KeyRound, Loader2, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { discoverAdapter, type DiscoverResult, type DiscoverSearchResponse, type SavedWithFacts } from '../services/discoverAdapter';
import type { BrandProfile, DiscoverAlert, FollowedChannel } from '../types/content';
import { estimateAnalyzeUsd, estimateYoutubeCost } from '../utils/youtubeQuota';
import { ConfirmBox } from './ConfirmBox';
import { PaidTag } from './CostTag';
import { DiscoverSaved, type CreateSeed } from './DiscoverSaved';

interface DiscoverViewProps {
  brands: BrandProfile[];
  brandId: string;
  onSelectBrand: (brandId: string) => void;
  youtubeConfigured?: boolean;
  alerts: DiscoverAlert[];
  onAlertsChanged: () => void;
  onOpenInCreate: (seed: CreateSeed) => void;
}

const FIELD = 'w-full rounded-lg border border-[#232C3F] bg-[#0B0E14] px-3 py-2 text-sm text-[#F1F5F9] focus:border-[#3B82F6] focus:outline-none';
const LABEL = 'block text-[13px] font-medium text-[#CBD5E1]';
const SMALL_BUTTON =
  'inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#374561] bg-[#181F2E] px-3 text-[13px] font-medium text-[#F1F5F9] transition-colors hover:border-[#4B5B7C] disabled:opacity-60';

function Card({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-[#232C3F] bg-[#121722]">
      <div className="border-b border-[#232C3F] px-4 py-3.5">
        <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">{title}</h2>
        {hint && <p className="mt-0.5 text-[13px] text-[#94A3B8]">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export function DiscoverView({ brands, brandId, onSelectBrand, youtubeConfigured, alerts, onAlertsChanged, onOpenInCreate }: DiscoverViewProps) {
  const { language, t, fmt } = useLanguage();
  const locale = language === 'TR' ? 'tr-TR' : 'en-US';
  const brand = brands.find((b) => b.id === brandId) ?? brands[0];
  const count = (n: number) => new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  const clock = (iso: string) => new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
  const errorText = useCallback(
    (err: unknown) => {
      const code = (err as { code?: string }).code;
      return (code && (t.discover.errors as Record<string, string>)[code]) || t.discover.errors.generic;
    },
    [t],
  );

  const [query, setQuery] = useState('');
  const [days, setDays] = useState(14);
  const [region, setRegion] = useState('');
  const [lang, setLang] = useState('');
  const [result, setResult] = useState<DiscoverSearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [channels, setChannels] = useState<FollowedChannel[]>([]);
  const [channelInput, setChannelInput] = useState('');
  const [channelError, setChannelError] = useState<string | null>(null);
  const [checkNote, setCheckNote] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ items: SavedWithFacts[]; fetchedAt?: string }>({ items: [] });
  const [confirmAnalyze, setConfirmAnalyze] = useState<DiscoverResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Region and language follow the brand's output language until the founder changes them.
  useEffect(() => {
    if (!brand) return;
    setRegion(brand.outputLanguage === 'TR' ? 'TR' : '');
    setLang(brand.outputLanguage === 'TR' ? 'tr' : 'en');
    setResult(null);
  }, [brand?.id, brand?.outputLanguage]);

  const reloadSaved = useCallback(async () => {
    if (!brand) return;
    const body = await discoverAdapter.listSaved(brand.id);
    setSaved(body);
  }, [brand?.id]);

  useEffect(() => {
    if (!brand) return;
    void reloadSaved().catch(() => setSaved({ items: [] }));
    if (youtubeConfigured) void discoverAdapter.listChannels(brand.id).then(setChannels, () => setChannels([]));
  }, [brand?.id, youtubeConfigured, reloadSaved]);

  if (!brand) return null;

  const keywordCount = query.trim() ? 1 : Math.max(1, (brand.customMetadata?.trendKeywords ?? '').split(',').filter((k) => k.trim()).length);
  const searchCost = estimateYoutubeCost('search', Math.min(keywordCount, 8));
  const savedVideoIds = new Set(saved.items.flatMap((i) => (i.videoId ? [i.videoId] : [])));
  const followedIds = new Set(channels.map((c) => c.channelId));
  const brandAlerts = alerts.filter((a) => a.brandId === brand.id);

  const search = async (refresh = false) => {
    setSearching(true);
    setSearchError(null);
    try {
      setResult(await discoverAdapter.search({ brandId: brand.id, query: query.trim() || undefined, days, regionCode: region.trim(), language: lang.trim(), refresh }));
    } catch (err) {
      setSearchError(errorText(err));
    } finally {
      setSearching(false);
    }
  };

  const withBusy = async (key: string, task: () => Promise<void>, onError: (text: string) => void) => {
    setBusy(key);
    try {
      await task();
    } catch (err) {
      onError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const saveResult = async (item: DiscoverResult) => {
    const existing = saved.items.find((i) => i.videoId === item.videoId);
    if (existing) return existing.id;
    const created = await discoverAdapter.save({ brandId: brand.id, url: item.url, label: '', note: '' });
    await reloadSaved();
    return created.id;
  };

  const follow = (input: string) =>
    withBusy(
      `follow:${input}`,
      async () => {
        setChannelError(null);
        await discoverAdapter.followChannel(brand.id, input);
        setChannelInput('');
        setChannels(await discoverAdapter.listChannels(brand.id));
      },
      setChannelError,
    );

  const searchPanel = (
    <Card title={t.discover.searchHeading} hint={t.discover.shortsOnly}>
      <form
        className="flex flex-wrap items-end gap-3 px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <label className="min-w-[11rem] flex-1 space-y-1">
          <span className={LABEL}>{t.discover.searchBrand}</span>
          <select value={brand.id} onChange={(e) => onSelectBrand(e.target.value)} className={FIELD}>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-[14rem] flex-[2] space-y-1">
          <span className={LABEL}>{t.discover.searchQuery}</span>
          <input value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} placeholder={t.discover.searchQueryPlaceholder} className={FIELD} />
        </label>
        <label className="space-y-1">
          <span className={LABEL}>{t.discover.searchDays}</span>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} className={FIELD}>
            {[7, 14, 30].map((d) => (
              <option key={d} value={d}>
                {fmt(t.discover.searchDaysOption, { days: d })}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1" title={t.discover.searchRegionHint}>
          <span className={LABEL}>{t.discover.searchRegion}</span>
          <input value={region} maxLength={2} onChange={(e) => setRegion(e.target.value.toUpperCase())} className={`${FIELD} w-20 font-mono`} />
        </label>
        <label className="space-y-1">
          <span className={LABEL}>{t.discover.searchLanguage}</span>
          <input value={lang} maxLength={2} onChange={(e) => setLang(e.target.value.toLowerCase())} className={`${FIELD} w-20 font-mono`} />
        </label>
        <div className="flex w-full flex-wrap items-center gap-3">
          <button type="submit" disabled={searching} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60">
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            <span>{searching ? t.discover.searching : t.discover.searchButton}</span>
          </button>
          {result && (
            <button type="button" disabled={searching} onClick={() => void search(true)} className={SMALL_BUTTON}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t.discover.searchRefresh}</span>
            </button>
          )}
          <span className="font-mono text-xs text-[#94A3B8]">{fmt(t.discover.quotaLine, searchCost)}</span>
        </div>
      </form>
      <p className="border-t border-[#232C3F] px-4 py-2.5 text-xs text-[#7C8EA6]">{t.discover.rawNumbersNote}</p>
      {searchError && (
        <p role="alert" className="px-4 pb-3 text-[13px] text-[#FCA5A5]">
          {searchError}
        </p>
      )}
      {result && (
        <div className="border-t border-[#232C3F]">
          <p className="px-4 pt-3 text-xs text-[#94A3B8]">
            {result.cached ? fmt(t.discover.cachedNote, { time: clock(result.fetchedAt) }) : fmt(t.discover.fetchedNote, { time: clock(result.fetchedAt) })}
          </p>
          {result.items.length === 0 ? (
            <p className="px-4 py-4 text-sm text-[#94A3B8]">{t.discover.resultsEmpty}</p>
          ) : (
            <ul className="divide-y divide-[#232C3F]">
              {result.items.map((item) => (
                <li key={item.videoId} className="space-y-2 px-4 py-3.5" data-testid={`discover-result-${item.videoId}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <a href={item.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 text-sm font-semibold text-[#F1F5F9] hover:text-[#93C5FD]">
                        <span className="line-clamp-2">{item.title}</span>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                      </a>
                      <p className="mt-0.5 text-[13px] text-[#94A3B8]">
                        {item.channelTitle} · {new Date(item.publishedAt).toLocaleDateString(locale, { day: 'numeric', month: 'short' })} · {fmt(t.discover.durationSec, { sec: item.durationSec })}
                      </p>
                      <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-xs text-[#CBD5E1]">
                        <span>{item.views !== null ? fmt(t.discover.views, { count: count(item.views) }) : '—'}</span>
                        <span>{item.subscribers !== null ? fmt(t.discover.subscribers, { count: count(item.subscribers) }) : t.discover.subscribersHidden}</span>
                        <span>
                          {item.recent
                            ? fmt(t.discover.recentRange, { count: item.recent.count, min: count(item.recent.min), max: count(item.recent.max) })
                            : t.discover.recentNone}
                        </span>
                        <a href={item.url} target="_blank" rel="noopener noreferrer" className="text-[#93C5FD] hover:underline">
                          {t.discover.youtubeData}
                        </a>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy !== null || savedVideoIds.has(item.videoId)}
                        onClick={() => void withBusy(`save:${item.videoId}`, async () => void (await saveResult(item)), setSearchError)}
                        className={SMALL_BUTTON}
                      >
                        {savedVideoIds.has(item.videoId) ? t.discover.saved : t.discover.save}
                      </button>
                      <button type="button" disabled={busy !== null} onClick={() => setConfirmAnalyze(item)} className={SMALL_BUTTON}>
                        {busy === `analyze:${item.videoId}` && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        <span>{t.discover.analyze}</span>
                        <PaidTag />
                      </button>
                      <button
                        type="button"
                        disabled={busy !== null || followedIds.has(item.channelId)}
                        onClick={() => void follow(item.channelId)}
                        className={SMALL_BUTTON}
                      >
                        {followedIds.has(item.channelId) ? t.discover.following : t.discover.followChannel}
                      </button>
                    </div>
                  </div>
                  {confirmAnalyze?.videoId === item.videoId && (
                    <ConfirmBox
                      message={fmt(t.discover.analyzeConfirm, { usd: `$${estimateAnalyzeUsd(item.durationSec).toFixed(2)}` })}
                      confirmLabel={t.discover.analyzeConfirmButton}
                      onCancel={() => setConfirmAnalyze(null)}
                      onConfirm={() => {
                        setConfirmAnalyze(null);
                        void withBusy(
                          `analyze:${item.videoId}`,
                          async () => {
                            const id = await saveResult(item);
                            await discoverAdapter.analyze(id);
                            await reloadSaved();
                          },
                          setSearchError,
                        );
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );

  const channelsPanel = (
    <Card title={t.discover.channelsHeading} hint={t.discover.channelsHint}>
      <form
        className="flex gap-2 px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (channelInput.trim()) void follow(channelInput.trim());
        }}
      >
        <input value={channelInput} onChange={(e) => setChannelInput(e.target.value)} placeholder={t.discover.channelInput} aria-label={t.discover.channelInput} className={`${FIELD} min-w-0`} />
        <button type="submit" disabled={!channelInput.trim() || busy !== null} className={`${SMALL_BUTTON} shrink-0 whitespace-nowrap`}>
          {t.discover.channelAdd}
        </button>
      </form>
      {channelError && (
        <p role="alert" className="px-4 pb-2 text-[13px] text-[#FCA5A5]">
          {channelError}
        </p>
      )}
      {channels.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-[#94A3B8]">{t.discover.channelsEmpty}</p>
      ) : (
        <ul className="divide-y divide-[#232C3F] border-t border-[#232C3F]">
          {channels.map((c) => (
            <li key={c.channelId} className="flex items-center justify-between gap-2 px-4 py-2.5">
              <a href={`https://www.youtube.com/channel/${c.channelId}`} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate text-sm text-[#F1F5F9] hover:text-[#93C5FD]">
                {c.title} {c.handle && <span className="font-mono text-xs text-[#7C8EA6]">{c.handle}</span>}
              </a>
              <button
                type="button"
                aria-label={t.discover.channelRemove}
                onClick={() =>
                  void withBusy(`unfollow:${c.channelId}`, async () => {
                    await discoverAdapter.unfollowChannel(brand.id, c.channelId);
                    setChannels(await discoverAdapter.listChannels(brand.id));
                  }, setChannelError)
                }
                className="rounded-md p-1.5 text-[#7C8EA6] hover:bg-[#181F2E] hover:text-[#FCA5A5]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-[#232C3F] px-4 py-3">
        <button
          type="button"
          disabled={busy !== null}
          onClick={() =>
            void withBusy('check', async () => {
              const r = await discoverAdapter.checkNow();
              setCheckNote(fmt(t.discover.checked, r));
              onAlertsChanged();
            }, setChannelError)
          }
          className={SMALL_BUTTON}
        >
          {busy === 'check' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          <span>{t.discover.checkNow}</span>
        </button>
        <span className="font-mono text-xs text-[#94A3B8]">{fmt(t.discover.checkQuota, { count: channels.length, units: estimateYoutubeCost('followCheck', channels.length).units })}</span>
        {checkNote && <span className="text-[13px] text-[#86EFAC]">{checkNote}</span>}
      </div>
    </Card>
  );

  const alertsPanel = (
    <Card title={t.discover.alertsHeading} hint={t.discover.alertRule}>
      {brandAlerts.length === 0 ? (
        <p className="px-4 py-4 text-sm text-[#94A3B8]">{t.discover.alertsEmpty}</p>
      ) : (
        <ul className="divide-y divide-[#232C3F]">
          {brandAlerts.map((a) => {
            const url = `https://www.youtube.com/shorts/${a.videoId}`;
            return (
              <li key={a.videoId} className="px-4 py-3" data-testid={`discover-alert-${a.videoId}`}>
                <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-start gap-1.5 text-sm font-semibold text-[#F1F5F9] hover:text-[#93C5FD]">
                  <Bell className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#60A5FA]" />
                  <span className="line-clamp-2">{a.title}</span>
                </a>
                <p className="mt-0.5 text-[13px] text-[#94A3B8]">{a.channelTitle}</p>
                <p className="mt-0.5 font-mono text-xs text-[#CBD5E1]">
                  {fmt(t.discover.alertLine, { views: a.views !== null ? count(a.views) : '—', max: count(a.earlierMax) })}{' '}
                  <a href={url} target="_blank" rel="noopener noreferrer" className="text-[#93C5FD] hover:underline">
                    {t.discover.youtubeData}
                  </a>
                  {` · ${new Date(a.foundAt).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}`}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );

  return (
    <div className="space-y-5 pb-10">
      <div>
        <h1 className="font-display text-2xl font-bold leading-tight tracking-tight text-[#F1F5F9]">{t.discover.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-[#94A3B8]">{t.discover.subtitle}</p>
      </div>

      {youtubeConfigured === false ? (
        <section className="rounded-xl border border-[#5C4510] bg-[#2A2008] px-5 py-4" data-testid="discover-no-key">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-[#FCD34D]">
            <KeyRound className="h-4 w-4" />
            {t.discover.noKeyTitle}
          </h2>
          <p className="mt-1 text-sm text-[#CBD5E1]">{t.discover.noKeyBody}</p>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-[#CBD5E1]">
            <li>{t.discover.noKeyStep1}</li>
            <li>{t.discover.noKeyStep2}</li>
            <li>{t.discover.noKeyStep3}</li>
          </ol>
          <p className="mt-3 text-[13px] text-[#94A3B8]">{t.discover.noKeySaveBox}</p>
        </section>
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="min-w-0">{searchPanel}</div>
          <div className="space-y-5">
            {alertsPanel}
            {channelsPanel}
          </div>
        </div>
      )}

      <DiscoverSaved brand={brand} items={saved.items} fetchedAt={saved.fetchedAt} onReload={reloadSaved} onOpenInCreate={onOpenInCreate} errorText={errorText} />
    </div>
  );
}
