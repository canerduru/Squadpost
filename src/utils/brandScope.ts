import type { ContentPack } from '../types/content';

// 'all' or a brand id: what Today, the queue, the calendar and the map show.
export type BrandScope = string;

export function packsInScope<T extends Pick<ContentPack, 'brandId'>>(packs: T[], scope: BrandScope): T[] {
  return scope === 'all' ? packs : packs.filter((pack) => pack.brandId === scope);
}

export function scopeAfterBrandChange(scope: BrandScope, brandId: string): BrandScope {
  return scope === 'all' ? 'all' : brandId;
}

export function scopeForOpenedPack(scope: BrandScope, packBrandId: string): BrandScope {
  return scope === 'all' || scope === packBrandId ? scope : 'all';
}

export function draftCountsByBrand(packs: Pick<ContentPack, 'brandId' | 'status'>[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const pack of packs) if (pack.status === 'draft') counts[pack.brandId] = (counts[pack.brandId] ?? 0) + 1;
  return counts;
}

// The picker keeps only its mode in localStorage; the brand itself is the server's active brand,
// so the stored data keeps its old meaning and an older build simply ignores the mode.
export const BRAND_SCOPE_STORAGE_KEY = 'squadpost.v1.brandScope';

export function scopeFromStorage(
  storedMode: string | null,
  activeBrandId: string | null,
  brands: Array<{ id: string }>,
): BrandScope {
  return storedMode === 'brand' && activeBrandId && brands.some((b) => b.id === activeBrandId) ? activeBrandId : 'all';
}

export function scopeStorageValue(scope: BrandScope): 'all' | 'brand' {
  return scope === 'all' ? 'all' : 'brand';
}
