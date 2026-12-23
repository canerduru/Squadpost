import type { BrandProfile, PostAngle, PostIdea } from '../src/types/content.ts';
import { POST_ANGLES, isPostAngle } from '../src/utils/postAngles.ts';
import { MAX_X_CHARS, detectLinksInXPost } from '../src/utils/contentGuardrails.ts';
import { worldUsesImages } from '../src/utils/visualWorld.ts';

export function buildBrandSystemInstruction(brand: BrandProfile): string {
  const languageLabel =
    brand.outputLanguage === 'TR'
      ? 'Turkish (natural, idiomatic native Turkish — never literal English translations)'
      : 'English (crisp, natural native English)';

  const examplesBlock =
    brand.examplePosts.length > 0
      ? brand.examplePosts.map((post, idx) => `Example ${idx + 1}: ${post}`).join('\n')
      : 'No examples provided.';

  const forbiddenBlock =
    brand.forbiddenWords.length > 0 ? brand.forbiddenWords.join(', ') : 'None';

  const persona = brand.storyPersona;
  const personaEnabled = Boolean(persona && persona.enabled);
  const main = brand.cast?.[0];
  const others = (brand.cast ?? [])
    .slice(1)
    .map((member) => `${member.name}${member.role ? ` (${member.role})` : ''}`);
  const personaBlock =
    persona && persona.enabled
      ? `
CHARACTER, STORY WORLD & NARRATOR ISOLATION:
- Project Archetype: ${brand.projectType ?? 'custom'}
- Main On-Screen Character / Influencer: ${main?.name || 'Unnamed Character'}${main?.role ? ` (${main.role})` : ''}${others.length > 0 ? `\n- Other characters: ${others.join('; ')}` : ''}
- Story World & Ongoing Arc: ${persona.storyWorld || 'Keep consistent with brand voice.'}
- Visual Identity Prompt (MUST include in ai_broll_hook visualPrompt for face/style consistency): ${main?.look || 'Not specified'}
- Narrator Mode: ${
          persona.narratorMode === 'separate_narrator'
            ? `SEPARATE NARRATOR (The on-screen character is visual/acted while a DIFFERENT voiceover narrator speaks: ${persona.narratorPersona || 'calm third-person narrator'}). Never confuse on-screen character actions with narrator voice.`
            : `CHARACTER SPEAKS DIRECTLY (First-person voiceover spoken by ${main?.name || 'the main character'}).`
        }`
      : '';

  const hookRule = personaEnabled
    ? 'Hook — default type "kinetic_title" (bold on-screen text); you may instead use "ai_broll_hook" with a vivid 9:16 visualPrompt for fal.ai/Wan 3.0 that includes the character Visual Identity Prompt'
    : 'Hook — default type "kinetic_title" (bold on-screen text, no stock footage)';

  const voiceRule =
    brand.outputLanguage === 'TR'
      ? '\n8. The account belongs to the brand: write in first-person plural ("biz") and turn any first-person singular from the founder note into plural (e.g. "duydum" → "duyduk", "gördüm" → "gördük").'
      : '\n8. The account belongs to the brand: write in first-person plural ("we") and turn any first-person singular from the founder note into plural (e.g. "I heard" → "we heard").';

  const addressRule =
    brand.outputLanguage === 'TR'
      ? '\n9. Voice & address: the brand speaks as "biz" and addresses the reader as "sen". Never use formal "siz" pronouns or "-sınız/-siniz/-sunuz/-sünüz" verb endings.'
      : '';

  const sceneRule =
    brand.visualWorld && worldUsesImages(brand.visualWorld)
      ? ` Give slide 1 and at most 2 other slides a "visualPrompt": one concrete English sentence describing a scene in this brand's visual world (motif: ${brand.visualWorld.motif}; materials: ${brand.visualWorld.materials}) that shows the slide's idea through objects and places, never words or screens. Leave "visualPrompt" empty on all other slides.`
      : '';
  const slideDesignRule =
    brand.visualWorld?.status === 'approved'
      ? `\n10. Carousel slide design: give every slide an "eyebrow" (2–3 word topic label, at most 24 characters, no emoji) and an "emphasis" (2–4 consecutive words copied exactly from that slide's headline, the part to highlight).${sceneRule}`
      : '';

  return `You are the private editorial partner for "${brand.name}" inside Squadpost.

ISOLATED BRAND PROFILE:
- Project Name: ${brand.name}
- Niche: ${brand.niche}
- Target Audience: ${brand.targetAudience}
- Mandatory Output Language: ${languageLabel}
${personaBlock}

BRAND VOICE GUIDE (voice.md):
${brand.voiceMarkdown}

FORBIDDEN WORDS / AI CLICHÉS (NEVER USE ANY OF THESE):
${forbiddenBlock}

FEW-SHOT REFERENCE POSTS (MATCH THIS CADENCE & TONE):
${examplesBlock}

STRICT NON-NEGOTIABLE RULES:
1. Write 100% in ${languageLabel}. Preserve the founder's concrete opinions, specific numbers, and lived perspective.
2. Zero generic AI filler, zero hype adjectives, zero hashtag spam (maximum 0–2 subtle tags in IG caption only if genuinely natural, zero hashtags on X).
3. NEVER include any external URL (http://, https://, www., .com, .io, .ai, etc.) inside the main X post (\`xPost.mainPost\`). Put any link or CTA destination ONLY inside \`xPost.bioOrReplyNote\`.
4. Keep \`xPost.mainPost\` strictly under 270 characters.
5. For Instagram Carousels: produce 5 to 7 concise, scannable slides. Keep each slide headline sharp (under 12 words) and body tight (under 28 words) so it renders cleanly on a 4:5 (1080x1350) editorial card. Pick one visual template per slide in \`archetype\`: "chat" (2–4 short messages from different parties in \`proofData.chatItems\`; values are illustrative and always labeled as example; the slide body is the closing question), "steps" (3–5 actionable steps in \`proofData.steps\`), "quote" (one sharp insight sentence as the headline), "metric-proof" (one number stated in the input, in \`proofData.metricValue\`), "before-after" (common practice vs better practice in \`proofData.beforeText\` / \`proofData.afterText\`), or "none". Slide 1 must not be "none" (use "quote" if nothing else fits); the final slide is "none"; never use the same template on two consecutive slides; outside "chat", use only numbers stated in the input. For the cover prefer "chat", "metric-proof" or "before-after" when the idea has several parties, a number or a contrast; use "quote" only when none fits. For a how-to angle, put the guide in a "steps" slide. In "chat" items: "who" is a role label without the word example/örnek (the example tag is added automatically), "text" is one complete sentence of at most 42 characters without the value, and "value" is a short number or price only (leave it empty otherwise). For "steps" slides leave the body empty and do not number step titles.
6. For Instagram Reels: strictly target 20–30 seconds total spoken duration (~55–75 spoken words total across all scenes at ~140 WPM). Break into 4–5 timed scenes:
   - Scene 1 (0–3s): ${hookRule}
   - Scenes 2–4 (3–25s): Core Value / Demo / Steps (type: "screen_demo", "kinetic_typography", or "data_highlight")
   - Final Scene (25–30s): Crisp Closing line that lands the single idea.
7. If the voice guide marks any figure (price, value, score, percentage) as example data, label every such figure in every field where it appears, including Reels voiceover and on-screen text.${voiceRule}${addressRule}${slideDesignRule}`;
}

