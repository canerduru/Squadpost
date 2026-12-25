import type { CarouselSlide } from '../types/content';
import { resolveSlideVisual } from './slideVisuals';

function sentence(text: string | undefined): string {
  const trimmed = text?.trim() ?? '';
  if (!trimmed) return '';
  return /[.!?…:]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function labelled(label: string | undefined, text: string | undefined): string | undefined {
  if (!text?.trim()) return undefined;
  return label?.trim() ? `${label.trim()}: ${text.trim()}` : text;
}

// Describes what the render shows: the same resolved slide the templates draw (clipped lists, and only the
// proof data of the slide's own template, dropped below its threshold).
export function slideAltText(slide: CarouselSlide): string {
  const custom = slide.altText?.trim();
  if (custom) return custom;

  const visual = resolveSlideVisual(slide);
  const proof = visual.proofData ?? {};
  const proofParts: Array<string | undefined> =
    visual.archetype === 'steps'
      ? (proof.steps ?? []).map((step, idx) =>
          step.detail?.trim() ? `${idx + 1}. ${step.title}: ${step.detail}` : `${idx + 1}. ${step.title}`,
        )
      : visual.archetype === 'metric-proof'
        ? [[proof.metricValue, proof.metricLabel].filter((p) => p?.trim()).join(' ')]
        : visual.archetype === 'before-after'
          ? [labelled(proof.beforeLabel, proof.beforeText), labelled(proof.afterLabel, proof.afterText)]
          : visual.archetype === 'chat'
            ? (proof.chatItems ?? []).map((item) => item.text)
            : [];
  return [visual.headline, visual.body, ...proofParts].map(sentence).filter(Boolean).join(' ');
}

export function buildAltTextMarkdown(slides: CarouselSlide[], fileNames: string[]): string {
  const lines = slides.map((slide, idx) => {
    const file = fileNames[idx] ? `${fileNames[idx]} — ` : '';
    return `${idx + 1}. ${file}${slideAltText(slide)}`;
  });
  return `# Alt text\n\n${lines.join('\n')}\n`;
}
