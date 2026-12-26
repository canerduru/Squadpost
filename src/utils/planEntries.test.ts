import test from 'node:test';
import assert from 'node:assert/strict';
import { canChangeEntryStatus, entryTime, fromLocalInputValue, sanitizePlanEntry, toLocalInputValue } from './planEntries';

const NOW = '2026-12-26T09:00:00.000Z';
const base = { id: 'e1', brandId: 'b1', platform: 'x', status: 'planned', plannedFor: '2026-12-27T18:00:00.000Z', title: ' Launch post ', note: '', source: 'plan' };

test('a valid plan entry is trimmed and stamped', () => {
  const r = sanitizePlanEntry(base, NOW);
  assert.ok('entry' in r);
  assert.equal(r.entry.title, 'Launch post');
  assert.equal(r.entry.createdAt, NOW);
  assert.equal(r.entry.updatedAt, NOW);
  assert.equal(r.entry.postedAt, undefined);
});

test('planned needs a valid plannedFor; posted defaults postedAt to now', () => {
  assert.deepEqual(sanitizePlanEntry({ ...base, plannedFor: 'nope' }, NOW), { error: 'invalid_time' });
  assert.deepEqual(sanitizePlanEntry({ ...base, plannedFor: undefined }, NOW), { error: 'invalid_time' });
  const r = sanitizePlanEntry({ ...base, status: 'posted', plannedFor: undefined, source: 'log' }, NOW);
  assert.ok('entry' in r);
  assert.equal(r.entry.postedAt, NOW);
  assert.equal(r.entry.plannedFor, undefined);
});

test('rejects unknown platform, status, source, empty title and long fields', () => {
  assert.deepEqual(sanitizePlanEntry({ ...base, platform: 'tiktok' }, NOW), { error: 'invalid_platform' });
  assert.deepEqual(sanitizePlanEntry({ ...base, status: 'done' }, NOW), { error: 'invalid_status' });
  assert.deepEqual(sanitizePlanEntry({ ...base, source: 'x' }, NOW), { error: 'invalid_source' });
  assert.deepEqual(sanitizePlanEntry({ ...base, title: '  ' }, NOW), { error: 'title_missing' });
  assert.deepEqual(sanitizePlanEntry({ ...base, title: 'a'.repeat(201) }, NOW), { error: 'title_too_long' });
  assert.deepEqual(sanitizePlanEntry({ ...base, note: 'a'.repeat(2001) }, NOW), { error: 'note_too_long' });
  assert.deepEqual(sanitizePlanEntry({ ...base, brandId: '' }, NOW), { error: 'brand_missing' });
  assert.deepEqual(sanitizePlanEntry(null, NOW), { error: 'brand_missing' });
});

test('link must be http(s) and at most 500 chars; empty link is dropped', () => {
  assert.deepEqual(sanitizePlanEntry({ ...base, link: 'javascript:alert(1)' }, NOW), { error: 'invalid_link' });
  assert.deepEqual(sanitizePlanEntry({ ...base, link: `https://x.com/${'a'.repeat(500)}` }, NOW), { error: 'invalid_link' });
  const r = sanitizePlanEntry({ ...base, link: '  ' }, NOW);
  assert.ok('entry' in r && r.entry.link === undefined);
  const ok = sanitizePlanEntry({ ...base, link: ' https://x.com/p/1 ' }, NOW);
  assert.ok('entry' in ok && ok.entry.link === 'https://x.com/p/1');
});

test('keeps createdAt of an existing entry and clears postedAt when not posted', () => {
  const r = sanitizePlanEntry({ ...base, createdAt: '2026-12-01T00:00:00.000Z', postedAt: NOW }, NOW);
  assert.ok('entry' in r);
  assert.equal(r.entry.createdAt, '2026-12-01T00:00:00.000Z');
  assert.equal(r.entry.postedAt, undefined);
});

test('status changes: planned to posted or skipped and back; posted and skipped never swap directly', () => {
  assert.equal(canChangeEntryStatus('planned', 'posted'), true);
  assert.equal(canChangeEntryStatus('planned', 'skipped'), true);
  assert.equal(canChangeEntryStatus('posted', 'planned'), true);
  assert.equal(canChangeEntryStatus('skipped', 'planned'), true);
  assert.equal(canChangeEntryStatus('posted', 'skipped'), false);
  assert.equal(canChangeEntryStatus('skipped', 'posted'), false);
  assert.equal(canChangeEntryStatus('planned', 'planned'), true);
});

test('entryTime: planned uses plannedFor, posted uses postedAt then plannedFor, skipped has none', () => {
  assert.equal(entryTime({ status: 'planned', plannedFor: 'A' }), 'A');
  assert.equal(entryTime({ status: 'posted', plannedFor: 'A', postedAt: 'B' }), 'B');
  assert.equal(entryTime({ status: 'posted', plannedFor: 'A' }), 'A');
  assert.equal(entryTime({ status: 'skipped', plannedFor: 'A' }), undefined);
});

test('datetime-local values round-trip through local time', () => {
  const iso = new Date(2026, 11, 27, 18, 5).toISOString();
  assert.equal(toLocalInputValue(iso), '2026-12-27T18:05');
  assert.equal(fromLocalInputValue('2026-12-27T18:05'), iso);
  assert.equal(fromLocalInputValue(''), undefined);
  assert.equal(toLocalInputValue(undefined), '');
});
