import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { generateBrandImage, generateHookVariations, generateWorldScene } from '../services/geminiService';
import { renderAdapter, type CarouselRenderResult } from '../services/renderAdapter';
import { carouselFingerprint } from '../utils/packOverview';
import type {
  BrandProfile,
  CarouselContent,
  CarouselSlide,
  CarouselSlideRole,
  ContentPack,
  HookVariation,
  VisualArchetype,
  WorldAsset,
} from '../types/content';
import { slugifyFilename } from '../utils/contentGuardrails';
import { slideAltText } from '../utils/altText';
import { coverSlideIndex, withCoverHeadline } from '../utils/coverHooks';
import { itemsToProofLines, proofLinesToItems } from '../utils/slideVisuals';
import {
  hasBrandLogo,
  reorderSlides,
  resolveCarouselShowLogo,
  resolveSlideRole,
  estimateImageBatchUsd,
} from '../utils/studioHelpers';
import { isSlideImageStale, sceneFraming, slideSourceText, worldUsesImages } from '../utils/visualWorld';
import { buildCarouselSlideHtml } from '../utils/worldSlides';
import { ConfirmBox } from './ConfirmBox';
import { FreeLocalTag, PaidTag } from './CostTag';

interface CarouselRendererProps {
  pack?: ContentPack;
  carousel: CarouselContent;
  brand: BrandProfile;
  onChange: (nextCarousel: CarouselContent) => void;
}

