import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import { chromeLaunchArgs, resolveChromeExecutable, setPageHtml } from './renderWorker.ts';
import { buildWorldReelHeadlineHtml } from './worldReels.ts';
import { buildCarouselSlideHtml } from '../src/utils/worldSlides.ts';
import { buildXCardPlaywrightHtml } from '../src/utils/studioHelpers.ts';
import { RENDER_FONT_STYLE } from '../src/utils/renderFonts.ts';
import { SEED_BRANDS } from '../src/data/seedData.ts';
import type { BrandProfile } from '../src/types/content.ts';

const brand: BrandProfile = { ...SEED_BRANDS[0], outputLanguage: 'TR' };

const slideHtml = () =>
  buildCarouselSlideHtml({
    slide: {
      id: 's1',
      slideNumber: 1,
      role: 'cover',
      headline: 'Yola çıkmadan önce tam kontrol.',
      body: 'Ağır işler şimdi İstanbul ekibinde.',
      footerNote: 'Kaydır',
      eyebrow: 'acme v2',
      emphasis: 'tam kontrol',
    },
    index: 0,
    totalSlides: 3,
    brand,
    stepPrefix: 'ADIM',
  });

const xCardHtml = () =>
  buildXCardPlaywrightHtml({
    xPost: { mainPost: 'Grup kaosu yerine tek eşleşme. 60 saniyede markalı sunum.', thread: [], bioOrReplyNote: '' },
    brand,
    style: 'bold-type',
  });

let browser: Browser | undefined;
after(async () => {
  if (browser) await browser.close();
});

async function fontsWithNetworkOff(html: string) {
  if (!browser) {
    const executablePath = resolveChromeExecutable();
    if (!executablePath) throw new Error('Local Chrome/Chromium executable not found.');
    browser = await chromium.launch({ executablePath, headless: true, args: chromeLaunchArgs() });
  }
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
  try {
    const requested: string[] = [];
    await page.route('**/*', (route) => {
      requested.push(route.request().url());
      return route.abort();
    });
    await setPageHtml(page, html);
    const fonts = await page.evaluate(() => {
      const quotes = /^\s*["']|["']\s*$/g;
      const renderFamilies = ['DM Sans', 'Plus Jakarta Sans', 'Fraunces', 'JetBrains Mono'];
      const used = new Set<string>();
      for (const el of Array.from(document.querySelectorAll('body *'))) {
        const hasText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim());
        if (hasText) used.add(getComputedStyle(el).fontFamily.split(',')[0].replace(quotes, ''));
      }
      const loaded = new Set<string>();
      document.fonts.forEach((face) => {
        if (face.status === 'loaded') loaded.add(face.family.replace(quotes, ''));
      });
      return { used: [...used].filter((f) => renderFamilies.includes(f)), loaded: [...loaded] };
    });
    return { requested, ...fonts };
  } finally {
    await page.close();
  }
}

for (const [name, build] of [
  ['carousel slide', slideHtml],
  ['X card', xCardHtml],
] as const) {
  test(`${name} loads its render fonts with the network off`, async () => {
    const { requested, used, loaded } = await fontsWithNetworkOff(build());
    assert.deepEqual(requested, []);
    assert.ok(used.length > 0, 'template uses no render font');
    for (const family of used) assert.ok(loaded.includes(family), `${family} not loaded (loaded: ${loaded.join(', ')})`);
  });
}

test('render HTML never links Google Fonts', () => {
  const reelHeadline = buildWorldReelHeadlineHtml({
    scene: { id: 'r1', sceneNumber: 1, startSec: 0, endSec: 3, type: 'kinetic_title', onScreenText: 'Tek eşleşme', voiceover: '' },
    brand,
    family: 'typographic',
  });
  for (const html of [slideHtml(), xCardHtml(), reelHeadline]) {
    assert.ok(!/fonts\.(googleapis|gstatic)\.com/.test(html));
    assert.ok(html.includes(RENDER_FONT_STYLE));
  }
});

test('every font file the render CSS references ships in public/render-fonts', () => {
  const files = [...RENDER_FONT_STYLE.matchAll(/url\(\/render-fonts\/([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(files.length >= 8);
  for (const file of files) {
    assert.ok(fs.existsSync(path.resolve(import.meta.dirname, '..', 'public', 'render-fonts', file)), file);
  }
});
