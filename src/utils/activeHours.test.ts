import test from 'node:test';
import assert from 'node:assert/strict';
import { parseActiveHours } from './activeHours';

test('empty text means no hours', () => {
  assert.deepEqual(parseActiveHours(''), { ranges: [] });
  assert.deepEqual(parseActiveHours('   '), { ranges: [] });
});

test('reads up to three ranges in the order written', () => {
  assert.deepEqual(parseActiveHours('18:00-21:00, 12:00-13:00'), {
    ranges: [
      { start: '18:00', end: '21:00' },
      { start: '12:00', end: '13:00' },
    ],
  });
  assert.deepEqual(parseActiveHours('9:30 – 11:00'), { ranges: [{ start: '09:30', end: '11:00' }] });
});

test('rejects bad times, reversed ranges and more than three ranges', () => {
  assert.deepEqual(parseActiveHours('18-21'), { error: 'invalid_format' });
  assert.deepEqual(parseActiveHours('25:00-26:00'), { error: 'invalid_format' });
  assert.deepEqual(parseActiveHours('21:00-18:00'), { error: 'invalid_range' });
  assert.deepEqual(parseActiveHours('08:00-09:00, 10:00-11:00, 12:00-13:00, 14:00-15:00'), { error: 'too_many' });
});
