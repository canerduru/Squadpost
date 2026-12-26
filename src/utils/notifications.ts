import type { ContentPack, PlanEntry } from '../types/content';

export type NotificationKind = 'due' | 'overdue' | 'outlier' | 'suggestions';

export interface AppNotification {
  key: string;
  kind: NotificationKind;
  brandId: string;
  at: string;
  title: string;
  target: { packId?: string; entryId?: string; section?: 'discover' | 'today' };
  read: boolean;
}

export interface OutlierAlertLite {
  brandId: string;
  videoId: string;
  title: string;
  foundAt: string;
}

export interface SuggestionsReadyLite {
  brandId: string;
  day: string;
  count: number;
  createdAt: string;
}

export const DUE_WINDOW_MS = 60 * 60 * 1000;
const OVERDUE_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;

// Computed from the data on every tick; only the keys of read notifications are stored.
// A key holds the planned time, so a moved time shows up again as unread.
export function buildNotifications(
  input: {
    packs: ContentPack[];
    entries: PlanEntry[];
    reads: string[];
    alerts?: OutlierAlertLite[];
    suggestions?: SuggestionsReadyLite[];
  },
  now: Date,
): AppNotification[] {
  const t = now.getTime();
  const out: Omit<AppNotification, 'read'>[] = [];
  const timed = (
    kind: 'pack' | 'entry',
    id: string,
    brandId: string,
    title: string,
    at: string | undefined,
    target: AppNotification['target'],
  ) => {
    const ms = at ? Date.parse(at) : Number.NaN;
    if (Number.isNaN(ms) || ms > t || t - ms > OVERDUE_LOOKBACK_MS) return;
    const state = t - ms < DUE_WINDOW_MS ? 'due' : 'overdue';
    out.push({ key: `${state}:${kind}:${id}:${at}`, kind: state, brandId, at: at!, title, target });
  };
  for (const p of input.packs) {
    if (p.status === 'scheduled') timed('pack', p.id, p.brandId, p.title, p.scheduledFor, { packId: p.id });
  }
  for (const e of input.entries) {
    if (e.status === 'planned') timed('entry', e.id, e.brandId, e.title, e.plannedFor, { entryId: e.id });
  }
  for (const a of input.alerts ?? []) {
    out.push({ key: `outlier:${a.brandId}:${a.videoId}`, kind: 'outlier', brandId: a.brandId, at: a.foundAt, title: a.title, target: { section: 'discover' } });
  }
  for (const s of input.suggestions ?? []) {
    if (s.count > 0) {
      out.push({ key: `suggestions:${s.brandId}:${s.day}`, kind: 'suggestions', brandId: s.brandId, at: s.createdAt, title: '', target: { section: 'today' } });
    }
  }
  const read = new Set(input.reads);
  return out.map((n) => ({ ...n, read: read.has(n.key) })).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export const unreadCount = (list: AppNotification[]) => list.filter((n) => !n.read).length;

// The browser notification shows only fresh things; overdue ones wait in the bell list.
export function browserNotifyCandidates(list: AppNotification[], shown: Set<string>): AppNotification[] {
  return list.filter((n) => !n.read && n.kind !== 'overdue' && !shown.has(n.key));
}
