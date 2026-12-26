import type { BrandProfile, ContentPack, PlanEntry, QueueStatus } from '../types/content';

/**
 * StorageService — Local-First SQLite Persistence Adapter
 *
 * Talks to the local Express API backed by SQLite WAL (`data/queue.db`).
 * Every method returns a Promise matching StorageAdapter so React components
 * remain decoupled from the underlying storage engine.
 */

export interface StorageAdapter {
  listBrands(): Promise<BrandProfile[]>;
  saveBrand(brand: BrandProfile): Promise<BrandProfile>;
  deleteBrand(brandId: string): Promise<void>;
  getActiveBrandId(): Promise<string | null>;
  setActiveBrandId(brandId: string): Promise<void>;
  listPacks(): Promise<ContentPack[]>;
  createPack(pack: ContentPack): Promise<ContentPack>;
  savePack(pack: ContentPack, options?: { keepalive?: boolean }): Promise<ContentPack>;
  updatePackStatus(packId: string, status: QueueStatus, scheduledFor?: string): Promise<ContentPack | null>;
  deletePack(packId: string): Promise<void>;
  resetDemoData(): Promise<{ brands: BrandProfile[]; packs: ContentPack[] }>;
  listPlanEntries(): Promise<PlanEntry[]>;
  createPlanEntry(entry: Partial<PlanEntry>): Promise<PlanEntry>;
  updatePlanEntry(entry: PlanEntry): Promise<PlanEntry>;
  deletePlanEntry(id: string): Promise<void>;
  getNotificationReads(): Promise<string[]>;
  markNotificationsRead(keys: string[]): Promise<string[]>;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let errorMessage = `Storage API error (${response.status})`;
    let code: string | undefined;
    try {
      const payload = (await response.json()) as { error?: string; code?: string };
      if (payload?.error) errorMessage = payload.error;
      code = payload?.code;
    } catch {
      // ignore non-JSON error body
    }
    // The code (e.g. remote_cancel_failed) lets the UI show a translated message.
    throw Object.assign(new Error(errorMessage), { code, status: response.status });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const storageService: StorageAdapter = {
  async listBrands(): Promise<BrandProfile[]> {
    return requestJson<BrandProfile[]>('/api/brands');
  },

  async saveBrand(brand: BrandProfile): Promise<BrandProfile> {
    return requestJson<BrandProfile>(`/api/brands/${encodeURIComponent(brand.id)}`, {
      method: 'PUT',
      body: JSON.stringify(brand),
    });
  },

  async deleteBrand(brandId: string): Promise<void> {
    await requestJson<void>(`/api/brands/${encodeURIComponent(brandId)}`, {
      method: 'DELETE',
    });
  },

  async getActiveBrandId(): Promise<string | null> {
    const data = await requestJson<{ activeBrandId: string | null }>(
      '/api/workspace/active-brand',
    );
    return data.activeBrandId;
  },

  async setActiveBrandId(brandId: string): Promise<void> {
    await requestJson<{ activeBrandId: string }>('/api/workspace/active-brand', {
      method: 'PUT',
      body: JSON.stringify({ brandId }),
    });
  },

  async listPacks(): Promise<ContentPack[]> {
    return requestJson<ContentPack[]>('/api/packs');
  },

  async createPack(pack: ContentPack): Promise<ContentPack> {
    return requestJson<ContentPack>('/api/packs', {
      method: 'POST',
      body: JSON.stringify(pack),
    });
  },

  async savePack(pack: ContentPack, options?: { keepalive?: boolean }): Promise<ContentPack> {
    return requestJson<ContentPack>(`/api/packs/${encodeURIComponent(pack.id)}`, {
      method: 'PUT',
      body: JSON.stringify(pack),
      keepalive: options?.keepalive,
    });
  },

  async updatePackStatus(
    packId: string,
    status: QueueStatus,
    scheduledFor?: string,
  ): Promise<ContentPack | null> {
    try {
      return await requestJson<ContentPack>(`/api/packs/${encodeURIComponent(packId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, scheduledFor }),
      });
    } catch (err) {
      if ((err as { status?: number }).status === 404) return null;
      throw err;
    }
  },

  async deletePack(packId: string): Promise<void> {
    await requestJson<void>(`/api/packs/${encodeURIComponent(packId)}`, {
      method: 'DELETE',
    });
  },

  async resetDemoData(): Promise<{ brands: BrandProfile[]; packs: ContentPack[] }> {
    return requestJson<{ brands: BrandProfile[]; packs: ContentPack[] }>(
      '/api/workspace/reset-demo',
      { method: 'POST' },
    );
  },

  async listPlanEntries(): Promise<PlanEntry[]> {
    return requestJson<PlanEntry[]>('/api/plan-entries');
  },

  async createPlanEntry(entry: Partial<PlanEntry>): Promise<PlanEntry> {
    return requestJson<PlanEntry>('/api/plan-entries', { method: 'POST', body: JSON.stringify(entry) });
  },

  async updatePlanEntry(entry: PlanEntry): Promise<PlanEntry> {
    return requestJson<PlanEntry>(`/api/plan-entries/${encodeURIComponent(entry.id)}`, {
      method: 'PUT',
      body: JSON.stringify(entry),
    });
  },

  async deletePlanEntry(id: string): Promise<void> {
    await requestJson<void>(`/api/plan-entries/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getNotificationReads(): Promise<string[]> {
    return (await requestJson<{ keys: string[] }>('/api/notifications/reads')).keys;
  },

  async markNotificationsRead(keys: string[]): Promise<string[]> {
    return (await requestJson<{ keys: string[] }>('/api/notifications/reads', { method: 'POST', body: JSON.stringify({ keys }) })).keys;
  },
};
