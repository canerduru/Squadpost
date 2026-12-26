import fs from 'node:fs';
import path from 'node:path';
import type { ContentPack } from '../src/types/content.ts';
import type { BrandDb } from './db.ts';

// YouTube API Developer Policies III.E.4.b/d: statistics and other non-authorized API data may be
// stored for at most 30 days, then deleted or refreshed.
export const RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const BACKUP_META_KEY = 'before_discover_backup';

const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Trend evidence older than 30 days keeps its link, title and channel; view and subscriber counts go.
export function stripStaleEvidenceStats(pack: ContentPack, now: Date): ContentPack | null {
  const evidence = pack.production?.evidence;
  if (!evidence?.length || now.getTime() - Date.parse(pack.createdAt) <= RETENTION_DAYS * DAY_MS) return null;
  if (!evidence.some((ev) => ev.views !== null || ev.subscribers !== null)) return null;
  return {
    ...pack,
    production: { ...pack.production!, evidence: evidence.map((ev) => ({ ...ev, views: null, subscribers: null })) },
  };
}

export interface RetentionResult {
  packsCleared: number;
  cachePurged: number;
  alertsPurged: number;
  backupFile?: string;
  skipped?: 'backup_failed';
}

// Runs on start and hourly. The first time it would change a pack it writes a named backup;
// if that backup fails, packs stay as they are and the run is retried next hour.
export function runYoutubeRetention(
  db: BrandDb,
  backupDir: string,
  now = new Date(),
  backup: (file: string) => void = (file) => db.backupTo(file),
): RetentionResult {
  const cachePurged = db.purgeYoutubeCache(localDay(now));
  const alertsPurged = db.purgeDiscoverAlerts(new Date(now.getTime() - RETENTION_DAYS * DAY_MS).toISOString());
  const updates = db.listPacks().flatMap((p) => stripStaleEvidenceStats(p, now) ?? []);
  if (updates.length === 0) return { packsCleared: 0, cachePurged, alertsPurged };

  let backupFile: string | undefined;
  if (!db.getMetaValue(BACKUP_META_KEY)) {
    backupFile = path.join(backupDir, `queue-before-discover-${localDay(now)}.db`);
    try {
      fs.mkdirSync(backupDir, { recursive: true });
      if (!fs.existsSync(backupFile)) backup(backupFile);
    } catch (err) {
      console.warn('YouTube data clean-up skipped: the database backup failed.', err);
      return { packsCleared: 0, cachePurged, alertsPurged, skipped: 'backup_failed' };
    }
    db.setMetaValue(BACKUP_META_KEY, path.basename(backupFile));
  }
  for (const pack of updates) db.savePack(pack);
  return { packsCleared: updates.length, cachePurged, alertsPurged, ...(backupFile ? { backupFile } : {}) };
}
