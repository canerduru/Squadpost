import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { generateBrandImage } from '../services/geminiService';
import { renderAdapter, type CarouselRenderResult } from '../services/renderAdapter';
import type {
  BrandProfile,
  CarouselContent,
  CarouselSlide,
  CarouselSlideRole,
  ContentPack,
  VisualArchetype,
} from '../types/content';
import { slugifyFilename } from '../utils/contentGuardrails';
import {
  buildSlidePlaywrightHtml,
  hasBrandLogo,
  reorderSlides,
  resolveCarouselShowLogo,
  resolveSlideRole,
} from '../utils/studioHelpers';

interface CarouselRendererProps {
  pack?: ContentPack;
  carousel: CarouselContent;
  brand: BrandProfile;
  onChange: (nextCarousel: CarouselContent) => void;
}

function getFontFamilyClass(fontStyle: BrandProfile['visualKit']['fontStyle']): string {
  switch (fontStyle) {
    case 'editorial':
      return 'font-serif';
    case 'tech-mono':
      return 'font-mono';
    default:
      return 'font-display';
  }
}

export function CarouselRenderer({ pack, carousel, brand, onChange }: CarouselRendererProps) {
  const { t, fmt } = useLanguage();
  const [activeIndex, setActiveIndex] = useState(0);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [isGeneratingVisual, setIsGeneratingVisual] = useState(false);
  const [isUploadingVisual, setIsUploadingVisual] = useState(false);
  const [renderResult, setRenderResult] = useState<CarouselRenderResult | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const { visualKit } = brand;

  const handleGenerateSlideVisual = async () => {
    if (!currentSlide) return;
    setIsGeneratingVisual(true);
    setRenderError(null);
    try {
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

  const handleRenderJpegs = async () => {
    if (!pack) return;
    setIsRendering(true);
    setRenderError(null);
    try {
      const result = await renderAdapter.renderCarousel({ ...pack, carousel }, brand);
      setRenderResult(result);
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
  const handleWatermark = brand.socialAccounts.instagramHandle
    ? `@${brand.socialAccounts.instagramHandle.replace(/^@/, '')}`
    : brand.name.split('—')[0].trim().toLowerCase().replace(/\s+/g, '');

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
    const html = buildSlidePlaywrightHtml({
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

  const headingFontClass = getFontFamilyClass(visualKit.fontStyle);
  const totalSlides = carousel.slides.length;
  const activeRole: CarouselSlideRole = currentSlide
    ? resolveSlideRole(currentSlide, activeIndex, totalSlides)
    : 'body';
  const brandHasLogo = hasBrandLogo(brand);
  const showLogo = resolveCarouselShowLogo(carousel, brand);

  return (
    <div className="space-y-6">
      {/* Header row with technical Playwright badge & slide controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#666666]">
          <Code2 className="h-3.5 w-3.5 text-[#111111]" />
          <span className="font-mono text-[#111111]">{t.carousel.playwrightBadge}</span>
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
            <span className="font-mono text-[11px] text-[#666666]">{renderResult.outputDir}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void renderAdapter.openRenderFolder(renderResult.outputDir)}
              className="inline-flex items-center gap-1 rounded border border-[#EAEAEA] bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-[#111111] hover:border-[#111111] transition-colors"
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
                className="inline-flex items-center gap-1 rounded border border-[#EAEAEA] bg-white px-2 py-0.5 font-mono text-[11px] text-[#111111] hover:border-[#111111] transition-colors"
              >
                <span>{String(idx + 1).padStart(2, '0')}.jpg</span>
                <ExternalLink className="h-2.5 w-2.5 text-[#666666]" />
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Main Split: Live 4:5 HTML/CSS Slide Preview + Inline Slide Editor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Live 4:5 Rendered Slide */}
        <div className="xl:col-span-6 flex flex-col items-center">
          {currentSlide && (
            <div
              data-testid="carousel-live-slide"
              className="relative w-full max-w-[360px] aspect-[4/5] rounded-xl border border-[#EAEAEA] shadow-[0_8px_28px_rgba(0,0,0,0.06)] overflow-hidden flex flex-col justify-between p-7 transition-colors duration-200"
              style={
                (activeRole === 'cover' || currentSlide.archetype === 'poster') &&
                currentSlide.mediaPublicUrl
                  ? {
                      background: `linear-gradient(180deg, rgba(10,14,23,0.52) 0%, rgba(10,14,23,0.14) 38%, rgba(10,14,23,0.88) 82%, rgba(10,14,23,0.96) 100%), url("${currentSlide.mediaPublicUrl}") center/cover no-repeat`,
                      color: '#FFFFFF',
                    }
                  : {
                      backgroundColor: visualKit.bgColor,
                      color: visualKit.textColor,
                    }
              }
            >
              {/* Subtle top hairline accent rule for data-card body slides */}
              {visualKit.carouselTemplate === 'data-card' && activeRole === 'body' && (
                <div
                  className="absolute inset-x-0 top-0 h-1"
                  style={{ backgroundColor: visualKit.accentColor }}
                />
              )}

              {/* Top slide chrome */}
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums opacity-90">
                <span className="flex items-center gap-2 min-w-0">
                  {showLogo && visualKit.logoPublicUrl ? (
                    <span
                      className={
                        activeRole === 'cover' && currentSlide.mediaPublicUrl
                          ? 'inline-flex items-center rounded-md bg-white/95 px-2 py-1'
                          : 'inline-flex items-center'
                      }
                    >
                      <img
                        src={visualKit.logoPublicUrl}
                        alt={brand.name}
                        className="h-5 max-w-[92px] w-auto object-contain rounded-[3px] shrink-0"
                      />
                    </span>
                  ) : (
                    <span className="truncate">{brand.name}</span>
                  )}
                </span>
                <span className="shrink-0">
                  {String(currentSlide.slideNumber).padStart(2, '0')} /{' '}
                  {String(totalSlides).padStart(2, '0')}
                </span>
              </div>

              {/* Center editorial stage tailored by archetype or slide role */}
              <div
                className={
                  (activeRole === 'cover' || currentSlide.archetype === 'poster') &&
                  currentSlide.mediaPublicUrl
                    ? 'mt-auto mb-2 pt-8'
                    : 'my-auto py-3'
                }
                data-slide-role={activeRole}
              >
                {currentSlide.mediaPublicUrl &&
                  activeRole !== 'cover' &&
                  currentSlide.archetype !== 'poster' &&
                  currentSlide.archetype !== 'ui-proof' && (
                    <div
                      className="mb-3.5 overflow-hidden rounded-lg border"
                      style={{ borderColor: 'color-mix(in srgb, currentColor 14%, transparent)' }}
                    >
                      <img
                        src={currentSlide.mediaPublicUrl}
                        alt={currentSlide.headline || brand.name}
                        className="h-[132px] w-full object-cover block"
                      />
                    </div>
                  )}
                {currentSlide.archetype === 'before-after' ? (
                  <div className="space-y-2.5">
                    <h3
                      className={`${headingFontClass} text-[19px] leading-[1.15] font-bold tracking-tight`}
                      style={{ color: visualKit.textColor }}
                    >
                      {currentSlide.headline || t.carousel.untitledSlide}
                    </h3>
                    <div
                      className="rounded-lg border p-3 opacity-75"
                      style={{
                        backgroundColor: visualKit.surfaceColor,
                        borderColor: 'color-mix(in srgb, currentColor 12%, transparent)',
                      }}
                    >
                      <span className="inline-block rounded-full bg-[#FEE2E2] px-2 py-0.5 font-mono text-[9px] font-bold tracking-wider text-[#DC2626] mb-1.5">
                        ✕ {brand.outputLanguage === 'TR' ? 'ESKİDEN' : 'BEFORE'}
                      </span>
                      <p className="text-[12px] leading-snug" style={{ color: visualKit.textColor }}>
                        {currentSlide.proofData?.beforeText || currentSlide.body}
                      </p>
                    </div>
                    <div
                      className="rounded-lg border-2 p-3 shadow-sm"
                      style={{
                        backgroundColor: visualKit.surfaceColor,
                        borderColor: visualKit.accentColor,
                      }}
                    >
                      <span
                        className="inline-block rounded-full px-2 py-0.5 font-mono text-[9px] font-bold tracking-wider text-white mb-1.5"
                        style={{ backgroundColor: visualKit.accentColor }}
                      >
                        ✓ {brand.name.toUpperCase()}
                      </span>
                      <p className="text-[12px] font-medium leading-snug" style={{ color: visualKit.textColor }}>
                        {currentSlide.proofData?.afterText || currentSlide.footerNote || currentSlide.headline}
                      </p>
                    </div>
                  </div>
                ) : currentSlide.archetype === 'metric-proof' ? (
                  <div className="space-y-2">
                    <div
                      className={`${headingFontClass} text-[52px] leading-none font-extrabold tracking-tight tabular-nums`}
                      style={{ color: visualKit.accentColor }}
                    >
                      {currentSlide.proofData?.metricValue || String(currentSlide.slideNumber).padStart(2, '0')}
                    </div>
                    <h3
                      className={`${headingFontClass} text-[20px] leading-[1.16] font-bold tracking-tight`}
                      style={{ color: visualKit.textColor }}
                    >
                      {currentSlide.proofData?.metricLabel || currentSlide.headline}
                    </h3>
                    {currentSlide.body && (
                      <p
                        className="text-[12.5px] leading-[1.5] opacity-80"
                        style={{ color: visualKit.textColor }}
                      >
                        {currentSlide.body}
                      </p>
                    )}
                  </div>
                ) : currentSlide.archetype === 'ui-proof' ? (
                  <div className="space-y-3">
                    <div
                      className="overflow-hidden rounded-lg border shadow-sm"
                      style={{
                        backgroundColor: visualKit.surfaceColor,
                        borderColor: 'color-mix(in srgb, currentColor 14%, transparent)',
                      }}
                    >
                      <div
                        className="flex items-center justify-between px-2.5 py-1.5 border-b"
                        style={{ borderColor: 'color-mix(in srgb, currentColor 10%, transparent)' }}
                      >
                        <span className="flex gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
                          <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
                          <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
                        </span>
                        <span className="font-mono text-[9px] opacity-60">{handleWatermark}</span>
                      </div>
                      {currentSlide.mediaPublicUrl ? (
                        <img
                          src={currentSlide.mediaPublicUrl}
                          alt={currentSlide.headline}
                          className="h-[140px] w-full object-cover block"
                        />
                      ) : (
                        <div className="p-3 font-mono text-[11px] leading-relaxed opacity-85">
                          {currentSlide.body || currentSlide.headline}
                        </div>
                      )}
                    </div>
                    <h3
                      className={`${headingFontClass} text-[19px] leading-[1.18] font-bold tracking-tight`}
                      style={{ color: visualKit.textColor }}
                    >
                      {currentSlide.headline || t.carousel.untitledSlide}
                    </h3>
                  </div>
                ) : activeRole === 'cover' || currentSlide.archetype === 'poster' ? (
                  <div>
                    <div
                      className="w-10 h-[3px] mb-4"
                      style={{ backgroundColor: visualKit.accentColor }}
                    />
                    <h3
                      className={`${headingFontClass} text-[26px] leading-[1.08] font-bold tracking-tight`}
                      style={{
                        color: currentSlide.mediaPublicUrl ? '#FFFFFF' : visualKit.textColor,
                      }}
                    >
                      {currentSlide.headline || t.carousel.untitledSlide}
                    </h3>
                    {currentSlide.body && (
                      <p
                        className="mt-3 text-[13px] leading-[1.5] opacity-90"
                        style={{
                          color: currentSlide.mediaPublicUrl ? '#FFFFFF' : visualKit.textColor,
                        }}
                      >
                        {currentSlide.body}
                      </p>
                    )}
                  </div>
                ) : activeRole === 'cta' ? (
                  <div
                    className="rounded-xl border p-6 text-center flex flex-col items-center"
                    style={{
                      backgroundColor: visualKit.surfaceColor,
                      borderColor: 'color-mix(in srgb, currentColor 12%, transparent)',
                    }}
                  >
                    {showLogo && visualKit.logoPublicUrl && (
                      <img
                        src={visualKit.logoPublicUrl}
                        alt={brand.name}
                        className="h-7 max-w-[100px] w-auto object-contain mb-2.5"
                      />
                    )}
                    <span
                      className="font-mono text-[11px] font-medium mb-2.5"
                      style={{ color: visualKit.accentColor }}
                    >
                      {handleWatermark}
                    </span>
                    <h3
                      className={`${headingFontClass} text-[22px] leading-[1.18] font-semibold tracking-tight`}
                      style={{ color: visualKit.textColor }}
                    >
                      {currentSlide.headline || t.carousel.untitledSlide}
                    </h3>
                    {currentSlide.body && (
                      <p
                        className="mt-3 text-[13.5px] leading-[1.55] opacity-80"
                        style={{ color: visualKit.textColor }}
                      >
                        {currentSlide.body}
                      </p>
                    )}
                    {currentSlide.footerNote && (
                      <span
                        className="mt-4 inline-flex items-center rounded-full px-3.5 py-1.5 text-[11.5px] font-semibold text-white"
                        style={{ backgroundColor: visualKit.accentColor }}
                      >
                        {currentSlide.footerNote}
                      </span>
                    )}
                  </div>
                ) : (
                  <>
                    {visualKit.carouselTemplate === 'step-guide' && (
                      <div
                        className="font-mono text-xs font-semibold mb-3 tracking-wide"
                        style={{ color: visualKit.accentColor }}
                      >
                        {t.carousel.stepPrefix}{' '}
                        {String(currentSlide.slideNumber).padStart(2, '0')}
                      </div>
                    )}

                    {visualKit.carouselTemplate === 'minimal-quote' && (
                      <div
                        className="w-8 h-[2px] mb-5"
                        style={{ backgroundColor: visualKit.accentColor }}
                      />
                    )}

                    {visualKit.carouselTemplate === 'data-card' ? (
                      <div
                        className="rounded-lg p-5 border"
                        style={{
                          backgroundColor: visualKit.surfaceColor,
                          borderColor: 'color-mix(in srgb, currentColor 12%, transparent)',
                        }}
                      >
                        <h3
                          className={`${headingFontClass} text-[22px] leading-[1.2] font-semibold tracking-tight`}
                          style={{ color: visualKit.textColor }}
                        >
                          {currentSlide.headline || t.carousel.untitledSlide}
                        </h3>
                        <p
                          className="mt-3.5 text-[14px] leading-[1.55] opacity-80"
                          style={{ color: visualKit.textColor }}
                        >
                          {currentSlide.body}
                        </p>
                      </div>
                    ) : (
                      <>
                        <h3
                          className={`${headingFontClass} text-[25px] leading-[1.18] font-semibold tracking-tight`}
                          style={{ color: visualKit.textColor }}
                        >
                          {currentSlide.headline || t.carousel.untitledSlide}
                        </h3>
                        <p
                          className="mt-4 text-[14.5px] leading-[1.6] opacity-80"
                          style={{ color: visualKit.textColor }}
                        >
                          {currentSlide.body}
                        </p>
                      </>
                    )}
                  </>
                )}
              </div>

              {/* Bottom footer & watermark / swipe cue */}
              <div
                className="flex items-center justify-between gap-3 pt-4 border-t text-[11.5px]"
                style={{ borderColor: 'color-mix(in srgb, currentColor 12%, transparent)' }}
              >
                {activeRole === 'cover' ? (
                  <>
                    <span className="font-medium truncate" style={{ color: visualKit.accentColor }}>
                      {currentSlide.footerNote || handleWatermark}
                    </span>
                    <span className="font-mono text-[11px] opacity-75 shrink-0">
                      {t.carousel.swipeCue} →
                    </span>
                  </>
                ) : activeRole === 'cta' ? (
                  <>
                    <span className="font-mono text-[11px] opacity-60 truncate">{brand.name}</span>
                    <span
                      className="font-mono text-[11px] font-medium shrink-0"
                      style={{ color: visualKit.accentColor }}
                    >
                      {handleWatermark}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="font-medium truncate" style={{ color: visualKit.accentColor }}>
                      {currentSlide.footerNote}
                    </span>
                    <span className="font-mono text-[11px] opacity-60 shrink-0">
                      {handleWatermark}
                    </span>
                  </>
                )}
              </div>
            </div>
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
                      className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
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
                      { id: 'ui-proof' as VisualArchetype, label: t.carousel.xStyleUiProof },
                      { id: 'poster' as VisualArchetype, label: t.carousel.xStylePoster },
                    ] as const
                  ).map((arch) => {
                    const active = currentSlide.archetype === arch.id;
                    return (
                      <button
                        key={arch.id ?? 'default'}
                        type="button"
                        onClick={() => updateSlide({ archetype: arch.id })}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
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

              {currentSlide.archetype === 'before-after' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-[#666666] mb-1">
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
                    <label className="block text-[11px] font-medium text-[#666666] mb-1">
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
                    <label className="block text-[11px] font-medium text-[#666666] mb-1">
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
                    <label className="block text-[11px] font-medium text-[#666666] mb-1">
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

              {/* Per-Slide Visual Controls (Gemini AI Image or Upload) */}
              <div className="rounded-lg border border-dashed border-[#EAEAEA] bg-[#FAFAFA] p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#666666]">
                    {t.carousel.slideVisualLabel}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleGenerateSlideVisual()}
                      disabled={isGeneratingVisual}
                      className="inline-flex items-center gap-1 rounded-md bg-[#111111] px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-[#262626] disabled:opacity-50"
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

                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111111] transition-colors hover:border-[#111111]">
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
                          updateSlide({ mediaPath: undefined, mediaPublicUrl: undefined })
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2 py-1 text-[11px] font-medium text-[#666666] hover:text-[#DC2626]"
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
                <span className="font-mono text-[11px] tabular-nums text-[#999999]">
                  {fmt(t.common.chars, { count: carousel.caption.length })}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCaption}
                  title={t.carousel.copyCaptionTooltip}
                  className="inline-flex items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2 py-1 text-[11px] font-medium text-[#111111] transition-colors hover:border-[#111111] whitespace-nowrap"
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
