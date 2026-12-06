import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_BRANDS } from '../src/data/seedData.ts';
import type { BrandProfile, ReelsScene, VisualFamily } from '../src/types/content.ts';
import {
  CAPTION_BOX,
  REEL_SAFE_AREA,
  WORLD_XFADE_SEC,
  buildBackgroundFilter,
  buildWorldReelCaptionHtml,
  captionBoxY,
  worldCaptionPosition,
  buildWorldReelHeadlineHtml,
  worldReelPalette,
} from './worldReels.ts';

const scene: ReelsScene = {
  id: 's1',
  sceneNumber: 1,
  startSec: 0,
  endSec: 3,
  type: 'kinetic_title',
  onScreenText: 'Cost <$0.05 & fast shipping',
  voiceover: 'Say <hello> & smile',
};

function brandWith(family: VisualFamily, kit: Partial<BrandProfile['visualKit']> = {}): BrandProfile {
  const base = SEED_BRANDS[0];
  return {
    ...base,
    visualKit: { ...base.visualKit, ...kit },
    visualWorld: {
      family,
      motif: 'm',
      materials: '',
      lighting: '',
      palette: '',
      peopleRule: 'none',
      allowScreens: false,
      status: 'approved',
      library: [],
    },
  };
}

test('buildWorldReelHeadlineHtml is a transparent overlay that escapes text and colours the emphasis', () => {
  const html = buildWorldReelHeadlineHtml({ scene, brand: brandWith('cinematic-3d'), family: 'cinematic-3d' });
  assert.equal(html.includes('family-cinematic-3d'), true);
  assert.equal(html.includes('background: transparent'), true);
  assert.equal(html.includes('Cost &lt;$0.05 &amp; '), true);
  assert.equal(html.includes('<span class="em">fast shipping</span>'), true);
  assert.equal(html.includes('<script'), false);
});

test('buildWorldReelHeadlineHtml keeps text inside the Instagram safe area', () => {
  const html = buildWorldReelHeadlineHtml({ scene, brand: brandWith('editorial-photo'), family: 'editorial-photo' });
  const top = Number(html.match(/\.top \{[^}]*top: (\d+)px/)![1]);
  const footBottom = Number(html.match(/\.foot \{[^}]*bottom: (\d+)px/)![1]);
  assert.equal(top >= REEL_SAFE_AREA.top, true);
  assert.equal(footBottom >= REEL_SAFE_AREA.bottom, true);
  assert.equal(CAPTION_BOX.y >= REEL_SAFE_AREA.top, true);
  assert.equal(CAPTION_BOX.y + CAPTION_BOX.height <= 1920 - REEL_SAFE_AREA.bottom, true);
});

test('buildWorldReelHeadlineHtml puts the logo in a chip for craft and editorial worlds', () => {
  const logo = 'data:image/png;base64,AAAA';
  const craft = buildWorldReelHeadlineHtml({ scene, brand: brandWith('tactile-craft'), family: 'tactile-craft', logoDataUri: logo });
  assert.equal(craft.includes('class="logo chip"'), true);
  assert.equal(craft.includes('class="label"'), true);
  const cine = buildWorldReelHeadlineHtml({ scene, brand: brandWith('cinematic-3d'), family: 'cinematic-3d', logoDataUri: logo });
  assert.equal(cine.includes('class="logo"'), true);
});

test('buildWorldReelHeadlineHtml renders typographic worlds two-tone without a scrim', () => {
  const brand = brandWith('typographic', { bgColor: '#F4F3EE', textColor: '#16150F', accentColor: '#16150F' });
  const html = buildWorldReelHeadlineHtml({ scene, brand, family: 'typographic' });
  assert.equal(html.includes('family-typographic'), true);
  assert.equal(html.includes('headline two-tone'), true);
  assert.equal(html.includes('.scrim { position: absolute; inset: 0; background: none; }'), true);
});

test('worldReelPalette keeps typographic on the brand background and darkens cinematic stages', () => {
  const light = worldReelPalette(brandWith('typographic', { bgColor: '#F4F3EE', textColor: '#16150F' }), 'typographic');
  assert.equal(light.stage, '#F4F3EE');
  assert.equal(light.ink, '#16150F');
  const cine = worldReelPalette(brandWith('cinematic-3d', { bgColor: '#F4F3EE' }), 'cinematic-3d');
  assert.equal(cine.ink, '#FFFFFF');
  assert.notEqual(cine.stage, '#F4F3EE');
});

test('buildWorldReelCaptionHtml highlights only the active word and escapes text', () => {
  const html = buildWorldReelCaptionHtml({
    words: ['Say', '<hello>', '&', 'smile'],
    activeIndex: 1,
    brand: brandWith('cinematic-3d'),
    family: 'cinematic-3d',
  });
  assert.equal(html.includes('<span class="w active">&lt;hello&gt;</span>'), true);
  assert.equal(html.includes('<span class="w">Say</span>'), true);
  assert.equal(html.match(/class="w active"/g)!.length, 1);
  const size = Number(html.match(/\.w \{[^}]*font-size: (\d+)px/)![1]);
  assert.equal(size >= 64, true);
  assert.equal(html.includes(`height: ${CAPTION_BOX.height}px`), true);
});

test('captionBoxY keeps bottom captions in place and centres them vertically on request', () => {
  assert.equal(captionBoxY('bottom'), CAPTION_BOX.y);
  assert.equal(captionBoxY('center'), (1920 - CAPTION_BOX.height) / 2);
});

test('WORLD_XFADE_SEC is a whole number of frames', () => {
  assert.equal(WORLD_XFADE_SEC * 30, 8);
});

test('buildBackgroundFilter fits screen demos inside the frame on the stage colour and covers other images', () => {
  const fit = buildBackgroundFilter({ kind: 'fit', sceneIndex: 0, frames: 90, stage: '#0A0B0C' });
  assert.match(fit, /force_original_aspect_ratio=decrease/);
  assert.match(fit, /pad=1080:1920:\(ow-iw\)\/2:\(oh-ih\)\/2:color=0x0A0B0C/);
  assert.doesNotMatch(fit, /crop=/);
  const cover = buildBackgroundFilter({ kind: 'image', sceneIndex: 0, frames: 90, stage: '#0A0B0C' });
  assert.match(cover, /force_original_aspect_ratio=increase,crop=/);
  assert.match(cover, /zoompan=.*d=90/);
  assert.match(buildBackgroundFilter({ kind: 'video', sceneIndex: 0, frames: 90, stage: '#000000' }), /crop=1080:1920/);
  assert.equal(buildBackgroundFilter({ kind: 'color', sceneIndex: 0, frames: 90, stage: '#000000' }), 'setsar=1');
});

test('world reels keep captions in the lower third unless the pack explicitly asks for the centre', () => {
  assert.equal(worldCaptionPosition(undefined), 'bottom');
  assert.equal(worldCaptionPosition('bottom'), 'bottom');
  assert.equal(worldCaptionPosition('center'), 'center');
});
