import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApprovalQueue } from './components/ApprovalQueue';
import { BrandManager } from './components/BrandManager';
import { CreateStudio } from './components/CreateStudio';
import { Menu, Plus } from 'lucide-react';
import { MissionCockpit } from './components/MissionCockpit';
import { PageHeader } from './components/PageHeader';
import { ScheduleCalendar } from './components/ScheduleCalendar';
import { Sidebar } from './components/Sidebar';
import { SystemHandoff } from './components/SystemHandoff';
import { TodayView, type HealthFlags } from './components/TodayView';
import { NotificationBell } from './components/NotificationBell';
import { DiscoverView } from './components/DiscoverView';
import type { CreateSeed } from './components/DiscoverSaved';
import { discoverAdapter } from './services/discoverAdapter';
import { suggestionsAdapter } from './services/suggestionsAdapter';
import { TodaySuggestions, type SuggestionsNote } from './components/TodaySuggestions';
import { dayInZone } from './utils/postingTimes';
import { useLanguage } from './i18n/LanguageContext';
import { storageService } from './services/storageService';
import {
  BRAND_SCOPE_STORAGE_KEY,
  draftCountsByBrand,
  scopeAfterBrandChange,
  scopeForOpenedPack,
  scopeFromStorage,
  scopeStorageValue,
  type BrandScope,
} from './utils/brandScope';
import { createPendingSaves, planUnloadSaves } from './utils/pendingSaves';
import { browserNotifyCandidates, buildNotifications, type AppNotification } from './utils/notifications';
import { BROWSER_NOTIFY_KEY, readShownKeys, writeShownKeys } from './utils/browserNotify';
import type {
  DailySuggestionSet,
  ActiveSection,
  BrandProfile,
  ContentPack,
  DiscoverAlert,
  PlanEntry,
  QueueStatus,
} from './types/content';

const SAVE_DEBOUNCE_MS = 500;
const SAVE_RETRY_MS = 5000;

function readStoredScopeMode(): string | null {
  try {
    return window.localStorage.getItem(BRAND_SCOPE_STORAGE_KEY);
  } catch {
    return null;
  }
}

const SUGGESTIONS_DAY_KEY = 'squadpost.v1.suggestionsDay';

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

