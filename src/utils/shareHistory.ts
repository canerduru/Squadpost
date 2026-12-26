import type { ContentPack, PlanEntry, PlanPlatform } from '../types/content';
import type { BrandScope } from './brandScope';
import { entryTime } from './planEntries';
import { isHttpUrl, packPublishTime } from './posting';

export interface HistoryRow {
  kind: 'pack' | 'entry';
  id: string;
  brandId: string;
  title: string;
  at: string;
  platforms: PlanPlatform[];
  links: string[];
}

// Posted packs and posted plan entries in one list, newest first; from/to are local YYYY-MM-DD days.
export function buildHistory(
  packs: ContentPack[],
  entries: PlanEntry[],
  filter: { scope: BrandScope; from?: string; to?: string },
): HistoryRow[] {
  const lo = filter.from ? new Date(`${filter.from}T00:00:00`).getTime() : -Infinity;
  const hi = filter.to ? new Date(`${filter.to}T23:59:59.999`).getTime() : Infinity;
  const inScope = (brandId: string) => filter.scope === 'all' || filter.scope === brandId;
  const rows: HistoryRow[] = [];
  for (const p of packs) {
    const at = p.status === 'posted' ? packPublishTime(p) : undefined;
    if (!at || !inScope(p.brandId)) continue;
    const platforms: PlanPlatform[] = [];
    if (p.xPost) platforms.push('x');
    if (p.carousel) platforms.push('carousel');
    if (p.reels) platforms.push('reels');
    const links = Object.values(p.postedLinks ?? {}).filter((url): url is string => Boolean(url && isHttpUrl(url)));
    rows.push({ kind: 'pack', id: p.id, brandId: p.brandId, title: p.title, at, platforms, links });
  }
  for (const e of entries) {
    const at = e.status === 'posted' ? entryTime(e) : undefined;
    if (!at || !inScope(e.brandId)) continue;
    const links = e.link && isHttpUrl(e.link) ? [e.link] : [];
    rows.push({ kind: 'entry', id: e.id, brandId: e.brandId, title: e.title, at, platforms: [e.platform], links });
  }
  return rows
    .filter((r) => {
      const t = Date.parse(r.at);
      return t >= lo && t <= hi;
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
