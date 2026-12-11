import type { CarouselSlide, VisualFamily, VisualWorld, WorldPeopleRule } from '../types/content';

export const VISUAL_FAMILIES: VisualFamily[] = [
  'cinematic-3d',
  'tactile-craft',
  'editorial-photo',
  'typographic',
];

const PEOPLE_RULES: WorldPeopleRule[] = ['none', 'no-faces', 'allowed'];

export const FAMILY_STYLE: Record<VisualFamily, string> = {
  'cinematic-3d': 'cinematic 3D render, product-shot quality, dramatic studio lighting, shallow depth of field',
  'tactile-craft': 'handmade tactile craft photographed from above, real materials with visible texture, soft natural shadows',
  'editorial-photo': 'editorial documentary photograph, natural light, 35mm lens, realistic and unstaged',
  typographic: 'no imagery',
};

export const FAMILY_COMPOSITION: Record<VisualFamily, string> = {
  'cinematic-3d':
    'Keep the top 35% of the frame an empty dark backdrop for a headline; place the hero subject in the lower-middle, centered.',
  'tactile-craft':
    'Keep the top 40% and the left half calm, empty textured surface for text; place objects in the lower-right area.',
  'editorial-photo':
    'Keep the top 35% of the frame dark and uncluttered (wall, sky or shadow) for a headline; subject in the lower half.',
  typographic: 'No image is used for this family.',
};

function cleanText(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

export function parseVisualWorldDraft(raw: unknown): VisualWorld | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const family = data.family as VisualFamily;
  if (!VISUAL_FAMILIES.includes(family)) return null;
  const motif = cleanText(data.motif);
  if (family !== 'typographic' && !motif) return null;
  const peopleRule = PEOPLE_RULES.includes(data.peopleRule as WorldPeopleRule)
    ? (data.peopleRule as WorldPeopleRule)
    : 'no-faces';
  return {
    family,
    motif,
    materials: cleanText(data.materials),
    lighting: cleanText(data.lighting),
    palette: cleanText(data.palette),
    peopleRule,
    allowScreens: data.allowScreens === true,
    status: 'draft',
    library: [],
  };
}

export function mergeClientWorld(
  stored: VisualWorld | undefined,
  incoming: VisualWorld | undefined,
): VisualWorld | undefined {
  if (!incoming) return stored;
  const parsed = parseVisualWorldDraft(incoming);
  if (!parsed) return stored;
  const unchanged =
    stored !== undefined && WORLD_CONTENT_FIELDS.every((field) => parsed[field] === stored[field]);
  const library = stored?.library ?? [];
  return {
    ...parsed,
    status: unchanged ? stored.status : 'draft',
    library: unchanged ? library : library.filter((asset) => asset.kind !== 'sample'),
  };
}

const WORLD_CONTENT_FIELDS = [
  'family',
  'motif',
  'materials',
  'lighting',
  'palette',
  'peopleRule',
  'allowScreens',
] as const satisfies ReadonlyArray<keyof VisualWorld>;

export function worldUsesImages(world: VisualWorld | undefined): boolean {
  return Boolean(world && world.status === 'approved' && world.family !== 'typographic');
}

const CONTINUITY_RULE =
  'This must be a single continuous photograph or render: no flat bands, bars, panels, borders, collage or hard horizontal edges. Empty space at the top must come from the scene itself and fade smoothly (soft shadow, wall, ceiling, sky or haze).';

const PEOPLE_RULE_TEXT: Record<WorldPeopleRule, string> = {
  none: 'No people, no human faces, no hands or body parts.',
  'no-faces': 'People only from behind or cropped; no human faces.',
  allowed: 'People are allowed; natural, unposed, never cheesy stock-photo smiles.',
};

