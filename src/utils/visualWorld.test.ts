import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorldImagePrompt,
  mergeClientWorld,
  parseVisualWorldDraft,
  worldUsesImages,
} from './visualWorld';
import type { VisualWorld } from '../types/content';

const world = (patch: Partial<VisualWorld> = {}): VisualWorld => ({
  family: 'cinematic-3d',
  motif: 'glossy orange toy rocket',
  materials: 'glossy plastic, brushed metal',
  lighting: 'dramatic rim light, night sky',
  palette: 'deep navy with orange accents',
  peopleRule: 'no-faces',
  allowScreens: false,
  status: 'draft',
  library: [],
  ...patch,
});

test('parseVisualWorldDraft accepts a valid draft and fills safe defaults', () => {
  const parsed = parseVisualWorldDraft({
    family: 'tactile-craft',
    motif: '  paper speech bubbles  ',
    materials: 'matte paper',
    lighting: 'warm spotlight',
    palette: 'plum and cream',
    peopleRule: 'bogus',
  });
  assert.equal(parsed?.family, 'tactile-craft');
  assert.equal(parsed?.motif, 'paper speech bubbles');
  assert.equal(parsed?.peopleRule, 'no-faces');
  assert.equal(parsed?.allowScreens, false);
  assert.equal(parsed?.status, 'draft');
  assert.deepEqual(parsed?.library, []);
});

test('parseVisualWorldDraft rejects unknown families and image families without a motif', () => {
  assert.equal(parseVisualWorldDraft({ family: 'vaporwave', motif: 'x' }), null);
  assert.equal(parseVisualWorldDraft({ family: 'cinematic-3d', motif: ' ' }), null);
  assert.equal(parseVisualWorldDraft(null), null);
  assert.equal(parseVisualWorldDraft({ family: 'typographic' })?.family, 'typographic');
});

test('mergeClientWorld keeps the server library and takes the rest from the client', () => {
  const stored = world({ library: [{ id: 'p1', kind: 'plate', mediaPath: 'a', mediaPublicUrl: '/a', description: 'd' }] });
  const incoming = world({ motif: 'new motif', library: [] });
  const merged = mergeClientWorld(stored, incoming);
  assert.equal(merged?.motif, 'new motif');
  assert.equal(merged?.library.length, 1);
  assert.equal(mergeClientWorld(stored, undefined), stored);
  assert.equal(mergeClientWorld(undefined, undefined), undefined);
  assert.deepEqual(mergeClientWorld(undefined, incoming)?.library, []);
});

test('buildWorldImagePrompt carries the world, scene, composition and hard rules', () => {
  const prompt = buildWorldImagePrompt({
    world: world(),
    scene: 'the rocket on a launch pad at dusk',
    brandName: 'Fırlat',
    niche: 'Startup launch arena',
    hasReferences: true,
  });
  assert.match(prompt, /glossy orange toy rocket/);
  assert.match(prompt, /the rocket on a launch pad at dusk/);
  assert.match(prompt, /top 35%/);
  assert.match(prompt, /No text, letters, numbers, logos or watermarks/);
  assert.match(prompt, /no human faces/i);
  assert.match(prompt, /no screens/i);
  assert.match(prompt, /reference images/);
  assert.doesNotMatch(
    buildWorldImagePrompt({ world: world(), scene: 's', brandName: 'b', niche: 'n', hasReferences: false }),
    /reference images/,
  );
});

test('worldUsesImages is true only for approved image families', () => {
  assert.equal(worldUsesImages(world({ status: 'approved' })), true);
  assert.equal(worldUsesImages(world({ status: 'draft' })), false);
  assert.equal(worldUsesImages(world({ status: 'approved', family: 'typographic' })), false);
  assert.equal(worldUsesImages(undefined), false);
});
