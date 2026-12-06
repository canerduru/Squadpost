import type { PackRenderArtifacts } from '../services/renderAdapter';
import type { ContentPack, GuardrailReport } from '../types/content';

export interface OverviewModel {
  x: { text: string; charCount: number; replyCount: number; imageUrl: string | null; square: boolean } | null;
  carousel: { slideCount: number; imageUrls: string[]; headlines: string[] } | null;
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

export function buildOverviewModel(pack: ContentPack, artifacts: PackRenderArtifacts): OverviewModel {
  const x = pack.xPost
    ? {
        text: pack.xPost.mainPost,
        charCount: pack.xPost.mainPost.length,
        replyCount: pack.xPost.thread.length,
        imageUrl: pack.xPost.mediaPublicUrl ?? null,
        square: pack.xPost.mediaAspectRatio === '1:1',
      }
    : null;

  const rendered = artifacts.carousel;
  const carousel = pack.carousel
    ? {
        slideCount: pack.carousel.slides.length,
        imageUrls: rendered ? rendered.publicUrls.map((url) => bust(url, rendered.renderedAt)) : [],
        headlines: pack.carousel.slides.map((slide) => slide.headline),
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
    needsPreviews: Boolean((x && !x.imageUrl) || (carousel && carousel.imageUrls.length === 0)),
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
