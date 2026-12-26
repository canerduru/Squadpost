import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  ExternalLink,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { generateBrandImage } from '../services/geminiService';
import { renderAdapter, type ReelsRenderResult } from '../services/renderAdapter';
import type {
  BrandProfile,
  ContentPack,
  ReelsBlueprint,
  ReelsScene,
  ReelsSceneType,
} from '../types/content';
import { calculateReelsTiming } from '../utils/contentGuardrails';
import {
  addReelsScene,
  hasBrandLogo,
  removeReelsScene,
  reorderReelsScenes,
  resolveReelsShowLogo,
  GEMINI_IMAGE_USD_ESTIMATE,
} from '../utils/studioHelpers';
import { PaidTag } from './CostTag';

interface ReelsStoryboardProps {
  pack?: ContentPack;
  reels: ReelsBlueprint;
  brand: BrandProfile;
  onChange: (nextReels: ReelsBlueprint) => void;
}

export function ReelsStoryboard({ pack, reels, brand, onChange }: ReelsStoryboardProps) {
  const { t, fmt } = useLanguage();
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeSceneIndex, setActiveSceneIndex] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [uploadingSceneId, setUploadingSceneId] = useState<string | null>(null);
  const [generatingSceneId, setGeneratingSceneId] = useState<string | null>(null);
  const [renderResult, setRenderResult] = useState<ReelsRenderResult | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const captionPosition: 'bottom' | 'center' = reels.captionPosition ?? 'center';
  const brandHasLogo = hasBrandLogo(brand);
  const showLogo = resolveReelsShowLogo(reels, brand);

  const handleGenerateSceneVisual = async (sceneIndex: number, scene: ReelsScene) => {
    setGeneratingSceneId(scene.id);
    setRenderError(null);
    try {
      const result = await generateBrandImage({
        brand,
        prompt: scene.visualPrompt?.trim() || undefined,
        contextText: `${scene.onScreenText}. ${scene.voiceover}`,
        aspectRatio: '9:16',
        target: 'reels',
      });
      updateScene(sceneIndex, {
        mediaPath: result.mediaPath,
        mediaPublicUrl: result.mediaPublicUrl,
      });
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : t.reels.renderMp4Error);
    } finally {
      setGeneratingSceneId(null);
    }
  };

  const handleUploadSceneMedia = async (sceneIndex: number, sceneId: string, file: File) => {
    setUploadingSceneId(sceneId);
    setRenderError(null);
    try {
      const uploaded = await renderAdapter.uploadSceneMedia(file);
      updateScene(sceneIndex, {
        mediaPath: uploaded.mediaPath,
        mediaPublicUrl: uploaded.mediaPublicUrl,
      });
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : t.reels.renderMp4Error);
    } finally {
      setUploadingSceneId(null);
    }
  };

  useEffect(() => {
    if (!pack?.id) return;
    let mounted = true;
    renderAdapter
      .getPackRenderArtifacts(pack.id)
      .then((artifacts) => {
        if (mounted && artifacts.reels) {
          setRenderResult(artifacts.reels);
        }
      })
      .catch(() => {
        // ignore artifact lookup failure
      });
    return () => {
      mounted = false;
    };
  }, [pack?.id]);

  const handleRenderMp4 = async () => {
    if (!pack) return;
    setIsRendering(true);
    setRenderError(null);
    try {
      const result = await renderAdapter.renderReels({ ...pack, reels }, brand);
      setRenderResult(result);
    } catch (err) {
      const busy = (err as { status?: number } | null)?.status === 409;
      setRenderError(busy ? t.reels.renderMp4Busy : err instanceof Error ? err.message : t.reels.renderMp4Error);
    } finally {
      setIsRendering(false);
    }
  };

  const kineticFontClass =
    brand.visualKit.fontStyle === 'editorial'
      ? 'font-serif'
      : brand.visualKit.fontStyle === 'tech-mono'
        ? 'font-mono'
        : 'font-display';

  const sceneTypeLabels: Record<ReelsSceneType, string> = {
    ai_broll_hook: t.reels.sceneTypeBroll,
    kinetic_title: t.reels.sceneTypeKinetic,
    screen_demo: t.reels.sceneTypeScreen,
    kinetic_typography: t.reels.sceneTypeKinetic,
    data_highlight: t.reels.sceneTypeData,
  };

  const sceneTypeOptions: Array<{ value: ReelsSceneType; label: string }> = [
    { value: 'ai_broll_hook', label: t.reels.optBroll },
    { value: 'kinetic_title', label: t.reels.optKineticTitle },
    { value: 'screen_demo', label: t.reels.optScreenDemo },
    { value: 'kinetic_typography', label: t.reels.optKineticType },
    { value: 'data_highlight', label: t.reels.optDataHighlight },
  ];

  const timing = useMemo(() => calculateReelsTiming(reels.scenes), [reels.scenes]);

  const totalPreviewSec = useMemo(() => {
    const sum = timing.sceneDurations.reduce((acc, sec) => acc + sec, 0);
    return Math.max(4, Math.round(sum));
  }, [timing.sceneDurations]);

  const sceneOffsets = useMemo(() => {
    let cursor = 0;
    return timing.sceneDurations.map((duration) => {
      const start = cursor;
      cursor += duration;
      return { start, end: cursor };
    });
  }, [timing.sceneDurations]);

  useEffect(() => {
    if (!isPlaying) return;
    const interval = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 0.1;
        if (next >= totalPreviewSec) {
          setIsPlaying(false);
          setActiveSceneIndex(0);
          return 0;
        }
        const matchedIdx = sceneOffsets.findIndex(
          (offset) => next >= offset.start && next < offset.end,
        );
        if (matchedIdx >= 0) {
          setActiveSceneIndex(matchedIdx);
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(interval);
  }, [isPlaying, sceneOffsets, totalPreviewSec]);

  const activeScene: ReelsScene | undefined =
    reels.scenes[activeSceneIndex] ?? reels.scenes[0];

  const updateScene = (index: number, patch: Partial<ReelsScene>) => {
    const nextScenes = reels.scenes.map((scene, idx) =>
      idx === index ? { ...scene, ...patch } : scene,
    );
    onChange({ ...reels, scenes: nextScenes });
  };

  const handleAddScene = () => {
    const nextScenes = addReelsScene(reels.scenes, {
      onScreenText: t.reels.newSceneOnScreen,
      voiceover: t.reels.newSceneVoiceover,
    });
    onChange({ ...reels, scenes: nextScenes });
    setIsPlaying(false);
    setActiveSceneIndex(nextScenes.length - 1);
  };

  const handleDeleteScene = (indexToRemove: number) => {
    if (reels.scenes.length <= 1) return;
    const nextScenes = removeReelsScene(reels.scenes, indexToRemove);
    onChange({ ...reels, scenes: nextScenes });
    setIsPlaying(false);
    setActiveSceneIndex((prev) => Math.max(0, Math.min(prev, nextScenes.length - 1)));
    setElapsedSec(0);
  };

  const handleMoveScene = (fromIndex: number, direction: 'up' | 'down') => {
    const { scenes: nextScenes, nextIndex } = reorderReelsScenes(
      reels.scenes,
      fromIndex,
      direction,
    );
    if (nextIndex === fromIndex) return;
    onChange({ ...reels, scenes: nextScenes });
    setIsPlaying(false);
    setActiveSceneIndex(nextIndex);
  };

  const handleCopyCaption = async () => {
    try {
      await navigator.clipboard.writeText(reels.caption);
      setCopiedCaption(true);
      window.setTimeout(() => setCopiedCaption(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  const handleSelectScene = (index: number) => {
    setActiveSceneIndex(index);
    setElapsedSec(sceneOffsets[index]?.start ?? 0);
  };

  const handleRestart = () => {
    setElapsedSec(0);
    setActiveSceneIndex(0);
    setIsPlaying(true);
  };

  const progressPct = Math.min(100, (elapsedSec / totalPreviewSec) * 100);

  const durationToneClass =
    timing.status === 'optimal'
      ? 'text-[#15803D] bg-[#F0FDF4] border-[#BBF7D0]'
      : timing.status === 'short'
        ? 'text-[#B45309] bg-[#FFFBEB] border-[#FDE68A]'
        : 'text-[#B91C1C] bg-[#FEF2F2] border-[#FECACA]';

  return (
    <div className="space-y-6">
      {/* Top Timing & TTS Metadata Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {!pack?.production && (
          <span
            data-testid="reels-duration-status"
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono tabular-nums font-medium ${durationToneClass}`}
          >
            <span>{fmt(t.reels.estSeconds, { sec: timing.estimatedSeconds })}</span>
            <span aria-hidden="true">·</span>
            <span>{fmt(t.reels.wordCount, { count: timing.totalWords })}</span>
            <span aria-hidden="true">·</span>
            <span>
              {timing.status === 'optimal'
                ? t.reels.targetOptimal
                : timing.status === 'short'
                  ? t.reels.targetShort
                  : t.reels.targetLong}
            </span>
          </span>
          )}

          {!pack?.production && (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-[#666666]">
            <Volume2 className="h-3.5 w-3.5 text-[#111111]" />
            <span>{reels.ttsVoiceLabel || t.reels.ttsDefaultVoice}</span>
          </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {brandHasLogo && (
            <button
              type="button"
              role="switch"
              aria-checked={showLogo}
              data-testid="reels-logo-toggle"
              onClick={() => onChange({ ...reels, showLogo: !showLogo })}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                showLogo
                  ? 'border-[#111111] bg-[#FAFAFA] text-[#111111]'
                  : 'border-[#EAEAEA] bg-white text-[#666666] hover:border-[#111111]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${showLogo ? 'bg-[#22C55E]' : 'bg-[#64748B]'}`}
              />
              <span>{showLogo ? t.reels.logoToggleOn : t.reels.logoToggleOff}</span>
            </button>
          )}
          <span className="font-mono text-[13px] text-[#666666] tabular-nums">
            {t.reels.blueprintMeta}
          </span>
          {pack && !pack.production && (
            <button
              type="button"
              onClick={handleRenderMp4}
              disabled={isRendering}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#111111] px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#262626] disabled:opacity-50 whitespace-nowrap"
            >
              {isRendering ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Film className="h-3.5 w-3.5" />
              )}
              <span>
                {isRendering ? t.reels.renderMp4Working : t.reels.renderMp4Button}
              </span>
            </button>
          )}
        </div>
      </div>

      {renderError && (
        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
          {renderError}
        </div>
      )}

      {renderResult && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3.5 py-2.5 text-xs">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-[#15803D]">
                {fmt(t.reels.renderMp4Done, { sec: Math.round(renderResult.durationSec) })}
              </span>
              <details className="text-xs text-[#666666]">
                <summary className="cursor-pointer">{t.queue.technicalDetails}</summary>
                <span className="font-mono">{renderResult.outputFile}</span>
              </details>
            </div>
            {renderResult.falWarnings.length > 0 && (
              <p className="text-xs text-[#666666]">{renderResult.falWarnings[0]}</p>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void renderAdapter.openRenderFolder(renderResult.outputFile)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1 text-xs font-medium text-[#111111] hover:border-[#111111] transition-colors whitespace-nowrap"
            >
              <FolderOpen className="h-3 w-3 text-[#666666]" />
              <span>{t.reels.openFolderButton}</span>
            </button>
            <a
              href={`${renderResult.publicUrl}?t=${encodeURIComponent(renderResult.renderedAt)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1 text-xs font-medium text-[#111111] hover:border-[#111111] transition-colors whitespace-nowrap"
            >
              <span>{t.reels.renderMp4Open}</span>
              <ExternalLink className="h-3 w-3 text-[#666666]" />
            </a>
          </div>
        </div>
      )}

      {/* Main Split: 9:16 Live Phone Preview (Left) + Editable Scene Timeline (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: 9:16 Vertical Phone Frame Preview */}
        <div className="xl:col-span-5 xl:sticky xl:top-6 flex flex-col items-center">
          <div className="w-full max-w-[280px] rounded-[28px] border border-[#222222] bg-[#111111] p-2.5 shadow-[0_14px_38px_rgba(0,0,0,0.16)]">
            <div
              data-testid="reels-phone-preview"
              className="relative aspect-[9/16] w-full overflow-hidden rounded-[20px] flex flex-col justify-between p-4 text-white"
              style={{
                background:
                  activeScene?.mediaPublicUrl &&
                  activeScene.type !== 'screen_demo' &&
                  /\.(png|jpe?g|webp)$/i.test(activeScene.mediaPublicUrl)
                    ? `linear-gradient(180deg, rgba(11,14,20,0.68) 0%, rgba(11,14,20,0.22) 34%, rgba(11,14,20,0.28) 62%, rgba(11,14,20,0.84) 100%), url("${activeScene.mediaPublicUrl}") center/cover no-repeat`
                    : activeScene?.type === 'ai_broll_hook'
                      ? `linear-gradient(160deg, #18181B 0%, #27272A 50%, ${brand.accentColor}44 100%)`
                      : activeScene?.type === 'screen_demo'
                        ? 'linear-gradient(180deg, #111111 0%, #1C1917 100%)'
                        : `linear-gradient(175deg, #141414 0%, #1F1F23 100%)`,
              }}
            >
              {/* Top Timeline Progress Bars */}
              <div className="space-y-2.5">
                <div className="flex gap-1">
                  {reels.scenes.map((scene, idx) => {
                    const offset = sceneOffsets[idx];
                    const fillPct =
                      idx < activeSceneIndex
                        ? 100
                        : idx === activeSceneIndex && offset
                          ? Math.min(
                              100,
                              Math.max(
                                0,
                                ((elapsedSec - offset.start) /
                                  Math.max(0.5, offset.end - offset.start)) *
                                  100,
                              ),
                            )
                          : 0;
                    return (
                      <div
                        key={scene.id}
                        className="h-1 flex-1 overflow-hidden rounded-full bg-white/20"
                      >
                        <div
                          className="h-full bg-white transition-[width] duration-100"
                          style={{ width: `${fillPct}%` }}
                        />
                      </div>
                    );
                  })}
                </div>

                {/* Clean Brand Pill & Scene Counter (mirrors exported MP4) */}
                {activeScene && (
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                    <span
                      className="rounded px-2 py-0.5 text-white font-semibold"
                      style={{ backgroundColor: `${brand.accentColor}CC` }}
                    >
                      {brand.name}
                    </span>
                    <span className="tabular-nums text-white/75">
                      {String(activeScene.sceneNumber).padStart(2, '0')} /{' '}
                      {String(reels.scenes.length).padStart(2, '0')}
                    </span>
                  </div>
                )}
              </div>

              {/* Center Visual Stage */}
              {activeScene && (
                <div
                  className={`flex flex-1 flex-col gap-3 py-4 ${
                    captionPosition === 'bottom' ? 'justify-end' : 'justify-center'
                  }`}
                >
                  {activeScene.type === 'screen_demo' && (
                    activeScene.mediaPublicUrl &&
                    /\.(png|jpe?g|webp)$/i.test(activeScene.mediaPublicUrl) ? (
                      <div className="overflow-hidden rounded-lg border border-white/20 bg-black/50">
                        <img
                          src={activeScene.mediaPublicUrl}
                          alt={activeScene.onScreenText}
                          className="max-h-[150px] w-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="rounded-lg border border-white/15 bg-white/5 p-3 font-mono text-[10px] text-white/75 space-y-1.5">
                        <div className="flex items-center gap-1.5 text-white/50">
                          <Film className="h-3 w-3" />
                          <span>{activeScene.mediaPath ? activeScene.mediaPath.split('/').pop() : t.reels.screenLayerLabel}</span>
                        </div>
                        <div className="h-1.5 w-3/4 rounded bg-white/20" />
                        <div className="h-1.5 w-1/2 rounded bg-white/10" />
                      </div>
                    )
                  )}

                  {activeScene.type === 'ai_broll_hook' && !activeScene.mediaPublicUrl && (
                    <div className="text-[10px] font-mono text-white/60 border border-white/15 rounded-lg p-2.5 bg-black/30">
                      <div className="text-white/90 mb-1">fal.ai / Wan 3.0 B-Roll</div>
                      <p className="line-clamp-3 leading-relaxed">
                        {activeScene.visualPrompt || t.reels.brollPromptPlaceholder}
                      </p>
                    </div>
                  )}

                  <div
                    key={activeScene.id}
                    data-caption-position={captionPosition}
                    className={
                      activeScene.type === 'kinetic_title' || activeScene.type === 'data_highlight'
                        ? 'px-1 py-2 transition-opacity duration-200'
                        : 'rounded-xl border border-white/15 bg-[#0B0E14]/65 px-3.5 py-3 backdrop-blur-sm transition-opacity duration-200'
                    }
                  >
                    {(activeScene.type === 'kinetic_title' ||
                      activeScene.type === 'data_highlight') && (
                      <div
                        className="mb-2 h-1 w-8 rounded-full"
                        style={{ backgroundColor: brand.accentColor }}
                      />
                    )}
                    <p
                      className={`${kineticFontClass} ${
                        activeScene.type === 'data_highlight' ? 'text-[21px]' : 'text-[17px]'
                      } font-bold leading-[1.2] tracking-tight text-white drop-shadow`}
                    >
                      {activeScene.onScreenText}
                    </p>
                  </div>
                </div>
              )}

              {/* Bottom Animated Voiceover Captions */}
              {activeScene && (
                <div className="space-y-2 border-t border-white/10 pt-3">
                  <p className="text-[11px] leading-relaxed text-white/85 line-clamp-3">
                    “{activeScene.voiceover}”
                  </p>
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-white/65">
                    <span className="flex items-center gap-1.5 min-w-0">
                      {showLogo && brand.visualKit.logoPublicUrl ? (
                        <img
                          src={brand.visualKit.logoPublicUrl}
                          alt={brand.name}
                          className="h-4 max-w-[68px] w-auto object-contain rounded-[3px] shrink-0"
                        />
                      ) : (
                        <span className="truncate">{brand.name}</span>
                      )}
                    </span>
                    <span className="shrink-0">
                      {fmt(t.reels.sceneCounter, {
                        current: activeScene.sceneNumber,
                        total: reels.scenes.length,
                      })}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Playback Controls */}
          <div className="mt-4 flex w-full max-w-[280px] items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setIsPlaying((prev) => !prev)}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#111111] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#262626]"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  <span>{t.reels.pausePreview}</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>{t.reels.playPreview}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleRestart}
              aria-label={t.reels.restartAria}
              className="flex h-8 w-9 items-center justify-center rounded-lg border border-[#EAEAEA] bg-white text-[#111111] hover:bg-[#FAFAFA] transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-2 w-full max-w-[280px] h-1 rounded-full bg-[#EAEAEA] overflow-hidden">
            <div
              className="h-full bg-[#111111] transition-[width] duration-100"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* Subtle Caption Position Toggle (Bottom | Center) */}
          <div className="mt-3 flex w-full max-w-[280px] items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#666666]">
              {t.reels.captionPosLabel}
            </span>
            <div
              role="group"
              aria-label={t.reels.captionPosAria}
              className="inline-flex items-center rounded-md bg-[#EFEFEF] p-0.5"
            >
              {(
                [
                  { id: 'bottom' as const, label: t.reels.captionPosBottom },
                  { id: 'center' as const, label: t.reels.captionPosCenter },
                ] as const
              ).map((pos) => (
                <button
                  key={pos.id}
                  type="button"
                  aria-pressed={captionPosition === pos.id}
                  onClick={() => onChange({ ...reels, captionPosition: pos.id })}
                  className={`rounded px-2.5 py-0.5 text-xs font-medium transition-colors ${
                    captionPosition === pos.id
                      ? 'bg-white text-[#111111] shadow-xs'
                      : 'text-[#666666] hover:text-[#111111]'
                  }`}
                >
                  {pos.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Editable Scene-by-Scene Timeline */}
        <div className="xl:col-span-7 space-y-4">
          <div className="space-y-3">
            {reels.scenes.map((scene, idx) => {
              const isSelected = idx === activeSceneIndex;
              const estDur = timing.sceneDurations[idx] ?? Math.max(1, scene.endSec - scene.startSec);
              const startVal = sceneOffsets[idx]?.start ?? scene.startSec;
              const endVal = sceneOffsets[idx]?.end ?? scene.endSec;

              return (
                <div
                  key={scene.id}
                  className={`rounded-xl border p-4 transition-colors ${
                    isSelected
                      ? 'border-[#111111] bg-white'
                      : 'border-[#EAEAEA] bg-[#FAFAFA]/60 hover:bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <button
                      type="button"
                      onClick={() => handleSelectScene(idx)}
                      className="flex items-center gap-2 text-left"
                    >
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#111111]">
                        {fmt(t.reels.sceneLabel, {
                          num: String(scene.sceneNumber).padStart(2, '0'),
                        })}
                      </span>
                      <span className="font-mono text-xs tabular-nums text-[#666666]">
                        {startVal.toFixed(0)}s–{endVal.toFixed(0)}s ({estDur.toFixed(1)}s)
                      </span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label={fmt(t.reels.sceneLayerAria, { num: scene.sceneNumber })}
                        value={scene.type}
                        onChange={(e) =>
                          updateScene(idx, { type: e.target.value as ReelsSceneType })
                        }
                        className="rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                      >
                        {sceneTypeOptions.filter((opt) => opt.value !== 'ai_broll_hook' || !pack?.production || scene.type === opt.value).map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>

                      {reels.scenes.length > 1 && (
                        <div className="inline-flex items-center rounded-md border border-[#EAEAEA] bg-white p-0.5">
                          <button
                            type="button"
                            onClick={() => handleMoveScene(idx, 'up')}
                            disabled={idx === 0}
                            aria-label={fmt(t.reels.moveUpAria, { num: scene.sceneNumber })}
                            title={t.reels.moveUpTooltip}
                            className="flex h-7 w-7 items-center justify-center rounded text-[#555555] transition-colors hover:bg-[#FAFAFA] hover:text-[#111111] disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveScene(idx, 'down')}
                            disabled={idx >= reels.scenes.length - 1}
                            aria-label={fmt(t.reels.moveDownAria, { num: scene.sceneNumber })}
                            title={t.reels.moveDownTooltip}
                            className="flex h-7 w-7 items-center justify-center rounded text-[#555555] transition-colors hover:bg-[#FAFAFA] hover:text-[#111111] disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDeleteScene(idx)}
                        disabled={reels.scenes.length <= 1}
                        aria-label={fmt(t.reels.deleteSceneAria, { num: scene.sceneNumber })}
                        title={t.reels.deleteSceneTooltip}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-[#999999] transition-colors hover:bg-[#FAFAFA] hover:text-[#DC2626] disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[#999999]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor={`scene-onscreen-${scene.id}`}
                        className="block text-xs font-medium text-[#666666] mb-1"
                      >
                        {t.reels.onScreenTextLabel}
                      </label>
                      <input
                        id={`scene-onscreen-${scene.id}`}
                        type="text"
                        value={scene.onScreenText}
                        onFocus={() => handleSelectScene(idx)}
                        onChange={(e) => updateScene(idx, { onScreenText: e.target.value })}
                        className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-1.5 text-sm text-[#111111] focus:border-[#111111] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`scene-vo-${scene.id}`}
                        className="block text-xs font-medium text-[#666666] mb-1"
                      >
                        {pack?.production && !pack.production.needsVoice
                          ? t.reels.silentTextLabel
                          : t.reels.voiceoverLabel}
                      </label>
                      <textarea
                        id={`scene-vo-${scene.id}`}
                        rows={2}
                        value={scene.voiceover}
                        onFocus={() => handleSelectScene(idx)}
                        onChange={(e) => updateScene(idx, { voiceover: e.target.value })}
                        className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-1.5 text-sm leading-relaxed text-[#111111] focus:border-[#111111] focus:outline-none"
                      />
                    </div>

                    {/* Scene Visual Controls: AI 9:16 Image or Upload PNG/MP4 (available on all scenes) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[#EAEAEA] bg-[#FAFAFA] px-3 py-2">
                      <div className="flex items-center gap-2 min-w-0 text-xs">
                        <ImageIcon className="h-3.5 w-3.5 text-[#666666] shrink-0" />
                        <span className="truncate font-mono text-xs text-[#666666]">
                          {scene.mediaPath
                            ? scene.mediaPath.split('/').pop()
                            : t.reels.sceneMediaLabel}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {!pack?.production && (
                        <button
                          type="button"
                          onClick={() => void handleGenerateSceneVisual(idx, scene)}
                          disabled={generatingSceneId === scene.id}
                          className="inline-flex items-center gap-1 rounded-md bg-[#111111] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#262626] disabled:opacity-50 transition-colors"
                        >
                          {generatingSceneId === scene.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Sparkles className="h-3 w-3" />
                          )}
                          <span>
                            {generatingSceneId === scene.id
                              ? t.reels.genSceneAiWorking
                              : t.reels.genSceneAiImage}
                          </span>
                          <PaidTag usd={GEMINI_IMAGE_USD_ESTIMATE} />
                        </button>
                        )}

                        <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1 text-xs font-medium text-[#111111] hover:border-[#111111] transition-colors">
                          {uploadingSceneId === scene.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Upload className="h-3 w-3" />
                          )}
                          <span>
                            {uploadingSceneId === scene.id
                              ? t.reels.uploadingScreenMedia
                              : t.reels.uploadScreenMedia}
                          </span>
                          <input
                            type="file"
                            accept=".png,.jpg,.jpeg,.webp,.mp4,.mov,.webm"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void handleUploadSceneMedia(idx, scene.id, file);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        {scene.mediaPath && (
                          <button
                            type="button"
                            onClick={() =>
                              updateScene(idx, { mediaPath: undefined, mediaPublicUrl: undefined })
                            }
                            aria-label={t.reels.removeScreenMedia}
                            className="rounded-md p-1 text-[#666666] hover:text-[#DC2626]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {scene.type === 'ai_broll_hook' && !pack?.production && (
                      <div>
                        <label
                          htmlFor={`scene-prompt-${scene.id}`}
                          className="block text-xs font-medium text-[#666666] mb-1"
                        >
                          {t.reels.brollPromptLabel}
                        </label>
                        <textarea
                          id={`scene-prompt-${scene.id}`}
                          rows={2}
                          value={scene.visualPrompt ?? ''}
                          onFocus={() => handleSelectScene(idx)}
                          onChange={(e) =>
                            updateScene(idx, { visualPrompt: e.target.value })
                          }
                          placeholder={t.reels.brollPromptInputPlaceholder}
                          className="w-full rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-1.5 font-mono text-xs leading-relaxed text-[#111111] focus:border-[#111111] focus:bg-white focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleAddScene}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#D4D4D4] bg-white px-3 py-2 text-xs font-medium text-[#666666] transition-colors hover:border-[#111111] hover:text-[#111111]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t.reels.addSceneButton}</span>
          </button>

          {/* Reels Caption */}
          <div className="pt-3 border-t border-[#EAEAEA]">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="reels-caption"
                className="text-xs font-medium text-[#666666]"
              >
                {t.reels.captionLabel}
              </label>
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-xs tabular-nums text-[#999999]">
                  {fmt(t.common.chars, { count: reels.caption.length })}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCaption}
                  title={t.reels.copyCaptionTooltip}
                  className="inline-flex items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2 py-1 text-xs font-medium text-[#111111] transition-colors hover:border-[#111111] whitespace-nowrap"
                >
                  {copiedCaption ? (
                    <>
                      <Check className="h-3 w-3 text-[#15803D]" />
                      <span>{t.common.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3 text-[#666666]" />
                      <span>{t.reels.copyCaptionButton}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            <textarea
              id="reels-caption"
              rows={3}
              value={reels.caption}
              onChange={(e) => onChange({ ...reels, caption: e.target.value })}
              className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm leading-relaxed text-[#111111] focus:border-[#111111] focus:outline-none"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