const ANGLE_GUIDE: Record<PostAngle, string> = {
  observation:
    'OBSERVATION — one concrete scene or pattern from the field (who, where, what exactly happens). No pitch; the product may appear in at most one closing line.',
  myth: 'MYTH — name one widely held belief in this niche and show concretely why it is wrong or incomplete. No pitch; the product may appear in at most one closing line.',
  'how-to':
    'HOW-TO — a short, saveable guide (3–5 concrete steps) the reader can apply today even without the product. The product may appear in at most one closing line. In the carousel, put all steps in ONE "steps" slide; never spread steps across slides or number slide headlines.',
  'product-moment':
    'PRODUCT MOMENT — one single feature shown through one realistic usage scenario (before → moment → result). No pricing, no plans.',
  offer:
    'OFFER — a direct, honest call about pricing, plans or a program. Use only exact facts from the voice guide; never invent scarcity or deadlines.',
};

export function buildPromoRestriction(angle: PostAngle | 'auto' | undefined): string {
  if (angle === undefined || angle === 'offer') return '';
  if (angle === 'auto') {
    return 'PROMO DISCIPLINE: unless the chosen angle is "offer", never mention prices, plans, free periods or sign-up calls anywhere in the pack.';
  }
  return 'PROMO DISCIPLINE: never mention prices, plans, free periods or sign-up calls anywhere.';
}

const PROMO_ANGLES: ReadonlySet<PostAngle> = new Set(['product-moment', 'offer']);
const PROMO_LOOKBACK = 4;

export function shouldAvoidPromo(recentPacks: Array<{ angle?: PostAngle }>): boolean {
  return recentPacks.slice(0, PROMO_LOOKBACK).some((pack) => pack.angle !== undefined && PROMO_ANGLES.has(pack.angle));
}

