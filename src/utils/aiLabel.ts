import type { BrandProfile, ContentPack } from '../types/content';

export const AI_LABEL_POST_SOURCE =
  'https://creators.instagram.com/blog/evolving-our-approach-to-labeling-ai-generated-content';
export const AI_LABEL_PROFILE_SOURCE = 'https://creators.instagram.com/blog/ai-generated-profile-label';

// Instagram asks for an AI label on realistic AI media and an "AI-generated profile" label on AI persona accounts.
export function aiLabelReminder(
  item: Partial<Pick<ContentPack, 'aiImagery'>>,
  brand: Pick<BrandProfile, 'projectType'> | undefined,
): { post: boolean; profile: boolean } {
  const influencer = brand?.projectType === 'ai_influencer';
  return { post: Boolean(item.aiImagery) || influencer, profile: influencer };
}
