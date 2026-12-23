import test from 'node:test';
import assert from 'node:assert/strict';
import { flowSafeName, migrateLegacyPersona } from './castMigration';
import type { CastMember } from '../types/content';

type Ext = { storyPersona?: unknown; cast?: CastMember[] };
const migrate = (ext: Ext) => migrateLegacyPersona(ext);

const legacy = {
  enabled: true,
  characterName: 'Ada',
  characterRole: 'host',
  visualIdentityPrompt: 'navy coat',
  referenceImagePath: 'renders/uploads/a.png',
  referenceImagePublicUrl: '/renders/uploads/a.png',
  storyWorld: 'x',
  narratorMode: 'character_speaks',
  narratorPersona: '',
  ttsVoiceId: 'v1',
  ttsVoiceLabel: 'V1',
};

test('legacy persona becomes the main cast member', () => {
  const { ext, changed } = migrate({ storyPersona: legacy });
  assert.equal(changed, true);
  assert.deepEqual(ext.cast?.[0], {
    id: 'cast-main',
    name: 'Ada',
    role: 'host',
    personality: '',
    look: 'navy coat',
    voice: '',
    references: [{ path: 'renders/uploads/a.png', publicUrl: '/renders/uploads/a.png', view: 'front' }],
  });
  assert.deepEqual(Object.keys(ext.storyPersona as object).sort(), [
    'enabled', 'narratorMode', 'narratorPersona', 'storyWorld', 'ttsVoiceId', 'ttsVoiceLabel',
  ]);
});

test('flowSafeName strips spaces and Turkish letters', () => {
  assert.equal(flowSafeName('Ayşe Nur'), 'Ayse_Nur');
  assert.equal(flowSafeName('Işık Çağlar İpek'), 'Isik_Caglar_Ipek');
  const { ext } = migrate({ storyPersona: { ...legacy, characterName: 'Ayşe Nur' } });
  assert.equal(ext.cast?.[0].name, 'Ayse_Nur');
});

test('empty legacy fields add no cast but still drop the legacy keys', () => {
  const empty = { ...legacy, characterName: '', characterRole: '', visualIdentityPrompt: '', referenceImagePath: '', referenceImagePublicUrl: '' };
  const { ext, changed } = migrate({ storyPersona: empty });
  assert.equal(changed, true);
  assert.equal(ext.cast, undefined);
  assert.equal('characterName' in (ext.storyPersona as object), false);
});

test('an already migrated ext is returned untouched', () => {
  const input = { storyPersona: { enabled: true, storyWorld: 'x' }, cast: [] };
  const { ext, changed } = migrateLegacyPersona(input);
  assert.equal(changed, false);
  assert.equal(ext, input);
});

test('an existing cast wins over the legacy fields', () => {
  const cast: CastMember[] = [{ id: 'c1', name: 'Bo', role: '', personality: '', look: '', voice: '', references: [] }];
  const { ext, changed } = migrate({ storyPersona: legacy, cast });
  assert.equal(changed, true);
  assert.deepEqual(ext.cast, cast);
  assert.equal('characterName' in (ext.storyPersona as object), false);
});

test('a name over 32 characters is cut without a trailing underscore', () => {
  const name = flowSafeName(`${'a'.repeat(31)} bbbbb`);
  assert.ok(name.length <= 32);
  assert.equal(name.endsWith('_'), false);
});

test('a name that sanitizes to empty becomes Main', () => {
  const { ext } = migrate({ storyPersona: { ...legacy, characterName: '日本' } });
  assert.equal(ext.cast?.[0].name, 'Main');
});

test('a non-string legacy value is treated as empty', () => {
  const { ext } = migrate({ storyPersona: { ...legacy, characterName: 42 } });
  assert.equal(ext.cast?.[0].name, 'Main');
});

test('a non-object storyPersona is left alone', () => {
  for (const bad of ['oops', 42, ['characterName']]) {
    const input = { storyPersona: bad };
    const { ext, changed } = migrate(input);
    assert.equal(changed, false);
    assert.equal(ext, input);
  }
});

test('a role-only persona becomes a member named Main', () => {
  const { ext } = migrate({ storyPersona: { enabled: true, characterRole: 'host' } });
  assert.equal(ext.cast?.length, 1);
  assert.equal(ext.cast?.[0].name, 'Main');
  assert.equal(ext.cast?.[0].role, 'host');
});
