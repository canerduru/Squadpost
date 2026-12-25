import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { backupBeforeReset, dailyBackup, startDailyBackups } from './backup.ts';
import { createBrandDb } from './db.ts';

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'squadpost-backup-'));
}

function brandCount(file: string): number {
  const copy = new DatabaseSync(file);
  try {
    return Number((copy.prepare('SELECT COUNT(*) AS n FROM brands').get() as { n: number }).n);
  } finally {
    copy.close();
  }
}

test('dailyBackup writes one readable copy per day and keeps the newest 14', () => {
  const root = tempDir();
  const db = createBrandDb(path.join(root, 'queue.db'));
  const dir = path.join(root, 'backups');
  try {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'emlaksunum-before-face-flag.json'), '{}');
    for (let day = 1; day <= 15; day++) {
      fs.writeFileSync(path.join(dir, `queue-2026-11-${String(day).padStart(2, '0')}.db`), 'old');
    }

    const written = dailyBackup(db, dir, new Date(2026, 11, 22, 8, 0));
    assert.equal(written, path.join(dir, 'queue-2026-12-22.db'));
    assert.equal(brandCount(written!), db.listBrands().length);
    assert.equal(dailyBackup(db, dir, new Date(2026, 11, 22, 23, 30)), null);

    const dailies = fs.readdirSync(dir).filter((f) => /^queue-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
    assert.equal(dailies.length, 14);
    assert.equal(dailies[0], 'queue-2026-11-03.db');
    assert.equal(dailies.at(-1), 'queue-2026-12-22.db');
    assert.ok(fs.existsSync(path.join(dir, 'emlaksunum-before-face-flag.json')));
  } finally {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('startDailyBackups takes a new daily copy while the server keeps running', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const root = tempDir();
  const db = createBrandDb(path.join(root, 'queue.db'));
  const dir = path.join(root, 'backups');
  let now = new Date(2026, 11, 24, 23, 0);
  const stop = startDailyBackups(db, dir, () => now);
  try {
    assert.ok(fs.existsSync(path.join(dir, 'queue-2026-12-24.db')));
    now = new Date(2026, 11, 25, 0, 30);
    t.mock.timers.tick(60 * 60 * 1000);
    assert.ok(fs.existsSync(path.join(dir, 'queue-2026-12-25.db')));
  } finally {
    stop();
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('backupBeforeReset keeps the data a reset would delete', () => {
  const root = tempDir();
  const db = createBrandDb(path.join(root, 'queue.db'));
  const dir = path.join(root, 'backups');
  try {
    db.saveBrand({ ...db.listBrands()[0], id: 'brand-founder-only', name: 'Founder only' });
    const file = backupBeforeReset(db, dir, new Date('2026-12-22T08:30:15.123Z'));
    assert.equal(path.basename(file), 'queue-pre-reset-2026-12-22T08-30-15-123Z.db');
    db.resetDemoData();
    assert.equal(db.getBrand('brand-founder-only'), null);
    const copy = new DatabaseSync(file);
    try {
      assert.ok(copy.prepare('SELECT id FROM brands WHERE id = ?').get('brand-founder-only'));
    } finally {
      copy.close();
    }
  } finally {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
