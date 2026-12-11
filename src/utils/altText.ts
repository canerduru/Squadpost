import type { CarouselSlide } from '../types/content';

function sentence(text: string | undefined): string {
  const trimmed = text?.trim() ?? '';
  if (!trimmed) return '';
  return /[.!?…:]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function labelled(label: string | undefined, text: string | undefined): string | undefined {
  if (!text?.trim()) return undefined;
  return label?.trim() ? `${label.trim()}: ${text.trim()}` : text;
}

export function slideAltText(slide: CarouselSlide): string {
  const custom = slide.altText?.trim();
  if (custom) return custom;

  const proof = slide.proofData;
  const parts = [
    slide.headline,
    slide.body,
    ...(proof?.steps ?? []).map((step, idx) =>
      step.detail?.trim() ? `${idx + 1}. ${step.title}: ${step.detail}` : `${idx + 1}. ${step.title}`,
    ),
    [proof?.metricValue, proof?.metricLabel].filter((p) => p?.trim()).join(' '),
    labelled(proof?.beforeLabel, proof?.beforeText),
    labelled(proof?.afterLabel, proof?.afterText),
    ...(proof?.chatItems ?? []).map((item) => item.text),
  ];
  return parts.map(sentence).filter(Boolean).join(' ');
}

export function buildAltTextMarkdown(slides: CarouselSlide[], fileNames: string[]): string {
  const lines = slides.map((slide, idx) => {
    const file = fileNames[idx] ? `${fileNames[idx]} — ` : '';
    return `${idx + 1}. ${file}${slideAltText(slide)}`;
  });
  return `# Alt text\n\n${lines.join('\n')}\n`;
}