export function CarouselRenderer({ pack, carousel, brand, onChange }: CarouselRendererProps) {
  const { t, fmt } = useLanguage();
  const [activeIndex, setActiveIndex] = useState(0);
  const carouselRef = useRef(carousel);
  carouselRef.current = carousel;
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [confirmGenAll, setConfirmGenAll] = useState(false);
  const [isGeneratingVisual, setIsGeneratingVisual] = useState(false);
  const [isUploadingVisual, setIsUploadingVisual] = useState(false);
  const [renderResult, setRenderResult] = useState<CarouselRenderResult | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [batchStatus, setBatchStatus] = useState<string | null>(null);
  const [isBatchGenerating, setIsBatchGenerating] = useState(false);
  const [coverHooks, setCoverHooks] = useState<HookVariation[] | null>(null);
  const [isGeneratingCoverHooks, setIsGeneratingCoverHooks] = useState(false);
  const [coverHooksError, setCoverHooksError] = useState<string | null>(null);
  const { visualKit } = brand;
  const usesWorld = worldUsesImages(brand.visualWorld);
  const worldApproved = brand.visualWorld?.status === 'approved';
  const typographicWorld = worldApproved && brand.visualWorld?.family === 'typographic';
  // Scene generation takes seconds; results must land on the carousel as it is then, not as it was on click.
  const latestRef = useRef({ carousel, onChange });
  latestRef.current = { carousel, onChange };

  const applySceneAssets = (assets: Map<string, WorldAsset>) => {
    const latest = latestRef.current;
    latest.onChange({
      ...latest.carousel,
      slides: latest.carousel.slides.map((s) => {
        const asset = assets.get(s.id);
        return asset
          ? { ...s, mediaPath: asset.mediaPath, mediaPublicUrl: asset.mediaPublicUrl, mediaSourceText: slideSourceText(s), plateId: undefined }
          : s;
      }),
    });
  };

  const handleGenerateSlideVisual = async () => {
    if (!currentSlide) return;
    setIsGeneratingVisual(true);
    setRenderError(null);
    try {
      if (usesWorld) {
        const scene = currentSlide.visualPrompt?.trim() || slideSourceText(currentSlide);
        const { asset } = await generateWorldScene(brand.id, scene, sceneFraming(currentSlide, carousel.slides));
        applySceneAssets(new Map([[currentSlide.id, asset]]));
        return;
      }
      const result = await generateBrandImage({
        brand,
        prompt: currentSlide.visualPrompt?.trim() || undefined,
        contextText: `${currentSlide.headline}. ${currentSlide.body}`,
        aspectRatio: '4:5',
        target: 'carousel',
      });
      updateSlide({
        mediaPath: result.mediaPath,
        mediaPublicUrl: result.mediaPublicUrl,
      });
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : t.carousel.renderJpegsError);
    } finally {
      setIsGeneratingVisual(false);
    }
  };

  const handleUploadSlideVisual = async (file: File) => {
    setIsUploadingVisual(true);
    setRenderError(null);
    try {
      const uploaded = await renderAdapter.uploadSceneMedia(file);
      updateSlide({
        mediaPath: uploaded.mediaPath,
        mediaPublicUrl: uploaded.mediaPublicUrl,
        plateId: undefined,
        mediaSourceText: undefined,
      });
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : t.carousel.renderJpegsError);
    } finally {
      setIsUploadingVisual(false);
    }
  };

  useEffect(() => {
    if (!pack?.id) return;
    let mounted = true;
    renderAdapter
      .getPackRenderArtifacts(pack.id)
      .then((artifacts) => {
        if (mounted && artifacts.carousel) {
          setRenderResult(artifacts.carousel);
        }
      })
      .catch(() => {
        // ignore artifact lookup failure
      });
    return () => {
      mounted = false;
    };
  }, [pack?.id]);

  const pendingScenes = carousel.slides.flatMap((s) => {
    const scene = s.visualPrompt?.trim();
    return scene && !s.mediaSourceText && (!s.mediaPath || s.plateId)
      ? [{ id: s.id, scene, framing: sceneFraming(s, carousel.slides) }]
      : [];
  });

  const handleGenerateAllVisuals = async () => {
    if (!usesWorld || pendingScenes.length === 0) return;
    setIsBatchGenerating(true);
    setRenderError(null);
    setBatchStatus(fmt(t.carousel.genAllWorking, { count: pendingScenes.length }));
    const results = await Promise.allSettled(
      pendingScenes.map(async ({ id, scene, framing }) => ({
        id,
        asset: (await generateWorldScene(brand.id, scene, framing)).asset,
      })),
    );
    const byId = new Map(
      results.flatMap((r) => (r.status === 'fulfilled' ? [[r.value.id, r.value.asset] as const] : [])),
    );
    applySceneAssets(byId);
    const failed = results.length - byId.size;
    setBatchStatus(
      failed > 0 ? fmt(t.carousel.genAllFailed, { count: failed }) : fmt(t.carousel.genAllDone, { count: byId.size }),
    );
    setIsBatchGenerating(false);
  };

  const handleRenderJpegs = async () => {
    if (!pack) return;
    setIsRendering(true);
    setRenderError(null);
    try {
      const result = await renderAdapter.renderCarousel({ ...pack, carousel }, brand);
      setRenderResult(result);
      onChange({
        ...carouselRef.current,
        renderFingerprint: carouselFingerprint(carousel),
        renderAudit: result.audit,
      });
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : t.carousel.renderJpegsError);
    } finally {
      setIsRendering(false);
    }
  };

  useEffect(() => {
    if (activeIndex >= carousel.slides.length && carousel.slides.length > 0) {
      setActiveIndex(carousel.slides.length - 1);
    }
  }, [activeIndex, carousel.slides.length]);

  const currentSlide: CarouselSlide | undefined = carousel.slides[activeIndex];

  const linesArchetype =
    currentSlide?.archetype === 'chat' || currentSlide?.archetype === 'steps' ? currentSlide.archetype : null;
  const [linesDraft, setLinesDraft] = useState('');
  useEffect(() => {
    setLinesDraft(linesArchetype ? itemsToProofLines(linesArchetype, currentSlide?.proofData) : '');
    // Reset the draft only when the slide or its template changes, not on every keystroke.
  }, [currentSlide?.id, linesArchetype]);

  const updateSlide = (patch: Partial<CarouselSlide>) => {
    const nextSlides = carousel.slides.map((slide, idx) =>
      idx === activeIndex ? { ...slide, ...patch } : slide,
    );
    onChange({ ...carousel, slides: nextSlides });
  };

  const addSlide = () => {
    const nextNum = carousel.slides.length + 1;
    const newSlide: CarouselSlide = {
      id: `slide-${Date.now()}`,
      slideNumber: nextNum,
      headline: fmt(t.carousel.newSlideHeadline, { num: nextNum }),
      body: t.carousel.newSlideBody,
      footerNote: `${String(nextNum).padStart(2, '0')} / ${brand.niche}`,
    };
    onChange({
      ...carousel,
      slides: [...carousel.slides, newSlide],
    });
    setActiveIndex(carousel.slides.length);
  };

  const removeSlide = (indexToRemove: number) => {
    if (carousel.slides.length <= 1) return;
    const nextSlides = carousel.slides
      .filter((_, idx) => idx !== indexToRemove)
      .map((slide, idx) => ({ ...slide, slideNumber: idx + 1 }));
    onChange({ ...carousel, slides: nextSlides });
    setActiveIndex(Math.max(0, Math.min(activeIndex, nextSlides.length - 1)));
  };

  const handleMoveSlide = (direction: 'left' | 'right') => {
    const { slides: nextSlides, nextIndex } = reorderSlides(
      carousel.slides,
      activeIndex,
      direction,
    );
    if (nextIndex === activeIndex) return;
    onChange({ ...carousel, slides: nextSlides });
    setActiveIndex(nextIndex);
  };

  const handleCopyCaption = async () => {
    try {
      await navigator.clipboard.writeText(carousel.caption);
      setCopiedCaption(true);
      window.setTimeout(() => setCopiedCaption(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  const handleDownloadSlideHtml = () => {
    if (!currentSlide) return;
    const html = buildCarouselSlideHtml({
      slide: currentSlide,
      index: activeIndex,
      totalSlides: carousel.slides.length,
      brand,
      stepPrefix: t.carousel.stepPrefix,
    });
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slugifyFilename(brand.name)}-slide-${String(currentSlide.slideNumber).padStart(2, '0')}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleGenerateCoverHooks = async () => {
    if (!pack) return;
    setIsGeneratingCoverHooks(true);
    setCoverHooksError(null);
    try {
      const items = await generateHookVariations({ brand, platform: 'carousel', pack: { ...pack, carousel } });
      setCoverHooks(items);
    } catch {
      setCoverHooksError(t.carousel.coverHooksError);
    } finally {
      setIsGeneratingCoverHooks(false);
    }
  };

  const handleUseCoverHook = (headline: string) => {
    onChange(withCoverHeadline(carouselRef.current, headline));
    setActiveIndex(coverSlideIndex(carouselRef.current));
    setCoverHooks(null);
  };

  const hookAngleLabel = (angle: HookVariation['angle']) =>
    angle === 'contrarian'
      ? t.queue.hookAngleContrarian
      : angle === 'metric'
        ? t.queue.hookAngleMetric
        : t.queue.hookAngleStory;

  const totalSlides = carousel.slides.length;
  const activeRole: CarouselSlideRole = currentSlide
    ? resolveSlideRole(currentSlide, activeIndex, totalSlides)
    : 'body';
  const brandHasLogo = hasBrandLogo(brand);
  const showLogo = resolveCarouselShowLogo(carousel, brand);

  return (
    <div className="space-y-6">
      {/* Header row with the slide format & slide controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#666666]">
          <span className="text-[#111111]">{t.carousel.playwrightBadge}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">1080×1350 (4:5)</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{visualKit.carouselTemplate}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {brandHasLogo && (
            <button
              type="button"
              role="switch"
              aria-checked={showLogo}
              data-testid="carousel-logo-toggle"
              onClick={() => onChange({ ...carousel, showLogo: !showLogo })}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                showLogo
                  ? 'border-[#111111] bg-[#FAFAFA] text-[#111111]'
                  : 'border-[#EAEAEA] bg-white text-[#666666] hover:border-[#111111]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${showLogo ? 'bg-[#22C55E]' : 'bg-[#64748B]'}`}
              />
              <span>{showLogo ? t.carousel.logoToggleOn : t.carousel.logoToggleOff}</span>
            </button>
          )}

          {pack && usesWorld && pendingScenes.length > 0 &&
            (confirmGenAll ? (
              <ConfirmBox
                message={fmt(t.carousel.genAllConfirm, {
                  count: pendingScenes.length,
                  usd: estimateImageBatchUsd(pendingScenes.length).toFixed(2),
                })}
                confirmLabel={t.carousel.genAllConfirmButton}
                onCancel={() => setConfirmGenAll(false)}
                onConfirm={() => {
                  setConfirmGenAll(false);
                  void handleGenerateAllVisuals();
                }}
              />
            ) : (
              <button
                type="button"
                onClick={() => setConfirmGenAll(true)}
                disabled={isBatchGenerating}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1.5 text-xs font-medium text-[#B45309] transition-colors hover:border-[#B45309] disabled:opacity-50 whitespace-nowrap"
              >
                {isBatchGenerating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>{t.carousel.genAllVisuals}</span>
                <PaidTag usd={estimateImageBatchUsd(pendingScenes.length)} />
              </button>
            ))}

          {pack && (
            <button
              type="button"
              onClick={handleRenderJpegs}
              disabled={isRendering}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#111111] px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#262626] disabled:opacity-50 whitespace-nowrap"
            >
              {isRendering ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5" />
              )}
              <span>
                {isRendering ? t.carousel.renderJpegsWorking : t.carousel.renderJpegsButton}
              </span>
              <FreeLocalTag />
            </button>
          )}

          {pack && (
            <button
              type="button"
              onClick={handleGenerateCoverHooks}
              disabled={isGeneratingCoverHooks || carousel.slides.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] transition-colors hover:border-[#111111] disabled:opacity-50 whitespace-nowrap"
            >
              {isGeneratingCoverHooks ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Layers className="h-3.5 w-3.5 text-[#666666]" />
              )}
              <span>{isGeneratingCoverHooks ? t.carousel.coverHooksWorking : t.carousel.coverHooksButton}</span>
              <PaidTag />
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadSlideHtml}
            title={t.carousel.downloadHtmlTooltip}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] transition-colors hover:border-[#111111] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-[#666666]" />
            <span>{t.carousel.downloadHtmlButton}</span>
          </button>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
              disabled={activeIndex === 0}
              aria-label={t.carousel.prevSlideAria}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#EAEAEA] bg-white text-[#111111] transition-colors hover:bg-[#FAFAFA] disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="font-mono text-xs tabular-nums text-[#666666] min-w-[44px] text-center">
              {String(activeIndex + 1).padStart(2, '0')}/{String(totalSlides).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={() => setActiveIndex((i) => Math.min(totalSlides - 1, i + 1))}
              disabled={activeIndex >= totalSlides - 1}
              aria-label={t.carousel.nextSlideAria}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#EAEAEA] bg-white text-[#111111] transition-colors hover:bg-[#FAFAFA] disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {batchStatus && (
        <div className="rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3.5 py-2.5 text-xs text-[#111111]">
          {batchStatus}
        </div>
      )}

      {/* Render Error / Artifact Strip */}
      {renderError && (
        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
          {renderError}
        </div>
      )}

      {renderResult && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-[#15803D]">
              {fmt(t.carousel.renderJpegsDone, { count: renderResult.slideCount })}
            </span>
            <details className="text-xs text-[#666666]">
              <summary className="cursor-pointer">{t.queue.technicalDetails}</summary>
              <span className="font-mono">{renderResult.outputDir}</span>
            </details>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void renderAdapter.openRenderFolder(renderResult.outputDir)}
              className="inline-flex items-center gap-1 rounded border border-[#EAEAEA] bg-white px-2 py-0.5 text-xs font-medium text-[#111111] hover:border-[#111111] transition-colors"
            >
              <FolderOpen className="h-3 w-3 text-[#666666]" />
              <span>{t.carousel.openFolderButton}</span>
            </button>
            {renderResult.publicUrls.map((url, idx) => (
              <a
                key={url}
                href={`${url}?t=${encodeURIComponent(renderResult.renderedAt)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded border border-[#EAEAEA] bg-white px-2 py-0.5 font-mono text-xs text-[#111111] hover:border-[#111111] transition-colors"
              >
                <span>{String(idx + 1).padStart(2, '0')}.jpg</span>
                <ExternalLink className="h-2.5 w-2.5 text-[#666666]" />
              </a>
            ))}
          </div>
        </div>
      )}

      {coverHooksError && (
        <p role="alert" className="text-xs text-[#DC2626]">
          {coverHooksError}
        </p>
      )}

      {coverHooks && carousel.slides.length > 0 && (
        <div data-testid="cover-hooks-panel" className="rounded-xl border border-[#EAEAEA] bg-[#FAFAFA] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#111111]">{t.carousel.coverHooksHeading}</span>
            <button
              type="button"
              onClick={() => setCoverHooks(null)}
              aria-label={t.queue.hooksCloseAria}
              className="rounded p-1 text-[#999999] hover:text-[#111111]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {coverHooks.map((hook, idx) => {
              const coverIdx = coverSlideIndex(carousel);
              const coverSlide = withCoverHeadline(carousel, hook.text).slides[coverIdx];
              return (
                <div key={`${hook.angle}-${idx}`} className="flex flex-col gap-2 rounded-lg border border-[#EAEAEA] bg-white p-3">
                  <SlideHtmlPreview
                    title={`${t.carousel.coverHooksHeading} ${idx + 1}`}
                    html={buildCarouselSlideHtml({
                      slide: coverSlide,
                      index: coverIdx,
                      totalSlides,
                      brand,
                      stepPrefix: t.carousel.stepPrefix,
                      logoDataUri: showLogo ? toAbsoluteUrl(visualKit.logoPublicUrl) : undefined,
                      slideImageDataUri: toAbsoluteUrl(coverSlide.mediaPublicUrl),
                    })}
                  />
                  <span className="inline-block w-fit rounded bg-[#F4F4F5] px-2 py-0.5 text-xs font-medium text-[#111111]">
                    {hookAngleLabel(hook.angle)}
                  </span>
                  {hook.rationale && <p className="text-xs leading-snug text-[#666666]">{hook.rationale}</p>}
                  <button
                    type="button"
                    onClick={() => handleUseCoverHook(hook.text)}
                    className="mt-auto inline-flex items-center justify-center gap-1.5 rounded-md bg-[#111111] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#333333]"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>{t.carousel.coverHookUse}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Split: Live 4:5 HTML/CSS Slide Preview + Inline Slide Editor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Live 4:5 Rendered Slide */}
        <div className="xl:col-span-6 flex flex-col items-center">
          {currentSlide && (
            <SlideHtmlPreview
              title={t.carousel.previewFrameTitle}
              html={buildCarouselSlideHtml({
                slide: currentSlide,
                index: activeIndex,
                totalSlides,
                brand,
                stepPrefix: t.carousel.stepPrefix,
                logoDataUri: showLogo ? toAbsoluteUrl(visualKit.logoPublicUrl) : undefined,
                slideImageDataUri: toAbsoluteUrl(currentSlide.mediaPublicUrl),
              })}
            />
          )}

          {/* Thumbnail Strip */}
          <div className="mt-4 flex w-full max-w-[360px] items-center gap-2 overflow-x-auto pb-1">
            {carousel.slides.map((slide, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={slide.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={fmt(t.carousel.selectSlideAria, { num: slide.slideNumber })}
                  className={`flex h-14 w-12 shrink-0 flex-col items-start justify-between rounded-md border p-1.5 text-left transition-all ${
                    selected
                      ? 'border-[#111111] ring-1 ring-[#111111]'
                      : 'border-[#EAEAEA] opacity-75 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: visualKit.bgColor, color: visualKit.textColor }}
                >
                  <span className="font-mono text-[9px] tabular-nums opacity-70">
                    {String(slide.slideNumber).padStart(2, '0')}
                  </span>
                  <span className="line-clamp-2 text-[8px] font-semibold leading-tight">
                    {slide.headline}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={addSlide}
              aria-label={t.carousel.addSlideAria}
              className="flex h-14 w-12 shrink-0 items-center justify-center rounded-md border border-dashed border-[#D4D4D4] text-[#666666] transition-colors hover:border-[#111111] hover:text-[#111111]"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Right: Inline Slide Editor */}
        <div className="xl:col-span-6 space-y-4">
          {currentSlide && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#666666]">
                  {fmt(t.carousel.editingSlide, {
                    current: currentSlide.slideNumber,
                    total: totalSlides,
                  })}
                </span>
                <div className="flex items-center gap-2">
                  {totalSlides > 1 && (
                    <div className="inline-flex items-center rounded-md border border-[#EAEAEA] bg-white p-0.5">
                      <button
                        type="button"
                        onClick={() => handleMoveSlide('left')}
                        disabled={activeIndex === 0}
                        aria-label={t.carousel.moveLeftAria}
                        title={t.carousel.moveLeftTooltip}
                        className="flex h-7 w-7 items-center justify-center rounded text-[#555555] transition-colors hover:bg-[#FAFAFA] hover:text-[#111111] disabled:opacity-35"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveSlide('right')}
                        disabled={activeIndex >= totalSlides - 1}
                        aria-label={t.carousel.moveRightAria}
                        title={t.carousel.moveRightTooltip}
                        className="flex h-7 w-7 items-center justify-center rounded text-[#555555] transition-colors hover:bg-[#FAFAFA] hover:text-[#111111] disabled:opacity-35"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  {totalSlides > 1 && (
                    <button
                      type="button"
                      onClick={() => removeSlide(activeIndex)}
                      aria-label={fmt(t.carousel.deleteSlideAria, {
                        num: currentSlide.slideNumber,
                      })}
                      className="inline-flex items-center gap-1 text-xs text-[#666666] hover:text-[#DC2626] transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{t.carousel.removeSlide}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Compact Role Selector (Cover | Body | CTA) */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-[#666666]">{t.carousel.roleLabel}</span>
                <div
                  role="group"
                  aria-label={t.carousel.roleAria}
                  className="inline-flex items-center rounded-lg bg-[#F4F4F5] p-0.5"
                >
                  {(
                    [
                      { id: 'cover' as const, label: t.carousel.roleCover },
                      { id: 'body' as const, label: t.carousel.roleBody },
                      { id: 'cta' as const, label: t.carousel.roleCta },
                    ] as const
                  ).map((roleOption) => (
                    <button
                      key={roleOption.id}
                      type="button"
                      aria-pressed={activeRole === roleOption.id}
                      onClick={() => updateSlide({ role: roleOption.id })}
                      className={`rounded-md px-2.5 py-1 text-[13px] font-medium transition-colors whitespace-nowrap ${
                        activeRole === roleOption.id
                          ? 'bg-white text-[#111111] shadow-xs'
                          : 'text-[#666666] hover:text-[#111111]'
                      }`}
                    >
                      {roleOption.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Per-Slide Visual Archetype Selector */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#666666]">
                  {t.carousel.slideArchetypeLabel}
                </span>
                <div className="inline-flex flex-wrap items-center rounded-lg bg-[#F4F4F5] p-0.5 gap-0.5">
                  {(
                    [
                      { id: undefined, label: t.carousel.slideArchetypeDefault },
                      { id: 'before-after' as VisualArchetype, label: t.carousel.xStyleBeforeAfter },
                      { id: 'metric-proof' as VisualArchetype, label: t.carousel.xStyleMetric },
                      { id: 'chat' as VisualArchetype, label: t.carousel.slideArchetypeChat },
                      { id: 'steps' as VisualArchetype, label: t.carousel.slideArchetypeSteps },
                      { id: 'quote' as VisualArchetype, label: t.carousel.slideArchetypeQuote },
                      { id: 'poster' as VisualArchetype, label: t.carousel.xStylePoster },
                    ] as const
                  ).map((arch) => {
                    const active = currentSlide.archetype === arch.id;
                    return (
                      <button
                        key={arch.id ?? 'default'}
                        type="button"
                        onClick={() => updateSlide({ archetype: arch.id })}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#111111] shadow-xs'
                            : 'text-[#666666] hover:text-[#111111]'
                        }`}
                      >
                        {arch.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {linesArchetype && (
                <div>
                  <label className="block text-xs font-medium text-[#666666] mb-1">
                    {linesArchetype === 'chat' ? t.carousel.chatLinesLabel : t.carousel.stepsLinesLabel}
                  </label>
                  <textarea
                    rows={4}
                    value={linesDraft}
                    onChange={(e) => {
                      setLinesDraft(e.target.value);
                      updateSlide({
                        proofData: {
                          ...(currentSlide.proofData ?? {}),
                          ...proofLinesToItems(linesArchetype, e.target.value),
                        },
                      });
                    }}
                    className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-1.5 font-mono text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                  />
                  <p className="mt-1 text-xs text-[#666666]">
                    {linesArchetype === 'chat' ? t.carousel.chatLinesHint : t.carousel.stepsLinesHint}
                  </p>
                </div>
              )}

              {currentSlide.archetype === 'before-after' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-[#666666] mb-1">
                      {t.carousel.xBeforeTextLabel}
                    </label>
                    <input
                      type="text"
                      value={currentSlide.proofData?.beforeText ?? ''}
                      onChange={(e) =>
                        updateSlide({
                          proofData: { ...(currentSlide.proofData ?? {}), beforeText: e.target.value },
                        })
                      }
                      className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#666666] mb-1">
                      {t.carousel.xAfterTextLabel}
                    </label>
                    <input
                      type="text"
                      value={currentSlide.proofData?.afterText ?? ''}
                      onChange={(e) =>
                        updateSlide({
                          proofData: { ...(currentSlide.proofData ?? {}), afterText: e.target.value },
                        })
                      }
                      className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {currentSlide.archetype === 'metric-proof' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-[#666666] mb-1">
                      {t.carousel.xMetricValueLabel}
                    </label>
                    <input
                      type="text"
                      value={currentSlide.proofData?.metricValue ?? ''}
                      onChange={(e) =>
                        updateSlide({
                          proofData: { ...(currentSlide.proofData ?? {}), metricValue: e.target.value },
                        })
                      }
                      className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#666666] mb-1">
                      {t.carousel.xMetricLabelLabel}
                    </label>
                    <input
                      type="text"
                      value={currentSlide.proofData?.metricLabel ?? ''}
                      onChange={(e) =>
                        updateSlide({
                          proofData: { ...(currentSlide.proofData ?? {}), metricLabel: e.target.value },
                        })
                      }
                      className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {!typographicWorld && (
                <div className="rounded-lg border border-dashed border-[#EAEAEA] bg-[#FAFAFA] p-3 space-y-2.5">
                  {isSlideImageStale(currentSlide) && (
                    <div className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1.5 text-xs text-[#92400E]">
                      {t.carousel.sceneStale}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#666666]">
                      {t.carousel.slideVisualLabel}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleGenerateSlideVisual()}
                        disabled={isGeneratingVisual}
                        className="inline-flex items-center gap-1 rounded-md bg-[#111111] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[#262626] disabled:opacity-50"
                      >
                        {isGeneratingVisual ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        <span>
                          {isGeneratingVisual ? t.carousel.genAiWorking : t.carousel.genAiImage}
                        </span>
                      </button>

                      <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1 text-xs font-medium text-[#111111] transition-colors hover:border-[#111111]">
                        {isUploadingVisual ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Upload className="h-3 w-3" />
                        )}
                        <span>{t.carousel.uploadImage}</span>
                        <input
                          type="file"
                          accept=".png,.jpg,.jpeg,.webp"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void handleUploadSlideVisual(file);
                            e.target.value = '';
                          }}
                        />
                      </label>

                      {currentSlide.mediaPublicUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            updateSlide({
                              mediaPath: undefined,
                              mediaPublicUrl: undefined,
                              plateId: undefined,
                              mediaSourceText: undefined,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2 py-1 text-xs font-medium text-[#666666] hover:text-[#DC2626]"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>{t.carousel.removeImage}</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="text"
                    value={currentSlide.visualPrompt ?? ''}
                    onChange={(e) => updateSlide({ visualPrompt: e.target.value })}
                    placeholder={t.carousel.visualPromptPlaceholder}
                    className="w-full rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                  />
                </div>
              )}

              {worldApproved && (
                <div>
                  <label
                    htmlFor="carousel-slide-eyebrow"
                    className="block text-xs font-medium text-[#666666] mb-1.5"
                  >
                    {t.carousel.slideEyebrowLabel}
                  </label>
                  <input
                    id="carousel-slide-eyebrow"
                    type="text"
                    maxLength={24}
                    value={currentSlide.eyebrow ?? ''}
                    onChange={(e) => updateSlide({ eyebrow: e.target.value || undefined })}
                    className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="carousel-slide-headline"
                  className="block text-xs font-medium text-[#666666] mb-1.5"
                >
                  {t.carousel.slideHeadlineLabel}
                </label>
                <input
                  id="carousel-slide-headline"
                  type="text"
                  value={currentSlide.headline}
                  onChange={(e) => updateSlide({ headline: e.target.value })}
                  className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="carousel-slide-body"
                  className="block text-xs font-medium text-[#666666] mb-1.5"
                >
                  {t.carousel.slideBodyLabel}
                </label>
                <textarea
                  id="carousel-slide-body"
                  rows={3}
                  value={currentSlide.body}
                  onChange={(e) => updateSlide({ body: e.target.value })}
                  className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm leading-relaxed text-[#111111] focus:border-[#111111] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="carousel-slide-footer"
                  className="block text-xs font-medium text-[#666666] mb-1.5"
                >
                  {t.carousel.slideFooterLabel}
                </label>
                <input
                  id="carousel-slide-footer"
                  type="text"
                  value={currentSlide.footerNote}
                  onChange={(e) => updateSlide({ footerNote: e.target.value })}
                  className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="carousel-slide-alt-text"
                  className="block text-xs font-medium text-[#666666] mb-1.5"
                >
                  {t.carousel.altTextLabel}
                </label>
                <textarea
                  id="carousel-slide-alt-text"
                  rows={2}
                  value={currentSlide.altText ?? ''}
                  onChange={(e) => updateSlide({ altText: e.target.value || undefined })}
                  placeholder={slideAltText({ ...currentSlide, altText: undefined })}
                  className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none"
                />
                <p className="mt-1 text-xs text-[#666666]">{t.carousel.altTextHint}</p>
              </div>
            </div>
          )}

          {/* Editable Instagram Caption */}
          <div className="pt-4 border-t border-[#EAEAEA]">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="carousel-ig-caption"
                className="text-xs font-medium text-[#666666]"
              >
                {t.carousel.captionLabel}
              </label>
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-xs tabular-nums text-[#999999]">
                  {fmt(t.common.chars, { count: carousel.caption.length })}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCaption}
                  title={t.carousel.copyCaptionTooltip}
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
                      <span>{t.carousel.copyCaptionButton}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            <textarea
              id="carousel-ig-caption"
              rows={4}
              value={carousel.caption}
              onChange={(e) => onChange({ ...carousel, caption: e.target.value })}
              className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm leading-relaxed text-[#111111] focus:border-[#111111] focus:outline-none"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function toAbsoluteUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url, window.location.href).href;
  } catch {
    return undefined;
  }
}

function SlideHtmlPreview({ html, title }: { html: string; title: string }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1 / 3);

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / 1080));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={frameRef}
      data-testid="carousel-live-slide"
      className="relative w-full max-w-[360px] aspect-[4/5] overflow-hidden rounded-xl border border-[#EAEAEA] shadow-[0_8px_28px_rgba(0,0,0,0.06)]"
    >
      <iframe
        title={title}
        srcDoc={html}
        sandbox="allow-same-origin"
        className="absolute left-0 top-0 border-0 pointer-events-none"
        style={{ width: 1080, height: 1350, transform: `scale(${scale})`, transformOrigin: 'top left' }}
      />
    </div>
  );
}
