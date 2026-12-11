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
