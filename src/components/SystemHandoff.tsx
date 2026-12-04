import { Download, RefreshCw, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';

interface HealthPayload {
  model?: string;
  liteModel?: string;
  geminiConfigured?: boolean;
  database?: { journalMode?: string; path?: string };
  render?: { chromeAvailable?: boolean; ffmpegAvailable?: boolean; falConfigured?: boolean };
  publish?: { zernioConfigured?: boolean };
  telegram?: { configured?: boolean; running?: boolean };
}

interface SystemHandoffProps {
  brandCount: number;
  packCount: number;
  onResetDemoData: () => void;
}

export function SystemHandoff({
  brandCount,
  packCount,
  onResetDemoData,
}: SystemHandoffProps) {
  const { t, fmt } = useLanguage();
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);

  const loadHealth = useCallback(async () => {
    setLoadingHealth(true);
    try {
      const res = await fetch('/api/health');
      if (res.ok) {
        setHealth((await res.json()) as HealthPayload);
      }
    } catch {
      // ignore offline error
    } finally {
      setLoadingHealth(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const diagnostics = [
    {
      label: 'SQLite WAL',
      detail: health?.database?.path ?? 'data/queue.db',
      ok: health?.database?.journalMode === 'wal',
      required: true,
    },
    {
      label: 'Chrome',
      detail: 'Playwright 1080×1350 / 1080×1920',
      ok: Boolean(health?.render?.chromeAvailable),
      required: true,
    },
    {
      label: 'FFmpeg',
      detail: 'MP4 30fps (-c:v copy)',
      ok: Boolean(health?.render?.ffmpegAvailable),
      required: true,
    },
    {
      label: 'Gemini API',
      detail: `${health?.model ?? 'gemini-2.5-flash'} / ${health?.liteModel ?? 'gemini-2.5-flash-lite'}`,
      ok: Boolean(health?.geminiConfigured),
      required: true,
    },
    {
      label: 'fal.ai',
      detail: 'TTS + B-roll (renders/.cache)',
      ok: Boolean(health?.render?.falConfigured),
      required: false,
    },
    {
      label: 'Zernio',
      detail: 'X + Creator IG',
      ok: Boolean(health?.publish?.zernioConfigured),
      required: false,
    },
    {
      label: 'Telegram',
      detail: 'Long-polling bridge',
      ok: Boolean(health?.telegram?.running),
      required: false,
    },
  ] as const;

  return (
    <div className="mx-auto max-w-[960px] space-y-6 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-semibold tracking-tight text-[#111111]">
            {t.system.heading}
          </h2>
          <p className="text-sm text-[#666666]">{t.system.subtitle}</p>
        </div>

        <div className="font-mono text-xs text-[#666666] tabular-nums">
          {fmt(t.system.localCounts, { brands: brandCount, packs: packCount })}
        </div>
      </div>

      {/* Live Local Engine Diagnostics */}
      <div className="rounded-xl border border-[#EAEAEA] bg-white p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#666666]">
            {t.system.liveHealthHeading}
          </h3>
          <button
            type="button"
            onClick={() => void loadHealth()}
            disabled={loadingHealth}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-[#FAFAFA] px-2.5 py-1 text-xs font-medium text-[#111111] hover:border-[#111111] disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loadingHealth ? 'animate-spin' : ''}`} />
            <span>{t.system.liveHealthRefresh}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {diagnostics.map((item) => (
            <div
              key={item.label}
              className="rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3.5 py-3 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      item.ok ? 'bg-[#22C55E]' : item.required ? 'bg-[#F59E0B]' : 'bg-[#64748B]'
                    }`}
                  />
                  <span className="truncate font-mono text-xs font-semibold text-[#111111]">
                    {item.label}
                  </span>
                </div>
                <div className="mt-1 truncate font-mono text-[11px] text-[#666666]">
                  {item.detail}
                </div>
              </div>
              <span
                className={`shrink-0 font-mono text-[10.5px] font-medium ${
                  item.ok
                    ? 'text-[#15803D]'
                    : item.required
                      ? 'text-[#B45309]'
                      : 'text-[#666666]'
                }`}
              >
                {item.ok
                  ? t.system.healthReady
                  : item.required
                    ? t.system.healthMissing
                    : t.system.healthOptional}
              </span>
            </div>
          ))}
        </div>

        <p className="font-mono text-[11px] text-[#666666]">{t.system.envHint}</p>
      </div>

      {/* One-Click SQLite Backup */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#EAEAEA] bg-white px-6 py-4">
        <div>
          <div className="text-sm font-medium text-[#111111]">{t.system.backupTitle}</div>
          <p className="text-xs text-[#666666]">{t.system.backupSubtitle}</p>
        </div>
        <a
          href="/api/workspace/backup"
          download
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3.5 py-2 text-xs font-medium text-[#111111] hover:border-[#111111] hover:bg-white transition-colors whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{t.system.backupButton}</span>
        </a>
      </div>

      {/* Local Workspace Reset Utility (2-step confirmation) */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#EAEAEA] bg-white px-6 py-4">
        <div>
          <div className="text-sm font-medium text-[#111111]">{t.system.resetTitle}</div>
          <p className="text-xs text-[#666666]">
            {confirmResetOpen ? t.system.resetConfirmWarning : t.system.resetSubtitle}
          </p>
        </div>
        {confirmResetOpen ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmResetOpen(false)}
              className="inline-flex items-center rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-2 text-xs font-medium text-[#111111] hover:border-[#111111] hover:bg-white transition-colors whitespace-nowrap"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmResetOpen(false);
                onResetDemoData();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2 text-xs font-semibold text-[#B91C1C] hover:border-[#DC2626] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t.system.resetConfirmButton}</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3.5 py-2 text-xs font-medium text-[#111111] hover:border-[#111111] hover:bg-white transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t.system.resetButton}</span>
          </button>
        )}
      </div>
    </div>
  );
}
