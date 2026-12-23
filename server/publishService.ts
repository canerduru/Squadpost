import { createHash } from 'node:crypto';
import fs from 'node:fs';
import type { BrandProfile, ContentPack } from '../src/types/content.ts';
import { evaluatePackGuardrails, MAX_X_CHARS } from '../src/utils/contentGuardrails.ts';
import { toZernioBody, type PlannedPost, type PublishTarget } from '../src/utils/publishPlan.ts';
import type { BrandDb, RemotePostStatus } from './db.ts';
import { resolveInsideRenders } from './renderWorker.ts';
import { ZernioError, type ZernioClient, type ZernioPost } from './zernioService.ts';

export interface TargetResult {
  target: PublishTarget;
  ok: boolean;
  remoteId?: string;
  status?: RemotePostStatus;
  code?: string;
  error?: string;
}

// The hard guardrails still apply after the founder accepts publish risks.
export function checkHardGuardrails(pack: ContentPack, brand: BrandProfile, targets: PublishTarget[]): string | null {
  const report = evaluatePackGuardrails(pack, brand.forbiddenWords);
  if (pack.xPost && targets.includes('x')) {
    if (report.hasLinkInMainXPost) {
      return 'Guardrail blocked X publish: external URL detected in main X post. Move links to bioOrReplyNote.';
    }
    if (report.isXOverLimit) {
      return `Guardrail blocked X publish: main X post exceeds ${MAX_X_CHARS} characters (${report.xCharCount}/${MAX_X_CHARS}).`;
    }
    if (report.xThreadOverLimitIndices.length > 0) {
      return `Guardrail blocked X publish: thread reply #${report.xThreadOverLimitIndices.join(', #')} exceeds ${MAX_X_CHARS} characters.`;
    }
  }
  const words = [...new Set(report.forbiddenMatches.filter((m) => targets.includes(m.platform)).map((m) => m.word))];
  if (words.length > 0) {
    return `Guardrail blocked publish: forbidden word(s) detected (${words.join(', ')}). Edit or sharpen copy before scheduling.`;
  }
  return null;
}

export function localRemoteStatus(post: ZernioPost): RemotePostStatus {
  const status = post.platforms[0]?.status ?? post.status;
  if (status === 'published') return 'published';
  if (status === 'failed' || post.status === 'failed') return 'failed';
  if (status === 'cancelled') return 'cancelled';
  return 'scheduled';
}

class PublishStepError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

async function uploadedUrl(db: BrandDb, client: ZernioClient, rootDir: string, mediaPath: string): Promise<string> {
  const absPath = resolveInsideRenders(rootDir, mediaPath);
  if (!absPath || !fs.existsSync(absPath)) {
    throw new PublishStepError('render_missing', `Rendered file not found: ${mediaPath}`);
  }
  const sha256 = createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
  const cached = db.getUploadedMediaUrl(sha256);
  if (cached) return cached;
  const url = await client.uploadMedia(absPath);
  db.saveUploadedMediaUrl(sha256, url);
  return url;
}

// One provider post per planned post; a failure on one target does not stop the others.
export async function dispatchPosts(params: {
  db: BrandDb;
  client: ZernioClient;
  rootDir: string;
  packId: string;
  brandId: string;
  posts: PlannedPost[];
  scheduledFor: string;
}): Promise<TargetResult[]> {
  const { db, client, rootDir, packId, brandId, scheduledFor } = params;
  const results: TargetResult[] = [];
  for (const post of params.posts) {
    try {
      const urls: string[] = [];
      for (const media of post.media) urls.push(await uploadedUrl(db, client, rootDir, media.path));
      const created = await client.createPost(toZernioBody(post, urls, { packId, brandId, scheduledFor }));
      if (!created.id) throw new PublishStepError('invalid_response', 'Zernio did not return a post id.');
      const status = localRemoteStatus(created);
      db.saveRemotePost({ packId, target: post.target, remoteId: created.id, status, scheduledFor });
      results.push({ target: post.target, ok: true, remoteId: created.id, status });
    } catch (err) {
      results.push({
        target: post.target,
        ok: false,
        code: err instanceof ZernioError || err instanceof PublishStepError ? err.code : 'publish_error',
        error: err instanceof Error ? err.message : 'Publishing failed.',
      });
    }
  }
  return results;
}

// Throws on the first cancel that fails, so the caller can refuse the change while the post is still live.
export async function cancelScheduledRemotePosts(db: BrandDb, client: ZernioClient, packId: string): Promise<void> {
  for (const row of db.listRemotePosts(packId).filter((r) => r.status === 'scheduled')) {
    await client.deletePost(row.remoteId);
    db.saveRemotePost({ ...row, status: 'cancelled' });
  }
}

// Mirrors Zernio's outcome into SQLite. A pack becomes 'posted' once every post sent to Zernio is published
// (cancelled ones from an earlier schedule do not count; formats left out are posted by hand).
// Post URLs fill empty link fields only, so links the founder typed stay.
export async function syncRemotePosts(db: BrandDb, client: ZernioClient): Promise<string[]> {
  const touched = new Set<string>();
  for (const row of db.listRemotePosts().filter((r) => r.status === 'scheduled')) {
    let post: ZernioPost;
    try {
      post = await client.getPost(row.remoteId);
    } catch (err) {
      if (err instanceof ZernioError && err.status === 404) {
        db.saveRemotePost({ ...row, status: 'cancelled' });
        touched.add(row.packId);
      }
      continue;
    }
    const status = localRemoteStatus(post);
    const leg = post.platforms[0];
    const postUrl = leg?.platformPostUrl ?? row.postUrl;
    const error = status === 'failed' ? (leg?.error ?? 'Publishing failed on the platform.') : null;
    if (status !== row.status || postUrl !== row.postUrl || error !== row.error) {
      db.saveRemotePost({ ...row, status, postUrl, error });
      touched.add(row.packId);
    }
  }

  for (const packId of touched) {
    const pack = db.getPack(packId);
    if (!pack || pack.status !== 'scheduled') continue;
    const rows = db.listRemotePosts(packId);
    const links = { ...pack.postedLinks };
    let filled = false;
    for (const row of rows) {
      if (row.status === 'published' && row.postUrl && !links[row.target]?.trim()) {
        links[row.target] = row.postUrl;
        filled = true;
      }
    }
    if (filled) db.savePack({ ...pack, postedLinks: links });
    const sent = rows.filter((row) => row.status !== 'cancelled');
    if (sent.length > 0 && sent.every((row) => row.status === 'published')) db.updatePackStatus(packId, 'posted');
  }
  return [...touched];
}
