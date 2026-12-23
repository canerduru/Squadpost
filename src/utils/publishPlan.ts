import type { BrandProfile, ContentPack, PlatformTab } from '../types/content';
import { slideAltText } from './altText';
import { carouselFingerprint, xCardFingerprint } from './packOverview';

// One Zernio post per target: an X post (with its thread), an Instagram carousel, an Instagram Reel.
export type PublishTarget = PlatformTab;

export interface PlannedMedia {
  path: string;
  type: 'image' | 'video';
  altText?: string;
}

export interface PlannedPost {
  target: PublishTarget;
  platform: 'twitter' | 'instagram';
  accountId: string;
  content: string;
  threadItems?: string[];
  media: PlannedMedia[];
  platformOptions?: Record<string, unknown>;
}

export type PlanProblemCode = 'not_connected' | 'render_missing' | 'render_stale' | 'trend_manual';
export interface PlanProblem {
  target: PublishTarget;
  code: PlanProblemCode;
}
export type PlanWarningCode = 'reply_note_not_posted';

export interface PublishPlan {
  packId: string;
  brandId: string;
  posts: PlannedPost[];
  problems: PlanProblem[];
  warnings: PlanWarningCode[];
}

export interface PlanArtifacts {
  carousel?: { files?: string[] } | null;
  reels?: { outputFile?: string } | null;
}

const INSTAGRAM_ALT_TEXT_MAX = 1000;

export function availableTargets(pack: ContentPack): PublishTarget[] {
  return (['x', 'carousel', 'reels'] as const).filter((target) =>
    target === 'x' ? Boolean(pack.xPost) : target === 'carousel' ? Boolean(pack.carousel) : Boolean(pack.reels),
  );
}

export function buildPublishPlan(
  pack: ContentPack,
  brand: BrandProfile,
  artifacts: PlanArtifacts,
  targets?: PublishTarget[],
): PublishPlan {
  const chosen = availableTargets(pack).filter((target) => !targets || targets.includes(target));
  const posts: PlannedPost[] = [];
  const problems: PlanProblem[] = [];
  const warnings: PlanWarningCode[] = [];
  const xAccount = brand.socialAccounts.zernioXAccountId?.trim() ?? '';
  const igAccount = brand.socialAccounts.zernioIgAccountId?.trim() ?? '';
  const aiLabel = pack.aiImagery ? { isAiGenerated: true } : undefined;

  for (const target of chosen) {
    // X's automation rules forbid automatic posts about trending topics.
    if (target === 'x' && pack.trendSource) {
      problems.push({ target, code: 'trend_manual' });
      continue;
    }
    if (target === 'x' && pack.xPost) {
      const xPost = pack.xPost;
      if (!xAccount) problems.push({ target, code: 'not_connected' });
      if (xPost.mediaPath && xPost.renderFingerprint && xPost.renderFingerprint !== xCardFingerprint(xPost)) {
        problems.push({ target, code: 'render_stale' });
      }
      if (xPost.bioOrReplyNote?.trim()) warnings.push('reply_note_not_posted');
      posts.push({
        target,
        platform: 'twitter',
        accountId: xAccount,
        content: xPost.mainPost,
        threadItems: xPost.thread.map((item) => item.trim()).filter(Boolean),
        media: xPost.mediaPath ? [{ path: xPost.mediaPath, type: 'image' }] : [],
      });
    }

    if (target === 'carousel' && pack.carousel) {
      const carousel = pack.carousel;
      const files = artifacts.carousel?.files ?? [];
      if (!igAccount) problems.push({ target, code: 'not_connected' });
      if (files.length !== carousel.slides.length) {
        problems.push({ target, code: 'render_missing' });
      } else if (carousel.renderFingerprint && carousel.renderFingerprint !== carouselFingerprint(carousel)) {
        problems.push({ target, code: 'render_stale' });
      }
      posts.push({
        target,
        platform: 'instagram',
        accountId: igAccount,
        content: carousel.caption,
        media: files.map((path, idx) => ({
          path,
          type: 'image',
          altText: carousel.slides[idx] ? slideAltText(carousel.slides[idx]) : undefined,
        })),
        ...(aiLabel ? { platformOptions: { ...aiLabel } } : {}),
      });
    }

    if (target === 'reels' && pack.reels) {
      const outputFile = artifacts.reels?.outputFile;
      if (!igAccount) problems.push({ target, code: 'not_connected' });
      if (!outputFile) problems.push({ target, code: 'render_missing' });
      posts.push({
        target,
        platform: 'instagram',
        accountId: igAccount,
        content: pack.reels.caption,
        media: outputFile ? [{ path: outputFile, type: 'video' }] : [],
        platformOptions: { shareToFeed: true, ...aiLabel },
      });
    }
  }

  return { packId: pack.id, brandId: brand.id, posts, problems, warnings };
}

export interface ZernioMediaItem {
  type: 'image' | 'video';
  url: string;
  altText?: string;
}

export interface ZernioCreatePostBody {
  content: string;
  mediaItems?: ZernioMediaItem[];
  platforms: Array<{
    platform: 'twitter' | 'instagram';
    accountId: string;
    platformOptions?: Record<string, unknown>;
  }>;
  scheduledFor: string;
  metadata: { packId: string; brandId: string; target: PublishTarget };
  externalId: string;
}

// Zernio API v2 POST /posts body. mediaUrls are the uploaded public URLs, in post.media order.
export function toZernioBody(
  post: PlannedPost,
  mediaUrls: string[],
  meta: { packId: string; brandId: string; scheduledFor: string },
): ZernioCreatePostBody {
  if (mediaUrls.length !== post.media.length) {
    throw new Error(`Expected ${post.media.length} uploaded media URLs for ${post.target}, got ${mediaUrls.length}.`);
  }
  const mediaItems: ZernioMediaItem[] = post.media.map((media, idx) => {
    const altText = media.type === 'image' ? media.altText?.trim().slice(0, INSTAGRAM_ALT_TEXT_MAX) : undefined;
    return { type: media.type, url: mediaUrls[idx], ...(altText ? { altText } : {}) };
  });

  let platformOptions = post.platformOptions ? { ...post.platformOptions } : undefined;
  let topLevelMedia: ZernioMediaItem[] | undefined = mediaItems.length > 0 ? mediaItems : undefined;
  if (post.platform === 'twitter' && post.threadItems && post.threadItems.length > 0) {
    // With threadItems Zernio publishes only the items, so the root item carries the main post and its media.
    platformOptions = {
      ...platformOptions,
      threadItems: [
        { content: post.content, ...(topLevelMedia ? { mediaItems: topLevelMedia } : {}) },
        ...post.threadItems.map((content) => ({ content })),
      ],
    };
    topLevelMedia = undefined;
  }

  return {
    content: post.content,
    ...(topLevelMedia ? { mediaItems: topLevelMedia } : {}),
    platforms: [
      {
        platform: post.platform,
        accountId: post.accountId,
        ...(platformOptions ? { platformOptions } : {}),
      },
    ],
    scheduledFor: meta.scheduledFor,
    metadata: { packId: meta.packId, brandId: meta.brandId, target: post.target },
    externalId: `${meta.packId}:${post.target}`,
  };
}
