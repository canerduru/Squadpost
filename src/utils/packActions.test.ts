import test from 'node:test';
import assert from 'node:assert/strict';
import { packActions } from './packActions';

test('approve shows only for draft and rejected packs', () => {
  assert.deepEqual(packActions('draft'), [
    { action: 'approve' },
    { action: 'schedule', disabled: true },
    { action: 'reject' },
  ]);
  assert.deepEqual(packActions('rejected'), [{ action: 'approve' }, { action: 'schedule', disabled: true }]);
});

test('approved and scheduled packs can be scheduled, marked posted or rejected, not approved again', () => {
  for (const status of ['approved', 'scheduled'] as const) {
    assert.deepEqual(packActions(status), [{ action: 'schedule' }, { action: 'markPosted' }, { action: 'reject' }], status);
  }
});

test('a posted pack offers only undoing the posted mark', () => {
  assert.deepEqual(packActions('posted'), [{ action: 'unmarkPosted' }]);
});
