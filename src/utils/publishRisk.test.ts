import test from 'node:test';
import assert from 'node:assert/strict';
import { assessCadenceRisks, assessContentRisks, evaluateScheduleGate } from './publishRisk';
import type { ContentPack, PlanEntry } from '../types/content';

const pack = (id: string, extra: Partial<ContentPack> = {}): ContentPack => ({
  id,
  brandId: 'b1',
  title: `Pack ${id}`,
  sourceType: 'text',
  sourceInput: '',
  status: 'draft',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  formats: { xPost: true, carousel: false, reels: false },
  ...extra,
});
const x = (mainPost: string) => ({ mainPost, thread: [], bioOrReplyNote: '' });
const carousel = (caption: string) => ({ caption, slides: [] });

const LONG = 'Portfolio photos sent one by one on WhatsApp lower the perceived value of every listing';
const NEAR = 'Portfolio photos sent one by one on WhatsApp lower the trust of every buyer';

test('duplicate: identical X post of a scheduled pack of the same brand is red', () => {
  const other = pack('o', { status: 'scheduled', title: 'Old post', xPost: x(LONG) });
  const risks = assessContentRisks(pack('p', { xPost: x(LONG) }), [other]);
  assert.deepEqual(risks, [
    { rule: 'duplicate', severity: 'red', platform: 'x', similarity: 1, otherTitle: 'Old post' },
  ]);
});

test('duplicate: partly overlapping text is yellow', () => {
  const other = pack('o', { status: 'approved', xPost: x(NEAR) });
  const [risk] = assessContentRisks(pack('p', { xPost: x(LONG) }), [other]);
  assert.equal(risk.rule, 'duplicate');
  assert.equal(risk.severity, 'yellow');
});

test('duplicate: ignores other brands, drafts, itself and short texts', () => {
  const me = pack('p', { status: 'scheduled', xPost: x(LONG) });
  const others = [
    me,
    pack('a', { brandId: 'b2', status: 'scheduled', xPost: x(LONG) }),
    pack('b', { status: 'draft', xPost: x(LONG) }),
  ];
  assert.deepEqual(assessContentRisks(me, others), []);
  const short = pack('s', { xPost: x('Ship it now') });
  assert.deepEqual(assessContentRisks(short, [pack('o', { status: 'scheduled', xPost: x('Ship it now') })]), []);
});

test('hashtags: any hashtag on X is red, numbers like #1 are not hashtags', () => {
  const [risk] = assessContentRisks(pack('p', { xPost: x('Ship faster #devtools') }), []);
  assert.deepEqual(risk, { rule: 'hashtags', severity: 'red', platform: 'x', match: '#devtools' });
  assert.deepEqual(assessContentRisks(pack('q', { xPost: x('The #1 mistake teams make') }), []), []);
});

test('hashtags: more than two in an Instagram caption is yellow', () => {
  const [risk] = assessContentRisks(pack('p', { carousel: carousel('New listing #a #b #c') }), []);
  assert.deepEqual(risk, { rule: 'hashtags', severity: 'yellow', platform: 'carousel', count: 3, limit: 2 });
  assert.deepEqual(assessContentRisks(pack('q', { carousel: carousel('New listing #a #b') }), []), []);
});

test('engagement bait: English and Turkish patterns are yellow, plain "Kaydet" is not', () => {
  const en = assessContentRisks(pack('p', { xPost: x('Comment YES below to get the guide') }), []);
  assert.equal(en[0].rule, 'engagementBait');
  assert.equal(en[0].severity, 'yellow');
  const tr = assessContentRisks(pack('q', { carousel: carousel('Yorumlara "evet" yaz, rehberi gönderelim. Beğen ve takip et!') }), []);
  assert.equal(tr.filter((r) => r.rule === 'engagementBait').length, 2);
  assert.deepEqual(assessContentRisks(pack('r', { carousel: carousel('Kaydet, sonra tekrar bak.') }), []), []);
});

