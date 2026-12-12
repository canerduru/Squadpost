import type { CarouselContent } from '../types/content';

export function coverSlideIndex(carousel: CarouselContent): number {
  const idx = carousel.slides.findIndex((slide) => slide.role === 'cover');
  return idx >= 0 ? idx : 0;
}

export function withCoverHeadline(carousel: CarouselContent, headline: string): CarouselContent {
  if (carousel.slides.length === 0) return carousel;
  const coverIdx = coverSlideIndex(carousel);
  const nextHeadline = headline.trim();
  return {
    ...carousel,
    slides: carousel.slides.map((slide, idx) => {
      if (idx !== coverIdx) return slide;
      const { emphasis, ...rest } = slide;
      return emphasis && nextHeadline.includes(emphasis)
        ? { ...rest, emphasis, headline: nextHeadline }
        : { ...rest, headline: nextHeadline };
    }),
  };
}
