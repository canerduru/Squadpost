import type { BrandProfile, ContentPack } from '../types/content';
import { buildWorkerRenderPayload, type WorkerRenderPayload } from './renderAdapter';
import type { PublishRisk } from '../utils/publishRisk';
import {
  buildPublishPlan,
  type PlanProblem,
  type PublishPlan,
  type PublishTarget,
  type ZernioCreatePostBody,
} from '../utils/publishPlan';

/**
 * PublishAdapter: client bridge to the local server's /api/publish/* routes.
 * The server talks to Zernio (API v2) only when ZERNIO_API_KEY is set; the key never reaches the browser.
 */

export interface CompleteWorkerBundle {
  render: WorkerRenderPayload;
  publish: PublishPlan;
}

export interface PublishStatus {
  zernioConfigured: boolean;
  baseUrl: string;
}

export interface PublishTargetResult {
  target: PublishTarget;
  ok: boolean;
  remoteId?: string;
  status?: RemotePostView['status'];
  code?: string;
  error?: string;
}

export interface PublishScheduleResult {
  mode: 'zernio-live' | 'local-schedule-only';
  scheduledFor: string;
  dispatchedTargets: number;
  skippedTargets: number;
  warnings: string[];
  results: PublishTargetResult[];
}

export interface PublishPreview {
  mode: 'dry-run';
  live: boolean;
  scheduledFor: string;
  bodies: ZernioCreatePostBody[];
  problems: PlanProblem[];
  warnings: string[];
  risks: PublishRisk[];
  guardrailError: string | null;
}

export interface RemotePostView {
  packId: string;
  target: PublishTarget;
  remoteId: string;
  status: 'scheduled' | 'published' | 'failed' | 'cancelled';
  scheduledFor: string;
  postUrl: string | null;
  error: string | null;
  updatedAt: string;
}

export interface ZernioAccountView {
  id: string;
  platform: string;
  username: string;
  displayName: string | null;
  status: string;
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
  buildCompleteWorkerBundle(pack: ContentPack, brand: BrandProfile): CompleteWorkerBundle;
  getStatus(): Promise<PublishStatus>;
  scheduleViaServer(
    pack: ContentPack,
    scheduledFor?: string,
    options?: { acceptRisks?: boolean; targets?: PublishTarget[] },
  ): Promise<PublishScheduleResult>;
  previewViaServer(pack: ContentPack, scheduledFor?: string, targets?: PublishTarget[]): Promise<PublishPreview>;
  getPublishLogs(packId: string): Promise<PublishLogEntry[]>;
  getRemotePosts(packId: string): Promise<RemotePostView[]>;
  listAccounts(): Promise<ZernioAccountView[]>;
  syncRemote(): Promise<ContentPack[]>;
}

export class PublishRiskError extends Error {
  risks: PublishRisk[];
  constructor(message: string, risks: PublishRisk[]) {
    super(message);
    this.name = 'PublishRiskError';
    this.risks = risks;
  }
}

// Carries the server's error code (e.g. pack_not_approved, render_missing) for translated UI messages.
export class PublishRequestError extends Error {
  code?: string;
  problems?: PlanProblem[];
  results?: PublishTargetResult[];
  constructor(message: string, data: { code?: string; problems?: PlanProblem[]; results?: PublishTargetResult[] }) {
    super(message);
    this.name = 'PublishRequestError';
    this.code = data.code;
    this.problems = data.problems;
    this.results = data.results;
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
    let data: {
      error?: string;
      code?: string;
      risks?: PublishRisk[];
      problems?: PlanProblem[];
      results?: PublishTargetResult[];
    } = {};
    try {
      data = (await response.json()) as typeof data;
    } catch {
      // ignore non-JSON body
    }
    const message = data.error || `Publish API error (${response.status})`;
    if (response.status === 409 && Array.isArray(data.risks)) throw new PublishRiskError(message, data.risks);
    throw new PublishRequestError(message, { code: data.code, problems: data.problems, results: data.results });
  }

  return (await response.json()) as T;
}

export const publishAdapter: PublishAdapter = {
  mode: 'zernio-live',
  // Without render artifacts the plan lists the posts and flags missing renders; the server plan uses SQLite's.
  buildCompleteWorkerBundle(pack, brand) {
    return {
      render: buildWorkerRenderPayload(pack, brand),
      publish: buildPublishPlan(pack, brand, {}),
    };
  },
  async getStatus(): Promise<PublishStatus> {
    return requestPublishJson<PublishStatus>('/api/publish/status');
  },
  async scheduleViaServer(pack, scheduledFor, options) {
    return requestPublishJson<PublishScheduleResult>('/api/publish/schedule', {
      method: 'POST',
      body: JSON.stringify({
        packId: pack.id,
        pack,
        scheduledFor,
        acceptRisks: options?.acceptRisks ?? false,
        targets: options?.targets,
      }),
    });
  },
  async previewViaServer(pack, scheduledFor, targets) {
    return requestPublishJson<PublishPreview>('/api/publish/schedule', {
      method: 'POST',
      body: JSON.stringify({ packId: pack.id, pack, scheduledFor, targets, dryRun: true }),
    });
  },
  async getPublishLogs(packId: string): Promise<PublishLogEntry[]> {
    return requestPublishJson<PublishLogEntry[]>(`/api/publish/logs/${encodeURIComponent(packId)}`);
  },
  async getRemotePosts(packId: string): Promise<RemotePostView[]> {
    return requestPublishJson<RemotePostView[]>(`/api/publish/remote/${encodeURIComponent(packId)}`);
  },
  async listAccounts(): Promise<ZernioAccountView[]> {
    const data = await requestPublishJson<{ accounts: ZernioAccountView[] }>('/api/publish/accounts');
    return data.accounts;
  },
  async syncRemote(): Promise<ContentPack[]> {
    const data = await requestPublishJson<{ packs: ContentPack[] }>('/api/publish/sync', { method: 'POST' });
    return data.packs;
  },
};
