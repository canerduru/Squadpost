import { ChevronDown, Image as ImageIcon, Loader2, Pencil } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { renderAdapter, type PackRenderArtifacts } from '../services/renderAdapter';
import type { BrandProfile, ContentPack, PlatformTab } from '../types/content';
import { MAX_X_CHARS } from '../utils/contentGuardrails';
import { isHttpUrl } from '../utils/posting';
import { aiLabelReminder } from '../utils/aiLabel';
import { AiLabelNote } from './AiLabelNote';
import {
  applyXCardResult,
  buildOverviewModel,
  carouselFingerprint,
  mergeRenderedXPost,
  type AuditSummary,
} from '../utils/packOverview';

interface PackOverviewProps {
  pack: ContentPack;
  brand: BrandProfile;
  onEdit: (tab: PlatformTab) => void;
  onPatchPack: (patch: (latest: ContentPack) => ContentPack) => void;
}

const EMPTY: PackRenderArtifacts = { carousel: null, reels: null };

export function PackOverview({ pack, brand, onEdit, onPatchPack }: PackOverviewProps) {
  const { t, fmt } = useLanguage();
  const [artifacts, setArtifacts] = useState<PackRenderArtifacts>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [carouselError, setCarouselError] = useState<string | null>(null);
  const [xCardError, setXCardError] = useState<string | null>(null);
  const model = useMemo(() => buildOverviewModel(pack, artifacts), [pack, artifacts]);
  const aiReminder = aiLabelReminder(pack, brand);

  useEffect(() => {
    let mounted = true;
    setArtifacts(EMPTY);
    renderAdapter
      .getPackRenderArtifacts(pack.id)
      .then((next) => {
        if (mounted) setArtifacts(next);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [pack.id]);

  const buildPreviews = async () => {
    setBusy(true);
    setCarouselError(null);
    setXCardError(null);
    let renderedX: ContentPack['xPost'];
    let carouselPrint: string | undefined;
    if (pack.xPost && model.x && (!model.x.imageUrl || model.x.stale)) {
      try {
        const card = await renderAdapter.renderXCard(pack, brand, {
          aspectRatio: pack.xPost.mediaAspectRatio ?? '16:9',
          style: pack.xPost.mediaStyle ?? 'poster',
        });
        renderedX = applyXCardResult(pack.xPost, card);
      } catch (err) {
        setXCardError(err instanceof Error ? err.message : String(err));
      }
    }
    if (pack.carousel && model.carousel && (model.carousel.imageUrls.length === 0 || model.carousel.stale)) {
      try {
        const carousel = await renderAdapter.renderCarousel(pack, brand);
        setArtifacts((prev) => ({ ...prev, carousel }));
        carouselPrint = carouselFingerprint(pack.carousel);
      } catch (err) {
        setCarouselError(err instanceof Error ? err.message : String(err));
      }
    }
    // One update against the pack as it is now: edits made during the render survive.
    if (renderedX || carouselPrint) {
      onPatchPack((latest) => ({
        ...latest,
        xPost:
          renderedX && latest.xPost && pack.xPost
            ? mergeRenderedXPost(latest.xPost, pack.xPost, renderedX)
            : latest.xPost,
        carousel:
          carouselPrint && latest.carousel
            ? { ...latest.carousel, renderFingerprint: carouselPrint }
            : latest.carousel,
      }));
    }
    setBusy(false);
  };

  const emptyFrame = (aspect: string) => (
    <div
      className={`flex ${aspect} w-full items-center justify-center rounded-lg border border-dashed border-[#DCDCDC] bg-[#FAFAFA] text-[13px] text-[#999999]`}
    >
      <ImageIcon className="mr-1.5 h-3.5 w-3.5" />
      {t.queue.overviewNoVisual}
    </div>
  );

  const auditFindingLabel = (finding: AuditSummary['findings'][number]) => {
    if (finding.type === 'low-contrast') {
      return {
        type: t.queue.auditTypeLowContrast,
        measured: fmt(t.queue.auditMeasuredContrast, { ratio: (finding.contrastRatio ?? 0).toFixed(1) }),
        suggestion: t.queue.auditSuggestionLowContrast,
      };
    }
    if (finding.type === 'overflow') {
      return {
        type: t.queue.auditTypeOverflow,
        measured: fmt(t.queue.auditMeasuredOverflow, { px: finding.overflowPx ?? 0 }),
        suggestion: t.queue.auditSuggestionOverflow,
      };
    }
    return {
      type: t.queue.auditTypeUnsafeArea,
      measured: finding.edge === 'top' ? t.queue.auditMeasuredUnsafeAreaTop : t.queue.auditMeasuredUnsafeAreaBottom,
      suggestion: t.queue.auditSuggestionUnsafeArea,
    };
  };

  const auditBadge = (audit: AuditSummary | null) => {
    if (!audit) return null;
    const total = audit.warnings + audit.errors;
    return (
      <details className="group">
        <summary
          className={`inline-flex cursor-pointer list-none items-center gap-1 rounded px-1.5 py-0.5 text-xs ${
            audit.errors > 0 ? 'bg-[#FEF2F2] text-[#DC2626]' : 'bg-[#FFFBEB] text-[#B45309]'
          }`}
        >
          {fmt(t.queue.auditBadgeFindings, { count: total })}
          <ChevronDown className="h-3 w-3 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-1.5 space-y-1.5 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-2.5 py-2 text-xs text-[#111111]">
          {audit.findings.map((finding, idx) => {
            const label = auditFindingLabel(finding);
            return (
              <div key={idx} className="space-y-0.5">
                <div className="font-medium">{label.type}</div>
                <div className="font-mono text-xs text-[#666666]">
                  {t.queue.auditTarget}: {finding.target} · {label.measured}
                </div>
                <div className="text-[#444444]">{label.suggestion}</div>
              </div>
            );
          })}
        </div>
      </details>
    );
  };

  const card = (
    tab: PlatformTab,
    meta: string,
    stale: boolean,
    audit: AuditSummary | null,
    children: ReactNode,
  ) => (
    <div
      data-testid={`overview-card-${tab}`}
      className="flex min-w-0 max-w-[360px] flex-col gap-2.5 rounded-xl border border-[#EAEAEA] bg-white p-3"
    >
      <div className="flex items-center justify-between gap-2 text-xs text-[#666666]">
        <span>{meta}</span>
        <div className="flex items-center gap-1.5">
          {auditBadge(audit)}
          {stale && (
            <span
              data-testid={`overview-stale-${tab}`}
              className="rounded border border-[#FDE68A] bg-[#FFFBEB] px-1.5 py-0.5 text-xs text-[#B45309]"
            >
              {t.queue.overviewStale}
            </span>
          )}
        </div>
      </div>
      <div className="flex-1 space-y-2">{children}</div>
      <button
        type="button"
        onClick={() => onEdit(tab)}
        className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[#DCDCDC] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] transition-colors hover:border-[#111111]"
      >
        <Pencil className="h-3 w-3" />
        <span>{t.queue.overviewEdit}</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-4" data-testid="pack-overview">
      {(aiReminder.post || aiReminder.profile) && (
        <div className="rounded-lg border border-[#5C4510] bg-[#2A2008] px-3 py-2.5" data-testid="overview-ai-label">
          <p className="mb-1.5 font-display text-[13px] font-semibold text-[#FCD34D]">{t.journal.aiLabelHeading}</p>
          <AiLabelNote {...aiReminder} />
        </div>
      )}
      {pack.trendSource && (
        <div className="rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-2 text-xs text-[#111111]" data-testid="overview-trend-source">
          <span className="font-medium">{t.queue.trendSourceLabel}: </span>
          {isHttpUrl(pack.trendSource.url) ? (
            <a href={pack.trendSource.url} target="_blank" rel="noopener noreferrer" className="text-[#3B82F6] hover:underline">
              {pack.trendSource.title}
            </a>
          ) : (
            pack.trendSource.title
          )}
          <p className="mt-0.5 text-[#666666]">{pack.trendSource.topic}</p>
          <p className="mt-0.5 text-[#B45309]">{t.queue.trendManualXNote}</p>
        </div>
      )}
      {pack.production?.evidence?.length ? (
        <div className="rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-2 text-xs text-[#111111]" data-testid="overview-trend-evidence">
          <span className="font-medium">{t.queue.trendEvidenceLabel}</span>
          <ul className="mt-0.5 space-y-0.5">
            {pack.production.evidence.map((ev, i) => (
              <li key={`${ev.url}-${i}`}>
                {isHttpUrl(ev.url) ? (
                  <a href={ev.url} target="_blank" rel="noopener noreferrer" className="text-[#3B82F6] hover:underline">
                    {ev.title}
                  </a>
                ) : (
                  ev.title
                )}
                <span className="text-[#666666]"> · {ev.channel}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {model.needsPreviews && (
        <button
          type="button"
          onClick={() => void buildPreviews()}
          disabled={busy}
          data-testid="overview-build-previews"
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#262626] disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageIcon className="h-3.5 w-3.5" />}
          <span>{busy ? t.queue.overviewBuilding : t.queue.overviewBuildPreviews}</span>
        </button>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
        {model.x &&
          card(
            'x',
            `X · ${model.x.charCount}/${MAX_X_CHARS}`,
            model.x.stale,
            model.x.audit,
            <>
              {model.x.imageUrl ? (
                <img
                  src={model.x.imageUrl}
                  alt={pack.title}
                  className={`w-full rounded-lg object-cover ${model.x.square ? 'aspect-square' : 'aspect-video'}`}
                />
              ) : (
                emptyFrame('aspect-video')
              )}
              <p className="whitespace-pre-wrap text-[13px] leading-[1.5] text-[#111111]">{model.x.text}</p>
              {model.x.replyCount > 0 && (
                <p className="text-[13px] text-[#999999]">
                  {fmt(t.queue.overviewReplies, { count: model.x.replyCount })}
                </p>
              )}
              {xCardError && <p className="text-xs text-[#DC2626]">{xCardError}</p>}
            </>,
          )}

        {model.carousel &&
          card(
            'carousel',
            `${t.queue.tabCarouselEmpty} · ${fmt(t.queue.overviewSlides, { count: model.carousel.slideCount })}`,
            model.carousel.stale,
            model.carousel.audit,
            <>
              {model.carousel.imageUrls.length > 0 ? (
                <>
                  <img
                    src={model.carousel.imageUrls[0]}
                    alt={model.carousel.headlines[0] ?? pack.title}
                    className="aspect-[4/5] w-full rounded-lg object-cover"
                  />
                  <div className="grid grid-cols-5 gap-1">
                    {model.carousel.imageUrls.slice(1).map((url, idx) => (
                      <img
                        key={url}
                        src={url}
                        alt={model.carousel!.headlines[idx + 1] ?? ''}
                        className="aspect-[4/5] w-full rounded object-cover"
                      />
                    ))}
                  </div>
                </>
              ) : (
                <>
                  {emptyFrame('aspect-[4/5]')}
                  <ol className="list-decimal space-y-0.5 pl-4 text-[13px] text-[#666666]">
                    {model.carousel.headlines.map((headline, idx) => (
                      <li key={idx}>{headline}</li>
                    ))}
                  </ol>
                </>
              )}
              {carouselError && <p className="text-xs text-[#DC2626]">{carouselError}</p>}
            </>,
          )}

        {model.reels &&
          card(
            'reels',
            `Reels · ${fmt(t.queue.overviewReelsMeta, {
              scenes: model.reels.sceneCount,
              seconds: Math.round(model.reels.durationSec),
            })}`,
            false,
            null,
            <>
              {model.reels.videoUrl ? (
                <video
                  src={model.reels.videoUrl}
                  controls
                  preload="metadata"
                  className="mx-auto aspect-[9/16] max-h-[360px] rounded-lg bg-black"
                />
              ) : (
                <div className="mx-auto max-w-[200px]">{emptyFrame('aspect-[9/16]')}</div>
              )}
              <p className="text-[13px] font-medium leading-[1.4] text-[#111111]">{model.reels.hookTitle}</p>
              <p className="text-[13px] leading-[1.5] text-[#666666]">{model.reels.firstLine}</p>
            </>,
          )}
      </div>
    </div>
  );
}
