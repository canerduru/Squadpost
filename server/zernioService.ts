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

const DEFAULT_ZERNIO_BASE_URL = 'https://api.zernio.com';

export function getZernioStatus(): PublishStatus {
  const baseUrl = (process.env.ZERNIO_API_BASE_URL || DEFAULT_ZERNIO_BASE_URL).replace(/\/+$/, '');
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
    DEFAULT_ZERNIO_BASE_URL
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
