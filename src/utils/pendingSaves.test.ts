import test from 'node:test';
import assert from 'node:assert/strict';
import { createPendingSaves, KEEPALIVE_BODY_LIMIT, planUnloadSaves } from './pendingSaves';
import { SEED_PACKS } from '../data/seedData';
import type { ContentPack } from '../types/content';

const pack = (id: string, title: string): ContentPack => ({ ...SEED_PACKS[0], id, title });

test('take returns the latest edit once', () => {
  const saves = createPendingSaves();
  saves.edit(pack('a', 'v1'));
  saves.edit(pack('a', 'v2'));
  assert.equal(saves.take('a')?.title, 'v2');
  assert.equal(saves.take('a'), undefined);
});

test('a failed save goes back in line when nothing newer was edited', () => {
  const saves = createPendingSaves();
  const v1 = pack('a', 'v1');
  saves.edit(v1);
  const sent = saves.take('a')!;
  assert.equal(saves.fail(sent), true);
  assert.equal(saves.take('a'), v1);
});

test('a failed save never overwrites a newer edit, even one already sent', () => {
  const saves = createPendingSaves();
  saves.edit(pack('a', 'v1'));
  const v1 = saves.take('a')!;
  saves.edit(pack('a', 'v2'));
  const v2 = saves.take('a')!;

  assert.equal(saves.fail(v1), false);
  assert.equal(saves.take('a'), undefined);
  assert.equal(saves.fail(v2), true);
  assert.equal(saves.take('a')?.title, 'v2');
});

test('a failed save while a newer edit waits keeps the newer edit', () => {
  const saves = createPendingSaves();
  saves.edit(pack('a', 'v1'));
  const v1 = saves.take('a')!;
  saves.edit(pack('a', 'v2'));
  assert.equal(saves.fail(v1), false);
  assert.equal(saves.take('a')?.title, 'v2');
});

test('forget drops a pack so a late failure cannot bring a deleted pack back', () => {
  const saves = createPendingSaves();
  saves.edit(pack('a', 'v1'));
  saves.edit(pack('b', 'v1'));
  const a = saves.take('a')!;
  saves.forget('a');
  assert.equal(saves.fail(a), false);
  assert.equal(saves.take('a'), undefined);

  saves.forget();
  assert.deepEqual(saves.drain(), []);
});

test('drain hands over every waiting edit and empties the queue', () => {
  const saves = createPendingSaves();
  saves.edit(pack('a', 'v1'));
  saves.edit(pack('b', 'v1'));
  assert.deepEqual(saves.drain().map((p) => p.id).sort(), ['a', 'b']);
  assert.deepEqual(saves.drain(), []);
  assert.equal(saves.take('a'), undefined);
});

test('planUnloadSaves uses keepalive until the shared 64 KB body budget runs out', () => {
  const small = pack('p0000', 'ok');
  const size = new TextEncoder().encode(JSON.stringify(small)).length;
  const fitting = Math.floor(KEEPALIVE_BODY_LIMIT / size);
  const packs = Array.from({ length: fitting + 1 }, (_, i) => pack(`p${String(i).padStart(4, '0')}`, 'ok'));
  const plan = planUnloadSaves(packs);
  assert.equal(plan.filter((p) => p.keepalive).length, fitting);
  assert.equal(plan.at(-1)!.keepalive, false);
  assert.deepEqual(plan.map((p) => p.pack), packs);

  const huge = pack('huge', 'ş'.repeat(KEEPALIVE_BODY_LIMIT / 2));
  assert.deepEqual(
    planUnloadSaves([huge, small]).map((p) => p.keepalive),
    [false, true],
    'a body over the limit (counted in bytes) falls back to a normal fetch',
  );
});
