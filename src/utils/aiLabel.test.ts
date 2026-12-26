import test from 'node:test';
import assert from 'node:assert/strict';
import { aiLabelReminder } from './aiLabel';

test('post reminder for aiImagery packs and ai_influencer brands; profile reminder only for ai_influencer', () => {
  assert.deepEqual(aiLabelReminder({ aiImagery: true }, { projectType: 'founder_ig' }), { post: true, profile: false });
  assert.deepEqual(aiLabelReminder({}, { projectType: 'ai_influencer' }), { post: true, profile: true });
  assert.deepEqual(aiLabelReminder({ aiImagery: false }, { projectType: 'x_only' }), { post: false, profile: false });
  assert.deepEqual(aiLabelReminder({}, undefined), { post: false, profile: false });
});
