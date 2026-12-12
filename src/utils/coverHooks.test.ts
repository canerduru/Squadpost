import test from 'node:test';
import assert from 'node:assert/strict';
import { coverSlideIndex, withCoverHeadline } from './coverHooks';
import type { CarouselContent, CarouselSlide } from '../types/content';

const slide = (id: string, extra: Partial<CarouselSlide> = {}): CarouselSlide => ({
  id,
  slideNumber: 1,
  headline: `${id} headline`,
  body: `${id} body`,
  footerNote: '',
  ...extra,
});

test('coverSlideIndex finds the cover role, else the first slide', () => {
  assert.equal(coverSlideIndex({ caption: '', slides: [slide('a', { role: 'body' }), slide('b', { role: 'cover' })] }), 1);
  assert.equal(coverSlideIndex({ caption: '', slides: [slide('a'), slide('b')] }), 0);
});

test('withCoverHeadline replaces only the cover headline and keeps the rest', () => {
  const carousel: CarouselContent = {
    caption: 'cap',
    slides: [slide('a', { role: 'cover' }), slide('b', { role: 'body' })],
  };
  const next = withCoverHeadline(carousel, '  Ship in one day  ');
  assert.equal(next.slides[0].headline, 'Ship in one day');
  assert.equal(next.slides[0].body, 'a body');
  assert.deepEqual(next.slides[1], carousel.slides[1]);
  assert.equal(next.caption, 'cap');
  assert.equal(carousel.slides[0].headline, 'a headline');
});

test('withCoverHeadline keeps emphasis only when the new headline contains it', () => {
  const carousel: CarouselContent = { caption: '', slides: [slide('a', { role: 'cover', emphasis: 'one day' })] };
  assert.equal(withCoverHeadline(carousel, 'Ship in one day').slides[0].emphasis, 'one day');
  assert.equal('emphasis' in withCoverHeadline(carousel, 'Ship this week').slides[0], false);
});

test('withCoverHeadline returns an empty carousel unchanged', () => {
  const empty: CarouselContent = { caption: '', slides: [] };
  assert.equal(withCoverHeadline(empty, 'x'), empty);
});
