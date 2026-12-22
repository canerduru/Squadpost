import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, type Browser } from 'playwright-core';
import { chromeLaunchArgs, resolveChromeExecutable } from './renderWorker.ts';
import { auditRenderedPage, buildFindings, contrastRatio, relativeLuminance } from './renderAudit.ts';

test('relativeLuminance: white is 1, black is 0', () => {
  assert.equal(relativeLuminance([255, 255, 255]), 1);
  assert.equal(relativeLuminance([0, 0, 0]), 0);
});

test('contrastRatio: black on white is 21:1, same color is 1:1', () => {
  assert.equal(Math.round(contrastRatio([0, 0, 0], [255, 255, 255])), 21);
  assert.equal(contrastRatio([100, 100, 100], [100, 100, 100]), 1);
});

test('buildFindings: low contrast normal text produces a finding at the right level', () => {
  const findings = buildFindings(
    [
      {
        target: 'h1.headline',
        rect: { x: 10, y: 200, width: 100, height: 20 },
        fontSizePx: 16,
        textColor: [120, 120, 120],
        backgroundColor: [140, 140, 140],
      },
    ],
    { width: 1080, height: 1350 },
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].type, 'low-contrast');
  assert.equal(findings[0].level, 'error');
  assert.equal(typeof findings[0].contrastRatio, 'number');
});

test('buildFindings: large text uses the relaxed 3:1/2:1 thresholds', () => {
  const findings = buildFindings(
    [
      {
        target: 'h1.headline',
        rect: { x: 10, y: 200, width: 100, height: 20 },
        fontSizePx: 48,
        textColor: [90, 90, 90],
        backgroundColor: [160, 160, 160],
      },
    ],
    { width: 1080, height: 1350 },
  );
  // ~2.3:1 contrast: below large-text error threshold (2) is false, below min (3) is true -> warning
  assert.equal(findings.length, 1);
  assert.equal(findings[0].level, 'warning');
});

test('buildFindings: text box overflowing the canvas produces an overflow error', () => {
  const findings = buildFindings(
    [
      {
        target: 'p.body-copy',
        rect: { x: 900, y: 10, width: 300, height: 20 },
        fontSizePx: 16,
        textColor: [0, 0, 0],
        backgroundColor: [255, 255, 255],
      },
    ],
    { width: 1080, height: 1350 },
  );
  const overflow = findings.find((f) => f.type === 'overflow');
  assert.ok(overflow);
  assert.equal(overflow!.level, 'error');
  assert.equal(overflow!.overflowPx, 120);
});

test('buildFindings: text in the top safe margin produces an unsafe-area warning', () => {
  const findings = buildFindings(
    [
      {
        target: 'span.eyebrow',
        rect: { x: 10, y: 5, width: 100, height: 10 },
        fontSizePx: 16,
        textColor: [0, 0, 0],
        backgroundColor: [255, 255, 255],
      },
    ],
    { width: 1080, height: 1350 },
  );
  const unsafe = findings.find((f) => f.type === 'unsafe-area');
  assert.ok(unsafe);
  assert.equal(unsafe!.edge, 'top');
});

test('buildFindings: clean measurement produces no findings', () => {
  const findings = buildFindings(
    [
      {
        target: 'h1.headline',
        rect: { x: 100, y: 200, width: 400, height: 60 },
        fontSizePx: 48,
        textColor: [17, 17, 17],
        backgroundColor: [250, 250, 250],
      },
    ],
    { width: 1080, height: 1350 },
  );
  assert.deepEqual(findings, []);
});

let sharedBrowser: Browser | undefined;
async function getBrowser(): Promise<Browser> {
  if (!sharedBrowser) {
    const executablePath = resolveChromeExecutable();
    if (!executablePath) throw new Error('Local Chrome/Chromium executable not found.');
    sharedBrowser = await chromium.launch({ executablePath, headless: true, args: chromeLaunchArgs() });
  }
  return sharedBrowser;
}

after(async () => {
  if (sharedBrowser) await sharedBrowser.close();
});

test('auditRenderedPage: flags low-contrast text on a solid-color background', async () => {
  const browser = await getBrowser();
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  try {
    await page.setContent(`
      <html><body style="margin:0;width:400px;height:300px;background:#999999;">
        <h1 style="position:absolute;left:20px;top:120px;color:#8a8a8a;font-size:16px;">Low contrast text</h1>
      </body></html>
    `);
    const result = await auditRenderedPage(page);
    const lowContrast = result.findings.find((f) => f.type === 'low-contrast');
    assert.ok(lowContrast, 'expected a low-contrast finding');
  } finally {
    await page.close();
  }
});

test('auditRenderedPage: a clean, high-contrast layout produces no findings', async () => {
  const browser = await getBrowser();
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  try {
    await page.setContent(`
      <html><body style="margin:0;width:400px;height:300px;background:#ffffff;">
        <h1 style="position:absolute;left:20px;top:120px;color:#111111;font-size:32px;">Clean heading</h1>
      </body></html>
    `);
    const result = await auditRenderedPage(page);
    assert.deepEqual(result.findings, []);
  } finally {
    await page.close();
  }
});

test('auditRenderedPage: text overflowing the canvas produces an overflow finding', async () => {
  const browser = await getBrowser();
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  try {
    await page.setContent(`
      <html><body style="margin:0;width:400px;height:300px;background:#ffffff;">
        <h1 style="position:absolute;left:350px;top:120px;width:300px;color:#111111;font-size:32px;">Off canvas</h1>
      </body></html>
    `);
    const result = await auditRenderedPage(page);
    const overflow = result.findings.find((f) => f.type === 'overflow');
    assert.ok(overflow);
  } finally {
    await page.close();
  }
});

test('auditRenderedPage: semi-transparent text is blended with its background before measuring', async () => {
  const browser = await getBrowser();
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  try {
    await page.setContent(`
      <html><body style="margin:0;width:400px;height:300px;background:#555555;">
        <p style="position:absolute;left:40px;top:120px;margin:0;color:rgba(255,255,255,0.4);font-size:22px;">Muted text</p>
      </body></html>
    `);
    const result = await auditRenderedPage(page);
    const contrast = result.findings.find((f) => f.type === 'low-contrast');
    assert.equal(contrast?.level, 'error');
    assert.ok(contrast?.contrastRatio !== undefined && contrast.contrastRatio < 3);
  } finally {
    await page.close();
  }
});

test('auditRenderedPage: a badge measures its own background, not the page behind it', async () => {
  const browser = await getBrowser();
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  try {
    await page.setContent(`
      <html><body style="margin:0;width:400px;height:300px;background:#111111;">
        <span style="position:absolute;left:40px;top:120px;background:#FEF3C7;color:#92400E;font-size:22px;padding:8px 18px;border-radius:999px;">EXAMPLE</span>
      </body></html>
    `);
    const result = await auditRenderedPage(page);
    assert.deepEqual(result.findings, []);
  } finally {
    await page.close();
  }
});
