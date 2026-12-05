import type { CarouselSlide, ChatItem, StepItem, VisualProofFields } from '../types/content';

function clip(text: string | undefined, max: number): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trim();
}

const EXAMPLE_MARKER = /(?<!\p{L})\(?\s*(örnek|example)\s*\)?(?!\p{L})/giu;

function stripExampleMarker(text: string | undefined): string {
  return (text ?? '').replace(EXAMPLE_MARKER, ' ').replace(/\s+/g, ' ').trim();
}

export function splitExampleMarker(text: string | undefined): { text: string; isExample: boolean } {
  const raw = (text ?? '').trim();
  const stripped = stripExampleMarker(raw);
  return { text: stripped, isExample: stripped !== raw.replace(/\s+/g, ' ') };
}

export function ensureCoverTemplate(slides: CarouselSlide[]): CarouselSlide[] {
  if (slides.length === 0 || slides[0].archetype) return slides;
  return [{ ...slides[0], archetype: 'quote' }, ...slides.slice(1)];
}

function cleanChatItem(item: ChatItem | undefined): ChatItem {
  const who = stripExampleMarker(item?.who);
  let text = stripExampleMarker(item?.text);
  const rawValue = stripExampleMarker(item?.value);
  const value = /\d/.test(rawValue) ? rawValue : '';
  if (value && text.toLowerCase().endsWith(value.toLowerCase())) {
    text = text.slice(0, -value.length).trim();
  }
  return { who, text, value };
}

function withoutVisual(slide: CarouselSlide): CarouselSlide {
  const { archetype: _archetype, proofData: _proofData, ...rest } = slide;
  return rest;
}

export function resolveSlideVisual(slide: CarouselSlide): CarouselSlide {
  const proof: VisualProofFields = slide.proofData ?? {};
  switch (slide.archetype as string | undefined) {
    case 'chat': {
      const chatItems: ChatItem[] = (proof.chatItems ?? [])
        .map(cleanChatItem)
        .map((item) => ({
          who: clip(item.who, 18),
          text: clip(item.text, 48),
          value: clip(item.value, 12),
        }))
        .filter((item) => item.who && item.text)
        .slice(0, 4)
        .map(({ value, ...rest }) => (value ? { ...rest, value } : rest));
      return chatItems.length >= 2
        ? { ...slide, proofData: { ...proof, chatItems } }
        : withoutVisual(slide);
    }
    case 'steps': {
      const steps: StepItem[] = (proof.steps ?? [])
        .map((step) => ({
          title: clip((step?.title ?? '').replace(/^\s*\d+\s*[.)\-:]\s*/, ''), 42),
          detail: clip(step?.detail, 72),
        }))
        .filter((step) => step.title)
        .slice(0, 5)
        .map(({ detail, ...rest }) => (detail ? { ...rest, detail } : rest));
      return steps.length >= 3 ? { ...slide, proofData: { ...proof, steps } } : withoutVisual(slide);
    }
    case 'metric-proof':
      return proof.metricValue?.trim() ? slide : withoutVisual(slide);
    case 'before-after':
      return proof.beforeText?.trim() && proof.afterText?.trim() ? slide : withoutVisual(slide);
    case 'quote':
      return slide.headline?.trim() ? slide : withoutVisual(slide);
    case 'poster':
      return slide;
    default:
      return withoutVisual(slide);
  }
}

function splitRows(text: string): string[][] {
  return text
    .split('\n')
    .map((line) => line.split('|').map((part) => part.trim()))
    .filter((parts) => parts.some(Boolean));
}

export function proofLinesToItems(
  archetype: 'chat' | 'steps',
  text: string,
): Pick<VisualProofFields, 'chatItems' | 'steps'> {
  const rows = splitRows(text);
  if (archetype === 'chat') {
    return {
      chatItems: rows.map(([who = '', itemText = '', ...rest]) => {
        const value = rest.join(' | ');
        return value ? { who, text: itemText, value } : { who, text: itemText };
      }),
    };
  }
  return {
    steps: rows.map(([title = '', ...rest]) => {
      const detail = rest.join(' | ');
      return detail ? { title, detail } : { title };
    }),
  };
}

export function itemsToProofLines(archetype: 'chat' | 'steps', proof: VisualProofFields | undefined): string {
  if (archetype === 'chat') {
    return (proof?.chatItems ?? [])
      .map((item) => (item.value ? [item.who, item.text, item.value] : [item.who, item.text]).join(' | '))
      .join('\n');
  }
  return (proof?.steps ?? [])
    .map((step) => (step.detail ? [step.title, step.detail] : [step.title]).join(' | '))
    .join('\n');
}

export function mergeSharpenedSlides(
  original: CarouselSlide[],
  sharpened: Array<Partial<CarouselSlide>>,
): CarouselSlide[] {
  return sharpened.map((next, idx) => {
    const previous = original[idx];
    const role =
      next.role === 'cover' || next.role === 'body' || next.role === 'cta'
        ? next.role
        : previous?.role ??
          (idx === 0 ? 'cover' : sharpened.length > 1 && idx === sharpened.length - 1 ? 'cta' : 'body');
    return {
      ...(previous ?? {}),
      id: previous?.id ?? `slide-sharp-${Date.now()}-${idx + 1}`,
      slideNumber: idx + 1,
      role,
      headline: String(next.headline ?? ''),
      body: String(next.body ?? ''),
      footerNote: String(next.footerNote ?? ''),
    };
  });
}
