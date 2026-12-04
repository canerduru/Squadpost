import type { TranslationDictionary } from '../i18n/translations';
import type { PostAngle } from '../types/content';

export const POST_ANGLES: readonly PostAngle[] = [
  'observation',
  'myth',
  'how-to',
  'product-moment',
  'offer',
];

export function isPostAngle(value: unknown): value is PostAngle {
  return typeof value === 'string' && (POST_ANGLES as readonly string[]).includes(value);
}

export function postAngleLabel(t: TranslationDictionary, angle: PostAngle): string {
  const labels: Record<PostAngle, string> = {
    observation: t.create.postAngleObservation,
    myth: t.create.postAngleMyth,
    'how-to': t.create.postAngleHowTo,
    'product-moment': t.create.postAngleProductMoment,
    offer: t.create.postAngleOffer,
  };
  return labels[angle];
}
