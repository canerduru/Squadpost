import type { ContentPack } from '../types/content';
import { packsInScope, type BrandScope } from './brandScope';
import { packPublishTime } from './posting';
import { dayKey } from './todayView';

const ms = (iso: string) => new Date(iso).getTime();

// Packs with no date yet: approved ones are ready to plan, so they come before drafts.
export function unplannedPacks(packs: ContentPack[], scope: BrandScope): ContentPack[] {
  const byWaiting = (a: ContentPack, b: ContentPack) => ms(a.updatedAt) - ms(b.updatedAt);
  const scoped = packsInScope(packs, scope);
  return [
    ...scoped.filter((p) => p.status === 'approved').sort(byWaiting),
    ...scoped.filter((p) => p.status === 'draft').sort(byWaiting),
  ];
}

export interface MonthSummary {
  posted: number;
  scheduled: number;
  approved: number;
  drafts: number;
}

// Posted and planned packs count in the month they go out; approved packs and drafts have no date, so all of them count.
export function monthSummary(packs: ContentPack[], scope: BrandScope, month: Date): MonthSummary {
  const inMonth = (pack: ContentPack) => {
    const at = packPublishTime(pack);
    if (!at) return false;
    const d = new Date(at);
    return d.getFullYear() === month.getFullYear() && d.getMonth() === month.getMonth();
  };
  const scoped = packsInScope(packs, scope);
  return {
    posted: scoped.filter((p) => p.status === 'posted' && inMonth(p)).length,
    scheduled: scoped.filter((p) => p.status === 'scheduled' && inMonth(p)).length,
    approved: scoped.filter((p) => p.status === 'approved').length,
    drafts: scoped.filter((p) => p.status === 'draft').length,
  };
}

// One flag per 7-day row of the grid, so empty weeks can be drawn shorter.
export function weeksWithPacks(days: Date[], dayKeysWithPacks: Set<string>): boolean[] {
  const weeks: boolean[] = [];
  for (let i = 0; i < days.length; i += 7) {
    weeks.push(days.slice(i, i + 7).some((d) => dayKeysWithPacks.has(dayKey(d))));
  }
  return weeks;
}
