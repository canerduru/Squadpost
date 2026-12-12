import type { BrandProfile, ContentPack } from '../types/content';
import { buildWorkerRenderPayload } from './renderAdapter';
import type { PublishRisk } from '../utils/publishRisk';
import type { WorkerRenderPayload } from './renderAdapter';

/**
 * PublishAdapter — Zernio Publishing API Bridge (`POST /v1/posts`)
 *
 * Builds deterministic Zernio payloads and dispatches scheduling requests
 * through the local Express server (`/api/publish/schedule`), keeping
 * `ZERNIO_API_KEY` strictly server-side.
 */

export interface ZernioPlatformTarget {
  platform: 'twitter' | 'instagram';
  accountId: string;
  contentType: 'post' | 'thread' | 'carousel' | 'reel';
  text: string;
  threadReplies?: string[];
  mediaArtifacts?: string[];
  firstReplyNote?: string;
}

export interface ZernioPostRequest {
  endpoint: 'POST /v1/posts';
  scheduledFor: string;
  metadata: {
    brandId: string;
    brandName: string;
    packId: string;
  };
  targets: ZernioPlatformTarget[];
}

export interface CompleteWorkerBundle {
  render: WorkerRenderPayload;
  publish: ZernioPostRequest;
}

export interface PublishStatus {
  zernioConfigured: boolean;
  baseUrl: string;
}

export interface PublishScheduleResult {
  mode: 'zernio-live' | 'local-schedule-only';
  scheduledFor: string;
  payload: ZernioPostRequest;
  remotePostId?: string;
  dispatchedTargets: number;
  skippedTargets: number;
  warnings: string[];
}

export interface PublishLogEntry {
  id: number;
  packId: string;
  mode: string;
  scheduledFor: string;
  remotePostId: string | null;
  response: unknown;
  createdAt: string;
}

export interface PublishAdapter {
  mode: 'mock-schedule' | 'zernio-live';
  buildZernioPayload(
    pack: ContentPack,
    brand: BrandProfile,
    scheduledFor?: string,
  ): ZernioPostRequest;
  buildCompleteWorkerBundle(
    pack: ContentPack,
    brand: BrandProfile,
    scheduledFor?: string,
  ): CompleteWorkerBundle;
  getStatus(): Promise<PublishStatus>;
  scheduleViaServer(
    pack: ContentPack,
    brand: BrandProfile,
    scheduledFor?: string,
    options?: { dryRun?: boolean; acceptRisks?: boolean },
  ): Promise<PublishScheduleResult>;
  getPublishLogs(packId: string): Promise<PublishLogEntry[]>;
}

export function buildZernioPostPayload(
  pack: ContentPack,
  brand: BrandProfile,
  scheduledFor?: string,
): ZernioPostRequest {
  const defaultSchedule = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const targets: ZernioPlatformTarget[] = [];

  if (pack.xPost) {
    targets.push({
      platform: 'twitter',
      accountId: brand.socialAccounts.zernioXAccountId || '<CONNECT_ZERNIO_X_ACCOUNT_ID>',
      contentType: pack.xPost.thread.length > 0 ? 'thread' : 'post',
      text: pack.xPost.mainPost,
      threadReplies: pack.xPost.thread.length > 0 ? pack.xPost.thread : undefined,
      firstReplyNote: pack.xPost.bioOrReplyNote || undefined,
    });
  }

  if (pack.carousel) {
    targets.push({
      platform: 'instagram',
      accountId: brand.socialAccounts.zernioIgAccountId || '<CONNECT_ZERNIO_IG_ACCOUNT_ID>',
      contentType: 'carousel',
      text: pack.carousel.caption,
      mediaArtifacts: pack.carousel.slides.map(
        (s) => `slide-${String(s.slideNumber).padStart(2, '0')}.jpg`,
      ),
    });
  }

  if (pack.reels) {
    targets.push({
      platform: 'instagram',
      accountId: brand.socialAccounts.zernioIgAccountId || '<CONNECT_ZERNIO_IG_ACCOUNT_ID>',
      contentType: 'reel',
      text: pack.reels.caption,
      mediaArtifacts: ['reel-1080p.mp4'],
    });
  }

  return {
    endpoint: 'POST /v1/posts',
    scheduledFor: scheduledFor || pack.scheduledFor || defaultSchedule,
    metadata: {
      brandId: brand.id,
      brandName: brand.name,
      packId: pack.id,
    },
    targets,
  };
}

export class PublishRiskError extends Error {
  risks: PublishRisk[];
  constructor(message: string, risks: PublishRisk[]) {
    super(message);
    this.name = 'PublishRiskError';
    this.risks = risks;
  }
}

async function requestPublishJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = `Publish API error (${response.status})`;
    let risks: PublishRisk[] | undefined;
    try {
      const data = (await response.json()) as { error?: string; risks?: PublishRisk[] };
      if (data?.error) message = data.error;
      if (Array.isArray(data?.risks)) risks = data.risks;
    } catch {
      // ignore non-JSON body
    }
    if (response.status === 409 && risks) throw new PublishRiskError(message, risks);
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export const publishAdapter: PublishAdapter = {
  mode: 'zernio-live',
  buildZernioPayload: buildZernioPostPayload,
  buildCompleteWorkerBundle(pack, brand, scheduledFor) {
    return {
      render: buildWorkerRenderPayload(pack, brand),
      publish: buildZernioPostPayload(pack, brand, scheduledFor),
    };
  },
  async getStatus(): Promise<PublishStatus> {
    return requestPublishJson<PublishStatus>('/api/publish/status');
  },
  async scheduleViaServer(
    pack: ContentPack,
    brand: BrandProfile,
    scheduledFor?: string,
    options?: { dryRun?: boolean; acceptRisks?: boolean },
  ): Promise<PublishScheduleResult> {
    return requestPublishJson<PublishScheduleResult>('/api/publish/schedule', {
      method: 'POST',
      body: JSON.stringify({
        pack,
        brand,
        scheduledFor,
        dryRun: options?.dryRun ?? false,
        acceptRisks: options?.acceptRisks ?? false,
      }),
    });
  },
  async getPublishLogs(packId: string): Promise<PublishLogEntry[]> {
    return requestPublishJson<PublishLogEntry[]>(
      `/api/publish/logs/${encodeURIComponent(packId)}`,
    );
  },
};
