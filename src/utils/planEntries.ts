import type { PlanEntry, PlanEntrySource, PlanEntryStatus, PlanPlatform } from '../types/content';
import { isHttpUrl, MAX_POSTED_LINK_LENGTH } from './posting';

export const PLAN_PLATFORMS: PlanPlatform[] = ['x', 'carousel', 'reels', 'other'];
const STATUSES: PlanEntryStatus[] = ['planned', 'posted', 'skipped'];
const SOURCES: PlanEntrySource[] = ['plan', 'log', 'suggestion'];
export const MAX_ENTRY_TITLE = 200;
export const MAX_ENTRY_NOTE = 2000;

export type PlanEntryError =
  | 'brand_missing'
  | 'invalid_platform'
  | 'invalid_status'
  | 'invalid_source'
  | 'title_missing'
  | 'title_too_long'
  | 'note_too_long'
  | 'invalid_link'
  | 'invalid_time';

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const iso = (v: unknown) => {
  const s = str(v);
  return s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : undefined;
};

// Entries come from the founder's form; the server and the client both check every field here.
export function sanitizePlanEntry(raw: unknown, now: string): { entry: PlanEntry } | { error: PlanEntryError } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const brandId = str(r.brandId);
  if (!brandId) return { error: 'brand_missing' };
  const platform = r.platform as PlanPlatform;
  if (!PLAN_PLATFORMS.includes(platform)) return { error: 'invalid_platform' };
  const status = r.status as PlanEntryStatus;
  if (!STATUSES.includes(status)) return { error: 'invalid_status' };
  const source = (r.source ?? 'plan') as PlanEntrySource;
  if (!SOURCES.includes(source)) return { error: 'invalid_source' };
  const title = str(r.title);
  if (!title) return { error: 'title_missing' };
  if (title.length > MAX_ENTRY_TITLE) return { error: 'title_too_long' };
  const note = str(r.note);
  if (note.length > MAX_ENTRY_NOTE) return { error: 'note_too_long' };
  const link = str(r.link);
  if (link && (link.length > MAX_POSTED_LINK_LENGTH || !isHttpUrl(link))) return { error: 'invalid_link' };
  if (str(r.plannedFor) && !iso(r.plannedFor)) return { error: 'invalid_time' };
  const plannedFor = iso(r.plannedFor);
  if (status === 'planned' && !plannedFor) return { error: 'invalid_time' };
  const postedAt = status === 'posted' ? (iso(r.postedAt) ?? now) : undefined;
  return {
    entry: {
      id: str(r.id),
      brandId,
      platform,
      status,
      ...(plannedFor ? { plannedFor } : {}),
      ...(postedAt ? { postedAt } : {}),
      title,
      note,
      ...(link ? { link } : {}),
      source,
      createdAt: iso(r.createdAt) ?? now,
      updatedAt: now,
    },
  };
}

export function canChangeEntryStatus(from: PlanEntryStatus, to: PlanEntryStatus): boolean {
  return from === to || from === 'planned' || to === 'planned';
}

// When an entry goes (or went) out; skipped entries are not counted anywhere.
export function entryTime(e: Pick<PlanEntry, 'status' | 'plannedFor' | 'postedAt'>): string | undefined {
  if (e.status === 'planned') return e.plannedFor;
  if (e.status === 'posted') return e.postedAt ?? e.plannedFor;
  return undefined;
}

const pad = (n: number) => String(n).padStart(2, '0');

// <input type="datetime-local"> works in local wall-clock time without a zone.
export function toLocalInputValue(iso: string | undefined): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInputValue(value: string): string | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}
