import type { BrandProfile } from '../types/content';

// Brand Manager saves on blur and on explicit actions; a draft differing from the last committed one is unsaved typing.
export function isBrandDraftDirty(draft: BrandProfile | null, committed: BrandProfile | null): boolean {
  return Boolean(draft && committed) && JSON.stringify(draft) !== JSON.stringify(committed);
}
