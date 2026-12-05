import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  draftVisualWorld,
  generateSceneAsset,
  generateWorldPlates,
  generateWorldSamples,
  referencePathsFor,
  type GenAiLike,
} from './visualWorldService.ts';
import { SEED_BRANDS } from '../src/data/seedData.ts';
import type { VisualWorld } from '../src/types/content.ts';

const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

function fakeAi(textPayload: unknown, calls: unknown[] = []): GenAiLike {
  return {
    models: {
      generateContent: async (req: { config?: { responseModalities?: string[] } }) => {
        calls.push(req);
        if (req.config?.responseModalities?.includes('IMAGE')) {
          return { candidates: [{ content: { parts: [{ inlineData: { data: PNG_1PX, mimeType: 'image/png' } }] } }] };
        }
        return { text: JSON.stringify(textPayload) };
      },
    },
  } as unknown as GenAiLike;
}

const approvedWorld = (rootDir: string): VisualWorld => {
  const sample = path.join('renders', 'b', 'world', 'sample-1.png');
  fs.mkdirSync(path.join(rootDir, 'renders', 'b', 'world'), { recursive: true });
  fs.writeFileSync(path.join(rootDir, sample), Buffer.from(PNG_1PX, 'base64'));
  return {
    family: 'cinematic-3d',
    motif: 'orange rocket',
    materials: 'glossy plastic',
    lighting: 'rim light',
    palette: 'navy and orange',
    peopleRule: 'none',
    allowScreens: false,
    status: 'approved',
    library: [{ id: 'sample-1', kind: 'sample', mediaPath: sample, mediaPublicUrl: '/' + sample, description: 'hero' }],
  };
};

test('draftVisualWorld parses the model JSON into a draft world', async () => {
  const world = await draftVisualWorld(
    fakeAi({ family: 'tactile-craft', motif: 'paper bubbles', materials: 'paper', lighting: 'warm', palette: 'plum', peopleRule: 'none', allowScreens: false }),
    'text-model',
    SEED_BRANDS[0],
  );
  assert.equal(world.family, 'tactile-craft');
  assert.equal(world.status, 'draft');
});

test('draftVisualWorld throws on an invalid draft', async () => {
  await assert.rejects(draftVisualWorld(fakeAi({ family: 'nope' }), 'm', SEED_BRANDS[0]), /visual world/i);
});

test('generateWorldSamples saves three sample images under the brand world folder', async () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-'));
  try {
    const world = { ...approvedWorld(rootDir), library: [] };
    const assets = await generateWorldSamples(fakeAi({}), 'img', SEED_BRANDS[0], world, rootDir);
    assert.equal(assets.length, 3);
    assert.ok(assets.every((a) => a.kind === 'sample' && fs.existsSync(path.join(rootDir, a.mediaPath))));
    assert.match(assets[0].mediaPublicUrl, /^\/renders\/brand-.*\/world\/sample-/);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('generateWorldPlates asks for descriptions then renders one plate per description with references', async () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-'));
  const calls: Array<{ contents?: Array<{ parts: unknown[] }> }> = [];
  try {
    const world = approvedWorld(rootDir);
    const plates = await generateWorldPlates(
      fakeAi({ plates: ['empty launch pad at night', 'rocket fin close-up'] }, calls),
      'text',
      'img',
      SEED_BRANDS[0],
      world,
      rootDir,
    );
    assert.equal(plates.length, 2);
    assert.equal(plates[0].description, 'empty launch pad at night');
    const imageCall = calls[1];
    assert.equal(imageCall.contents?.[0].parts.length, 2);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('generateSceneAsset returns a scene asset and referencePathsFor picks at most two samples', async () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-'));
  try {
    const world = approvedWorld(rootDir);
    const asset = await generateSceneAsset(fakeAi({}), 'img', SEED_BRANDS[0], world, 'rocket at dusk', rootDir);
    assert.equal(asset.kind, 'scene');
    assert.equal(asset.description, 'rocket at dusk');
    const many = { ...world, library: [...world.library, ...world.library, ...world.library] };
    assert.equal(referencePathsFor(many).length, 2);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
