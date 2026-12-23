import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BrandProfile, ContentPack } from '../src/types/content.ts';
import {
  buildZernioPostPayload,
  type PublishScheduleResult,
  type PublishStatus,
  type ZernioPlatformTarget,
  type ZernioPostRequest,
} from '../src/services/publishAdapter.ts';
import type { CarouselRenderResult, ReelsRenderResult } from '../src/services/renderAdapter.ts';
import { evaluatePackGuardrails, MAX_X_CHARS } from '../src/utils/contentGuardrails.ts';
import type { ZernioCreatePostBody } from '../src/utils/publishPlan.ts';

const LEGACY_ZERNIO_BASE_URL = 'https://api.zernio.com';

export function getZernioStatus(): PublishStatus {
  const baseUrl = (process.env.ZERNIO_API_BASE_URL || LEGACY_ZERNIO_BASE_URL).replace(/\/+$/, '');
  return {
    zernioConfigured: Boolean(process.env.ZERNIO_API_KEY?.trim()),
    baseUrl,
  };
}

function isConnectedAccountId(accountId: string | undefined): boolean {
  if (!accountId) return false;
  const trimmed = accountId.trim();
  if (!trimmed) return false;
  return !trimmed.startsWith('<CONNECT_ZERNIO_');
}

export function hydratePayloadWithRenderedArtifacts(
  payload: ZernioPostRequest,
  artifacts?: {
    carousel?: CarouselRenderResult | null;
    reels?: ReelsRenderResult | null;
  },
): ZernioPostRequest {
  if (!artifacts) return payload;
  return {
    ...payload,
    targets: payload.targets.map((target) => {
      if (target.contentType === 'carousel' && artifacts.carousel?.files?.length) {
        return { ...target, mediaArtifacts: artifacts.carousel.files };
      }
      if (target.contentType === 'reel' && artifacts.reels?.outputFile) {
        return { ...target, mediaArtifacts: [artifacts.reels.outputFile] };
      }
      return target;
    }),
  };
}

export function splitConnectedTargets(targets: ZernioPlatformTarget[]): {
  connected: ZernioPlatformTarget[];
  skipped: ZernioPlatformTarget[];
} {
  const connected: ZernioPlatformTarget[] = [];
  const skipped: ZernioPlatformTarget[] = [];

  for (const target of targets) {
    if (isConnectedAccountId(target.accountId)) {
      connected.push(target);
    } else {
      skipped.push(target);
    }
  }

  return { connected, skipped };
}

