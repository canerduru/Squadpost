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

test('only one save per pack is in flight; the next edit waits for it to settle', () => {
  const saves = createPendingSaves();
  saves.edit(pack('a', 'v1'));
  const v1 = saves.take('a')!;
  saves.edit(pack('a', 'v2'));
  saves.edit(pack('b', 'v1'));
  assert.equal(saves.take('a'), undefined, 'v2 must not overtake v1');
  assert.equal(saves.take('b')?.id, 'b', 'other packs are not blocked');

  assert.equal(saves.settle(v1, true), 'next');
  assert.equal(saves.take('a')?.title, 'v2');
});

test('a settled save with nothing waiting is idle', () => {
  const saves = createPendingSaves();
  saves.edit(pack('a', 'v1'));
  assert.equal(saves.settle(saves.take('a')!, true), 'idle');
  assert.equal(saves.take('a'), undefined);
});

test('a failed save goes back in line when it is still the latest edit', () => {
  const saves = createPendingSaves();
  const v1 = pack('a', 'v1');
  saves.edit(v1);
  assert.equal(saves.settle(saves.take('a')!, false), 'retry');
  assert.equal(saves.take('a'), v1);
});

test('a failed save never replaces a newer edit', () => {
  const saves = createPendingSaves();
  saves.edit(pack('a', 'v1'));
  const v1 = saves.take('a')!;
  saves.edit(pack('a', 'v2'));
  assert.equal(saves.settle(v1, false), 'next');
  const v2 = saves.take('a')!;
  assert.equal(v2.title, 'v2');
  assert.equal(saves.settle(v2, false), 'retry');
  assert.equal(saves.take('a')?.title, 'v2');
});

test('a save the server answers 404 for is dropped instead of retried', () => {
  const saves = createPendingSaves();
  saves.edit(pack('a', 'v1'));
  const v1 = saves.take('a')!;
  saves.edit(pack('a', 'v2'));
  assert.equal(saves.settle(v1, 'gone'), 'idle', 'a newer edit of a deleted pack would only 404 again');
  assert.equal(saves.take('a'), undefined);
  assert.deepEqual(saves.drain(), []);
});

test('forget drops a pack so a late result cannot bring a deleted pack back', () => {
  const saves = createPendingSaves();
  saves.edit(pack('a', 'v1'));
  saves.edit(pack('b', 'v1'));
  const a = saves.take('a')!;
  saves.forget('a');
  assert.equal(saves.settle(a, false), 'idle');
  assert.equal(saves.take('a'), undefined);

  saves.edit(pack('a', 'v2'));
  assert.equal(saves.take('a')?.title, 'v2', 'a new edit after forget is not blocked by the old request');

  saves.forget();
  assert.deepEqual(saves.drain(), []);
});

test('drain hands over every waiting edit, even behind an in-flight save, and marks them in flight', () => {
  const saves = createPendingSaves();
  saves.edit(pack('a', 'v1'));
  const v1 = saves.take('a')!;
  saves.edit(pack('a', 'v2'));
  saves.edit(pack('b', 'v1'));
  const drained = saves.drain();
  assert.deepEqual(drained.map((p) => `${p.id}:${p.title}`).sort(), ['a:v2', 'b:v1']);
  assert.deepEqual(saves.drain(), []);

  saves.edit(pack('a', 'v3'));
  assert.equal(saves.settle(v1, true), 'idle', 'the older request does not release the drained one');
  assert.equal(saves.take('a'), undefined);
  assert.equal(saves.settle(drained.find((p) => p.id === 'a')!, true), 'next');
  assert.equal(saves.take('a')?.title, 'v3');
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
