import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PublishStatus } from '../src/services/publishAdapter.ts';
import type { ZernioCreatePostBody } from '../src/utils/publishPlan.ts';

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

function envBaseUrl(): string {
  return (process.env.ZERNIO_API_BASE_URL?.trim() || DEFAULT_ZERNIO_BASE_URL).replace(/\/+$/, '');
}

export function getZernioStatus(): PublishStatus {
  return { zernioConfigured: Boolean(process.env.ZERNIO_API_KEY?.trim()), baseUrl: envBaseUrl() };
}

// Without ZERNIO_API_KEY there is no client and scheduling stays local (SQLite only).
export function zernioClientFromEnv(): ZernioClient | null {
  const apiKey = process.env.ZERNIO_API_KEY?.trim();
  return apiKey ? createZernioClient({ apiKey, baseUrl: envBaseUrl() }) : null;
}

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
