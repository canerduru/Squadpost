import test from 'node:test';
import assert from 'node:assert/strict';
import { ADAPT_USD_ESTIMATE, estimateAnalyzeUsd, estimateYoutubeCost } from './youtubeQuota';

test('topic search: one search call per topic plus up to 52 units each', () => {
  assert.deepEqual(estimateYoutubeCost('search', 1), { searches: 1, units: 52 });
  assert.deepEqual(estimateYoutubeCost('search', 8), { searches: 8, units: 416 });
});

test('follow check: two units per channel; adding a channel one unit; saved box one unit per 50 videos', () => {
  assert.deepEqual(estimateYoutubeCost('followCheck', 30), { searches: 0, units: 60 });
  assert.deepEqual(estimateYoutubeCost('followAdd', 1), { searches: 0, units: 1 });
  assert.deepEqual(estimateYoutubeCost('savedRefresh', 0), { searches: 0, units: 0 });
  assert.deepEqual(estimateYoutubeCost('savedRefresh', 51), { searches: 0, units: 2 });
});

test('video analysis estimate grows with length at ~100 tokens per second on Flash 2027 prices', () => {
  assert.ok(Math.abs(estimateAnalyzeUsd(60) - 0.0284) < 0.001);
  assert.ok(Math.abs(estimateAnalyzeUsd(180) - 0.0464) < 0.001);
  assert.equal(estimateAnalyzeUsd(0), estimateAnalyzeUsd(60), 'unknown length counts as 60 s');
  assert.equal(ADAPT_USD_ESTIMATE, 0.003);
});
