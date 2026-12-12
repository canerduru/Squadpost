import test from 'node:test';
import assert from 'node:assert/strict';
import { assessContentRisks } from './publishRisk';
import type { ContentPack } from '../types/content';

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
