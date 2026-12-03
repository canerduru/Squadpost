import test from 'node:test';
import assert from 'node:assert/strict';
import { formatMessage, translations } from './translations';

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, fullKey));
    } else {
      keys.push(fullKey);
    }
  }
  return keys.sort();
}

test('EN and TR translation dictionaries have 100% key parity and non-empty strings', () => {
  const enKeys = flattenKeys(translations.EN as unknown as Record<string, unknown>);
  const trKeys = flattenKeys(translations.TR as unknown as Record<string, unknown>);

  assert.deepEqual(enKeys, trKeys);
  assert.ok(enKeys.length > 100, 'Expected comprehensive dictionary coverage');

  const checkNonEmpty = (obj: Record<string, unknown>, lang: string, path = '') => {
    for (const [k, v] of Object.entries(obj)) {
      const nextPath = path ? `${path}.${k}` : k;
      if (typeof v === 'string') {
        assert.ok(v.trim().length > 0, `Empty translation string at ${lang}.${nextPath}`);
      } else if (v && typeof v === 'object') {
        checkNonEmpty(v as Record<string, unknown>, lang, nextPath);
      }
    }
  };

  checkNonEmpty(translations.EN as unknown as Record<string, unknown>, 'EN');
  checkNonEmpty(translations.TR as unknown as Record<string, unknown>, 'TR');
});

test('formatMessage interpolates dynamic placeholders cleanly', () => {
  assert.equal(
    formatMessage(translations.TR.create.brandMetaSummary, {
      lang: 'EN',
      bannedCount: 7,
      exampleCount: 3,
    }),
    'EN · 7 yasaklı ifade · 3 örnek',
  );
  assert.equal(
    formatMessage(translations.EN.carousel.editingSlide, { current: 2, total: 5 }),
    'Editing Slide 2 of 5',
  );
});
