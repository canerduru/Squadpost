import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeBrandPipeline } from './brandPipeline';
import { SEED_BRANDS } from '../data/seedData';
import type { ContentPack } from '../types/content';

const brand = {
  ...SEED_BRANDS[0],
  id: 'a',
  forbiddenWords: ['synergy'],
  defaultFormats: { xPost: true, carousel: true, reels: false },
};
const NOW = new Date(2026, 11, 26, 12).getTime();
const pack = (id: string, extra: Partial<ContentPack> = {}): ContentPack => ({
  id,
  brandId: 'a',
  title: id,
  sourceType: 'text',
  sourceInput: '',
  status: 'draft',
  createdAt: new Date(2026, 11, 20).toISOString(),
  updatedAt: new Date(2026, 11, 24, 12).toISOString(),
  formats: { xPost: true, carousel: false, reels: false },
  ...extra,
});
const x = (mainPost: string) => ({ mainPost, thread: [], bioOrReplyNote: '' });

test('an empty brand is idle', () => {
  const s = summarizeBrandPipeline(brand, [], new Set(), NOW);
  assert.equal(s.step, 'empty');
  assert.equal(s.tone, 'idle');
  assert.equal(s.daysSinceActivity, null);
  assert.deepEqual(s.stageTones, ['idle', 'idle', 'idle', 'idle', 'idle']);
});

test('a flagged pack outranks drafts', () => {
  const s = summarizeBrandPipeline(brand, [pack('1'), pack('2', { xPost: x('pure synergy') })], new Set(), NOW);
  assert.equal(s.step, 'flagged');
  assert.equal(s.tone, 'danger');
  assert.equal(s.flagCount, 1);
  assert.equal(s.daysSinceActivity, 2);
});

test('step order: draft, scheduled, rendered, needs render, posted', () => {
  const step = (packs: ContentPack[], rendered: string[] = []) =>
    summarizeBrandPipeline(brand, packs, new Set(rendered), NOW).step;
  const scheduled = pack('2', { status: 'scheduled', scheduledFor: '2026-12-28T09:00:00.000Z' });
  assert.equal(step([pack('1'), scheduled]), 'draft');
  assert.equal(step([scheduled]), 'scheduled');
  assert.equal(step([pack('3', { status: 'approved' })], ['3']), 'rendered');
  assert.equal(step([pack('3', { status: 'approved' })]), 'needsRender');
  assert.equal(step([pack('4', { status: 'posted' })]), 'posted');
});

test('stage tones follow input, drafts, checks, render and schedule', () => {
  const s = summarizeBrandPipeline(brand, [pack('1'), pack('3', { status: 'approved' })], new Set(), NOW);
  assert.deepEqual(s.stageTones, ['live', 'warn', 'live', 'warn', 'idle']);
  const xOnly = summarizeBrandPipeline(
    { ...brand, defaultFormats: { xPost: true, carousel: false, reels: false } },
    [pack('3', { status: 'approved' })],
    new Set(),
    NOW,
  );
  assert.equal(xOnly.needsVisualRender, false);
  assert.equal(xOnly.stageTones[3], 'idle');
});

test('the next schedule is the earliest planned pack and other brands are ignored', () => {
  const later = pack('l', { status: 'scheduled', scheduledFor: '2026-12-30T09:00:00.000Z' });
  const sooner = pack('s', { status: 'scheduled', scheduledFor: '2026-12-27T09:00:00.000Z' });
  const s = summarizeBrandPipeline(brand, [later, sooner, pack('o', { brandId: 'b' })], new Set(), NOW);
  assert.equal(s.nextSchedule?.id, 's');
  assert.equal(s.total, 2);
  assert.equal(s.latest?.id, 'l');
});
