import type { RenderAuditFinding } from '../src/types/content.ts';

export const AUDIT_THRESHOLDS = {
  normalTextMinContrast: 4.5,
  normalTextErrorContrast: 3,
  largeTextMinContrast: 3,
  largeTextErrorContrast: 2,
  largeTextFontPx: 40,
  safeAreaPercent: 0.06,
} as const;

export type RGB = [number, number, number];

export interface TextMeasurement {
  target: string;
  rect: { x: number; y: number; width: number; height: number };
  fontSizePx: number;
  textColor: RGB;
  backgroundColor: RGB;
}

export interface CanvasSize {
  width: number;
  height: number;
}

function toLinear(channel: number): number {
  const s = channel / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance([r, g, b]: RGB): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function contrastRatio(fg: RGB, bg: RGB): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function buildFindings(
  measurements: TextMeasurement[],
  canvas: CanvasSize,
  thresholds: typeof AUDIT_THRESHOLDS = AUDIT_THRESHOLDS,
): RenderAuditFinding[] {
  const findings: RenderAuditFinding[] = [];

  for (const m of measurements) {
    const isLarge = m.fontSizePx >= thresholds.largeTextFontPx;
    const minOk = isLarge ? thresholds.largeTextMinContrast : thresholds.normalTextMinContrast;
    const minError = isLarge ? thresholds.largeTextErrorContrast : thresholds.normalTextErrorContrast;
    const ratio = contrastRatio(m.textColor, m.backgroundColor);

    if (ratio < minError) {
      findings.push({ level: 'error', type: 'low-contrast', target: m.target, contrastRatio: ratio });
    } else if (ratio < minOk) {
      findings.push({ level: 'warning', type: 'low-contrast', target: m.target, contrastRatio: ratio });
    }

    const overflowRight = m.rect.x + m.rect.width - canvas.width;
    const overflowBottom = m.rect.y + m.rect.height - canvas.height;
    const overflowLeft = -m.rect.x;
    const overflowTop = -m.rect.y;
    const maxOverflow = Math.max(overflowRight, overflowBottom, overflowLeft, overflowTop);
    const overflows = maxOverflow > 0;
    if (overflows) {
      findings.push({
        level: 'error',
        type: 'overflow',
        target: m.target,
        overflowPx: Math.round(maxOverflow),
      });
    }

    if (!overflows) {
      const safeBand = canvas.height * thresholds.safeAreaPercent;
      const topViolation = m.rect.y < safeBand;
      const bottomViolation = m.rect.y + m.rect.height > canvas.height - safeBand;
      if (topViolation) {
        findings.push({ level: 'warning', type: 'unsafe-area', target: m.target, edge: 'top' });
      } else if (bottomViolation) {
        findings.push({ level: 'warning', type: 'unsafe-area', target: m.target, edge: 'bottom' });
      }
    }
  }

  return findings;
}

export interface AuditablePage {
  evaluate: <T, A>(fn: (arg: A) => T | Promise<T>, arg?: A) => Promise<T>;
  screenshot: (options: { type: 'png' }) => Promise<Buffer>;
}

export interface RenderAuditResult {
  findings: RenderAuditFinding[];
  checkedAt: string;
}

interface RawMeasurement {
  target: string;
  rect: { x: number; y: number; width: number; height: number };
  fontSizePx: number;
  textColor: RGB;
  textAlpha: number;
}

interface RawScan {
  measurements: RawMeasurement[];
  canvas: CanvasSize;
}

export async function auditRenderedPage(
  page: AuditablePage,
  thresholds: typeof AUDIT_THRESHOLDS = AUDIT_THRESHOLDS,
  targetPrefix = '',
): Promise<RenderAuditResult> {
  const scan = await page.evaluate<RawScan, undefined>(() => {
    const measurements: RawMeasurement[] = [];
    let idx = 0;
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const hasDirectText = Array.from(el.childNodes).some(
        (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim(),
      );
      if (!hasDirectText) continue;
      const style = window.getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none' || parseFloat(style.opacity) === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      (el as HTMLElement).setAttribute('data-audit-idx', String(idx));
      const firstClass = el.className ? el.className.toString().split(' ')[0] : '';
      const rgbMatch = style.color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
      const textColor: [number, number, number] = rgbMatch
        ? [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])]
        : [0, 0, 0];
      measurements.push({
        target: `${el.tagName.toLowerCase()}${firstClass ? `.${firstClass}` : ''}`,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        fontSizePx: parseFloat(style.fontSize),
        textColor,
        textAlpha: rgbMatch?.[4] !== undefined ? Number(rgbMatch[4]) : 1,
      });
      idx += 1;
    }
    return {
      measurements,
      canvas: { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight },
    };
  });

  if (scan.measurements.length === 0) {
    return { findings: [], checkedAt: new Date().toISOString() };
  }

  await page.evaluate<void, number>((count) => {
    for (let i = 0; i < count; i += 1) {
      const el = document.querySelector(`[data-audit-idx="${i}"]`) as HTMLElement | null;
      if (el) {
        // Hide only the glyphs: the element's own background (badge, chip) must stay in the screenshot.
        el.setAttribute('data-audit-prev-style', el.getAttribute('style') ?? '');
        el.style.setProperty('color', 'transparent', 'important');
        el.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
        el.style.setProperty('text-shadow', 'none', 'important');
      }
    }
  }, scan.measurements.length);

  const screenshotBuffer = await page.screenshot({ type: 'png' });
  const base64 = screenshotBuffer.toString('base64');
  const points = scan.measurements.map((m) => ({
    x: m.rect.x + m.rect.width / 2,
    y: m.rect.y + m.rect.height / 2,
  }));

  const backgrounds = await page.evaluate<RGB[], { base64: string; points: { x: number; y: number }[] }>(
    ({ base64, points }) =>
      new Promise<RGB[]>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const canvasEl = document.createElement('canvas');
          canvasEl.width = img.width;
          canvasEl.height = img.height;
          const ctx = canvasEl.getContext('2d');
          if (!ctx) {
            resolve(points.map(() => [255, 255, 255] as RGB));
            return;
          }
          ctx.drawImage(img, 0, 0);
          resolve(
            points.map(({ x, y }) => {
              const px = Math.min(Math.max(Math.round(x), 0), img.width - 1);
              const py = Math.min(Math.max(Math.round(y), 0), img.height - 1);
              const data = ctx.getImageData(px, py, 1, 1).data;
              return [data[0], data[1], data[2]] as RGB;
            }),
          );
        };
        img.src = `data:image/png;base64,${base64}`;
      }),
    { base64, points },
  );

  await page.evaluate<void, number>((count) => {
    for (let i = 0; i < count; i += 1) {
      const el = document.querySelector(`[data-audit-idx="${i}"]`) as HTMLElement | null;
      if (el) {
        const prev = el.getAttribute('data-audit-prev-style') ?? '';
        if (prev) el.setAttribute('style', prev);
        else el.removeAttribute('style');
        el.removeAttribute('data-audit-prev-style');
        el.removeAttribute('data-audit-idx');
      }
    }
  }, scan.measurements.length);

  const measurements: TextMeasurement[] = scan.measurements.map((m, i) => ({
    target: targetPrefix ? `${targetPrefix}.${m.target}` : m.target,
    rect: m.rect,
    fontSizePx: m.fontSizePx,
    textColor: m.textColor.map((c, ch) => Math.round(m.textAlpha * c + (1 - m.textAlpha) * backgrounds[i][ch])) as RGB,
    backgroundColor: backgrounds[i],
  }));

  return {
    findings: buildFindings(measurements, scan.canvas, thresholds),
    checkedAt: new Date().toISOString(),
  };
}