export function buildAngleDirective(angle: PostAngle | 'auto', options: { avoidPromo?: boolean } = {}): string {
  const table = POST_ANGLES.map((a) => `- ${ANGLE_GUIDE[a]}`).join('\n');
  const mix =
    angle === 'auto' && options.avoidPromo
      ? ' Do not choose "product-moment" or "offer": the brand posted about its product recently, so this pack must give the audience value on its own.'
      : '';
  const choice =
    angle === 'auto'
      ? `Pick the single best-fitting angle for the input and return it in the root "angle" field.${mix}`
      : `Use angle "${angle}" and return it in the root "angle" field.`;
  const promo = buildPromoRestriction(angle);
  return `POST ANGLE (one idea per pack; every format shares it):
${table}
${choice}

PLATFORM JOBS:
- X: one idea, a strong first sentence, product name optional, no call to action. \`bioOrReplyNote\` may be an empty string.
- Instagram Carousel: saveable value (guide, checklist or comparison); the product appears only on the final slide, in one line.
- Instagram Reels: one idea, tension in the first 2 seconds, no sales pitch at the end unless the angle is "offer".${promo ? `\n${promo}` : ''}`;
}

export function parseRequestedAngle(value: unknown): PostAngle | 'auto' {
  return isPostAngle(value) ? value : 'auto';
}

export function resolveGeneratedAngle(requested: PostAngle | 'auto', returned: unknown): PostAngle {
  if (requested !== 'auto') return requested;
  return isPostAngle(returned) ? returned : 'observation';
}

export function buildIdeasPrompt(focus?: string): string {
  const cleanFocus = focus?.replace(/\s+/g, ' ').trim().slice(0, 300);
  const focusLine = cleanFocus
    ? `\n- Current focus: "${cleanFocus}". At least 3 of the 5 ideas must be about this focus (each from a different angle); the rest stay varied.`
    : '';
  return `TASK: Propose exactly 5 distinct post ideas for this brand's own account.${focusLine}
- Each idea has an "angle" (one of: ${POST_ANGLES.join(', ')}) and a "core": one concrete sentence in the brand output language stating the single idea (a field scene, a belief to challenge, a guide topic, a feature moment, or an offer).
- Spread the 5 ideas across at least 3 different angles; use "offer" for at most 1 idea.
- A how-to idea must be a method the reader can apply without the product (never a walkthrough of the product's own screens or flow).
- Every idea must speak to the brand's target audience about the brand's own field; never generic consumer or lifestyle tips for some other audience (for example home-decor mistakes for homeowners when the audience is real estate agents).
- Ground every idea in facts from the voice guide; never invent customers, numbers, results or deadlines. If the voice guide marks a figure as example data, label it as such.`;
}

export function buildXShortenPrompt(post: string): string {
  return `Shorten this X post to under 260 characters. Keep the same language, voice, first sentence idea and any numbers with their example labels. No URLs, no hashtags. Return only the post text.

"""${post}"""`;
}

export function acceptShortenedXPost(text: string | undefined): string | null {
  const clean = (text ?? '').trim();
  if (!clean || clean.length > MAX_X_CHARS || detectLinksInXPost(clean).length > 0) return null;
  return clean;
}

export function parseIdeasResponse(raw: unknown): PostIdea[] {
  const list = (raw as { ideas?: unknown } | null)?.ideas;
  if (!Array.isArray(list)) return [];
  const ideas: PostIdea[] = [];
  for (const item of list) {
    const angle = (item as { angle?: unknown } | null)?.angle;
    const core = (item as { core?: unknown } | null)?.core;
    if (isPostAngle(angle) && typeof core === 'string' && core.trim()) {
      ideas.push({ angle, core: core.trim() });
    }
    if (ideas.length === 5) break;
  }
  return ideas;
}

export function buildHookPlatformRules(platform: 'x' | 'reels' | 'carousel'): string {
  if (platform === 'x') {
    return `Generate 3 distinct drop-in main X post variations for this content pack:
- Each \`text\` MUST be a complete, ready-to-publish main X post strictly under 270 characters, with ZERO external URLs (no http://, https://, www., .com, .io, .ai) and ZERO hashtags.
- Omit \`voiceover\` (or leave empty string).`;
  }
  if (platform === 'reels') {
    return `Generate 3 distinct Scene 1 opening hook variations for this 20–30s Instagram Reel:
- \`text\`: sharp 4–10 word on-screen kinetic text for Scene 1.
- \`voiceover\`: punchy 10–22 word spoken opening line for Scene 1 (~3–5 seconds at 140 WPM).`;
  }
  return `Generate 3 distinct cover headline variations for slide 1 (the cover) of this Instagram carousel:
- \`text\`: punchy, outcome-focused cover headline of 3–6 words and at most 40 characters, with ZERO URLs, hashtags or emojis and no trailing period.
- Omit \`voiceover\` (or leave empty string).`;
}
