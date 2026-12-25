import test from 'node:test';
import assert from 'node:assert/strict';
import { translations, type TranslationDictionary, type UILanguage } from '../i18n/translations';
import { planProblemText, publishErrorText, publishWarningText } from './publishErrors';

const coded = (code: string, message = 'server message') => Object.assign(new Error(message), { code });

test('publishErrorText translates known server codes and keeps the server message otherwise', () => {
  const en = translations.EN;
  const tr = translations['TR' as UILanguage] as TranslationDictionary;
  assert.equal(publishErrorText(en, coded('pack_not_approved'), 'fallback'), en.publish.errorPackNotApproved);
  assert.equal(publishErrorText(tr, coded('pack_not_approved'), 'fallback'), tr.publish.errorPackNotApproved);
  assert.equal(publishErrorText(en, coded('render_stale'), 'fallback'), en.publish.errorRenderStale);
  assert.equal(publishErrorText(en, coded('remote_cancel_failed'), 'fallback'), en.publish.errorRemoteCancelFailed);
  assert.equal(publishErrorText(en, coded('zernio_not_configured'), 'fallback'), en.publish.errorZernioNotConfigured);
  assert.match(publishErrorText(en, coded('publish_failed', 'balance is zero'), 'fallback'), /balance is zero/);
  assert.equal(publishErrorText(en, coded('unknown_code', 'server says'), 'fallback'), 'server says');
  assert.equal(publishErrorText(en, 'not an error', 'fallback'), 'fallback');
});

test('publishErrorText translates the schedule and status codes the server sends', () => {
  const en = translations.EN;
  const tr = translations['TR' as UILanguage] as TranslationDictionary;
  const cases: Array<[string, (t: TranslationDictionary) => string]> = [
    ['guardrail_blocked', (t) => t.publish.errorGuardrailBlocked],
    ['invalid_schedule_time', (t) => t.publish.errorInvalidScheduleTime],
    ['pack_not_found', (t) => t.publish.errorPackNotFound],
    ['brand_not_found', (t) => t.publish.errorBrandNotFound],
    ['sync_failed', (t) => t.publish.errorSyncFailed],
    ['invalid_status_change', (t) => t.publish.errorInvalidStatusChange],
  ];
  for (const [code, text] of cases) {
    assert.equal(publishErrorText(en, coded(code), 'fallback'), text(en), code);
    assert.equal(publishErrorText(tr, coded(code), 'fallback'), text(tr), code);
    assert.notEqual(text(tr), text(en), `${code} has its own Turkish text`);
  }
});

test('plan problems and warnings name the post they are about', () => {
  const en = translations.EN;
  assert.equal(planProblemText(en, { target: 'carousel', code: 'render_missing' }), `${en.publish.targetCarousel}: ${en.publish.problemRenderMissing}`);
  assert.equal(publishWarningText(en, 'reply_note_not_posted'), en.publish.warningReplyNote);
  assert.equal(publishWarningText(en, 'not_connected:reels'), en.publish.warningNotConnected.replace('{target}', en.publish.targetReels));
  assert.equal(publishWarningText(en, 'already_published:x'), en.publish.warningAlreadyPublished.replace('{target}', en.publish.targetX));
  assert.equal(planProblemText(en, { target: 'x', code: 'trend_manual' }), `${en.publish.targetX}: ${en.publish.problemTrendManual}`);
  assert.equal(publishWarningText(en, 'trend_manual:x'), en.publish.warningTrendManual);
  assert.equal(publishWarningText(en, 'something_new'), 'something_new');
});
