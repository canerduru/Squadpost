import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// The components are written with light-theme colors; src/index.css repaints them under .squadpost-dark.
// A light class without a rule there shows up as a light patch (or dark text) in the dark cockpit.
const ROOT = path.resolve(import.meta.dirname, '..');
const CARD: Rgb = [0x12, 0x17, 0x22];

// Classes that stay light on purpose. Brand previews take their colors from inline styles, so none are needed today.
const ALLOWED_LIGHT = new Set<string>([]);

type Rgb = [number, number, number];

const hexToRgb = (hex: string): Rgb => {
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
};

const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

// Light means a light neutral or pastel surface/border (after its opacity over a dark card), or dark text.
// Saturated accents such as the green live glow or the blue action color are dark-theme colors already.
function isLightClass(kind: string, rgb: Rgb, alpha: number): boolean {
  if (kind === 'text') return luminance(rgb) < 0.15;
  const mixed = rgb.map((v, i) => v * alpha + CARD[i] * (1 - alpha)) as Rgb;
  const l = luminance(mixed);
  const neutral = Math.max(...mixed) - Math.min(...mixed) < 24;
  return l > 0.5 || (neutral && l > 0.15);
}

const CLASS_PATTERN = /(?<![\w\-[])(?:[a-z-]+:)*(bg|border|text|divide)-(\[#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\]|white|black)(\/\d+)?(?![\w-])/g;
const cssEscape = (token: string) => token.replace(/[[\]#/:.]/g, (c) => `\\${c}`);

function sourceFiles(): string[] {
  const dir = path.join(ROOT, 'src/components');
  return [
    ...fs.readdirSync(dir).filter((f) => f.endsWith('.tsx')).map((f) => path.join(dir, f)),
    path.join(ROOT, 'src/App.tsx'),
  ];
}

test('isLightClass separates light-theme leftovers from dark-theme colors', () => {
  assert.equal(isLightClass('bg', hexToRgb('FAFAFA'), 0.4), true);
  assert.equal(isLightClass('bg', hexToRgb('FEF2F2'), 1), true);
  assert.equal(isLightClass('bg', [255, 255, 255], 0.1), false);
  assert.equal(isLightClass('bg', hexToRgb('22C55E'), 1), false);
  assert.equal(isLightClass('text', hexToRgb('92400E'), 1), true);
  assert.equal(isLightClass('text', hexToRgb('F1F5F9'), 1), false);
});

test('every light color class in the components has a .squadpost-dark rule in index.css', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
  const missing = new Map<string, Set<string>>();
  for (const file of sourceFiles()) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(CLASS_PATTERN)) {
      const [token, kind, color, hex, opacity] = match;
      const rgb: Rgb = hex ? hexToRgb(hex) : color === 'white' ? [255, 255, 255] : [0, 0, 0];
      const alpha = opacity ? Number(opacity.slice(1)) / 100 : 1;
      if (!isLightClass(kind, rgb, alpha) || ALLOWED_LIGHT.has(token)) continue;
      if (css.includes(`.squadpost-dark .${cssEscape(token)}`)) continue;
      if (!missing.has(token)) missing.set(token, new Set());
      missing.get(token)!.add(path.basename(file));
    }
  }
  const report = [...missing].map(([token, files]) => `${token} (${[...files].join(', ')})`);
  assert.deepEqual(report, [], `light classes without a dark rule:\n${report.join('\n')}`);
});
