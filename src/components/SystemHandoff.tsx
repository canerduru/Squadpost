import { Check, ChevronDown, ChevronUp, Copy, RefreshCw, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';

interface HealthPayload {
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

const HANDOFF_CONTRACT = `// Squadpost Adapter Architecture Contract
// Adapter files isolated under src/services/ and src/types/

1. Types & Schemas:
   src/types/content.ts
   - BrandProfile, BrandVisualKit, BrandSocialAccounts
   - ContentPack, XPost, CarouselSlide, CarouselSlideRole, ReelsScene, ReelsBlueprint, QueueStatus
   - HookVariation, PackCostEstimate

2. Storage Adapter (1-file swap -> SQLite data/queue.db):
   src/services/storageService.ts
   export interface StorageAdapter {
     listBrands(): Promise<BrandProfile[]>;
     saveBrand(brand: BrandProfile): Promise<BrandProfile>;
     deleteBrand(brandId: string): Promise<void>;
     listPacks(): Promise<ContentPack[]>;
     savePack(pack: ContentPack): Promise<ContentPack>;
     updatePackStatus(packId: string, status: QueueStatus, scheduledFor?: string): Promise<ContentPack | null>;
     deletePack(packId: string): Promise<void>;
   }

3. Local Render Adapter (Playwright 1080x1350 + Remotion 1080x1920 + fal.ai):
   src/services/renderAdapter.ts
   export interface RenderAdapter {
     mode: 'mock-preview' | 'local-worker';
     buildWorkerPayload(pack: ContentPack, brand: BrandProfile): WorkerRenderPayload;
   }

4. Publishing Adapter (Zernio POST /v1/posts):
   src/services/publishAdapter.ts
   export interface PublishAdapter {
     mode: 'mock-schedule' | 'zernio-live';
     buildZernioPayload(pack: ContentPack, brand: BrandProfile, scheduledFor?: string): ZernioPostRequest;
     buildCompleteWorkerBundle(pack: ContentPack, brand: BrandProfile, scheduledFor?: string): CompleteWorkerBundle;
     scheduleMock(pack: ContentPack, brand: BrandProfile, scheduledFor?: string): Promise<{ scheduledFor: string; payload: ZernioPostRequest }>;
   }

5. Gemini Multimodal Engine (Server-side @google/genai):
   server.ts + src/services/geminiService.ts
   - POST /api/gemini/generate-pack (text + base64 inlineData audio -> strict JSON)
   - POST /api/gemini/sharpen       (single-platform anti-AI-slop rewrite)
   - POST /api/gemini/hooks         (3 hook variations: contrarian, metric, story)`;

export function SystemHandoff({
  brandCount,
  packCount,
  onResetDemoData,
}: SystemHandoffProps) {
  const { t, fmt } = useLanguage();
  const [contractOpen, setContractOpen] = useState(false);
  const [copied, setCopied] = useState(false);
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

  const adapterItems = [
    {
      name: t.system.card1Name,
      status: t.system.card1Status,
      statusTone: 'active' as const,
      filePath: 'src/services/geminiService.ts -> server.ts',
      summary: t.system.card1Summary,
    },
    {
      name: t.system.card2Name,
      status: t.system.card2Status,
      statusTone: 'active' as const,
      filePath: 'src/services/renderAdapter.ts -> server/renderWorker.ts',
      summary: t.system.card2Summary,
    },
    {
      name: t.system.card3Name,
      status: t.system.card3Status,
      statusTone: 'ready' as const,
      filePath: 'server/renderWorker.ts (falTasks -> FAL_KEY)',
      summary: t.system.card3Summary,
    },
    {
      name: t.system.card4Name,
      status: t.system.card4Status,
      statusTone: 'ready' as const,
      filePath: 'src/services/publishAdapter.ts -> server/zernioService.ts',
      summary: t.system.card4Summary,
    },
    {
      name: t.system.card5Name,
      status: t.system.card5Status,
      statusTone: 'active' as const,
      filePath: 'src/services/storageService.ts -> server/db.ts (data/queue.db)',
      summary: t.system.card5Summary,
    },
  ];

  const handleCopyContract = async () => {
    try {
      await navigator.clipboard.writeText(HANDOFF_CONTRACT);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mx-auto max-w-[960px] space-y-8 pb-16">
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

      {/* Live Local Engine Diagnostics Strip */}
      <div className="rounded-xl border border-[#EAEAEA] bg-white p-5 space-y-3">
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

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {(
            [
              { label: 'SQLite WAL', ok: health?.database?.journalMode === 'wal', required: true },
              { label: 'Chrome', ok: Boolean(health?.render?.chromeAvailable), required: true },
              { label: 'FFmpeg', ok: Boolean(health?.render?.ffmpegAvailable), required: true },
              { label: 'Gemini API', ok: Boolean(health?.geminiConfigured), required: true },
              { label: 'fal.ai', ok: Boolean(health?.render?.falConfigured), required: false },
              { label: 'Zernio', ok: Boolean(health?.publish?.zernioConfigured), required: false },
              { label: 'Telegram', ok: Boolean(health?.telegram?.running), required: false },
            ] as const
          ).map((item) => (
            <div
              key={item.label}
              className="rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-2"
            >
              <div className="flex items-center gap-1.5">
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    item.ok ? 'bg-[#22C55E]' : item.required ? 'bg-[#F59E0B]' : 'bg-[#64748B]'
                  }`}
                />
                <span className="truncate font-mono text-[11px] font-medium text-[#111111]">
                  {item.label}
                </span>
              </div>
              <div className="mt-1 font-mono text-[10px] text-[#666666]">
                {item.ok
                  ? t.system.healthReady
                  : item.required
                    ? t.system.healthMissing
                    : t.system.healthOptional}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 5 Adapter Status Cards */}
      <div className="rounded-xl border border-[#EAEAEA] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.03)] divide-y divide-[#EAEAEA]">
        {adapterItems.map((item, idx) => (
          <div
            key={item.filePath + idx}
            className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
          >
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono text-xs text-[#999999] tabular-nums">
                  0{idx + 1}.
                </span>
                <h3 className="font-display text-[15px] font-semibold text-[#111111]">
                  {item.name}
                </h3>
              </div>
              <p className="text-sm leading-relaxed text-[#666666] max-w-2xl">
                {item.summary}
              </p>
              <div className="font-mono text-[11.5px] text-[#999999]">
                {item.filePath}
              </div>
            </div>

            <div className="shrink-0">
              <span
                className={`inline-block font-mono text-[11.5px] font-medium ${
                  item.statusTone === 'active'
                    ? 'text-[#15803D]'
                    : item.statusTone === 'ready'
                      ? 'text-[#111111]'
                      : 'text-[#666666]'
                }`}
              >
                {item.status}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Expandable Claude Code Handoff Contract */}
      <div className="rounded-xl border border-[#EAEAEA] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.03)] overflow-hidden">
        <button
          type="button"
          onClick={() => setContractOpen((prev) => !prev)}
          aria-expanded={contractOpen}
          className="flex w-full items-center justify-between px-6 py-4 text-left hover:bg-[#FAFAFA] transition-colors"
        >
          <div>
            <div className="font-display text-[15px] font-semibold text-[#111111]">
              {t.system.contractTitle}
            </div>
            <div className="mt-0.5 text-xs text-[#666666]">
              {t.system.contractSubtitle}
            </div>
          </div>
          {contractOpen ? (
            <ChevronUp className="h-4 w-4 text-[#666666] shrink-0" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[#666666] shrink-0" />
          )}
        </button>

        {contractOpen && (
          <div className="border-t border-[#EAEAEA] bg-[#FAFAFA] p-6 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs text-[#666666]">
                {t.system.contractHeader}
              </span>
              <button
                type="button"
                onClick={handleCopyContract}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1 text-xs font-medium text-[#111111] hover:border-[#111111] transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#15803D]" />
                    <span>{t.common.copied}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>{t.system.copyContract}</span>
                  </>
                )}
              </button>
            </div>

            <pre className="overflow-x-auto rounded-lg border border-[#EAEAEA] bg-white p-4 font-mono text-xs leading-relaxed text-[#111111]">
              {HANDOFF_CONTRACT}
            </pre>
          </div>
        )}
      </div>

      {/* Local Workspace Reset Utility */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#EAEAEA] bg-white px-6 py-4">
        <div>
          <div className="text-sm font-medium text-[#111111]">
            {t.system.resetTitle}
          </div>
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
