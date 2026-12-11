import test from 'node:test';
import assert from 'node:assert/strict';
import { applySuggestion, suggestFormats } from './formatRouter';
import type { FormatSelection } from '../types/content';

const ALL_ON: FormatSelection = { xPost: true, carousel: true, reels: true };

test('suggestFormats maps every angle to its expected format set', () => {
  const expected = {
    'how-to': { xPost: true, carousel: true, reels: false },
    myth: { xPost: true, carousel: false, reels: true },
    observation: { xPost: true, carousel: true, reels: false },
    'product-moment': { xPost: false, carousel: true, reels: true },
    offer: { xPost: true, carousel: false, reels: false },
  } as const;
  for (const [angle, formats] of Object.entries(expected)) {
    assert.deepEqual(
      suggestFormats(angle as keyof typeof expected, ALL_ON),
      { formats, blocked: [] },
      angle,
    );
  }
});

test('suggestFormats never turns on a format the brand has off', () => {
  const noReels: FormatSelection = { xPost: true, carousel: true, reels: false };
  assert.deepEqual(suggestFormats('product-moment', noReels), {
    formats: { xPost: false, carousel: true, reels: false },
    blocked: ['reels'],
  });
});

test('suggestFormats returns null when the brand ceiling leaves nothing', () => {
  const noX: FormatSelection = { xPost: false, carousel: true, reels: true };
  assert.equal(suggestFormats('offer', noX), null);
});

test('applySuggestion keeps touched boxes and moves untouched ones to the target', () => {
  const current: FormatSelection = { xPost: false, carousel: true, reels: true };
  const target: FormatSelection = { xPost: true, carousel: false, reels: false };
  assert.deepEqual(applySuggestion(current, target, new Set(['reels'])), {
    xPost: true,
    carousel: false,
    reels: true,
  });
});

test('applySuggestion with nothing touched returns the target', () => {
  const target: FormatSelection = { xPost: true, carousel: false, reels: true };
  assert.deepEqual(applySuggestion(ALL_ON, target, new Set()), target);
});
