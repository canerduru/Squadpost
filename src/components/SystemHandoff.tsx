import { Download, RefreshCw, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { ContentPack } from '../types/content';
import { localMonth, monthlyBudget, monthlyCreditEstimate } from '../utils/flowClips';
import { Chip } from './StatusChip';
import { BROWSER_NOTIFY_KEY } from '../utils/browserNotify';

interface HealthPayload {
  model?: string;
  liteModel?: string;
  fallbackModel?: string;
  liteFallbackModel?: string;
  geminiConfigured?: boolean;
  database?: { journalMode?: string; path?: string };
  render?: { chromeAvailable?: boolean; ffmpegAvailable?: boolean; falConfigured?: boolean };
  publish?: { zernioConfigured?: boolean };
  telegram?: { configured?: boolean; running?: boolean };
}

interface SystemHandoffProps {
  brandCount: number;
  packCount: number;
  packs: ContentPack[];
  onResetDemoData: () => void;
}

type RowState = 'ready' | 'missing' | 'notSet' | 'unused' | 'unknown';

const STATE_CHIP: Record<RowState, string> = {
  ready: 'border-[#1E5133] bg-[#0F2A1A] text-[#86EFAC]',
  missing: 'border-[#5C4510] bg-[#2A2008] text-[#FCD34D]',
  notSet: 'border-dashed border-[#64748B] text-[#CBD5E1]',
  unused: 'border-[#232C3F] text-[#94A3B8]',
  unknown: 'border-[#232C3F] text-[#94A3B8]',
};

function Section({ id, title, aside, children }: { id: string; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 rounded-xl border border-[#232C3F] bg-[#121722]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232C3F] px-5 py-3.5">
        <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">{title}</h2>
        {aside}
      </div>
      <div className="divide-y divide-[#232C3F]">{children}</div>
    </section>
  );
}

function Row({ title, tag, state, stateLabel, body, children }: {
  title: string;
  tag?: string;
  state?: RowState;
  stateLabel?: string;
  body: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display text-[15px] font-semibold text-[#F1F5F9]">{title}</h3>
          {tag && <Chip className="border-[#232C3F] bg-[#181F2E] text-[#94A3B8]">{tag}</Chip>}
          {state && stateLabel && <Chip className={STATE_CHIP[state]}>{stateLabel}</Chip>}
        </div>
        <div className="mt-1 text-sm text-[#94A3B8]">{body}</div>
      </div>
      {children}
    </div>
  );
}

function readNotifyPref(): boolean {
  try {
    return window.localStorage.getItem(BROWSER_NOTIFY_KEY) === 'on';
  } catch {
    return false;
  }
}

// Optional system notifications; they run only while a Squadpost tab is open (no service worker, no push).
function BrowserNotifyRow() {
  const { t } = useLanguage();
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [permission, setPermission] = useState(supported ? Notification.permission : 'denied');
  const [on, setOn] = useState(readNotifyPref);
  const enabled = on && permission === 'granted';

  const save = (next: boolean) => {
    try {
      window.localStorage.setItem(BROWSER_NOTIFY_KEY, next ? 'on' : 'off');
    } catch {
      // Without storage the choice lasts until reload.
    }
    setOn(next);
  };

  const turnOn = async () => {
    const result = permission === 'granted' ? 'granted' : await Notification.requestPermission();
    setPermission(result);
    save(result === 'granted');
  };

  const body = !supported
    ? t.journal.browserNotifyUnsupported
    : permission === 'denied'
      ? t.journal.browserNotifyDenied
      : t.journal.browserNotifyBody;

  return (
    <Row
      title={t.journal.browserNotifyTitle}
      state={enabled ? 'ready' : 'notSet'}
      stateLabel={enabled ? t.journal.browserNotifyOn : t.journal.browserNotifyOff}
      body={body}
    >
      {supported && permission !== 'denied' && (
        <button
          type="button"
          onClick={() => (enabled ? save(false) : void turnOn())}
          className="inline-flex h-9 items-center rounded-lg border border-[#374561] bg-[#181F2E] px-3.5 text-sm font-medium text-[#F1F5F9] transition-colors hover:border-[#4B5B7C]"
        >
          {enabled ? t.journal.browserNotifyDisable : t.journal.browserNotifyEnable}
        </button>
      )}
    </Row>
  );
}

export function SystemHandoff({ brandCount, packCount, packs, onResetDemoData }: SystemHandoffProps) {
  const { t, fmt } = useLanguage();
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const month = localMonth(new Date());
  const hasFlowPacks = packs.some((p) => p.production);

  const loadHealth = useCallback(async () => {
    setLoadingHealth(true);
    try {
      const res = await fetch('/api/health');
      if (res.ok) setHealth((await res.json()) as HealthPayload);
    } catch {
      // The rows show "unknown" until the local server answers.
    } finally {
      setLoadingHealth(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const flag = (value: boolean | undefined, whenOff: RowState): RowState =>
    health === null || value === undefined ? 'unknown' : value ? 'ready' : whenOff;
  const stateLabels: Record<RowState, string> = {
    ready: t.system.healthReady,
    missing: t.system.healthMissing,
    notSet: t.system.statusNotSet,
    unused: t.system.statusUnused,
    unknown: '…',
  };

  const nav = [
    ['settings-keys', t.system.navKeys],
    ['settings-models', t.system.navModels],
    ['settings-spending', t.system.navSpending],
    ['settings-mac', t.system.navMac],
    ['settings-data', t.system.navData],
  ] as const;

  const refresh = (
    <button
      type="button"
      onClick={() => void loadHealth()}
      disabled={loadingHealth}
      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#374561] bg-[#181F2E] px-3 text-[13px] font-medium text-[#F1F5F9] hover:border-[#4B5B7C] disabled:opacity-50"
    >
      <RefreshCw className={`h-3.5 w-3.5 ${loadingHealth ? 'animate-spin' : ''}`} />
      <span>{t.system.liveHealthRefresh}</span>
    </button>
  );

  const gemini = flag(health?.geminiConfigured, 'missing');
  const fal = flag(health?.render?.falConfigured, 'notSet');
  const zernio = flag(health?.publish?.zernioConfigured, 'notSet');
  const telegram: RowState = health?.telegram?.running ? 'ready' : 'unused';
  const chrome = flag(health?.render?.chromeAvailable, 'missing');
  const ffmpeg = flag(health?.render?.ffmpegAvailable, 'missing');
  const database = flag(health ? health.database?.journalMode === 'wal' : undefined, 'missing');

  return (
    <div className="space-y-5 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold leading-tight tracking-tight text-[#F1F5F9]">{t.system.heading}</h1>
          <p className="mt-1 text-sm text-[#94A3B8]">{t.system.subtitle}</p>
        </div>
        <span className="text-[13px] text-[#94A3B8]">
          {fmt(t.system.localCounts, { brands: brandCount, packs: packCount })}
        </span>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label={t.system.heading} className="space-y-0.5 lg:sticky lg:top-6">
          {nav.map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              className="block rounded-lg px-3 py-2 text-sm font-medium text-[#94A3B8] hover:bg-[#121722] hover:text-[#F1F5F9]"
            >
              {label}
            </a>
          ))}
        </nav>

        <div className="min-w-0 space-y-5">
          <Section id="settings-keys" title={t.system.keysHeading} aside={refresh}>
            <Row title="Google Gemini" tag={t.system.keyRequired} state={gemini} stateLabel={stateLabels[gemini]} body={t.system.keyGeminiBody} />
            <Row title="fal.ai" tag={t.system.keyOptional} state={fal} stateLabel={stateLabels[fal]} body={t.system.keyFalBody} />
            <Row
              title={t.system.keyZernioTitle}
              tag={t.system.keyOptional}
              state={zernio}
              stateLabel={stateLabels[zernio]}
              body={t.system.keyZernioBody}
            />
            <Row title="YouTube Data API" tag={t.system.keyOptional} body={t.system.keyYoutubeBody} />
            <Row title="Telegram" state={telegram} stateLabel={stateLabels[telegram]} body={t.system.keyTelegramBody} />
            <p className="px-5 py-3 text-[13px] text-[#94A3B8]">{t.system.keysNote}</p>
          </Section>

          {health?.model && (
            <Section id="settings-models" title={t.system.modelsHeading}>
              <p className="px-5 py-4 text-sm text-[#94A3B8]">
                {fmt(t.system.modelsBody, {
                  model: health.model,
                  lite: health.liteModel ?? '-',
                  fallback: health.fallbackModel ?? '-',
                  liteFallback: health.liteFallbackModel ?? '-',
                })}
              </p>
            </Section>
          )}

          <Section id="settings-spending" title={t.system.spendingHeading}>
            <div className="space-y-2 px-5 py-4 text-sm text-[#94A3B8]">
              <p>{t.system.spendingGeminiNote}</p>
              {hasFlowPacks && (
                <p className="font-mono text-[13px] text-[#93C5FD]" title={t.cockpit.flowCreditsHint}>
                  {fmt(t.cockpit.flowCredits, {
                    used: Math.round(monthlyCreditEstimate(packs, month)),
                    budget: monthlyBudget(month),
                  })}
                </p>
              )}
            </div>
          </Section>

          <Section id="settings-mac" title={t.system.macHeading}>
            <Row title="Chrome" state={chrome} stateLabel={stateLabels[chrome]} body={t.system.macChromeBody} />
            <Row title="FFmpeg" state={ffmpeg} stateLabel={stateLabels[ffmpeg]} body={t.system.macFfmpegBody} />
            <Row
              title={t.system.macDatabaseTitle}
              state={database}
              stateLabel={stateLabels[database]}
              body={
                <>
                  {t.system.macDatabaseBody}{' '}
                  <span className="font-mono text-[13px]">{health?.database?.path ?? 'data/queue.db'}</span>
                </>
              }
            />
          </Section>

          <Section id="settings-notify" title={t.journal.browserNotifyTitle}>
            <BrowserNotifyRow />
          </Section>

          <Section id="settings-data" title={t.system.dataHeading}>
            <Row title={t.system.backupTitle} body={t.system.backupSubtitle}>
              <a
                href="/api/workspace/backup"
                download
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#374561] bg-[#181F2E] px-3.5 text-[13px] font-medium text-[#F1F5F9] hover:border-[#4B5B7C] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t.system.backupButton}</span>
              </a>
            </Row>
            <Row title={t.system.resetTitle} body={confirmResetOpen ? t.system.resetConfirmWarning : t.system.resetSubtitle}>
              {confirmResetOpen ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmResetOpen(false)}
                    className="inline-flex h-9 items-center rounded-lg border border-[#374561] bg-[#181F2E] px-3 text-[13px] font-medium text-[#F1F5F9] hover:border-[#4B5B7C] whitespace-nowrap"
                  >
                    {t.common.cancel}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmResetOpen(false);
                      onResetDemoData();
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#6B2125] bg-[#2E1214] px-3.5 text-[13px] font-semibold text-[#FCA5A5] hover:border-[#EF4444] whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{t.system.resetConfirmButton}</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#374561] bg-[#181F2E] px-3.5 text-[13px] font-medium text-[#F1F5F9] hover:border-[#4B5B7C] whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t.system.resetButton}</span>
                </button>
              )}
            </Row>
          </Section>
        </div>
      </div>
    </div>
  );
}
