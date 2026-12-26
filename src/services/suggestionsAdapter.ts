import type { DailySuggestionSet, DailySuggestionStatus } from '../types/content';
import { call } from './discoverAdapter';

export const suggestionsAdapter = {
  draftAudience: (brandId: string, url?: string) =>
    call<{ summary: string; siteUsed: boolean }>(`/api/brands/${encodeURIComponent(brandId)}/audience-draft`, { method: 'POST', body: url ? { url } : {} }),
  listDaily: () => call<{ sets: DailySuggestionSet[] }>('/api/suggestions/daily'),
  generateDaily: (brandIds?: string[]) =>
    call<{ sets: DailySuggestionSet[]; failed: Array<{ brandId: string; code: string }> }>('/api/suggestions/daily', {
      method: 'POST',
      body: brandIds ? { brandIds } : {},
    }),
  setStatus: (brandId: string, itemId: string, status: Exclude<DailySuggestionStatus, 'open'>) =>
    call<DailySuggestionSet>(`/api/suggestions/daily/${encodeURIComponent(brandId)}/${encodeURIComponent(itemId)}`, { method: 'PATCH', body: { status } }),
};