export function buildWorldImagePrompt(params: {
  world: VisualWorld;
  scene: string;
  brandName: string;
  niche: string;
  hasReferences: boolean;
  role?: 'hero' | 'background' | 'detail';
}): string {
  const { world } = params;
  const background = params.role === 'background';
  const detail = params.role === 'detail';
  return [
    `Create one image for the brand "${params.brandName}" (${params.niche}).`,
    `Style: ${FAMILY_STYLE[world.family]}.`,
    background
      ? `This is a background plate. The brand motif (${world.motif}) appears at most a small, off-center detail or not at all; the scene below is the subject.`
      : detail
        ? `Same world as the brand's other images. The motif (${world.motif}) appears at most as a small background detail or not at all. Use a different framing from a hero shot: an extreme close-up of a material or object, or a wide empty space.`
        : `Recurring motif: ${world.motif}.`,
    `Materials: ${world.materials}. Lighting: ${world.lighting}. Palette: ${world.palette}.`,
    `Scene: ${params.scene}`,
    `Composition: ${FAMILY_COMPOSITION[world.family]}`,
    CONTINUITY_RULE,
    PEOPLE_RULE_TEXT[world.peopleRule],
    world.allowScreens ? 'Screens may appear but must show no readable UI.' : 'No screens, monitors, phones or tablets.',
    'No text, letters, numbers, logos or watermarks anywhere in the image.',
    params.hasReferences
      ? 'Use the attached reference images only for style, materials, lighting and palette; do not copy their composition, camera angle or subject placement.'
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

const MAX_EXTRA_SCENES = 2;

export function limitScenes(slides: CarouselSlide[], coverFallbackScene: string): CarouselSlide[] {
  let extras = 0;
  return slides.map((slide, idx) => {
    const scene = slide.visualPrompt?.trim();
    if (idx === 0) return { ...slide, visualPrompt: scene || coverFallbackScene };
    if (scene && extras < MAX_EXTRA_SCENES) {
      extras += 1;
      return { ...slide, visualPrompt: scene };
    }
    const { visualPrompt: _drop, ...rest } = slide;
    return rest;
  });
}

export function assignPlates(
  slides: CarouselSlide[],
  world: VisualWorld,
  nowIso: string,
): { slides: CarouselSlide[]; world: VisualWorld } {
  if (world.library.length === 0) return { slides, world };
  const clean = world.library.filter((asset) => !asset.qaIssues?.length);
  const order = [...(clean.length > 0 ? clean : world.library)].sort((a, b) =>
    (a.lastUsedAt ?? '').localeCompare(b.lastUsedAt ?? '') || a.id.localeCompare(b.id),
  );
  const used = new Set<string>();
  let cursor = 0;
  const nextSlides = slides.map((slide) => {
    if (slide.mediaPath) return slide;
    const asset = order[cursor % order.length];
    cursor += 1;
    used.add(asset.id);
    return { ...slide, plateId: asset.id, mediaPath: asset.mediaPath, mediaPublicUrl: asset.mediaPublicUrl };
  });
  return {
    slides: nextSlides,
    world: {
      ...world,
      library: world.library.map((asset) => (used.has(asset.id) ? { ...asset, lastUsedAt: nowIso } : asset)),
    },
  };
}

export function slideSourceText(slide: Pick<CarouselSlide, 'headline' | 'body'>): string {
  return `${slide.headline} ${slide.body}`.trim();
}

function words(text: string): Set<string> {
  return new Set(
    text
      .toLocaleLowerCase('tr-TR')
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 3),
  );
}

export function isSlideImageStale(slide: CarouselSlide): boolean {
  if (!slide.mediaSourceText) return false;
  const source = words(slide.mediaSourceText);
  if (source.size === 0) return false;
  const current = words(slideSourceText(slide));
  let common = 0;
  for (const w of source) if (current.has(w)) common += 1;
  return common / source.size < 0.5;
}

export function splitEmphasis(
  headline: string,
  emphasis: string | undefined,
): { before: string; em: string; after: string } {
  const phrase = emphasis?.trim();
  const at = phrase ? headline.indexOf(phrase) : -1;
  const coversAll = phrase === headline.trim().replace(/[.!?…]+$/u, '');
  if (!phrase || at < 0 || coversAll) return { before: headline, em: '', after: '' };
  return { before: headline.slice(0, at), em: phrase, after: headline.slice(at + phrase.length) };
}

export interface ImageCheck {
  ok: boolean;
  problems: string[];
}

export function buildImageCheckPrompt(world: VisualWorld): string {
  const rules = [
    'a flat band, bar, panel, seam or hard horizontal edge, as if two images were stitched together',
    'distorted anatomy or objects, melted shapes, extra fingers, impossible geometry',
    'any text, letters, numbers, logos or watermarks',
    'stock-photo clichés: a handshake, people smiling at the camera, a person staring at a tablet or laptop, a business team posing',
    world.peopleRule === 'none' ? 'any person, face, hand or body part' : '',
    world.peopleRule === 'no-faces' ? 'a visible human face' : '',
    world.allowScreens ? '' : 'a screen, monitor, phone or tablet',
  ].filter(Boolean);
  return `You are a strict quality inspector for a brand's social media images. Look at the attached image and decide if it is ready to publish.
Reject it if it shows any of:
${rules.map((rule) => `- ${rule}`).join('\n')}
Return ok=true only when none of these appear. List each problem you see in a few words.`;
}

export function parseImageCheck(raw: unknown): ImageCheck | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  if (typeof data.ok !== 'boolean') return null;
  if (data.ok) return { ok: true, problems: [] };
  const problems = Array.isArray(data.problems)
    ? data.problems.filter((p): p is string => typeof p === 'string').map((p) => cleanText(p, 120)).filter(Boolean).slice(0, 5)
    : [];
  return { ok: false, problems: problems.length > 0 ? problems : ['unspecified problem'] };
}

export function sceneFraming(slide: Pick<CarouselSlide, 'id' | 'role'>, slides: Array<Pick<CarouselSlide, 'id' | 'role'>>): 'hero' | 'detail' {
  const cover = slides.find((s) => s.role === 'cover') ?? slides[0];
  return cover?.id === slide.id ? 'hero' : 'detail';
}
