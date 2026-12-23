import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Cpu,
  Film,
  Layers,
  Maximize2,
  Minimize2,
  Minus,
  PenLine,
  Plus,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { renderAdapter, type PackRenderArtifacts } from '../services/renderAdapter';
import type { BrandProfile, BrandProjectType, ContentPack, QueueStatus } from '../types/content';
import { evaluatePackGuardrails } from '../utils/contentGuardrails';
import { estimatePackCost } from '../utils/studioHelpers';
import { localMonth, monthlyBudget, monthlyCreditEstimate } from '../utils/flowClips';

interface MissionCockpitProps {
  brands: BrandProfile[];
  packs: ContentPack[];
  activeBrandId: string;
  onSelectBrand: (brandId: string) => void;
  onOpenPackInQueue: (packId: string) => void;
  onQuickApprovePack: (packId: string) => void;
  onNavigateCreate: (brandId?: string) => void;
  onNavigateBrands: () => void;
}

const GRAPH_WIDTH = 860;
const ROOT_X = 16;
const ROOT_W = 118;
const BRAND_X = 188;
const BRAND_W = 152;
const STAGE_START_X = 376;
const STAGE_W = 86;
const STAGE_GAP = 12;

function formatCountdown(targetIso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((new Date(targetIso).getTime() - nowMs) / 1000));
  const hours = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatClock(nowMs: number): string {
  const d = new Date(nowMs);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function getArchetypeShortTag(type?: BrandProjectType): string | null {
  switch (type) {
    case 'ai_influencer':
      return 'AI';
    case 'founder_ig':
      return 'IG';
    case 'x_only':
      return 'X';
    default:
      return null;
  }
}

export function MissionCockpit({
  brands,
  packs,
  activeBrandId,
  onSelectBrand,
  onOpenPackInQueue,
  onQuickApprovePack,
  onNavigateCreate,
  onNavigateBrands,
}: MissionCockpitProps) {
  const { t, fmt } = useLanguage();
  const flowMonth = localMonth(new Date());
  const hasFlowPacks = packs.some((p) => p.production);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const statusLabels: Record<QueueStatus, string> = {
    draft: t.queue.statusDraft,
    approved: t.queue.statusApproved,
    scheduled: t.queue.statusScheduled,
    posted: t.queue.statusPosted,
    rejected: t.queue.statusRejected,
  };
  const [wallFilter, setWallFilter] = useState<'all' | QueueStatus>('all');
  const [artifactsByPack, setArtifactsByPack] = useState<Record<string, PackRenderArtifacts>>({});
  const [wideBoard, setWideBoard] = useState(false);

  // Wide-angle Auto-Fit + manual zoom/pan controls
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 880, height: 420 });
  const [zoomMultiplier, setZoomMultiplier] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragStateRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({
    dragging: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let mounted = true;
    renderAdapter
      .listAllRenderArtifacts()
      .then((map) => {
        if (mounted) setArtifactsByPack(map);
      })
      .catch(() => {
        // ignore lookup failure
      });
    return () => {
      mounted = false;
    };
  }, [packs.length]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCanvasSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [wideBoard]);

  const brandMap = useMemo(() => {
    const map = new Map<string, BrandProfile>();
    brands.forEach((b) => map.set(b.id, b));
    return map;
  }, [brands]);

  const metrics = useMemo(() => {
    let totalCostUsd = 0;
    let draftCount = 0;
    let approvedCount = 0;
    let scheduledCount = 0;

    for (const pack of packs) {
      if (pack.status === 'draft') draftCount += 1;
      if (pack.status === 'approved') approvedCount += 1;
      if (pack.status === 'scheduled') scheduledCount += 1;
      const brand = brandMap.get(pack.brandId);
      const report = evaluatePackGuardrails(pack, brand?.forbiddenWords ?? []);
      totalCostUsd += estimatePackCost(pack, report).totalUsd;
    }

    return {
      totalCostUsd,
      draftCount,
      approvedCount,
      scheduledCount,
    };
  }, [packs, brandMap]);

  const nextScheduledPack = useMemo(() => {
    const upcoming = packs
      .filter((p) => p.status === 'scheduled' && p.scheduledFor)
      .sort(
        (a, b) =>
          new Date(a.scheduledFor!).getTime() - new Date(b.scheduledFor!).getTime(),
      );
    return upcoming[0] ?? null;
  }, [packs]);

  const latestPack = useMemo(() => {
    const sorted = [...packs].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
    return sorted[0] ?? null;
  }, [packs]);

  const spotlightPack = useMemo(() => {
    const drafts = packs.filter((p) => p.status === 'draft');
    if (drafts.length > 0) return drafts[0];
    const approved = packs.filter((p) => p.status === 'approved');
    return approved[0] ?? null;
  }, [packs]);

  const brandSummaries = useMemo(() => {
    return brands.map((brand) => {
      const brandPacks = packs.filter((p) => p.brandId === brand.id);
      const drafts = brandPacks.filter((p) => p.status === 'draft');
      const approved = brandPacks.filter((p) => p.status === 'approved');
      const scheduled = brandPacks.filter((p) => p.status === 'scheduled');
      const latest = brandPacks[0] ?? null;

      let flagCount = 0;
      let renderedCount = 0;
      for (const p of brandPacks) {
        const g = evaluatePackGuardrails(p, brand.forbiddenWords);
        if (g.hasLinkInMainXPost || g.isXOverLimit || g.forbiddenMatches.length > 0) {
          flagCount += 1;
        }
        const art = artifactsByPack[p.id];
        if (art?.carousel || art?.reels) {
          renderedCount += 1;
        }
      }

      const nextBrandSchedule = scheduled
        .filter((p) => p.scheduledFor)
        .sort(
          (a, b) =>
            new Date(a.scheduledFor!).getTime() - new Date(b.scheduledFor!).getTime(),
        )[0];

      const latestUpdatedMs = latest ? new Date(latest.updatedAt).getTime() : 0;
      const daysSinceActivity = latestUpdatedMs
        ? Math.max(0, Math.floor((nowMs - latestUpdatedMs) / (1000 * 60 * 60 * 24)))
        : null;

      let stepLabel: string = t.cockpit.stepBadgeEmpty;
      let stepTone: 'live' | 'warn' | 'danger' | 'idle' = 'idle';
      if (brandPacks.length === 0) {
        stepLabel = t.cockpit.stepBadgeEmpty;
        stepTone = 'idle';
      } else if (flagCount > 0) {
        stepLabel = t.cockpit.stepBadgeFlagged;
        stepTone = 'danger';
      } else if (drafts.length > 0) {
        stepLabel = t.cockpit.stepBadgeDraft;
        stepTone = 'warn';
      } else if (scheduled.length > 0) {
        stepLabel = t.cockpit.stepBadgeScheduled;
        stepTone = 'live';
      } else if (renderedCount > 0) {
        stepLabel = t.cockpit.stepBadgeRendered;
        stepTone = 'live';
      } else if (approved.length > 0) {
        stepLabel = t.cockpit.stepBadgeNeedsRender;
        stepTone = 'warn';
      }

      return {
        brand,
        total: brandPacks.length,
        drafts: drafts.length,
        approved: approved.length,
        scheduled: scheduled.length,
        flagCount,
        renderedCount,
        daysSinceActivity,
        stepLabel,
        stepTone,
        latest,
        nextBrandSchedule,
      };
    });
  }, [brands, packs, artifactsByPack, nowMs, t.cockpit]);

  const wallPacks = useMemo(() => {
    if (wallFilter === 'all') return packs;
    return packs.filter((p) => p.status === wallFilter);
  }, [packs, wallFilter]);

  const recentPacks = useMemo(() => {
    return [...packs]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 5);
  }, [packs]);

  // Dynamic wide-angle fit geometry so 100% of the node graph is ALWAYS visible
  const rowHeight = 84;
  const topPad = 28;
  const graphHeight = Math.max(268, brandSummaries.length * rowHeight + topPad * 2);
  const rootY = graphHeight / 2;

  const fitScale = useMemo(() => {
    const padX = 28;
    const padY = 40;
    const availW = Math.max(240, canvasSize.width - padX);
    const availH = Math.max(200, canvasSize.height - padY);
    const raw = Math.min(availW / GRAPH_WIDTH, availH / graphHeight);
    return Math.min(1.18, Math.max(0.45, raw));
  }, [canvasSize.width, canvasSize.height, graphHeight]);

  const effectiveScale = Number((fitScale * zoomMultiplier).toFixed(3));

  const handleResetView = () => {
    setZoomMultiplier(1);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragStateRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.dragging) return;
    setPan({
      x: dragStateRef.current.origX + (e.clientX - dragStateRef.current.startX),
      y: dragStateRef.current.origY + (e.clientY - dragStateRef.current.startY),
    });
  };

  const handlePointerUp = () => {
    dragStateRef.current.dragging = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.08 : 0.08;
    setZoomMultiplier((prev) => Math.min(1.8, Math.max(0.65, Number((prev + delta).toFixed(2)))));
  };

  const nextScheduledBrand = nextScheduledPack
    ? brandMap.get(nextScheduledPack.brandId)
    : undefined;
  const spotlightBrand = spotlightPack ? brandMap.get(spotlightPack.brandId) : undefined;
  const spotlightGuardrails =
    spotlightPack && spotlightBrand
      ? evaluatePackGuardrails(spotlightPack, spotlightBrand.forbiddenWords)
      : null;
  const spotlightCost =
    spotlightPack && spotlightGuardrails
      ? estimatePackCost(spotlightPack, spotlightGuardrails)
      : null;

  return (
    <div className="space-y-3.5 pb-8">
      {/* TOP MISSION-CONTROL TELEMETRY BAR */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#232C3F] bg-[#121722] px-4 py-3 shadow-[0_8px_24px_rgba(0,0,0,0.28)]">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#22C55E]/15 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#4ADE80]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E] animate-pulse" />
              {t.cockpit.liveBadge}
            </span>
            <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#94A3B8]">
              {t.cockpit.nextUpLabel}
            </span>
            {nextScheduledPack && nextScheduledPack.scheduledFor ? (
              <>
                <span className="text-sm font-semibold text-[#F1F5F9]">
                  {nextScheduledBrand?.name ?? nextScheduledPack.brandId}
                </span>
                <span className="font-mono text-base font-bold tabular-nums text-[#60A5FA]">
                  {formatCountdown(nextScheduledPack.scheduledFor, nowMs)}
                </span>
              </>
            ) : (
              <span className="text-xs font-medium text-[#94A3B8]">
                {t.cockpit.noUpcomingSchedule}
              </span>
            )}
          </div>

          {latestPack && (
            <div className="flex items-center gap-2 font-mono text-[11px] text-[#7C8EA6] truncate">
              <span>▸ {t.cockpit.lastActivityPrefix}</span>
              <span className="text-[#CBD5E1] truncate">{latestPack.title}</span>
              <span>·</span>
              <span>{brandMap.get(latestPack.brandId)?.name ?? latestPack.brandId}</span>
            </div>
          )}
        </div>

        {/* Right: Live Clock + Telemetry KPI Pill */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="hidden md:flex items-center gap-1.5 font-mono text-xs tabular-nums text-[#94A3B8]">
            <Clock className="h-3.5 w-3.5 text-[#7C8EA6]" />
            <span>{formatClock(nowMs)}</span>
          </div>

          <div className="flex items-center gap-3.5 rounded-lg border border-[#232C3F] bg-[#0B0E14] px-3.5 py-1.5">
            <div>
              <div className="font-mono text-[9.5px] text-[#7C8EA6]">{t.cockpit.kpiEstCost}</div>
              <div className="font-mono text-[15px] font-bold tabular-nums text-[#4ADE80]">
                ${metrics.totalCostUsd.toFixed(2)}
              </div>
            </div>
            <div className="h-6 w-px bg-[#232C3F]" />
            <div>
              <div className="font-mono text-[9.5px] text-[#7C8EA6]">{t.cockpit.kpiPacks}</div>
              <div className="font-mono text-xs font-semibold tabular-nums text-[#F1F5F9]">
                {packs.length}
              </div>
            </div>
            <div>
              <div className="font-mono text-[9.5px] text-[#7C8EA6]">{t.cockpit.kpiDrafts}</div>
              <div className="font-mono text-xs font-semibold tabular-nums text-[#FBBF24]">
                {metrics.draftCount}
              </div>
            </div>
            <div>
              <div className="font-mono text-[9.5px] text-[#7C8EA6]">{t.cockpit.kpiScheduled}</div>
              <div className="font-mono text-xs font-semibold tabular-nums text-[#60A5FA]">
                {metrics.scheduledCount}
              </div>
            </div>
            {hasFlowPacks && (
              <>
                <div className="h-6 w-px bg-[#232C3F]" />
                <div title={t.cockpit.flowCreditsHint}>
                  <div className="font-mono text-xs tabular-nums text-[#93C5FD]">
                    {fmt(t.cockpit.flowCredits, {
                      used: Math.round(monthlyCreditEstimate(packs, flowMonth)),
                      budget: monthlyBudget(flowMonth),
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* WIDE-ANGLE 3-COLUMN COCKPIT GRID (Gives Maximum Space to Center Board) */}
      <div
        className={`grid grid-cols-1 gap-3.5 items-stretch ${
          wideBoard
            ? 'xl:grid-cols-1'
            : 'xl:grid-cols-[232px_minmax(0,1fr)_248px]'
        }`}
      >
        {/* LEFT RAIL: BRANDS & CHANNELS */}
        {!wideBoard && (
          <section className="flex flex-col rounded-xl border border-[#232C3F] bg-[#121722] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-mono text-[10.5px] font-semibold tracking-wider text-[#94A3B8]">
                {t.cockpit.brandsHeading}
              </h2>
              <span className="font-mono text-[10.5px] tabular-nums text-[#7C8EA6]">
                {fmt(t.cockpit.totalPostsSummary, { count: packs.length })}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-[#232C3F] bg-[#0B0E14] p-2 text-center">
              <div>
                <div className="font-mono text-xs font-semibold tabular-nums text-[#FBBF24]">
                  {metrics.draftCount}
                </div>
                <div className="font-mono text-[9.5px] text-[#7C8EA6]">{t.cockpit.filterDraft}</div>
              </div>
              <div>
                <div className="font-mono text-xs font-semibold tabular-nums text-[#4ADE80]">
                  {metrics.approvedCount}
                </div>
                <div className="font-mono text-[9.5px] text-[#7C8EA6]">
                  {t.cockpit.filterApproved}
                </div>
              </div>
              <div>
                <div className="font-mono text-xs font-semibold tabular-nums text-[#60A5FA]">
                  {metrics.scheduledCount}
                </div>
                <div className="font-mono text-[9.5px] text-[#7C8EA6]">
                  {t.cockpit.filterScheduled}
                </div>
              </div>
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto pr-0.5 max-h-[380px]">
              {brandSummaries.map((item) => {
                const selected = item.brand.id === activeBrandId;
                const archTag = getArchetypeShortTag(item.brand.projectType);
                return (
                  <button
                    key={item.brand.id}
                    type="button"
                    onClick={() => onSelectBrand(item.brand.id)}
                    className={`w-full rounded-lg border p-2.5 text-left transition-all ${
                      selected
                        ? 'border-[#22C55E]/75 bg-[#181F2E] shadow-[0_0_0_1px_rgba(34,197,94,0.2)]'
                        : 'border-[#232C3F] bg-[#0F141F] hover:border-[#374561]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: item.brand.accentColor }}
                        />
                        <span className="truncate text-[12.5px] font-semibold text-[#F1F5F9]">
                          {item.brand.name}
                        </span>
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        {archTag && (
                          <span className="rounded bg-[#2563EB]/20 px-1 py-0.5 font-mono text-[9px] font-semibold text-[#93C5FD]">
                            {archTag}
                          </span>
                        )}
                        <span className="rounded bg-[#181F2E] px-1 py-0.5 font-mono text-[9.5px] text-[#94A3B8]">
                          {item.brand.outputLanguage}
                        </span>
                      </span>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between gap-1.5 font-mono text-[10px]">
                      <span
                        className={`inline-flex items-center rounded px-1.5 py-0.5 font-medium truncate ${
                          item.stepTone === 'live'
                            ? 'bg-[#22C55E]/15 text-[#4ADE80]'
                            : item.stepTone === 'warn'
                              ? 'bg-[#F59E0B]/15 text-[#FBBF24]'
                              : item.stepTone === 'danger'
                                ? 'bg-[#EF4444]/15 text-[#F87171]'
                                : 'bg-[#181F2E] text-[#94A3B8]'
                        }`}
                      >
                        {item.stepLabel}
                      </span>
                      <span className="text-[#7C8EA6] tabular-nums shrink-0">
                        {item.daysSinceActivity === null
                          ? '—'
                          : item.daysSinceActivity === 0
                            ? t.cockpit.activeToday
                            : fmt(t.cockpit.quietBrandDays, { days: item.daysSinceActivity })}
                      </span>
                    </div>

                    <div className="mt-2 flex items-center justify-between border-t border-[#232C3F]/80 pt-1.5 font-mono text-[10px] tabular-nums">
                      <span className="text-[#FBBF24]">
                        {fmt(t.cockpit.draftsShort, { count: item.drafts })}
                      </span>
                      <span className="text-[#4ADE80]">
                        {fmt(t.cockpit.approvedShort, { count: item.approved })}
                      </span>
                      <span className="text-[#60A5FA]">
                        {fmt(t.cockpit.scheduledShort, { count: item.scheduled })}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* CENTER STAGE: FULL WIDE-ANGLE AUTO-FIT NODE-GRAPH PIPELINE BOARD */}
        <section className="flex flex-col rounded-xl border border-[#232C3F] bg-[#0D1119] overflow-hidden shadow-[0_12px_36px_rgba(0,0,0,0.32)]">
          {/* Canvas Top Control Strip */}
          <div className="flex items-center justify-between gap-2 border-b border-[#232C3F] bg-[#121722]/95 px-3.5 py-2 font-mono text-[11px] text-[#7C8EA6]">
            <span className="truncate">{t.cockpit.canvasHint}</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResetView}
                className="inline-flex items-center gap-1 rounded-md border border-[#232C3F] bg-[#0B0E14] px-2 py-0.5 text-[10.5px] text-[#CBD5E1] hover:border-[#3B82F6] hover:text-white transition-colors"
              >
                <RotateCcw className="h-3 w-3" />
                <span>{t.cockpit.canvasReset}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setWideBoard((prev) => !prev);
                  setPan({ x: 0, y: 0 });
                  setZoomMultiplier(1);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[#232C3F] bg-[#0B0E14] px-2 py-0.5 text-[10.5px] text-[#CBD5E1] hover:border-[#3B82F6] hover:text-white transition-colors"
              >
                {wideBoard ? (
                  <>
                    <Minimize2 className="h-3 w-3" />
                    <span>{t.cockpit.canvasCollapse}</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3 w-3" />
                    <span>{t.cockpit.canvasExpand}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Interactive Wide-Angle Auto-Fit Canvas */}
          <div
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            className={`cockpit-grid relative flex-1 overflow-hidden cursor-grab active:cursor-grabbing select-none ${
              wideBoard ? 'min-h-[500px]' : 'min-h-[400px] xl:min-h-[430px]'
            }`}
          >
            <div
              className="absolute inset-0 flex items-center justify-center transition-transform duration-75"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${effectiveScale})`,
                transformOrigin: 'center center',
              }}
            >
              <div
                className="relative"
                style={{ width: GRAPH_WIDTH, height: graphHeight }}
              >
                {/* Crisp Segment-by-Segment SVG Bezier Connectors + Node Port Dots */}
                <svg
                  width={GRAPH_WIDTH}
                  height={graphHeight}
                  className="pointer-events-none absolute inset-0"
                >
                  {brandSummaries.map((item, idx) => {
                    const y = topPad + idx * rowHeight + 28;
                    const isActiveBrand = item.brand.id === activeBrandId;
                    const branchColor = isActiveBrand ? '#22C55E' : '#3B4B6B';
                    const needsVisualRender =
                      item.brand.defaultFormats
                        ? item.brand.defaultFormats.carousel || item.brand.defaultFormats.reels
                        : item.brand.projectType !== 'x_only';

                    const stageTones: Array<'live' | 'warn' | 'danger' | 'idle'> = [
                      item.total > 0 ? 'live' : 'idle',
                      item.drafts > 0 ? 'warn' : item.total > 0 ? 'live' : 'idle',
                      item.flagCount > 0 ? 'danger' : item.total > 0 ? 'live' : 'idle',
                      !needsVisualRender
                        ? 'idle'
                        : item.renderedCount > 0
                          ? 'live'
                          : item.approved > 0
                            ? 'warn'
                            : 'idle',
                      item.scheduled > 0 ? 'live' : 'idle',
                    ];

                    const toneToStroke = (tone: 'live' | 'warn' | 'danger' | 'idle') =>
                      tone === 'live'
                        ? '#22C55E'
                        : tone === 'warn'
                          ? '#F59E0B'
                          : tone === 'danger'
                            ? '#EF4444'
                            : '#2E3B55';

                    return (
                      <g key={item.brand.id}>
                        {/* Root -> Brand Bezier */}
                        <path
                          d={`M ${ROOT_X + ROOT_W} ${rootY} C ${ROOT_X + ROOT_W + 32} ${rootY}, ${BRAND_X - 32} ${y}, ${BRAND_X} ${y}`}
                          fill="none"
                          stroke={branchColor}
                          strokeWidth={isActiveBrand ? 2.2 : 1.5}
                          opacity={isActiveBrand ? 0.95 : 0.7}
                        />
                        <circle cx={BRAND_X} cy={y} r={3} fill={branchColor} />

                        {/* Brand -> Stage 0 */}
                        <line
                          x1={BRAND_X + BRAND_W}
                          y1={y}
                          x2={STAGE_START_X}
                          y2={y}
                          stroke={toneToStroke(stageTones[0])}
                          strokeWidth={stageTones[0] === 'idle' ? 1.4 : 2}
                          strokeDasharray={stageTones[0] === 'idle' ? '4 4' : undefined}
                        />

                        {/* Stage i -> Stage i+1 individual connectors */}
                        {stageTones.slice(0, -1).map((tone, sIdx) => {
                          const x1 = STAGE_START_X + sIdx * (STAGE_W + STAGE_GAP) + STAGE_W;
                          const x2 = x1 + STAGE_GAP;
                          const nextTone = stageTones[sIdx + 1];
                          const edgeColor = toneToStroke(nextTone === 'idle' ? tone : nextTone);
                          const dashed = nextTone === 'idle';
                          return (
                            <g key={sIdx}>
                              <line
                                x1={x1}
                                y1={y}
                                x2={x2}
                                y2={y}
                                stroke={edgeColor}
                                strokeWidth={dashed ? 1.4 : 2}
                                strokeDasharray={dashed ? '3 3' : undefined}
                              />
                              <circle cx={x1} cy={y} r={2.2} fill={edgeColor} />
                              <circle cx={x2} cy={y} r={2.2} fill={edgeColor} />
                            </g>
                          );
                        })}
                      </g>
                    );
                  })}
                </svg>

                {/* Root Node: + WORKSPACES */}
                <button
                  type="button"
                  onClick={onNavigateBrands}
                  style={{ top: rootY - 24, left: ROOT_X, width: ROOT_W }}
                  className="absolute flex h-12 items-center justify-center rounded-xl border border-[#3B82F6]/75 bg-[#121928] px-2.5 font-mono text-[11px] font-semibold text-[#93C5FD] shadow-[0_0_20px_rgba(59,130,246,0.2)] hover:border-[#60A5FA] hover:bg-[#182236] transition-all"
                >
                  {t.cockpit.nodeRoot}
                </button>

                {/* Brand Rows + 5 Live Pipeline Stage Nodes */}
                {brandSummaries.map((item, idx) => {
                  const rowTop = topPad + idx * rowHeight;
                  const isActiveBrand = item.brand.id === activeBrandId;
                  const latestPackId = item.latest?.id;
                  const archTag = getArchetypeShortTag(item.brand.projectType);

                  const needsVisualRender =
                    item.brand.defaultFormats
                      ? item.brand.defaultFormats.carousel || item.brand.defaultFormats.reels
                      : item.brand.projectType !== 'x_only';

                  const stages = [
                    {
                      key: 'input',
                      label: t.cockpit.stageInput,
                      sub: fmt(t.cockpit.packsCountShort, { count: item.total }),
                      tone: item.total > 0 ? 'live' : 'idle',
                      icon: PenLine,
                      onClick: () => onNavigateCreate(item.brand.id),
                    },
                    {
                      key: 'gemini',
                      label: t.cockpit.stageGemini,
                      sub: fmt(t.cockpit.draftCountShort, { count: item.drafts }),
                      tone: item.drafts > 0 ? 'warn' : item.total > 0 ? 'live' : 'idle',
                      icon: Sparkles,
                      onClick: () =>
                        latestPackId
                          ? onOpenPackInQueue(latestPackId)
                          : onNavigateCreate(item.brand.id),
                    },
                    {
                      key: 'guardrail',
                      label: t.cockpit.stageGuardrail,
                      sub:
                        item.flagCount > 0
                          ? fmt(t.cockpit.stageFlagged, { count: item.flagCount })
                          : t.cockpit.stageClean,
                      tone: item.flagCount > 0 ? 'danger' : item.total > 0 ? 'live' : 'idle',
                      icon: item.flagCount > 0 ? ShieldAlert : ShieldCheck,
                      onClick: () =>
                        latestPackId
                          ? onOpenPackInQueue(latestPackId)
                          : onNavigateCreate(item.brand.id),
                    },
                    {
                      key: 'render',
                      label: t.cockpit.stageRender,
                      sub: !needsVisualRender
                        ? t.cockpit.xOnlyShort
                        : item.renderedCount > 0
                          ? fmt(t.cockpit.renderedCountShort, { count: item.renderedCount })
                          : item.approved > 0
                            ? t.cockpit.needsRenderShort
                            : t.cockpit.stageWaiting,
                      tone: !needsVisualRender
                        ? 'idle'
                        : item.renderedCount > 0
                          ? 'live'
                          : item.approved > 0
                            ? 'warn'
                            : 'idle',
                      icon: Film,
                      onClick: () =>
                        latestPackId
                          ? onOpenPackInQueue(latestPackId)
                          : onNavigateCreate(item.brand.id),
                    },
                    {
                      key: 'zernio',
                      label: t.cockpit.stagePublish,
                      sub: fmt(t.cockpit.scheduledCountShort, { count: item.scheduled }),
                      tone: item.scheduled > 0 ? 'live' : 'idle',
                      icon: Send,
                      onClick: () =>
                        latestPackId
                          ? onOpenPackInQueue(latestPackId)
                          : onNavigateCreate(item.brand.id),
                    },
                  ] as const;

                  return (
                    <div key={item.brand.id}>
                      {/* Brand Branch Node */}
                      <button
                        type="button"
                        onClick={() => onSelectBrand(item.brand.id)}
                        style={{ top: rowTop + 2, left: BRAND_X, width: BRAND_W }}
                        className={`absolute flex h-[52px] flex-col justify-center rounded-xl border px-3 text-left transition-all ${
                          isActiveBrand
                            ? 'border-[#22C55E] bg-[#12241E] shadow-[0_0_20px_rgba(34,197,94,0.2)]'
                            : 'border-[#2B364D] bg-[#131926] hover:border-[#475569]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5 min-w-0">
                          <span className="flex items-center gap-1.5 min-w-0">
                            {item.brand.cast?.[0]?.references[0]?.publicUrl ? (
                              <img
                                src={item.brand.cast[0].references[0].publicUrl}
                                alt=""
                                className="h-4 w-4 rounded-full object-cover shrink-0 border border-white/20"
                              />
                            ) : (
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: item.brand.accentColor }}
                              />
                            )}
                            <span className="truncate text-[11.5px] font-semibold text-[#F8FAFC]">
                              {item.brand.name}
                            </span>
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-[9.5px] text-[#94A3B8]">
                          <span className="truncate">
                            {item.brand.storyPersona?.enabled && item.brand.cast?.[0]?.name
                              ? item.brand.cast[0].name
                              : `${item.brand.outputLanguage} · ${item.total}p`}
                          </span>
                          {archTag && (
                            <span className="text-[#93C5FD] font-semibold shrink-0">{archTag}</span>
                          )}
                        </div>
                      </button>

                      {/* 5 Pipeline Stage Nodes */}
                      {stages.map((stage, sIdx) => {
                        const StageIcon = stage.icon;
                        const left = STAGE_START_X + sIdx * (STAGE_W + STAGE_GAP);
                        const toneClasses =
                          stage.tone === 'live'
                            ? 'border-[#22C55E]/85 bg-[#11221C] text-[#F1F5F9] shadow-[0_0_14px_rgba(34,197,94,0.14)]'
                            : stage.tone === 'warn'
                              ? 'border-[#F59E0B]/85 bg-[#221B11] text-[#FDE68A] shadow-[0_0_12px_rgba(245,158,11,0.1)]'
                              : stage.tone === 'danger'
                                ? 'border-[#EF4444]/90 bg-[#251317] text-[#FCA5A5] shadow-[0_0_12px_rgba(239,68,68,0.14)]'
                                : 'border-[#263147] bg-[#131926] text-[#94A3B8] hover:border-[#3B4B6B]';

                        return (
                          <button
                            key={stage.key}
                            type="button"
                            onClick={stage.onClick}
                            style={{ top: rowTop + 4, left, width: STAGE_W }}
                            className={`absolute flex h-12 flex-col justify-center rounded-xl border px-2 text-left transition-all hover:scale-[1.03] ${toneClasses}`}
                          >
                            <div className="flex items-center gap-1">
                              <StageIcon className="h-3 w-3 shrink-0 opacity-90" />
                              <span className="truncate font-mono text-[9.5px] font-semibold tracking-tight">
                                {stage.label}
                              </span>
                            </div>
                            <span className="mt-0.5 truncate font-mono text-[9px] opacity-80">
                              {stage.sub}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Bottom-Right Zoom Pill */}
            <div className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-lg border border-[#232C3F] bg-[#121722]/95 px-2 py-1 font-mono text-[11px] text-[#CBD5E1] shadow-lg backdrop-blur-sm">
              <button
                type="button"
                aria-label={t.cockpit.zoomOut}
                onClick={() =>
                  setZoomMultiplier((z) => Math.max(0.65, Number((z - 0.1).toFixed(2))))
                }
                className="flex h-6 w-6 items-center justify-center rounded hover:bg-[#181F2E]"
              >
                <Minus className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={handleResetView}
                title={t.cockpit.canvasReset}
                className="min-w-[42px] text-center tabular-nums hover:text-white"
              >
                {Math.round(effectiveScale * 100)}%
              </button>
              <button
                type="button"
                aria-label={t.cockpit.zoomIn}
                onClick={() =>
                  setZoomMultiplier((z) => Math.min(1.6, Number((z + 0.1).toFixed(2))))
                }
                className="flex h-6 w-6 items-center justify-center rounded hover:bg-[#181F2E]"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          </div>
        </section>

        {/* RIGHT RAIL: SPOTLIGHT ACTION CARD + RECENT ACTIVITY */}
        {!wideBoard && (
          <section className="flex flex-col gap-3.5">
            {/* Spotlight Card */}
            <div className="rounded-xl border border-[#3B82F6]/45 bg-gradient-to-b from-[#17233B] to-[#121722] p-3.5 space-y-2.5 shadow-[0_8px_24px_rgba(37,99,235,0.12)]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold tracking-wider text-[#93C5FD]">
                  <Cpu className="h-3.5 w-3.5 text-[#60A5FA]" />
                  {t.cockpit.spotlightTag}
                </span>
                {spotlightCost && (
                  <span className="rounded bg-[#0B0E14]/70 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#4ADE80]">
                    ${spotlightCost.totalUsd.toFixed(3)}
                  </span>
                )}
              </div>

              {spotlightPack && spotlightBrand ? (
                <>
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-[#94A3B8]">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: spotlightBrand.accentColor }}
                      />
                      <span className="truncate">{spotlightBrand.name}</span>
                      <span>·</span>
                      <span>{spotlightBrand.outputLanguage}</span>
                    </div>
                    <h3 className="font-display text-[13.5px] font-semibold leading-snug text-[#F8FAFC] line-clamp-2">
                      {spotlightPack.title}
                    </h3>
                    {spotlightPack.xPost?.mainPost && (
                      <p className="text-[11.5px] leading-relaxed text-[#94A3B8] line-clamp-2">
                        {spotlightPack.xPost.mainPost}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => onOpenPackInQueue(spotlightPack.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] transition-colors"
                    >
                      <span>{t.cockpit.spotlightOpenQueue}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    {spotlightPack.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => onQuickApprovePack(spotlightPack.id)}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#22C55E]/50 bg-[#22C55E]/15 px-2.5 py-1.5 text-xs font-semibold text-[#4ADE80] hover:bg-[#22C55E]/25 transition-colors"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{t.cockpit.spotlightQuickApprove}</span>
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <div className="space-y-2 py-1.5">
                  <div className="text-sm font-semibold text-[#F1F5F9]">
                    {t.cockpit.spotlightTitleEmpty}
                  </div>
                  <p className="text-xs text-[#94A3B8]">{t.cockpit.spotlightBodyEmpty}</p>
                  <button
                    type="button"
                    onClick={() => onNavigateCreate()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t.common.newPack}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Recent Activity Feed */}
            <div className="flex-1 rounded-xl border border-[#232C3F] bg-[#121722] p-3.5 space-y-2.5">
              <h2 className="font-mono text-[10.5px] font-semibold tracking-wider text-[#94A3B8]">
                {t.cockpit.recentHeading}
              </h2>
              <div className="space-y-1.5">
                {recentPacks.map((pack) => {
                  const brand = brandMap.get(pack.brandId);
                  const statusColor =
                    pack.status === 'approved'
                      ? 'bg-[#22C55E]'
                      : pack.status === 'scheduled'
                        ? 'bg-[#3B82F6]'
                        : pack.status === 'posted'
                          ? 'bg-[#8B5CF6]'
                          : pack.status === 'rejected'
                            ? 'bg-[#EF4444]'
                            : 'bg-[#F59E0B]';

                  return (
                    <button
                      key={pack.id}
                      type="button"
                      onClick={() => onOpenPackInQueue(pack.id)}
                      className="flex w-full items-start gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left hover:border-[#232C3F] hover:bg-[#181F2E] transition-colors"
                    >
                      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${statusColor}`} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[#7C8EA6]">
                          <span className="truncate text-[#CBD5E1]">
                            {brand?.name ?? pack.brandId}
                          </span>
                          <span className="shrink-0 uppercase">{statusLabels[pack.status]}</span>
                        </div>
                        <div className="truncate text-xs font-medium text-[#F1F5F9]">
                          {pack.title}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        )}
      </div>

      {/* BOTTOM SHELF: CONTENT & VISUAL WALL */}
      <section className="rounded-xl border border-[#232C3F] bg-[#121722] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-mono text-[11px] font-semibold tracking-wider text-[#F1F5F9]">
              {t.cockpit.wallHeading}
            </h2>
            <span className="text-xs text-[#7C8EA6]">{t.cockpit.wallSubtitle}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-[#232C3F] bg-[#0B0E14] p-0.5">
              {(
                [
                  { id: 'all' as const, label: t.cockpit.filterAll },
                  { id: 'draft' as const, label: t.cockpit.filterDraft },
                  { id: 'approved' as const, label: t.cockpit.filterApproved },
                  { id: 'scheduled' as const, label: t.cockpit.filterScheduled },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setWallFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1 font-mono text-[10.5px] font-medium transition-colors ${
                    wallFilter === tab.id
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => onNavigateCreate()}
              className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t.common.newPack}</span>
            </button>
          </div>
        </div>

        {/* Horizontal Scrollable Visual Pack Cards */}
        <div className="flex gap-3 overflow-x-auto pb-1.5">
          {wallPacks.map((pack) => {
            const brand = brandMap.get(pack.brandId);
            const coverSlide = pack.carousel?.slides[0];
            const firstReelScene = pack.reels?.scenes[0];

            return (
              <button
                key={pack.id}
                type="button"
                onClick={() => onOpenPackInQueue(pack.id)}
                className="group w-[272px] shrink-0 rounded-xl border border-[#232C3F] bg-[#0F141F] p-3 text-left transition-all hover:border-[#3B82F6]/70 hover:bg-[#151C2B]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: brand?.accentColor ?? '#3B82F6' }}
                    />
                    <span className="truncate text-xs font-semibold text-[#F1F5F9]">
                      {brand?.name ?? pack.brandId}
                    </span>
                  </div>
                  <span className="font-mono text-[9.5px] uppercase text-[#94A3B8]">
                    {statusLabels[pack.status]}
                  </span>
                </div>

                <div className="mt-1 truncate text-[12.5px] font-medium text-[#E2E8F0]">
                  {pack.title}
                </div>

                {/* Miniature Visual Previews */}
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  {pack.formats.carousel && (
                    <div
                      data-testid="carousel-live-slide"
                      className="aspect-[4/5] rounded-lg border border-white/10 p-2.5 flex flex-col justify-between overflow-hidden"
                      style={{
                        backgroundColor: brand?.visualKit.bgColor ?? '#FAFAFA',
                        color: brand?.visualKit.textColor ?? '#111111',
                      }}
                    >
                      <span className="font-mono text-[8px] opacity-70">4:5 CAROUSEL</span>
                      <div className="text-[10px] font-semibold leading-tight line-clamp-4">
                        {coverSlide?.headline ?? pack.title}
                      </div>
                      <span
                        className="h-1 w-8 rounded-full"
                        style={{ backgroundColor: brand?.visualKit.accentColor ?? '#111111' }}
                      />
                    </div>
                  )}

                  <div
                    data-testid="reels-phone-preview"
                    className="aspect-[4/5] rounded-lg border border-[#232C3F] bg-gradient-to-b from-[#18181B] to-[#09090B] p-2.5 flex flex-col justify-between text-white overflow-hidden"
                  >
                    <span className="inline-flex items-center gap-1 font-mono text-[8px] text-[#94A3B8]">
                      <Layers className="h-2.5 w-2.5" />
                      9:16 REEL
                    </span>
                    <div className="text-[10px] font-semibold leading-tight line-clamp-4 text-white">
                      {firstReelScene?.onScreenText ?? pack.reels?.hookTitle ?? pack.title}
                    </div>
                    <span className="font-mono text-[8px] text-[#4ADE80]">
                      {pack.reels ? fmt(t.cockpit.scenesCountShort, { count: pack.reels.scenes.length }) : t.cockpit.xOnlyShort}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
