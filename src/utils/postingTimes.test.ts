import test from 'node:test';
import assert from 'node:assert/strict';
import { GENERAL_WINDOWS, brandTimeZone, dayInZone, suggestPostTimes, zonedTimeToUtc } from './postingTimes';

const brand = (meta: Record<string, string> = {}, outputLanguage: 'TR' | 'EN' = 'TR') => ({ outputLanguage, customMetadata: meta });

test('brand time zone: valid stored zone, else TR → Istanbul, EN → fallback', () => {
  assert.equal(brandTimeZone(brand({ timeZone: 'America/New_York' })), 'America/New_York');
  assert.equal(brandTimeZone(brand({ timeZone: 'Mars/Base' })), 'Europe/Istanbul');
  assert.equal(brandTimeZone(brand()), 'Europe/Istanbul');
  assert.equal(brandTimeZone(brand({}, 'EN'), 'Europe/Berlin'), 'Europe/Berlin');
});

test('zoned wall time converts to UTC, DST included', () => {
  assert.equal(zonedTimeToUtc('2026-12-28', '18:00', 'Europe/Istanbul').toISOString(), '2026-12-28T15:00:00.000Z');
  assert.equal(zonedTimeToUtc('2026-07-01', '09:00', 'America/New_York').toISOString(), '2026-07-01T13:00:00.000Z');
  assert.equal(zonedTimeToUtc('2026-12-01', '09:00', 'America/New_York').toISOString(), '2026-12-01T14:00:00.000Z');
});

test('day in zone follows the zone, not UTC', () => {
  const late = new Date('2026-12-26T22:30:00.000Z');
  assert.equal(dayInZone(late, 'Europe/Istanbul'), '2026-12-27');
  assert.equal(dayInZone(late, 'America/New_York'), '2026-12-26');
});

test('the founder’s active hours come first, labeled as theirs', () => {
  const now = new Date('2026-12-28T06:00:00.000Z');
  const r = suggestPostTimes(brand({ activeHoursInstagram: '20:00-22:00, 12:30-13:00' }), 'reels', '2026-12-28', now);
  assert.deepEqual(r, [
    { iso: '2026-12-28T17:00:00.000Z', label: '20:00', source: 'yours' },
    { iso: '2026-12-28T09:30:00.000Z', label: '12:30', source: 'yours' },
  ]);
});

test('without active hours the general table is used; past times are skipped', () => {
  const now = new Date('2026-12-28T05:00:00.000Z');
  const x = suggestPostTimes(brand(), 'x', '2026-12-28', now);
  assert.deepEqual(
    x.map((s) => [s.label, s.source]),
    GENERAL_WINDOWS.x.map((w) => [w.start, 'general']),
  );
  const later = suggestPostTimes(brand(), 'x', '2026-12-28', new Date('2026-12-28T10:00:00.000Z'));
  assert.deepEqual(later.map((s) => s.label), ['15:00']);
});

test('X uses X hours, Instagram formats share Instagram hours, other gets nothing', () => {
  const b = brand({ activeHoursX: '08:00-09:00', activeHoursInstagram: '19:00-20:00' });
  const now = new Date('2026-12-28T00:00:00.000Z');
  assert.equal(suggestPostTimes(b, 'x', '2026-12-28', now)[0].label, '08:00');
  assert.equal(suggestPostTimes(b, 'carousel', '2026-12-28', now)[0].label, '19:00');
  assert.deepEqual(suggestPostTimes(b, 'other', '2026-12-28', now), []);
});

test('broken active hours fall back to the general table', () => {
  const now = new Date('2026-12-28T00:00:00.000Z');
  const r = suggestPostTimes(brand({ activeHoursX: 'evenings' }), 'x', '2026-12-28', now);
  assert.equal(r[0].source, 'general');
});
