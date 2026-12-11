import type { FormatSelection, PostAngle } from '../types/content';

export type FormatKey = keyof FormatSelection;

export const FORMAT_KEYS: readonly FormatKey[] = ['xPost', 'carousel', 'reels'];

const ANGLE_FORMATS: Record<PostAngle, readonly FormatKey[]> = {
  'how-to': ['xPost', 'carousel'],
  myth: ['xPost', 'reels'],
  observation: ['xPost', 'carousel'],
  'product-moment': ['carousel', 'reels'],
  offer: ['xPost'],
};

export interface FormatSuggestion {
  formats: FormatSelection;
  blocked: FormatKey[];
}

export function suggestFormats(
  angle: PostAngle,
  brandDefaults: FormatSelection,
): FormatSuggestion | null {
  const wanted = ANGLE_FORMATS[angle];
  const formats = { xPost: false, carousel: false, reels: false };
  const blocked: FormatKey[] = [];
  for (const key of wanted) {
    if (brandDefaults[key]) formats[key] = true;
    else blocked.push(key);
  }
  return FORMAT_KEYS.some((key) => formats[key]) ? { formats, blocked } : null;
}
