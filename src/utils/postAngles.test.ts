import test from 'node:test';
import assert from 'node:assert/strict';
import { POST_ANGLES, isPostAngle, postAngleLabel } from './postAngles';
import { translations, type TranslationDictionary } from '../i18n/translations';

function dictionary(language: 'EN' | 'TR'): TranslationDictionary {
  return translations[language] as TranslationDictionary;
}

test('POST_ANGLES lists exactly the five angles in display order', () => {
  assert.deepEqual([...POST_ANGLES], ['observation', 'myth', 'how-to', 'product-moment', 'offer']);
});

test('isPostAngle accepts only known angles', () => {
  assert.equal(isPostAngle('myth'), true);
  assert.equal(isPostAngle('how-to'), true);
  assert.equal(isPostAngle('auto'), false);
  assert.equal(isPostAngle(''), false);
  assert.equal(isPostAngle(undefined), false);
  assert.equal(isPostAngle(3), false);
});

test('postAngleLabel returns localized labels for every angle', () => {
  for (const angle of POST_ANGLES) {
    assert.ok(postAngleLabel(dictionary('EN'), angle).length > 0);
    assert.ok(postAngleLabel(dictionary('TR'), angle).length > 0);
  }
  assert.equal(postAngleLabel(dictionary('TR'), 'myth'), 'Yanlış inanış');
});
