import fs from 'node:fs';
import path from 'node:path';
import type { BrandDb } from './db.ts';

export const DEFAULT_BACKUP_DIR = path.resolve(process.cwd(), 'data', 'backups');
const DAILY_FILE = /^queue-\d{4}-\d{2}-\d{2}\.db$/;
const KEEP_DAILY = 14;

// One consistent copy per local calendar day (VACUUM INTO); returns the new file, or null when today's exists.
export function dailyBackup(db: BrandDb, dir: string, now = new Date()): string | null {
  fs.mkdirSync(dir, { recursive: true });
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const file = path.join(dir, `queue-${day}.db`);
  if (fs.existsSync(file)) return null;
  db.backupTo(file);
  const dailies = fs.readdirSync(dir).filter((name) => DAILY_FILE.test(name)).sort();
  for (const old of dailies.slice(0, Math.max(0, dailies.length - KEEP_DAILY))) {
    fs.rmSync(path.join(dir, old), { force: true });
  }
  return file;
}

// Checks hourly so a server left running for days still writes one copy per day. Returns a stop function.
export function startDailyBackups(db: BrandDb, dir: string, now: () => Date = () => new Date()): () => void {
  const run = () => {
    try {
      const file = dailyBackup(db, dir, now());
      if (file) console.log(`Database backup written to ${path.relative(process.cwd(), file)}`);
    } catch (err) {
      console.warn('Daily database backup failed.', err);
    }
  };
  run();
  const timer = setInterval(run, 60 * 60 * 1000);
  timer.unref?.();
  return () => clearInterval(timer);
}

export function backupBeforeReset(db: BrandDb, dir: string, now = new Date()): string {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `queue-pre-reset-${now.toISOString().replace(/[:.]/g, '-')}.db`);
  db.backupTo(file);
  return file;
}
