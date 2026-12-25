import test from 'node:test';
import assert from 'node:assert/strict';
import { actionBarModel, packActions } from './packActions';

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

test('action bar: a draft approves first; planning waits in the menu, rejecting stays beside it', () => {
  assert.deepEqual(actionBarModel('draft', false), {
    primary: { action: 'approve' },
    menu: [{ action: 'schedule', disabled: true }, { action: 'autoPostInfo', disabled: true }],
    secondary: [{ action: 'reject' }],
  });
  assert.deepEqual(actionBarModel('rejected', true), {
    primary: { action: 'approve' },
    menu: [{ action: 'schedule', disabled: true }],
    secondary: [],
  });
});

test('action bar: an approved or scheduled pack plans first and can be marked posted from the menu', () => {
  for (const status of ['approved', 'scheduled'] as const) {
    assert.deepEqual(actionBarModel(status, false), {
      primary: { action: 'schedule' },
      menu: [{ action: 'markPosted' }, { action: 'autoPostInfo', disabled: true }],
      secondary: [{ action: 'reject' }],
    }, status);
  }
});

test('action bar: the automatic posting note shows only when Zernio is known to be off', () => {
  assert.deepEqual(actionBarModel('approved', true).menu, [{ action: 'markPosted' }]);
  assert.deepEqual(actionBarModel('approved', undefined).menu, [{ action: 'markPosted' }]);
});

test('action bar: a posted pack only offers undoing the mark', () => {
  assert.deepEqual(actionBarModel('posted', false), { primary: undefined, menu: [], secondary: [{ action: 'unmarkPosted' }] });
});
