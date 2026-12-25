import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTodayView, dayKey } from './todayView';
import { SEED_BRANDS } from '../data/seedData';
import type { ContentPack } from '../types/content';

// Saturday 26 Dec 2026, 09:00 local; the week starts on Monday 21 Dec.
const NOW = new Date(2026, 11, 26, 9, 0);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
const brandA = { ...SEED_BRANDS[0], id: 'a', forbiddenWords: [] };
const brandB = { ...SEED_BRANDS[0], id: 'b', forbiddenWords: [] };
const LONG = 'Portfolio photos sent one by one on WhatsApp lower the perceived value of every listing';
const pack = (id: string, extra: Partial<ContentPack> = {}): ContentPack => ({
  id,
  brandId: 'a',
  title: `Pack ${id}`,
  sourceType: 'text',
  sourceInput: '',
  status: 'draft',
  createdAt: at(20, 10),
  updatedAt: at(20, 10),
  formats: { xPost: true, carousel: false, reels: false },
  ...extra,
});
const x = (mainPost: string) => ({ mainPost, thread: [], bioOrReplyNote: '' });
const view = (packs: ContentPack[], extra = {}) =>
  buildTodayView({ packs, brands: [brandA, brandB], scope: 'all', now: NOW, geminiConfigured: true, zernioConfigured: false, ...extra });

test('review lists drafts in scope, the longest waiting first, with their check state', () => {
  const clean = pack('clean', { updatedAt: at(22, 10), xPost: x('Short and clean.') });
  const link = pack('link', { updatedAt: at(21, 10), xPost: x('Read https://example.com now') });
  const dup = pack('dup', { updatedAt: at(23, 10), xPost: x(LONG) });
  const other = pack('o', { status: 'scheduled', scheduledFor: at(28, 9), xPost: x(LONG) });
  const v = view([clean, link, dup, other, pack('b1', { brandId: 'b', updatedAt: at(19, 9) })], { scope: 'a' });
  assert.deepEqual(v.review.map((r) => [r.pack.id, r.checks]), [['link', 'warn'], ['clean', 'clean'], ['dup', 'risk']]);
  assert.equal(v.review[1].costUsd, 0.015);
  assert.equal(v.draftCount, 3);
});

test('plannedToday holds scheduled and posted packs of today, in time order', () => {
  const late = pack('late', { status: 'scheduled', scheduledFor: at(26, 18) });
  const early = pack('early', { status: 'posted', postedAt: at(26, 8, 4) });
  const tomorrow = pack('tomorrow', { status: 'scheduled', scheduledFor: at(27, 9) });
  assert.deepEqual(view([late, early, tomorrow]).plannedToday.map((p) => p.id), ['early', 'late']);
});

test('next step: missing key, then no brand, then posting by hand, drafts, approved, new idea', () => {
  const draft = pack('d');
  const todays = pack('s', { status: 'scheduled', scheduledFor: at(26, 11, 30) });
  assert.equal(view([draft], { geminiConfigured: false }).nextStep.kind, 'addGeminiKey');
  assert.equal(buildTodayView({ packs: [], brands: [], scope: 'all', now: NOW, geminiConfigured: true }).nextStep.kind, 'createBrand');
  assert.deepEqual(view([draft, todays]).nextStep, { kind: 'postToday', count: 1, packId: 's', at: at(26, 11, 30) });
  assert.deepEqual(view([draft, todays], { zernioConfigured: true }).nextStep, { kind: 'reviewDrafts', count: 1, packId: 'd', title: 'Pack d' });
  assert.deepEqual(view([pack('ap', { status: 'approved' })]).nextStep, { kind: 'scheduleApproved', count: 1, packId: 'ap', title: 'Pack ap' });
  assert.equal(view([]).nextStep.kind, 'newIdea');
  assert.equal(view([draft], { geminiConfigured: undefined }).nextStep.kind, 'reviewDrafts');
});

test('week runs Monday to Sunday with counts and up to three brands a day', () => {
  const packs = [
    pack('1', { status: 'scheduled', scheduledFor: at(21, 9) }),
    pack('2', { brandId: 'b', status: 'posted', postedAt: at(21, 12) }),
    pack('3', { status: 'scheduled', scheduledFor: at(26, 18) }),
    pack('4', { status: 'scheduled', scheduledFor: at(28, 9) }),
  ];
  const week = view(packs).week;
  assert.deepEqual(week.map((d) => d.key), ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
  assert.deepEqual(week.map((d) => d.count), [2, 0, 0, 0, 0, 1, 0]);
  assert.deepEqual(week[0].brandIds, ['a', 'b']);
  assert.equal(week.findIndex((d) => d.isToday), 5);
});

test('month cost sums the estimate of packs created this month in scope, per brand', () => {
  const packs = [
    pack('1', { xPost: x('No link here.') }),
    pack('2', { brandId: 'b', xPost: x('Link https://example.com') }),
    pack('3', { createdAt: new Date(2026, 10, 30).toISOString(), xPost: x('Last month.') }),
  ];
  const cost = view(packs).monthCost;
  assert.equal(cost.totalUsd.toFixed(3), '0.215');
  assert.deepEqual(cost.byBrand.map((b) => b.brandId), ['b', 'a']);
  assert.equal(view(packs, { scope: 'a' }).monthCost.totalUsd, 0.015);
});

test('dayKey uses the local calendar day', () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});