test('prompt leak: AI disclaimers, template braces and internal field names are red; "İşte" is not', () => {
  for (const text of ['As an AI, I cannot verify this', 'Meet {{brand}} today', 'outputLanguage: TR', 'Yapay zeka olarak öneririm']) {
    const [risk] = assessContentRisks(pack('p', { xPost: x(text) }), []);
    assert.equal(risk?.rule, 'promptLeak', text);
    assert.equal(risk.severity, 'red');
  }
  assert.deepEqual(assessContentRisks(pack('q', { xPost: x('İşte sonuç: 3 kat daha hızlı') }), []), []);
});

const WHEN = '2026-12-20T10:00:00.000Z';
const scheduledX = (id: string, at: string, brandId = 'b1') =>
  pack(id, { brandId, status: 'scheduled', scheduledFor: at, xPost: x(`post ${id}`) });

test('cadence: a fourth X post within 24 hours is red', () => {
  const others = [
    scheduledX('a', '2026-12-20T08:00:00.000Z'),
    scheduledX('b', '2026-12-20T12:00:00.000Z'),
    scheduledX('c', '2026-12-21T06:00:00.000Z'),
    scheduledX('far', '2026-12-22T12:00:00.000Z'),
    scheduledX('other-brand', '2026-12-20T09:00:00.000Z', 'b2'),
  ];
  assert.deepEqual(assessCadenceRisks(pack('p', { xPost: x('new') }), others, WHEN), [
    { rule: 'cadence', severity: 'red', platform: 'x', count: 4, limit: 3 },
  ]);
  assert.deepEqual(assessCadenceRisks(pack('p', { xPost: x('new') }), others.slice(1), WHEN), []);
});

test('duplicate: an already posted pack counts like a scheduled one', () => {
  const other = pack('o', { status: 'posted', title: 'Posted last week', xPost: x(LONG) });
  const [risk] = assessContentRisks(pack('p', { xPost: x(LONG) }), [other]);
  assert.equal(risk.rule, 'duplicate');
  assert.equal(risk.severity, 'red');
  assert.equal(risk.otherTitle, 'Posted last week');
});

test('cadence: posted packs count at their planned time, or when marked if never scheduled', () => {
  const others = [
    pack('a', { status: 'posted', scheduledFor: '2026-12-20T08:00:00.000Z', postedAt: '2026-12-25T08:00:00.000Z', xPost: x('a') }),
    pack('b', { status: 'posted', postedAt: '2026-12-20T12:00:00.000Z', xPost: x('b') }),
    scheduledX('c', '2026-12-21T06:00:00.000Z'),
  ];
  assert.deepEqual(assessCadenceRisks(pack('p', { xPost: x('new') }), others, WHEN), [
    { rule: 'cadence', severity: 'red', platform: 'x', count: 4, limit: 3 },
  ]);
  const markedLater = [{ ...others[0], scheduledFor: undefined }, others[1], others[2]];
  assert.deepEqual(assessCadenceRisks(pack('p', { xPost: x('new') }), markedLater, WHEN), [], 'a far postedAt is outside the window');
});

test('cadence: carousel and reels count as separate Instagram posts', () => {
  const ig = pack('p', { carousel: carousel('c'), reels: { hookTitle: '', ttsModel: '', ttsVoiceLabel: '', caption: '', scenes: [], aspectRatio: '9:16', targetDurationSec: 25 } });
  const one = pack('o', { status: 'scheduled', scheduledFor: '2026-12-20T15:00:00.000Z', carousel: carousel('o') });
  assert.deepEqual(assessCadenceRisks(ig, [one], WHEN), [
    { rule: 'cadence', severity: 'red', platform: 'carousel', count: 3, limit: 2 },
  ]);
  assert.deepEqual(assessCadenceRisks(pack('q', { carousel: carousel('q') }), [one], WHEN), []);
});