export async function listZernioAccounts(
  fetchImpl: typeof fetch = fetch,
): Promise<{ accounts: unknown[] }> {
  const apiKey = process.env.ZERNIO_API_KEY?.trim();
  const { baseUrl } = getZernioStatus();
  if (!apiKey) {
    throw new Error('ZERNIO_API_KEY is not configured in .env.local.');
  }

  const response = await fetchImpl(`${baseUrl}/v1/accounts`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Zernio GET /v1/accounts failed (${response.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await response.json()) as { accounts?: unknown[] } | unknown[];
  if (Array.isArray(data)) {
    return { accounts: data };
  }
  return { accounts: Array.isArray(data.accounts) ? data.accounts : [] };
}

export async function publishToZernio(params: {
  pack: ContentPack;
  brand: BrandProfile;
  scheduledFor?: string;
  dryRun?: boolean;
  artifacts?: {
    carousel?: CarouselRenderResult | null;
    reels?: ReelsRenderResult | null;
  };
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<PublishScheduleResult> {
  const { pack, brand, scheduledFor, dryRun = false, artifacts } = params;
  const fetchImpl = params.fetchImpl ?? fetch;

  // Enforce Squadpost human-in-the-loop cost & quality guardrails before publishing
  const guardrails = evaluatePackGuardrails(pack, brand.forbiddenWords);
  if (pack.xPost && guardrails.hasLinkInMainXPost) {
    throw new Error(
      'Guardrail blocked X publish: external URL detected in main X post. Move links to bioOrReplyNote.',
    );
  }
  if (pack.xPost && guardrails.isXOverLimit) {
    throw new Error(
      `Guardrail blocked X publish: main X post exceeds ${MAX_X_CHARS} characters (${guardrails.xCharCount}/${MAX_X_CHARS}).`,
    );
  }
  if (pack.xPost && guardrails.xThreadOverLimitIndices.length > 0) {
    throw new Error(
      `Guardrail blocked X publish: thread reply #${guardrails.xThreadOverLimitIndices.join(', #')} exceeds ${MAX_X_CHARS} characters.`,
    );
  }
  if (guardrails.forbiddenMatches.length > 0) {
    const words = Array.from(new Set(guardrails.forbiddenMatches.map((m) => m.word))).join(', ');
    throw new Error(
      `Guardrail blocked publish: forbidden word(s) detected (${words}). Edit or sharpen copy before scheduling.`,
    );
  }

  const basePayload = hydratePayloadWithRenderedArtifacts(
    buildZernioPostPayload(pack, brand, scheduledFor),
    artifacts,
  );
  const { connected, skipped } = splitConnectedTargets(basePayload.targets);
  const warnings: string[] = [];

  if (skipped.length > 0) {
    const skippedNames = skipped.map((t) => `${t.platform}:${t.contentType}`).join(', ');
    warnings.push(
      `Skipped unconnected Zernio targets (${skippedNames}). Connect account IDs in Brand Manager.`,
    );
  }

  const apiKey = (params.apiKey ?? process.env.ZERNIO_API_KEY ?? '').trim();
  const baseUrl = (
    params.baseUrl ??
    process.env.ZERNIO_API_BASE_URL ??
    LEGACY_ZERNIO_BASE_URL
  ).replace(/\/+$/, '');

  if (dryRun || !apiKey || connected.length === 0) {
    if (!apiKey) {
      warnings.unshift('ZERNIO_API_KEY not configured — scheduled locally in SQLite only.');
    } else if (connected.length === 0) {
      warnings.unshift(
        'No connected Zernio account IDs for this brand — scheduled locally in SQLite only.',
      );
    }

    return {
      mode: 'local-schedule-only',
      scheduledFor: basePayload.scheduledFor,
      payload: basePayload,
      dispatchedTargets: 0,
      skippedTargets: skipped.length,
      warnings,
    };
  }

  const livePayload: ZernioPostRequest = {
    ...basePayload,
    targets: connected,
  };

  const response = await fetchImpl(`${baseUrl}/v1/posts`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      scheduledFor: livePayload.scheduledFor,
      metadata: livePayload.metadata,
      targets: livePayload.targets,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Zernio POST /v1/posts failed (${response.status}): ${errText.slice(0, 240)}`);
  }

  const remoteData = (await response.json().catch(() => ({}))) as {
    id?: string;
    postId?: string;
    data?: { id?: string };
  };
  const remotePostId = remoteData.id ?? remoteData.postId ?? remoteData.data?.id ?? undefined;

  return {
    mode: 'zernio-live',
    scheduledFor: livePayload.scheduledFor,
    payload: livePayload,
    remotePostId,
    dispatchedTargets: connected.length,
    skippedTargets: skipped.length,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Zernio API v2 client (docs read 2026-12-23: v1 is supported only until 2027-03-07).
// ---------------------------------------------------------------------------

export const DEFAULT_ZERNIO_BASE_URL = 'https://api.zernio.com/v2';
const REQUEST_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 300_000;
const MAX_ACCOUNT_PAGES = 20;

const MEDIA_CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
};

export class ZernioError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ZernioError';
    this.status = status;
    this.code = code;
  }
}

export interface ZernioAccount {
  id: string;
  platform: string;
  username: string;
  displayName: string | null;
  status: string;
}

export interface ZernioPostLeg {
  platform: string;
  accountId: string;
  status: string;
  platformPostUrl: string | null;
  error: string | null;
}

export interface ZernioPost {
  id: string;
  status: string;
  platforms: ZernioPostLeg[];
}

export type ZernioClient = ReturnType<typeof createZernioClient>;

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function toPost(data: Record<string, unknown>): ZernioPost {
  const legs = Array.isArray(data.platforms) ? (data.platforms as Array<Record<string, unknown>>) : [];
  return {
    id: str(data.id) || str(data._id),
    status: str(data.status),
    platforms: legs.map((leg) => {
      const error = leg.error as { message?: unknown } | string | null | undefined;
      return {
        platform: str(leg.platform),
        accountId: str(leg.accountId),
        status: str(leg.status),
        platformPostUrl: str(leg.platformPostUrl) || null,
        error: typeof error === 'string' ? error : str(error?.message) || null,
      };
    }),
  };
}

export function createZernioClient(options: {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  uploadTimeoutMs?: number;
}) {
  const baseUrl = (options.baseUrl ?? DEFAULT_ZERNIO_BASE_URL).replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const uploadTimeoutMs = options.uploadTimeoutMs ?? UPLOAD_TIMEOUT_MS;

  async function send(url: string, init: RequestInit, ms: number): Promise<Response> {
    try {
      return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(ms) });
    } catch (err) {
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        throw new ZernioError(0, 'timeout', `Zernio did not answer within ${Math.round(ms / 1000)} s.`);
      }
      throw new ZernioError(0, 'network_error', err instanceof Error ? err.message : 'Network error calling Zernio.');
    }
  }

  async function request(method: string, apiPath: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await send(
      `${baseUrl}${apiPath}`,
      {
        method,
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      },
      timeoutMs,
    );
    const text = await res.text().catch(() => '');
    let data: Record<string, unknown> = {};
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      data = {};
    }
    if (!res.ok) {
      const error = (data.error ?? {}) as { code?: unknown; message?: unknown };
      throw new ZernioError(
        res.status,
        str(error.code) || `http_${res.status}`,
        `Zernio ${method} ${apiPath} failed (${res.status}): ${str(error.message) || text.slice(0, 240)}`,
      );
    }
    return data;
  }

  return {
    async listAccounts(): Promise<ZernioAccount[]> {
      const accounts: ZernioAccount[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < MAX_ACCOUNT_PAGES; page += 1) {
        const query = `limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
        const data = await request('GET', `/accounts?${query}`);
        for (const item of Array.isArray(data.data) ? (data.data as Array<Record<string, unknown>>) : []) {
          accounts.push({
            id: str(item.id),
            platform: str(item.platform),
            username: str(item.username),
            displayName: str(item.displayName) || null,
            status: str(item.status),
          });
        }
        const pagination = (data.pagination ?? {}) as { nextCursor?: unknown; hasMore?: unknown };
        cursor = str(pagination.nextCursor) || null;
        if (!cursor || pagination.hasMore === false) break;
      }
      return accounts;
    },

    // Presigned flow: create the upload, PUT the bytes, then complete it to get the public url.
    async uploadMedia(absPath: string): Promise<string> {
      const filename = path.basename(absPath);
      const contentType = MEDIA_CONTENT_TYPES[path.extname(filename).toLowerCase()];
      if (!contentType) throw new Error(`Unsupported media type for Zernio upload: ${filename}`);
      const bytes = fs.readFileSync(absPath);
      const created = await request(
        'POST',
        '/media/uploads',
        { filename, contentType, size: bytes.byteLength },
        { 'Idempotency-Key': randomUUID() },
      );
      const uploadUrl = str(created.uploadUrl);
      const uploadId = str(created.id);
      if (!uploadUrl || !uploadId) throw new ZernioError(0, 'invalid_response', 'Zernio did not return an upload URL.');
      const put = await send(uploadUrl, { method: 'PUT', headers: { 'Content-Type': contentType }, body: bytes }, uploadTimeoutMs);
      if (!put.ok) throw new ZernioError(put.status, 'upload_failed', `Uploading ${filename} to Zernio failed (${put.status}).`);
      const completed = await request('POST', `/media/uploads/${encodeURIComponent(uploadId)}/complete`);
      const url = str(completed.url) || str(created.url);
      if (!url) throw new ZernioError(0, 'invalid_response', 'Zernio did not return a media URL.');
      return url;
    },

    // The key is a hash of the body: retrying the same post repeats the key, and Zernio answers with the first post.
    async createPost(body: ZernioCreatePostBody): Promise<ZernioPost> {
      const idempotencyKey = createHash('sha256').update(JSON.stringify(body)).digest('hex');
      return toPost(await request('POST', '/posts', body, { 'Idempotency-Key': idempotencyKey }));
    },

    async getPost(postId: string): Promise<ZernioPost> {
      return toPost(await request('GET', `/posts/${encodeURIComponent(postId)}`));
    },

    async deletePost(postId: string): Promise<void> {
      try {
        await request('DELETE', `/posts/${encodeURIComponent(postId)}`);
      } catch (err) {
        if (err instanceof ZernioError && err.status === 404) return;
        throw err;
      }
    },
  };
}
