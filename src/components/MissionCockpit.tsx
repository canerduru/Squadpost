import { Clock, Film, Minus, PenLine, Plus, RotateCcw, Send, ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { renderAdapter, type PackRenderArtifacts } from '../services/renderAdapter';
import type { BrandProfile, BrandProjectType, ContentPack, QueueStatus } from '../types/content';
import { summarizeBrandPipeline, type PipelineStep, type PipelineTone } from '../utils/brandPipeline';
import { evaluatePackGuardrails } from '../utils/contentGuardrails';
import { localMonth, monthlyBudget, monthlyCreditEstimate } from '../utils/flowClips';
import { estimatePackCost } from '../utils/studioHelpers';

interface MissionCockpitProps {
  brands: BrandProfile[];
  packs: ContentPack[];
  // The brand drawn as active: the picked brand, or the last brand worked on when all brands are shown.
  highlightBrandId: string;
  onSelectBrand: (brandId: string) => void;
  onOpenPackInQueue: (packId: string) => void;
  onNavigateCreate: (brandId?: string) => void;
  onNavigateBrands: () => void;
}

// Graph drawn at 1:1 so every label stays at least 12 px; wider screens get room, narrower ones scroll.
// 970 px fits a 1280 px window next to the open sidebar.
const GRAPH_WIDTH = 970;
const ROOT_X = 12;
const ROOT_W = 124;
const BRAND_X = 164;
const BRAND_W = 184;
const STAGE_START_X = 372;
const STAGE_W = 110;
const STAGE_GAP = 10;
const ROW_HEIGHT = 88;
const TOP_PAD = 24;
const NODE_CENTER = 32;
const MIN_ZOOM = 1;
const MAX_ZOOM = 1.6;

function formatCountdown(targetIso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((new Date(targetIso).getTime() - nowMs) / 1000));
  const hours = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${pad(hours)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function formatClock(nowMs: number): string {
  const d = new Date(nowMs);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}

function archetypeTag(type?: BrandProjectType): string | null {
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

const TONE_BADGE: Record<PipelineTone, string> = {
  live: 'bg-[#22C55E]/15 text-[#4ADE80]',
  warn: 'bg-[#F59E0B]/15 text-[#FBBF24]',
  danger: 'bg-[#EF4444]/15 text-[#F87171]',
  idle: 'bg-[#181F2E] text-[#94A3B8]',
};

const TONE_NODE: Record<PipelineTone, string> = {
  live: 'border-[#22C55E]/85 bg-[#11221C] text-[#F1F5F9]',
  warn: 'border-[#F59E0B]/85 bg-[#221B11] text-[#FDE68A]',
  danger: 'border-[#EF4444]/90 bg-[#251317] text-[#FCA5A5]',
  idle: 'border-[#263147] bg-[#131926] text-[#94A3B8] hover:border-[#3B4B6B]',
};

const TONE_STROKE: Record<PipelineTone, string> = {
  live: '#22C55E',
  warn: '#F59E0B',
  danger: '#EF4444',
  idle: '#2E3B55',
};

const STATUS_DOT: Record<QueueStatus, string> = {
  draft: 'bg-[#F59E0B]',
  approved: 'bg-[#22C55E]',
  scheduled: 'bg-[#3B82F6]',
  posted: 'bg-[#8B5CF6]',
  rejected: 'bg-[#EF4444]',
};

export function MissionCockpit({
  brands,
  packs,
  highlightBrandId,
  onSelectBrand,
  onOpenPackInQueue,
  onNavigateCreate,
  onNavigateBrands,
}: MissionCockpitProps) {
  const { t, fmt } = useLanguage();
  const flowMonth = localMonth(new Date());
  const hasFlowPacks = packs.some((p) => p.production);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [wallFilter, setWallFilter] = useState<'all' | QueueStatus>('all');
  const [artifactsByPack, setArtifactsByPack] = useState<Record<string, PackRenderArtifacts>>({});
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  const statusLabels: Record<QueueStatus, string> = {
    draft: t.queue.statusDraft,
    approved: t.queue.statusApproved,
    scheduled: t.queue.statusScheduled,
    posted: t.queue.statusPosted,
    rejected: t.queue.statusRejected,
  };
  const stepLabels: Record<PipelineStep, string> = {
    empty: t.cockpit.stepBadgeEmpty,
    flagged: t.cockpit.stepBadgeFlagged,
    draft: t.cockpit.stepBadgeDraft,
    scheduled: t.cockpit.stepBadgeScheduled,
    rendered: t.cockpit.stepBadgeRendered,
    needsRender: t.cockpit.stepBadgeNeedsRender,
    posted: t.cockpit.stepBadgePosted,
  };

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
        // The map still draws without render info.
      });
    return () => {
      mounted = false;
    };
  }, [packs.length]);

  // Ctrl/⌘ + wheel zooms; a passive React wheel listener could not stop the page from scrolling.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const delta = event.deltaY > 0 ? -0.1 : 0.1;
      setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((z + delta).toFixed(2)))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const brandMap = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands]);

  const metrics = useMemo(() => {
    let totalCostUsd = 0;
    let draftCount = 0;
    let scheduledCount = 0;
    for (const pack of packs) {
      if (pack.status === 'draft') draftCount += 1;
      if (pack.status === 'scheduled') scheduledCount += 1;
      const brand = brandMap.get(pack.brandId);
      totalCostUsd += estimatePackCost(pack, evaluatePackGuardrails(pack, brand?.forbiddenWords ?? [])).totalUsd;
    }
    return { totalCostUsd, draftCount, scheduledCount };
  }, [packs, brandMap]);

  const nextScheduledPack = useMemo(
    () =>
      packs
        .filter((p) => p.status === 'scheduled' && p.scheduledFor)
        .sort((a, b) => new Date(a.scheduledFor!).getTime() - new Date(b.scheduledFor!).getTime())[0] ?? null,
    [packs],
  );

  const recentPacks = useMemo(
    () => [...packs].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()).slice(0, 5),
    [packs],
  );
  const latestPack = recentPacks[0] ?? null;

  const renderedIds = useMemo(
    () => new Set(Object.entries(artifactsByPack).filter(([, a]) => a?.carousel || a?.reels).map(([id]) => id)),
    [artifactsByPack],
  );

  // The day count changes slowly; the clock ticking every second need not recompute the summaries.
  const minuteMs = Math.floor(nowMs / 60_000) * 60_000;
  const summaries = useMemo(
    () => brands.map((brand) => summarizeBrandPipeline(brand, packs, renderedIds, minuteMs)),
    [brands, packs, renderedIds, minuteMs],
  );

  const wallPacks = useMemo(
    () => (wallFilter === 'all' ? packs : packs.filter((p) => p.status === wallFilter)),
    [packs, wallFilter],
  );

  const graphHeight = Math.max(240, summaries.length * ROW_HEIGHT + TOP_PAD * 2);
  const rootY = graphHeight / 2;

  const resetView = () => {
    setZoom(MIN_ZOOM);
    canvasRef.current?.scrollTo({ left: 0, top: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button') || !canvasRef.current) return;
    dragRef.current = { x: e.clientX, y: e.clientY, left: canvasRef.current.scrollLeft, top: canvasRef.current.scrollTop };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || !canvasRef.current) return;
    canvasRef.current.scrollLeft = drag.left - (e.clientX - drag.x);
    canvasRef.current.scrollTop = drag.top - (e.clientY - drag.y);
  };
  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const nextScheduledBrand = nextScheduledPack ? brandMap.get(nextScheduledPack.brandId) : undefined;

  return (
    <div className="space-y-5 pb-10">
      {/* Summary strip */}
      <section className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-[#232C3F] bg-[#121722] px-4 py-3.5">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-[#94A3B8]">{t.cockpit.nextUpLabel}</span>
            {nextScheduledPack?.scheduledFor ? (
              <>
                <span className="font-semibold text-[#F1F5F9]">{nextScheduledBrand?.name ?? nextScheduledPack.brandId}</span>
                <span className="font-mono text-base font-bold tabular-nums text-[#60A5FA]">
                  {formatCountdown(nextScheduledPack.scheduledFor, nowMs)}
                </span>
              </>
            ) : (
              <span className="text-[#94A3B8]">{t.cockpit.noUpcomingSchedule}</span>
            )}
          </div>
          {latestPack && (
            <div className="flex min-w-0 items-center gap-1.5 text-[13px] text-[#7C8EA6]">
              <span className="shrink-0">{t.cockpit.lastActivityPrefix}</span>
              <span className="truncate text-[#CBD5E1]">{latestPack.title}</span>
              <span aria-hidden="true">·</span>
              <span className="shrink-0">{brandMap.get(latestPack.brandId)?.name ?? latestPack.brandId}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="flex items-center gap-1.5 font-mono text-[13px] tabular-nums text-[#94A3B8]" title={t.cockpit.clockLabel}>
            <Clock className="h-3.5 w-3.5 text-[#7C8EA6]" />
            <span>{formatClock(nowMs)}</span>
          </div>
          <div title={t.cockpit.kpiEstCostHint}>
            <div className="text-xs text-[#7C8EA6]">{t.cockpit.kpiEstCost}</div>
            <div className="font-mono text-base font-bold tabular-nums text-[#4ADE80]">${metrics.totalCostUsd.toFixed(2)}</div>
          </div>
          {[
            { label: t.cockpit.kpiPacks, value: packs.length, color: 'text-[#F1F5F9]' },
            { label: t.cockpit.kpiDrafts, value: metrics.draftCount, color: 'text-[#FBBF24]' },
            { label: t.cockpit.kpiScheduled, value: metrics.scheduledCount, color: 'text-[#60A5FA]' },
          ].map((kpi) => (
            <div key={kpi.label}>
              <div className="text-xs text-[#7C8EA6]">{kpi.label}</div>
              <div className={`font-mono text-base font-semibold tabular-nums ${kpi.color}`}>{kpi.value}</div>
            </div>
          ))}
          {hasFlowPacks && (
            <div className="font-mono text-[13px] tabular-nums text-[#93C5FD]" title={t.cockpit.flowCreditsHint}>
              {fmt(t.cockpit.flowCredits, {
                used: Math.round(monthlyCreditEstimate(packs, flowMonth)),
                budget: monthlyBudget(flowMonth),
              })}
            </div>
          )}
        </div>
      </section>

      {/* Node graph */}
      <section className="overflow-hidden rounded-xl border border-[#232C3F] bg-[#0D1119]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232C3F] bg-[#121722] px-4 py-2.5">
          <div className="flex min-w-0 items-baseline gap-3">
            <h2 className="font-display text-[15px] font-semibold text-[#F1F5F9]">{t.cockpit.graphHeading}</h2>
            <span className="truncate text-[13px] text-[#7C8EA6]">{t.cockpit.canvasHint}</span>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg border border-[#232C3F] bg-[#0B0E14] p-0.5">
            <button
              type="button"
              aria-label={t.cockpit.zoomOut}
              disabled={zoom <= MIN_ZOOM}
              onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Number((z - 0.1).toFixed(2))))}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[#CBD5E1] hover:bg-[#181F2E] disabled:opacity-40"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[48px] text-center font-mono text-[13px] tabular-nums text-[#CBD5E1]">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              aria-label={t.cockpit.zoomIn}
              disabled={zoom >= MAX_ZOOM}
              onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Number((z + 0.1).toFixed(2))))}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[#CBD5E1] hover:bg-[#181F2E] disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={resetView}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[13px] text-[#CBD5E1] hover:bg-[#181F2E]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t.cockpit.canvasReset}</span>
            </button>
          </div>
        </div>

        <div
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="cockpit-grid max-h-[70vh] cursor-grab overflow-auto select-none active:cursor-grabbing"
        >
          <div className="mx-auto" style={{ width: GRAPH_WIDTH * zoom, height: graphHeight * zoom }}>
            <div
              className="relative"
              style={{ width: GRAPH_WIDTH, height: graphHeight, transform: `scale(${zoom})`, transformOrigin: '0 0' }}
            >
              <svg width={GRAPH_WIDTH} height={graphHeight} className="pointer-events-none absolute inset-0">
                {summaries.map((item, idx) => {
                  const y = TOP_PAD + idx * ROW_HEIGHT + NODE_CENTER;
                  const isActive = item.brand.id === highlightBrandId;
                  const branchColor = isActive ? '#22C55E' : '#3B4B6B';
                  const tones = item.stageTones;
                  return (
                    <g key={item.brand.id}>
                      <path
                        d={`M ${ROOT_X + ROOT_W} ${rootY} C ${ROOT_X + ROOT_W + 28} ${rootY}, ${BRAND_X - 28} ${y}, ${BRAND_X} ${y}`}
                        fill="none"
                        stroke={branchColor}
                        strokeWidth={isActive ? 2.2 : 1.5}
                        opacity={isActive ? 0.95 : 0.7}
                      />
                      <circle cx={BRAND_X} cy={y} r={3} fill={branchColor} />
                      <line
                        x1={BRAND_X + BRAND_W}
                        y1={y}
                        x2={STAGE_START_X}
                        y2={y}
                        stroke={TONE_STROKE[tones[0]]}
                        strokeWidth={tones[0] === 'idle' ? 1.4 : 2}
                        strokeDasharray={tones[0] === 'idle' ? '4 4' : undefined}
                      />
                      {tones.slice(0, -1).map((tone, sIdx) => {
                        const x1 = STAGE_START_X + sIdx * (STAGE_W + STAGE_GAP) + STAGE_W;
                        const x2 = x1 + STAGE_GAP;
                        const nextTone = tones[sIdx + 1];
                        const color = TONE_STROKE[nextTone === 'idle' ? tone : nextTone];
                        const dashed = nextTone === 'idle';
                        return (
                          <g key={sIdx}>
                            <line
                              x1={x1}
                              y1={y}
                              x2={x2}
                              y2={y}
                              stroke={color}
                              strokeWidth={dashed ? 1.4 : 2}
                              strokeDasharray={dashed ? '3 3' : undefined}
                            />
                            <circle cx={x1} cy={y} r={2.2} fill={color} />
                            <circle cx={x2} cy={y} r={2.2} fill={color} />
                          </g>
                        );
                      })}
                    </g>
                  );
                })}
              </svg>

              <button
                type="button"
                onClick={onNavigateBrands}
                style={{ top: rootY - 26, left: ROOT_X, width: ROOT_W }}
                className="absolute flex h-[52px] items-center justify-center gap-1.5 rounded-xl border border-[#3B82F6]/75 bg-[#121928] px-2.5 text-sm font-semibold text-[#93C5FD] hover:border-[#60A5FA]"
              >
                <Plus className="h-4 w-4" />
                <span>{t.cockpit.nodeRoot}</span>
              </button>

              {summaries.map((item, idx) => {
                const rowTop = TOP_PAD + idx * ROW_HEIGHT;
                const isActive = item.brand.id === highlightBrandId;
                const latestId = item.latest?.id;
                const openLatest = () => (latestId ? onOpenPackInQueue(latestId) : onNavigateCreate(item.brand.id));
                const tag = archetypeTag(item.brand.projectType);
                const avatar = item.brand.cast?.[0]?.references[0]?.publicUrl;
                const stages = [
                  {
                    key: 'input',
                    label: t.cockpit.stageInput,
                    sub: fmt(t.cockpit.packsCountShort, { count: item.total }),
                    icon: PenLine,
                    onClick: () => onNavigateCreate(item.brand.id),
                  },
                  {
                    key: 'draft',
                    label: t.cockpit.stageGemini,
                    sub: fmt(t.cockpit.draftCountShort, { count: item.drafts }),
                    icon: Sparkles,
                    onClick: openLatest,
                  },
                  {
                    key: 'checks',
                    label: t.cockpit.stageGuardrail,
                    sub: item.flagCount > 0 ? fmt(t.cockpit.stageFlagged, { count: item.flagCount }) : t.cockpit.stageClean,
                    icon: item.flagCount > 0 ? ShieldAlert : ShieldCheck,
                    onClick: openLatest,
                  },
                  {
                    key: 'render',
                    label: t.cockpit.stageRender,
                    sub: !item.needsVisualRender
                      ? t.cockpit.xOnlyShort
                      : item.renderedCount > 0
                        ? fmt(t.cockpit.renderedCountShort, { count: item.renderedCount })
                        : item.approved > 0
                          ? t.cockpit.needsRenderShort
                          : t.cockpit.stageWaiting,
                    icon: Film,
                    onClick: openLatest,
                  },
                  {
                    key: 'publish',
                    label: t.cockpit.stagePublish,
                    sub: fmt(t.cockpit.scheduledCountShort, { count: item.scheduled }),
                    icon: Send,
                    onClick: openLatest,
                  },
                ];
                return (
                  <div key={item.brand.id}>
                    <button
                      type="button"
                      onClick={() => onSelectBrand(item.brand.id)}
                      style={{ top: rowTop + 2, left: BRAND_X, width: BRAND_W }}
                      className={`absolute flex h-[60px] flex-col justify-center rounded-xl border px-3 text-left transition-colors ${
                        isActive ? 'border-[#22C55E] bg-[#12241E]' : 'border-[#2B364D] bg-[#131926] hover:border-[#475569]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {avatar ? (
                          <img src={avatar} alt="" className="h-5 w-5 shrink-0 rounded-full border border-white/20 object-cover" />
                        ) : (
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-[#374561]"
                            style={{ backgroundColor: item.brand.accentColor }}
                          />
                        )}
                        <span className="truncate text-sm font-semibold text-[#F8FAFC]">{item.brand.name}</span>
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-1 text-xs text-[#94A3B8]">
                        <span className="truncate">
                          {item.brand.storyPersona?.enabled && item.brand.cast?.[0]?.name
                            ? item.brand.cast[0].name
                            : `${item.brand.outputLanguage} · ${fmt(t.cockpit.packsCountShort, { count: item.total })}`}
                        </span>
                        {tag && <span className="shrink-0 font-mono font-semibold text-[#93C5FD]">{tag}</span>}
                      </span>
                    </button>

                    {stages.map((stage, sIdx) => {
                      const Icon = stage.icon;
                      const tone = item.stageTones[sIdx];
                      return (
                        <button
                          key={stage.key}
                          type="button"
                          onClick={stage.onClick}
                          style={{ top: rowTop + 4, left: STAGE_START_X + sIdx * (STAGE_W + STAGE_GAP), width: STAGE_W }}
                          className={`absolute flex h-14 flex-col justify-center rounded-xl border px-2.5 text-left transition-colors ${TONE_NODE[tone]}`}
                        >
                          <span className="flex items-center gap-1.5">
                            <Icon className="h-3.5 w-3.5 shrink-0 opacity-90" />
                            <span className="truncate text-[13px] font-semibold">{stage.label}</span>
                          </span>
                          <span className="mt-0.5 truncate text-xs opacity-85">{stage.sub}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* Brand cards */}
        <section className="rounded-xl border border-[#232C3F] bg-[#121722] p-4">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="font-display text-[15px] font-semibold text-[#F1F5F9]">{t.cockpit.brandsHeading}</h2>
            <span className="text-[13px] text-[#7C8EA6]">{fmt(t.cockpit.totalPostsSummary, { count: packs.length })}</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 2xl:grid-cols-3">
            {summaries.map((item) => {
              const selected = item.brand.id === highlightBrandId;
              const tag = archetypeTag(item.brand.projectType);
              return (
                <button
                  key={item.brand.id}
                  type="button"
                  onClick={() => onSelectBrand(item.brand.id)}
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    selected ? 'border-[#22C55E]/75 bg-[#181F2E]' : 'border-[#232C3F] bg-[#0F141F] hover:border-[#374561]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-[#374561]"
                        style={{ backgroundColor: item.brand.accentColor }}
                      />
                      <span className="truncate text-sm font-semibold text-[#F1F5F9]">{item.brand.name}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1 font-mono text-xs">
                      {tag && <span className="rounded bg-[#2563EB]/20 px-1.5 text-[#93C5FD]">{tag}</span>}
                      <span className="rounded bg-[#181F2E] px-1.5 text-[#94A3B8]">{item.brand.outputLanguage}</span>
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-xs">
                    <span className={`rounded px-1.5 py-0.5 font-medium ${TONE_BADGE[item.tone]}`}>{stepLabels[item.step]}</span>
                    <span className="text-[#7C8EA6]">
                      {item.daysSinceActivity === null
                        ? '-'
                        : item.daysSinceActivity === 0
                          ? t.cockpit.activeToday
                          : fmt(t.cockpit.quietBrandDays, { days: item.daysSinceActivity })}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between border-t border-[#232C3F] pt-2 text-xs">
                    <span className="text-[#FBBF24]">{fmt(t.cockpit.draftsShort, { count: item.drafts })}</span>
                    <span className="text-[#4ADE80]">{fmt(t.cockpit.approvedShort, { count: item.approved })}</span>
                    <span className="text-[#60A5FA]">{fmt(t.cockpit.scheduledShort, { count: item.scheduled })}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Recent activity */}
        <section className="rounded-xl border border-[#232C3F] bg-[#121722] p-4">
          <h2 className="mb-2 font-display text-[15px] font-semibold text-[#F1F5F9]">{t.cockpit.recentHeading}</h2>
          <div className="space-y-1">
            {recentPacks.map((pack) => (
              <button
                key={pack.id}
                type="button"
                onClick={() => onOpenPackInQueue(pack.id)}
                className="flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-[#181F2E]"
              >
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[pack.status]}`} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2 text-xs text-[#7C8EA6]">
                    <span className="truncate text-[#CBD5E1]">{brandMap.get(pack.brandId)?.name ?? pack.brandId}</span>
                    <span className="shrink-0">{statusLabels[pack.status]}</span>
                  </span>
                  <span className="block truncate text-sm font-medium text-[#F1F5F9]">{pack.title}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Content wall */}
      <section className="space-y-3 rounded-xl border border-[#232C3F] bg-[#121722] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="font-display text-[15px] font-semibold text-[#F1F5F9]">{t.cockpit.wallHeading}</h2>
            <span className="text-[13px] text-[#7C8EA6]">{t.cockpit.wallSubtitle}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-[#232C3F] bg-[#0B0E14] p-0.5">
              {(
                [
                  { id: 'all', label: t.cockpit.filterAll },
                  { id: 'draft', label: t.cockpit.filterDraft },
                  { id: 'approved', label: t.cockpit.filterApproved },
                  { id: 'scheduled', label: t.cockpit.filterScheduled },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={wallFilter === tab.id}
                  onClick={() => setWallFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-[13px] font-medium transition-colors ${
                    wallFilter === tab.id ? 'bg-[#232C3F] text-[#F1F5F9]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onNavigateCreate()}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#2563EB] px-3 text-[13px] font-semibold text-white hover:bg-[#1D4ED8]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t.common.newPack}</span>
            </button>
          </div>
        </div>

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
                className="w-[288px] shrink-0 rounded-xl border border-[#232C3F] bg-[#0F141F] p-3 text-left transition-colors hover:border-[#3B82F6]/70 hover:bg-[#151C2B]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full ring-1 ring-[#374561]"
                      style={{ backgroundColor: brand?.accentColor ?? '#3B82F6' }}
                    />
                    <span className="truncate text-[13px] font-semibold text-[#F1F5F9]">{brand?.name ?? pack.brandId}</span>
                  </span>
                  <span className="shrink-0 text-xs text-[#94A3B8]">{statusLabels[pack.status]}</span>
                </div>
                <div className="mt-1 truncate text-sm font-medium text-[#E2E8F0]">{pack.title}</div>

                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  {pack.formats.carousel && (
                    <figure className="space-y-1">
                      <div
                        data-testid="carousel-live-slide"
                        className="flex aspect-[4/5] flex-col justify-between overflow-hidden rounded-lg border border-white/10 p-2.5"
                        style={{
                          backgroundColor: brand?.visualKit.bgColor ?? '#FAFAFA',
                          color: brand?.visualKit.textColor ?? '#111111',
                        }}
                      >
                        <span className="line-clamp-5 text-xs font-semibold leading-tight">{coverSlide?.headline ?? pack.title}</span>
                        <span className="h-1 w-8 rounded-full" style={{ backgroundColor: brand?.visualKit.accentColor ?? '#111111' }} />
                      </div>
                      <figcaption className="font-mono text-xs text-[#7C8EA6]">4:5</figcaption>
                    </figure>
                  )}
                  <figure className="space-y-1">
                    <div
                      data-testid="reels-phone-preview"
                      className="flex aspect-[4/5] flex-col justify-end overflow-hidden rounded-lg border border-[#232C3F] bg-gradient-to-b from-[#18181B] to-[#09090B] p-2.5 text-white"
                    >
                      <span className="line-clamp-5 text-xs font-semibold leading-tight text-white">
                        {firstReelScene?.onScreenText ?? pack.reels?.hookTitle ?? pack.title}
                      </span>
                    </div>
                    <figcaption className="font-mono text-xs text-[#7C8EA6]">
                      {pack.reels ? `9:16 · ${fmt(t.cockpit.scenesCountShort, { count: pack.reels.scenes.length })}` : t.cockpit.xOnlyShort}
                    </figcaption>
                  </figure>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
