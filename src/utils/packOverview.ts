import type { PackRenderArtifacts, XCardRenderResult } from '../services/renderAdapter';
import type {
  CarouselContent,
  ContentPack,
  GuardrailReport,
  PackQuality,
  RenderAuditFinding,
  XPost,
} from '../types/content';

export interface AuditSummary {
  warnings: number;
  errors: number;
  findings: RenderAuditFinding[];
}

function summarizeAudit(findings: RenderAuditFinding[] | undefined): AuditSummary | null {
  if (!findings || findings.length === 0) return null;
  return {
    warnings: findings.filter((f) => f.level === 'warning').length,
    errors: findings.filter((f) => f.level === 'error').length,
    findings,
  };
}

export interface OverviewModel {
  x: {
    text: string;
    charCount: number;
    replyCount: number;
    imageUrl: string | null;
    square: boolean;
    stale: boolean;
    audit: AuditSummary | null;
  } | null;
  carousel: {
    slideCount: number;
    imageUrls: string[];
    headlines: string[];
    stale: boolean;
    audit: AuditSummary | null;
  } | null;
  reels: {
    hookTitle: string;
    firstLine: string;
    sceneCount: number;
    durationSec: number;
    videoUrl: string | null;
  } | null;
  needsPreviews: boolean;
}

const bust = (url: string, stamp: string) => `${url}?t=${encodeURIComponent(stamp)}`;

function hash(value: unknown): string {
  const text = JSON.stringify(value);
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function xCardFingerprint(xPost: XPost): string {
  return hash([
    xPost.mainPost,
    xPost.posterCopy ?? null,
    xPost.mediaStyle ?? null,
    xPost.mediaAspectRatio ?? null,
    xPost.showLogo ?? null,
    xPost.rawMediaPath ?? null,
  ]);
}

export function carouselFingerprint(carousel: CarouselContent): string {
  return hash([carousel.slides, carousel.showLogo ?? null]);
}

export function applyXCardResult(xPost: XPost, result: XCardRenderResult): XPost {
  const next: XPost = {
    ...xPost,
    mediaPath: result.mediaPath,
    mediaPublicUrl: result.mediaPublicUrl,
    mediaAspectRatio: result.aspectRatio,
    mediaStyle: xPost.mediaStyle ?? 'poster',
    posterCopy: result.posterCopy ?? xPost.posterCopy,
    renderAudit: result.audit,
  };
  return { ...next, renderFingerprint: xCardFingerprint(next) };
}

// A render takes seconds; edits made meanwhile must survive it. Only what the render
// produced is taken, plus inputs it normalised that the founder did not touch since.
export function mergeRenderedXPost(latest: XPost, snapshot: XPost, rendered: XPost): XPost {
  const next: XPost = {
    ...latest,
    mediaPath: rendered.mediaPath,
    mediaPublicUrl: rendered.mediaPublicUrl,
    ...(rendered.rawMediaPath ? { rawMediaPath: rendered.rawMediaPath } : {}),
    renderFingerprint: rendered.renderFingerprint,
    renderAudit: rendered.renderAudit,
  };
  if (latest.mediaAspectRatio === snapshot.mediaAspectRatio) next.mediaAspectRatio = rendered.mediaAspectRatio;
  if (latest.mediaStyle === snapshot.mediaStyle) next.mediaStyle = rendered.mediaStyle;
  if (latest.posterCopy === snapshot.posterCopy) next.posterCopy = rendered.posterCopy;
  return next;
}

export function buildOverviewModel(pack: ContentPack, artifacts: PackRenderArtifacts): OverviewModel {
  const xStale = Boolean(
    pack.xPost &&
      pack.xPost.mediaPublicUrl &&
      pack.xPost.renderFingerprint &&
      pack.xPost.renderFingerprint !== xCardFingerprint(pack.xPost),
  );
  const x = pack.xPost
    ? {
        text: pack.xPost.mainPost,
        charCount: pack.xPost.mainPost.length,
        replyCount: pack.xPost.thread.length,
        imageUrl: pack.xPost.mediaPublicUrl ?? null,
        square: pack.xPost.mediaAspectRatio === '1:1',
        stale: xStale,
        audit: xStale ? null : summarizeAudit(pack.xPost.renderAudit),
      }
    : null;

  const rendered = artifacts.carousel;
  const carouselStale = Boolean(
    rendered &&
      pack.carousel &&
      pack.carousel.renderFingerprint &&
      pack.carousel.renderFingerprint !== carouselFingerprint(pack.carousel),
  );
  const carousel = pack.carousel
    ? {
        slideCount: pack.carousel.slides.length,
        imageUrls: rendered ? rendered.publicUrls.map((url) => bust(url, rendered.renderedAt)) : [],
        headlines: pack.carousel.slides.map((slide) => slide.headline),
        stale: carouselStale,
        audit: carouselStale ? null : summarizeAudit(pack.carousel.renderAudit),
      }
    : null;

  const video = artifacts.reels;
  const reels = pack.reels
    ? {
        hookTitle: pack.reels.hookTitle,
        firstLine: pack.reels.scenes[0]?.voiceover ?? '',
        sceneCount: pack.reels.scenes.length,
        durationSec: video ? video.durationSec : pack.reels.targetDurationSec,
        videoUrl: video ? `${bust(video.publicUrl, video.renderedAt)}#t=1` : null,
      }
    : null;

  return {
    x,
    carousel,
    reels,
    needsPreviews: Boolean(
      (x && (!x.imageUrl || x.stale)) || (carousel && (carousel.imageUrls.length === 0 || carousel.stale)),
    ),
  };
}

export function countGuardrailWarnings(report: GuardrailReport): number {
  return [
    report.forbiddenMatches.length > 0,
    report.promoOutsideOffer.length > 0,
    report.formalAddressMatches.length > 0,
    report.hasLinkInMainXPost,
    report.isXOverLimit,
    report.xThreadOverLimitIndices.length > 0,
  ].filter(Boolean).length;
}

export function qualityAverage(quality: PackQuality): number {
  const total = quality.hook + quality.specificity + quality.value + quality.shareability;
  return Math.round((total / 4) * 10) / 10;
}