test('evaluateScheduleGate blocks red risks until accepted, never blocks on yellow alone', () => {
  const leak = pack('p', { xPost: x('As an AI, I think so') });
  assert.equal(evaluateScheduleGate(leak, [], WHEN, false).blocked, true);
  assert.equal(evaluateScheduleGate(leak, [], WHEN, true).blocked, false);
  assert.equal(evaluateScheduleGate(leak, [], WHEN, true).risks.length, 1);
  const bait = pack('q', { xPost: x('Comment YES below to get it') });
  assert.equal(evaluateScheduleGate(bait, [], WHEN, false).blocked, false);
});

test('evaluateScheduleGate only weighs the posts being scheduled', () => {
  const mixed = pack('p', { xPost: x('Shipped it today #buildinpublic'), carousel: carousel('c') });
  assert.equal(evaluateScheduleGate(mixed, [], WHEN, false).blocked, true, 'all targets by default');
  assert.deepEqual(evaluateScheduleGate(mixed, [], WHEN, false, ['carousel']), { risks: [], blocked: false });

  const busyX = [
    scheduledX('a', '2026-12-20T08:00:00.000Z'),
    scheduledX('b', '2026-12-20T12:00:00.000Z'),
    scheduledX('c', '2026-12-21T06:00:00.000Z'),
  ];
  const both = pack('q', { xPost: x('new'), carousel: carousel('q') });
  assert.equal(evaluateScheduleGate(both, busyX, WHEN, false).blocked, true);
  assert.equal(evaluateScheduleGate(both, busyX, WHEN, false, ['carousel']).blocked, false, 'no X post is being scheduled');
});

const entry = (id: string, extra: Partial<PlanEntry> = {}): PlanEntry => ({
  id,
  brandId: 'b1',
  platform: 'x',
  status: 'planned',
  plannedFor: '2026-12-20T08:00:00.000Z',
  title: id,
  note: '',
  source: 'plan',
  createdAt: 'c',
  updatedAt: 'u',
  ...extra,
});

test('cadence: planned and posted plan entries of the same brand count; skipped, other and other brands do not', () => {
  const entries = [
    entry('e1'),
    entry('e2', { status: 'posted', plannedFor: undefined, postedAt: '2026-12-20T12:00:00.000Z' }),
    entry('e3', { plannedFor: '2026-12-21T06:00:00.000Z' }),
    entry('e4', { status: 'skipped' }),
    entry('e5', { platform: 'other' }),
    entry('e6', { brandId: 'b2' }),
    entry('e7', { plannedFor: '2026-12-22T12:00:00.000Z' }),
  ];
  assert.deepEqual(assessCadenceRisks(pack('p', { xPost: x('new') }), [], WHEN, entries), [
    { rule: 'cadence', severity: 'red', platform: 'x', count: 4, limit: 3 },
  ]);
  assert.deepEqual(assessCadenceRisks(pack('p', { xPost: x('new') }), [], WHEN, entries.slice(1)), []);
});

test('cadence: carousel and reels entries count as Instagram posts', () => {
  const entries = [entry('e1', { platform: 'carousel' }), entry('e2', { platform: 'reels' })];
  assert.deepEqual(assessCadenceRisks(pack('p', { carousel: carousel('c') }), [], WHEN, entries), [
    { rule: 'cadence', severity: 'red', platform: 'carousel', count: 3, limit: 2 },
  ]);
});

test('evaluateScheduleGate passes plan entries to the cadence rule', () => {
  const entries = [entry('e1'), entry('e2'), entry('e3')];
  assert.equal(evaluateScheduleGate(pack('p', { xPost: x('new') }), [], WHEN, false, ['x'], entries).blocked, true);
  assert.equal(evaluateScheduleGate(pack('p', { xPost: x('new') }), [], WHEN, false, ['x']).blocked, false);
});