export default function App() {
  const { t } = useLanguage();
  const [activeSection, setActiveSection] = useState<ActiveSection>('today');
  const [brands, setBrands] = useState<BrandProfile[]>([]);
  const [packs, setPacks] = useState<ContentPack[]>([]);
  const [activeBrandId, setActiveBrandId] = useState<string>('');
  const [brandScope, setBrandScope] = useState<BrandScope>('all');
  const [selectedPackId, setSelectedPackId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const [hydrateError, setHydrateError] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [health, setHealth] = useState<HealthFlags>({});
  const [entries, setEntries] = useState<PlanEntry[]>([]);
  const [reads, setReads] = useState<string[]>([]);
  const [now, setNow] = useState(() => new Date());
  const [focusEntryId, setFocusEntryId] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<DiscoverAlert[]>([]);
  const [createSeed, setCreateSeed] = useState<CreateSeed | null>(null);
  const [suggestionSets, setSuggestionSets] = useState<DailySuggestionSet[]>([]);
  const [suggestionsBusy, setSuggestionsBusy] = useState(false);
  const [suggestionsNote, setSuggestionsNote] = useState<SuggestionsNote>(null);
  const saveTimersRef = useRef<Map<string, number>>(new Map());
  const pendingSavesRef = useRef(createPendingSaves());
  const inFlightSavesRef = useRef<Map<string, Promise<boolean>>>(new Map());

  const clearPendingSaves = useCallback((packId?: string) => {
    if (packId) {
      const timer = saveTimersRef.current.get(packId);
      if (timer !== undefined) {
        window.clearTimeout(timer);
        saveTimersRef.current.delete(packId);
      }
      pendingSavesRef.current.forget(packId);
      return;
    }
    saveTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    saveTimersRef.current.clear();
    pendingSavesRef.current.forget();
  }, []);

  // Both only touch refs and state setters, so any render's copy behaves the same.
  function sendSave(pack: ContentPack, keepalive = false): Promise<boolean> {
    const done = storageService
      .savePack(pack, { keepalive })
      .then(
        () => true as const,
        (err: unknown) => ((err as { status?: number }).status === 404 ? ('gone' as const) : false),
      )
      .then((result) => {
        const ok = result === true;
        const next = pendingSavesRef.current.settle(pack, result);
        if (inFlightSavesRef.current.get(pack.id) === done) inFlightSavesRef.current.delete(pack.id);
        if (ok) setSaveFailed(false);
        if (next === 'retry') {
          setSaveFailed(true);
          scheduleSave(pack.id, SAVE_RETRY_MS);
        } else if (next === 'next' && !saveTimersRef.current.has(pack.id)) {
          scheduleSave(pack.id, 0);
        }
        return ok;
      });
    inFlightSavesRef.current.set(pack.id, done);
    return done;
  }

  // Sends the pack's pending edits now and resolves once nothing is queued or in flight; rejects if a save fails.
  async function flushPackSave(packId: string): Promise<void> {
    for (;;) {
      const inFlight = inFlightSavesRef.current.get(packId);
      if (inFlight) {
        if (!(await inFlight)) throw new Error('save_failed');
        continue;
      }
      const timer = saveTimersRef.current.get(packId);
      if (timer !== undefined) {
        window.clearTimeout(timer);
        saveTimersRef.current.delete(packId);
      }
      const pack = pendingSavesRef.current.take(packId);
      if (!pack) return;
      if (!(await sendSave(pack))) throw new Error('save_failed');
    }
  }

  function scheduleSave(packId: string, delayMs: number) {
    const existingTimer = saveTimersRef.current.get(packId);
    if (existingTimer !== undefined) window.clearTimeout(existingTimer);
    const timerId = window.setTimeout(() => {
      saveTimersRef.current.delete(packId);
      const pack = pendingSavesRef.current.take(packId);
      if (pack) sendSave(pack);
    }, delayMs);
    saveTimersRef.current.set(packId, timerId);
  }

  const hydrate = useCallback(async () => {
    setHydrateError(null);
    try {
      const [loadedBrands, loadedPacks, storedBrandId, loadedEntries, loadedReads] = await Promise.all([
        storageService.listBrands(),
        storageService.listPacks(),
        storageService.getActiveBrandId(),
        storageService.listPlanEntries(),
        storageService.getNotificationReads(),
      ]);
      setBrands(loadedBrands);
      setPacks(loadedPacks);
      setEntries(loadedEntries);
      setReads(loadedReads);
      const validActive =
        storedBrandId && loadedBrands.some((b) => b.id === storedBrandId)
          ? storedBrandId
          : loadedBrands[0]?.id ?? '';
      setActiveBrandId(validActive);
      setBrandScope(scopeFromStorage(readStoredScopeMode(), storedBrandId, loadedBrands));
      setSelectedPackId(loadedPacks[0]?.id ?? null);
      setIsHydrated(true);
    } catch (err) {
      setHydrateError(
        err instanceof Error ? err.message : t.common.loadErrorTitle,
      );
    }
  }, [t.common.loadErrorTitle]);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Read once: Today uses it to tell a missing Gemini key or a manual posting setup apart.
  useEffect(() => {
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((body: { geminiConfigured?: unknown; youtubeConfigured?: unknown; publish?: { zernioConfigured?: unknown } }) =>
        setHealth({
          geminiConfigured: typeof body.geminiConfigured === 'boolean' ? body.geminiConfigured : undefined,
          zernioConfigured: typeof body.publish?.zernioConfigured === 'boolean' ? body.publish.zernioConfigured : undefined,
          youtubeConfigured: typeof body.youtubeConfigured === 'boolean' ? body.youtubeConfigured : undefined,
        }),
      )
      .catch(() => setHealth({}));
  }, []);

  // One clock for the whole app: Today, the calendar and the notification bell recompute every minute.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Followed-channel hits come from the server's daily check; read them again on every tick.
  const loadAlerts = useCallback(() => {
    discoverAdapter.listAlerts().then(
      (body) => setAlerts(body.alerts),
      () => {},
    );
  }, []);
  useEffect(() => {
    if (isHydrated) loadAlerts();
  }, [isHydrated, now, loadAlerts]);

  // Daily suggestions: read today's sets on open; generate once on the first open of a local day (only brands switched on).
  const loadSuggestions = useCallback(async (generate: boolean) => {
    setSuggestionsBusy(generate);
    try {
      const body = generate ? await suggestionsAdapter.generateDaily() : { ...(await suggestionsAdapter.listDaily()), failed: [] };
      setSuggestionSets(body.sets);
      setSuggestionsNote(
        body.failed.some((f) => f.code === 'gemini_credits_depleted')
          ? { kind: 'creditsDepleted' }
          : body.failed.length
            ? { kind: 'failed', brandIds: body.failed.map((f) => f.brandId) }
            : null,
      );
    } catch (err) {
      if ((err as { code?: string }).code === 'gemini_key_missing') setSuggestionsNote({ kind: 'keyMissing' });
    } finally {
      setSuggestionsBusy(false);
    }
  }, []);
  const enabledSuggestionBrands = brands.filter((b) => b.customMetadata?.dailySuggestions === 'on').length;
  useEffect(() => {
    if (!isHydrated) return;
    const today = dayInZone(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);
    let firstToday = false;
    try {
      firstToday = window.localStorage.getItem(SUGGESTIONS_DAY_KEY) !== today;
      if (firstToday && enabledSuggestionBrands > 0) window.localStorage.setItem(SUGGESTIONS_DAY_KEY, today);
    } catch {
      firstToday = false;
    }
    void loadSuggestions(firstToday && enabledSuggestionBrands > 0);
    // Runs once after hydration; the button covers later runs.
  }, [isHydrated]);

  const setSuggestionStatus = async (brandId: string, itemId: string, status: 'skipped' | 'planned' | 'opened') => {
    const updated = await suggestionsAdapter.setStatus(brandId, itemId, status);
    setSuggestionSets((sets) => sets.map((s) => (s.brandId === updated.brandId && s.day === updated.day ? updated : s)));
  };

  const notifications = useMemo(
    () =>
      buildNotifications(
        {
          packs,
          entries,
          reads,
          alerts: alerts.map((a) => ({ brandId: a.brandId, videoId: a.videoId, title: a.title, foundAt: a.foundAt })),
          suggestions: suggestionSets
            .filter((s) => s.items.length > 0)
            .map((s) => ({ brandId: s.brandId, day: s.day, count: s.items.length, createdAt: s.createdAt })),
        },
        now,
      ),
    [packs, entries, reads, alerts, suggestionSets, now],
  );

  // Optional system notifications, only while this tab is open; each key is shown once.
  useEffect(() => {
    if (!isHydrated || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    try {
      if (window.localStorage.getItem(BROWSER_NOTIFY_KEY) !== 'on') return;
    } catch {
      return;
    }
    const shown = readShownKeys();
    const fresh = browserNotifyCandidates(notifications, shown);
    if (fresh.length === 0) return;
    for (const n of fresh) {
      const brand = brands.find((b) => b.id === n.brandId)?.name ?? '';
      new Notification(notificationLabel(n), { body: [brand, n.title].filter(Boolean).join(' · '), tag: n.key });
      shown.add(n.key);
    }
    writeShownKeys(shown);
  }, [notifications, isHydrated, brands]);

  useEffect(() => {
    // Closing or reloading the tab does not wait for the debounce or a React unmount.
    const flush = () => {
      planUnloadSaves(pendingSavesRef.current.drain()).forEach(({ pack, keepalive }) => sendSave(pack, keepalive));
    };
    const flushWhenHidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flushWhenHidden);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flushWhenHidden);
      flush();
      clearPendingSaves();
    };
  }, [clearPendingSaves]);

  const activeBrand = useMemo(
    () => brands.find((b) => b.id === activeBrandId) ?? brands[0],
    [brands, activeBrandId],
  );

  // Brand Manager reports unsaved typing; leaving the screen then asks first.
  const brandDirtyRef = useRef(false);
  const handleBrandDirtyChange = useCallback((dirty: boolean) => {
    brandDirtyRef.current = dirty;
  }, []);
  const navigate = (section: ActiveSection) => {
    if (section !== activeSection && brandDirtyRef.current && !window.confirm(t.brands.unsavedLeaveConfirm)) return;
    if (section !== activeSection) window.scrollTo({ top: 0 });
    setActiveSection(section);
  };

  const draftCounts = useMemo(() => draftCountsByBrand(packs), [packs]);

  const packCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of packs) counts[p.brandId] = (counts[p.brandId] ?? 0) + 1;
    return counts;
  }, [packs]);

  const draftCount = useMemo(
    () => packs.filter((p) => p.status === 'draft').length,
    [packs],
  );

  // Working on a brand elsewhere (Create, Brands, the Map) also moves a one-brand picker to it.
  const handleSelectBrand = (brandId: string) => {
    setActiveBrandId(brandId);
    setBrandScope((scope) => scopeAfterBrandChange(scope, brandId));
    void storageService.setActiveBrandId(brandId);
  };

  useEffect(() => {
    if (!isHydrated) return;
    try {
      window.localStorage.setItem(BRAND_SCOPE_STORAGE_KEY, scopeStorageValue(brandScope));
    } catch {
      // Private mode or full storage: the picker simply opens on all brands next time.
    }
  }, [brandScope, isHydrated]);

  const handleSelectScope = (scope: BrandScope) => {
    setBrandScope(scope);
    if (scope !== 'all') handleSelectBrand(scope);
  };

  function notificationLabel(n: AppNotification): string {
    return {
      due: t.journal.notifDue,
      overdue: t.journal.notifOverdue,
      outlier: t.journal.notifOutlier,
      suggestions: t.journal.notifSuggestions,
    }[n.kind];
  }

  const handleMarkRead = async (keys: string[]) => {
    if (keys.length === 0) return;
    setReads((prev) => [...prev.filter((k) => !keys.includes(k)), ...keys]);
    try {
      setReads(await storageService.markNotificationsRead(keys));
    } catch {
      // The read mark stays in memory; it is sent again with the next click.
    }
  };

  const handleSaveEntry = async (entry: Partial<PlanEntry>): Promise<PlanEntry> => {
    const saved = entry.id
      ? await storageService.updatePlanEntry(entry as PlanEntry)
      : await storageService.createPlanEntry(entry);
    setEntries((prev) => (prev.some((e) => e.id === saved.id) ? prev.map((e) => (e.id === saved.id ? saved : e)) : [saved, ...prev]));
    return saved;
  };

  const handleDeleteEntry = async (id: string) => {
    await storageService.deletePlanEntry(id);
    setEntries((prev) => prev.filter((e) => e.id !== id));
  };

  const openEntryInCalendar = (entryId: string) => {
    const entry = entries.find((e) => e.id === entryId);
    if (entry) setBrandScope((scope) => scopeForOpenedPack(scope, entry.brandId));
    setFocusEntryId(entryId);
    navigate('calendar');
  };

  const openNotification = (n: AppNotification) => {
    void handleMarkRead([n.key]);
    if (n.target.packId) openPackInQueue(n.target.packId);
    else if (n.target.entryId) openEntryInCalendar(n.target.entryId);
    else if (n.target.section) navigate(n.target.section);
  };

  const openInCreate = (seed: CreateSeed) => {
    handleSelectBrand(seed.brandId);
    setCreateSeed(seed);
    navigate('create');
  };

  const openPackInQueue = (packId: string) => {
    const pack = packs.find((p) => p.id === packId);
    if (pack) setBrandScope((scope) => scopeForOpenedPack(scope, pack.brandId));
    setSelectedPackId(packId);
    navigate('queue');
  };

  const handleSaveBrand = async (brand: BrandProfile) => {
    const saved = await storageService.saveBrand(brand);
    setBrands((prev) => {
      const exists = prev.some((b) => b.id === saved.id);
      return exists ? prev.map((b) => (b.id === saved.id ? saved : b)) : [...prev, saved];
    });
  };

  const handleDeleteBrand = async (brandId: string) => {
    // Pending edits are dropped only once the delete succeeded (it is refused while a Zernio cancel fails).
    await storageService.deleteBrand(brandId);
    packs.filter((p) => p.brandId === brandId).forEach((p) => clearPendingSaves(p.id));
    setBrandScope((scope) => (scope === brandId ? 'all' : scope));
    setBrands((prev) => {
      const next = prev.filter((b) => b.id !== brandId);
      if (activeBrandId === brandId && next[0]) {
        handleSelectBrand(next[0].id);
      }
      return next;
    });
    setEntries((prev) => prev.filter((e) => e.brandId !== brandId));
    setPacks((prev) => {
      const next = prev.filter((p) => p.brandId !== brandId);
      if (selectedPackId && !next.some((p) => p.id === selectedPackId)) {
        setSelectedPackId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const handlePackGenerated = async (pack: ContentPack) => {
    const saved = await storageService.createPack(pack);
    setPacks((prev) => [saved, ...prev]);
    setSelectedPackId(saved.id);
    navigate('queue');
  };

  const handleUpdatePack = (pack: ContentPack) => {
    setPacks((prev) => prev.map((p) => (p.id === pack.id ? pack : p)));
    pendingSavesRef.current.edit(pack);
    scheduleSave(pack.id, SAVE_DEBOUNCE_MS);
  };

  const handleUpdatePackStatus = async (
    packId: string,
    status: QueueStatus,
    scheduledFor?: string,
    options?: { persist?: boolean },
  ) => {
    if (options?.persist === false) {
      setPacks((prev) =>
        prev.map((p) =>
          p.id === packId
            ? {
                ...p,
                status,
                scheduledFor: scheduledFor ?? p.scheduledFor,
                postedAt: status === 'posted' ? p.postedAt : undefined,
                updatedAt: new Date().toISOString(),
              }
            : p,
        ),
      );
      return;
    }
    const updated = await storageService.updatePackStatus(packId, status, scheduledFor);
    if (!updated) return;
    // Take only the status fields: the stored copy may lack an edit still waiting in the save debounce.
    setPacks((prev) =>
      prev.map((p) =>
        p.id === packId
          ? {
              ...p,
              status: updated.status,
              scheduledFor: updated.scheduledFor,
              postedAt: updated.postedAt,
              updatedAt: updated.updatedAt,
            }
          : p,
      ),
    );
  };

  // The status sync may have posted packs and filled their links on the server; take those fields only.
  const handlePacksSynced = (synced: ContentPack[]) => {
    const byId = new Map(synced.map((pack) => [pack.id, pack]));
    setPacks((prev) =>
      prev.map((p) => {
        const s = byId.get(p.id);
        return s
          ? {
              ...p,
              status: s.status,
              scheduledFor: s.scheduledFor,
              postedAt: s.postedAt,
              postedLinks: s.postedLinks,
              updatedAt: s.updatedAt,
            }
          : p;
      }),
    );
  };

  const handleDeletePack = async (packId: string) => {
    await storageService.deletePack(packId);
    clearPendingSaves(packId);
    setPacks((prev) => {
      const next = prev.filter((p) => p.id !== packId);
      if (selectedPackId === packId) {
        setSelectedPackId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const handleResetDemoData = async () => {
    clearPendingSaves();
    const { brands: nextBrands, packs: nextPacks } = await storageService.resetDemoData();
    setBrands(nextBrands);
    setPacks(nextPacks);
    setEntries([]);
    setBrandScope('all');
    if (nextBrands[0]) handleSelectBrand(nextBrands[0].id);
    setSelectedPackId(nextPacks[0]?.id ?? null);
  };

  if (!isHydrated) {
    return (
      <div className="min-h-screen bg-[#0B0E14] flex items-center justify-center p-6">
        {hydrateError ? (
          <div className="max-w-md rounded-xl border border-[#232C3F] bg-[#121722] p-6 text-center space-y-3">
            <div className="font-display text-sm font-semibold text-[#F1F5F9]">
              {t.common.loadErrorTitle}
            </div>
            <p className="font-mono text-xs text-[#F87171] break-words">{hydrateError}</p>
            <button
              type="button"
              onClick={() => void hydrate()}
              className="inline-flex items-center justify-center rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] transition-colors"
            >
              {t.common.loadErrorRetry}
            </button>
          </div>
        ) : (
          <div className="font-mono text-xs text-[#94A3B8]">{t.common.loadingWorkspace}</div>
        )}
      </div>
    );
  }

  // Create, Brands and Settings still draw their own headings.
  const pageHeaders: Partial<Record<ActiveSection, { title: string; subtitle?: string }>> = {
    queue: { title: t.pages.queueTitle },
    calendar: { title: t.pages.calendarTitle, subtitle: t.pages.calendarSubtitle },
    cockpit: { title: t.pages.mapTitle, subtitle: t.pages.mapSubtitle },
  };
  const pageHeader = pageHeaders[activeSection];
  const sectionLabels: Record<ActiveSection, string> = {
    today: t.nav.today,
    create: t.nav.create,
    discover: t.nav.discover,
    queue: t.nav.queue,
    calendar: t.nav.calendar,
    cockpit: t.nav.cockpit,
    brands: t.nav.brands,
    system: t.nav.system,
  };
  const newPackButton = (
    <button
      type="button"
      onClick={() => navigate('create')}
      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8]"
    >
      <Plus className="h-4 w-4" />
      <span>{t.common.newPack}</span>
    </button>
  );

  return (
    <div className="squadpost-dark min-h-screen bg-[#0B0E14] text-[#F1F5F9]">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={navigate}
        brands={brands}
        brandScope={brandScope}
        onSelectScope={handleSelectScope}
        draftCounts={draftCounts}
        draftCount={draftCount}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        bell={
          <NotificationBell
            notifications={notifications}
            brands={brands}
            collapsed={sidebarCollapsed}
            label={notificationLabel}
            onOpen={openNotification}
            onMarkAllRead={() => void handleMarkRead(notifications.filter((n) => !n.read).map((n) => n.key))}
          />
        }
      />

      <div
        className={`flex min-h-screen flex-col transition-[padding] duration-200 ${
          sidebarCollapsed ? 'lg:pl-[72px]' : 'lg:pl-[240px]'
        }`}
      >
        <div className="sticky top-0 z-20 flex h-12 items-center gap-2 border-b border-[#232C3F] bg-[#0B0E14]/95 px-3 backdrop-blur-sm lg:hidden">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label={t.nav.openMenu}
            className="rounded-md p-2 text-[#94A3B8] hover:bg-[#181F2E] hover:text-[#F1F5F9]"
          >
            <Menu className="h-4 w-4" />
          </button>
          <span className="font-display text-sm font-semibold text-[#F1F5F9]">{sectionLabels[activeSection]}</span>
        </div>

        {saveFailed && (
          <div
            role="alert"
            className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2 text-xs text-[#B91C1C]"
          >
            <span>{t.common.saveErrorBanner}</span>
            <button
              type="button"
              onClick={() => setSaveFailed(false)}
              aria-label={t.common.close}
              className="font-mono text-xs underline"
            >
              ×
            </button>
          </div>
        )}

        <main className="flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
          {pageHeader && (
            <PageHeader
              title={pageHeader.title}
              subtitle={pageHeader.subtitle}
              actions={newPackButton}
            />
          )}

          {activeSection === 'today' && (
            <TodayView
              brands={brands}
              packs={packs}
              brandScope={brandScope}
              health={health}
              now={now}
              entries={entries}
              onOpenPack={openPackInQueue}
              onOpenEntry={openEntryInCalendar}
              onSaveEntry={handleSaveEntry}
              activeBrandId={activeBrandId}
              onNavigate={navigate}
              suggestionsSlot={
                <TodaySuggestions
                  brands={brands}
                  sets={brandScope === 'all' ? suggestionSets : suggestionSets.filter((s) => s.brandId === brandScope)}
                  enabledCount={enabledSuggestionBrands}
                  dueCount={brands.filter((b) => b.customMetadata?.dailySuggestions === 'on' && !suggestionSets.some((s) => s.brandId === b.id)).length}
                  busy={suggestionsBusy}
                  note={suggestionsNote}
                  now={now}
                  onGenerate={() => void loadSuggestions(true)}
                  onStatus={setSuggestionStatus}
                  onOpenInCreate={(brandId, item) => {
                    void setSuggestionStatus(brandId, item.id, 'opened').catch(() => {});
                    openInCreate({
                      brandId,
                      idea: {
                        angle: item.angle,
                        core: `${item.topic}\n${item.hook}`,
                        ...(item.sourceUrl ? { source: { topic: item.topic, title: hostOf(item.sourceUrl), url: item.sourceUrl } } : {}),
                      },
                    });
                  }}
                  onSaveEntry={handleSaveEntry}
                />
              }
            />
          )}

          {activeSection === 'cockpit' && (
            <MissionCockpit
              brands={brands}
              packs={packs}
              highlightBrandId={brandScope === 'all' ? activeBrandId : brandScope}
              onSelectBrand={handleSelectScope}
              onOpenPackInQueue={openPackInQueue}
              onNavigateCreate={(brandId) => {
                if (brandId) handleSelectBrand(brandId);
                navigate('create');
              }}
              onNavigateBrands={() => navigate('brands')}
            />
          )}

          {activeSection === 'create' && (
            <CreateStudio
              brands={brands}
              activeBrandId={activeBrandId}
              onSelectBrand={handleSelectBrand}
              onPackGenerated={handlePackGenerated}
              hasEpisodes={packs.some((p) => p.brandId === activeBrandId && p.production?.plan.episode)}
              seed={createSeed}
              onSeedUsed={() => setCreateSeed(null)}
            />
          )}

          {activeSection === 'discover' && (
            <DiscoverView
              brands={brands}
              brandId={brandScope !== 'all' ? brandScope : activeBrandId}
              onSelectBrand={handleSelectBrand}
              youtubeConfigured={health.youtubeConfigured}
              alerts={alerts}
              onAlertsChanged={loadAlerts}
              onOpenInCreate={openInCreate}
            />
          )}

          {activeSection === 'queue' && (
            <ApprovalQueue
              brands={brands}
              packs={packs}
              brandScope={brandScope}
              zernioConfigured={health.zernioConfigured}
              selectedPackId={selectedPackId}
              onSelectPack={setSelectedPackId}
              onUpdatePack={handleUpdatePack}
              onFlushPackSave={flushPackSave}
              onUpdateStatus={handleUpdatePackStatus}
              onDeletePack={handleDeletePack}
              onPacksSynced={handlePacksSynced}
              onSaveBrand={handleSaveBrand}
              onNavigateCreate={() => navigate('create')}
            />
          )}

          {activeSection === 'calendar' && (
            <ScheduleCalendar
              brands={brands}
              packs={packs}
              brandFilter={brandScope}
              onSelectBrandFilter={handleSelectScope}
              onSelectScheduledPack={openPackInQueue}
              zernioConfigured={health.zernioConfigured}
              entries={entries}
              now={now}
              activeBrandId={activeBrandId}
              onSaveEntry={handleSaveEntry}
              onDeleteEntry={handleDeleteEntry}
              focusEntryId={focusEntryId}
              onFocusHandled={() => setFocusEntryId(null)}
            />
          )}

          {activeSection === 'brands' && (
            <BrandManager
              brands={brands}
              activeBrandId={activeBrandId}
              onSelectActiveBrand={handleSelectBrand}
              onSaveBrand={handleSaveBrand}
              onDeleteBrand={handleDeleteBrand}
              packCounts={packCounts}
              onDirtyChange={handleBrandDirtyChange}
            />
          )}

          {activeSection === 'system' && (
            <SystemHandoff
              brandCount={brands.length}
              packCount={packs.length}
              packs={packs}
              onResetDemoData={handleResetDemoData}
            />
          )}
        </main>
      </div>
    </div>
  );
}
