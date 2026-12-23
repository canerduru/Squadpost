import { Type, type GoogleGenAI } from '@google/genai';
import type { BrandProfile, ContentPack, EpisodeInfo, EpisodeSuggestion, Shot, ShotPlan, TrendEvidence } from '../src/types/content.ts';
import {
  LITE_SHOT_SEC, MAX_SHOTS, OMNI_MAX_SHOT_SEC, OMNI_MIN_SHOT_SEC,
  allowedDurations, durationForTurns, maxWords, validateShotPlan, type PlanIssue,
} from '../src/utils/episodeRules.ts';
import { buildBrandSystemInstruction } from './promptRules.ts';

export type GenAiLike = Pick<GoogleGenAI, 'models'>;

export class PlanInvalidError extends Error {
  constructor(public issues: PlanIssue[]) {
    super(`Episode plan invalid: ${issues.join(', ')}`);
  }
}

export interface EpisodeInput {
  idea: string;
  continueSeries: boolean;
  needsVoice: boolean;
  recent: EpisodeInfo[];
}

export function recentEpisodes(packs: ContentPack[], brandId: string): EpisodeInfo[] {
  return packs
    .filter((p) => p.brandId === brandId && p.production?.plan.episode)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 3)
    .map((p) => p.production!.plan.episode!);
}

function durationsText(needsVoice: boolean): string {
  const list = allowedDurations(needsVoice).map(String);
  return `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}`;
}

export function buildEpisodePlanPrompt(brand: BrandProfile, input: EpisodeInput): string {
  const { needsVoice } = input;
  const budgets = allowedDurations(needsVoice).map((d) => `${d} s: ${maxWords(d)} words`).join(', ');
  const shotLengths = needsVoice
    ? Array.from({ length: OMNI_MAX_SHOT_SEC - OMNI_MIN_SHOT_SEC + 1 }, (_, i) => OMNI_MIN_SHOT_SEC + i)
    : [LITE_SHOT_SEC];
  const shotBudgets = shotLengths.map((d) => `${d} s: ${maxWords(d)} words`).join(', ');
  const language = brand.outputLanguage === 'TR' ? 'Turkish' : 'English';
  const cast = brand.cast ?? [];
  const castLines = cast.length
    ? cast.map((m) => `${m.id} | @${m.name} | ${m.role} | ${m.personality} | ${m.look}`).join('\n')
    : 'No cast defined. Describe every character in short English visual terms.';
  const last = input.recent[0];
  const series = input.continueSeries && last
    ? [
        `This continues the series "${last.series}". Last episode (n=${last.n}): ${last.summary}`,
        `Last cliffhanger: ${last.cliffhanger}`,
        'The first seconds must answer the previous cliffhanger with a real result.',
        `Set episode.series to "${last.series}" and episode.n to ${last.n + 1}.`,
      ]
    : ['This is a new episode. Fill episode with a short series name, n = 1, a summary and the cliffhanger (if any).'];
  const voiceNote = needsVoice
    ? 'Characters speak in this video.'
    : 'Characters do not lip-sync in this video: any dialogue is shown as short on-screen subtitles, so keep it minimal.';

  return [
    `Write a short vertical video episode (9:16) for the brand "${brand.name}" as a shot plan.`,
    `Idea from the founder: ${input.idea}`,
    '',
    'Cast (castId | @name | role | personality | look):',
    castLines,
    '',
    ...series,
    '',
    'Story rules:',
    '- Count the dramatic turns after the hook. A turn is a reversal, a reveal or a rise in stakes.',
    '- Pick the duration from the turns. Lite path (no speech): 1 turn gives 8 seconds, 2-3 turns give 16 seconds. Voice path: 1 turn gives 8, 2 turns give 15, 3 turns give 20. With more than 3 turns keep only the strongest 3.',
    `- Allowed durations: ${durationsText(needsVoice)} seconds.`,
    '- The conflict is visible in the first frame. Put suspense or surprise in the first 3 seconds. No preamble or setup before the conflict.',
    '- A series episode ends on a cliffhanger, but only after showing a real result first. A single video ends on a payoff people would want to send to a friend.',
    '- Add a comment prompt only as a real story choice for viewers, never as "comment X" bait.',
    '- Keep on-screen text short and meant for the middle of the frame, away from the top 14% and the bottom 35%.',
    '- Make the last frame flow into the first frame when possible, so the video loops.',
    `- ${voiceNote}`,
    '',
    'Timing rules:',
    '- Use integer seconds. Shots are contiguous from 0 to durationSec.',
    '- One action per shot. Each shot becomes its own short video clip that starts from the last frame of the shot before it.',
    needsVoice
      ? `- Every shot is ${OMNI_MIN_SHOT_SEC} to ${OMNI_MAX_SHOT_SEC} seconds, at most ${MAX_SHOTS} shots.`
      : `- Every shot is exactly ${LITE_SHOT_SEC} seconds (8 seconds = 2 shots, 16 seconds = 4 shots).`,
    `- Spoken words must fit. Word budget for the whole episode: ${budgets}.`,
    `- Dialogue in each shot must fit that shot. Word budget per shot: ${shotBudgets}.`,
    '',
    'Language rules:',
    '- Write camera, action and sfx in English, because they go into a video model.',
    '- Describe what should be visible instead of using negative words (no "no", "not", "never", "without", "don\'t").',
    `- Write dialogue and onScreenText in ${language}.`,
    `- Set language to "${brand.outputLanguage === 'TR' ? 'TR' : 'EN'}".`,
    '',
    'Also return scene: one or two English sentences for a still image of the opening moment (the first frame of shot 1): the setting, the light and where each character is and what pose they hold. Only visible things, refer to characters as "Character A", "Character B"..., and leave out their looks (the reference images carry them).',
    '',
    'Characters: use the cast when possible. Give each plan character a slot (A, B, C...) and, for a cast member, that member\'s castId. A character outside the cast has no castId and a short English visual description. In camera, action and sfx, refer to characters only as "Character A", "Character B"... (never by name); Squadpost swaps in each character\'s handle.',
    '',
    `Also return title (short) and caption (Instagram caption in ${language}, at most 2 hashtags).`,
  ].join('\n');
}

const str = { type: Type.STRING };
const int = { type: Type.INTEGER };

export const EPISODE_PLAN_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: str,
    caption: str,
    durationSec: int,
    turns: int,
    language: { type: Type.STRING, enum: ['TR', 'EN'] },
    hook: str,
    ending: { type: Type.STRING, enum: ['cliffhanger', 'payoff'] },
    episode: {
      type: Type.OBJECT,
      properties: { series: str, n: int, summary: str, cliffhanger: str },
      required: ['series', 'n', 'summary', 'cliffhanger'],
    },
    characters: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: { slot: str, castId: str, description: str },
        required: ['slot', 'description'],
      },
    },
    scene: str,
    shots: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          n: int,
          startSec: int,
          endSec: int,
          camera: str,
          action: str,
          characterSlots: { type: Type.ARRAY, items: str },
          onScreenText: str,
          dialogue: {
            type: Type.ARRAY,
            items: { type: Type.OBJECT, properties: { slot: str, line: str }, required: ['slot', 'line'] },
          },
          sfx: str,
          transition: str,
        },
        required: ['n', 'startSec', 'endSec', 'camera', 'action', 'characterSlots', 'onScreenText', 'dialogue'],
      },
    },
  },
  required: ['title', 'caption', 'durationSec', 'turns', 'language', 'hook', 'ending', 'characters', 'scene', 'shots'],
};

type Raw = Record<string, any>;

function normalize(raw: Raw, brand: BrandProfile): ShotPlan {
  const castIds = new Set((brand.cast ?? []).map((m) => m.id));
  const shots: Shot[] = [...(Array.isArray(raw.shots) ? raw.shots : [])]
    .sort((a: Raw, b: Raw) => a.startSec - b.startSec)
    .map((s: Raw, i: number) => ({
      ...s,
      n: i + 1,
      sfx: s.sfx ?? '',
      transition: s.transition ?? '',
      dialogue: s.dialogue ?? [],
      characterSlots: s.characterSlots ?? [],
    })) as Shot[];
  const characters = (Array.isArray(raw.characters) ? raw.characters : []).map((c: Raw) => {
    const { castId, ...rest } = c;
    return castIds.has(castId) ? { ...rest, castId } : rest;
  });
  const { title: _title, caption: _caption, ...plan } = raw;
  const scene = typeof raw.scene === 'string' ? raw.scene.trim() : '';
  return { ...plan, scene, shots, characters, language: brand.outputLanguage === 'TR' ? 'TR' : 'EN' } as ShotPlan;
}

function parse(text: string | undefined): Raw | null {
  try {
    const value = JSON.parse(text ?? '');
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

export async function generateEpisodePlan(
  ai: GenAiLike,
  model: string,
  brand: BrandProfile,
  input: EpisodeInput,
): Promise<{ plan: ShotPlan; title: string; caption: string }> {
  const basePrompt = buildEpisodePlanPrompt(brand, input);
  let prompt = basePrompt;
  let issues: PlanIssue[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction: buildBrandSystemInstruction(brand),
        responseMimeType: 'application/json',
        responseSchema: EPISODE_PLAN_SCHEMA,
      },
    });
    const raw = parse(response.text);
    if (raw) {
      const plan = normalize(raw, brand);
      issues = validateShotPlan(plan, input.needsVoice);
      if (issues.length === 0) {
        return { plan, title: String(raw.title ?? ''), caption: String(raw.caption ?? '') };
      }
    } else {
      issues = ['no_shots'];
    }
    prompt = `${basePrompt}\n\nPrevious attempt was invalid: ${issues.join(', ')}. Fix these problems and return the full plan again.`;
  }
  throw new PlanInvalidError(issues);
}

const LOOK_PROMPT =
  'Describe this character for a video model in one English paragraph of at most 60 words: body or species, face, hair, outfit, colors, art style. ' +
  'Describe the character itself only: leave out the background, pose, action, text, logos and other objects. ' +
  'Describe only what is visible, without names or story. Use positive phrasing only (say what is there, never what is missing).';

export async function describeLook(ai: GenAiLike, model: string, images: { mimeType: string; data: string }[]): Promise<string> {
  const response = await ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts: [...images.map((i) => ({ inlineData: i })), { text: LOOK_PROMPT }] }],
  });
  const look = (response.text ?? '').trim();
  if (!look) throw new Error('Gemini returned no look description.');
  return look;
}

export interface ShortAnalysis {
  hook: string;
  turns: number;
  ending: 'cliffhanger' | 'payoff';
  structure: string;
  whyItWorks: string;
}

const ANALYZE_PROMPT = [
  'Analyze this short vertical video. Describe only what is visible and audible.',
  '- hook: what happens in the first 3 seconds, with its second range (e.g. "0–2 s: ...").',
  '- turns: the number of dramatic turns (1-4). A turn is a reversal, a reveal or a rise in stakes.',
  '- ending: "cliffhanger" or "payoff".',
  '- structure: a beat-by-beat outline with second ranges.',
  '- whyItWorks: one sentence that starts with "Guess:".',
  'Do not quote dialogue and do not name the characters or the creator. Describe patterns.',
].join('\n');

const ANALYSIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    hook: str,
    turns: int,
    ending: { type: Type.STRING, enum: ['cliffhanger', 'payoff'] },
    structure: str,
    whyItWorks: str,
  },
  required: ['hook', 'turns', 'ending', 'structure', 'whyItWorks'],
};

export async function analyzeShort(ai: GenAiLike, model: string, url: string): Promise<ShortAnalysis | null> {
  const response = await ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts: [{ fileData: { fileUri: url } }, { text: ANALYZE_PROMPT }] }],
    config: { responseMimeType: 'application/json', responseSchema: ANALYSIS_SCHEMA },
  });
  const raw = parse(response.text);
  if (!raw) return null;
  const { hook, turns, ending, structure, whyItWorks } = raw;
  const ok = [hook, structure, whyItWorks].every((v) => typeof v === 'string')
    && Number.isInteger(turns) && turns >= 1 && turns <= 4
    && (ending === 'cliffhanger' || ending === 'payoff');
  return ok ? { hook, turns, ending, structure, whyItWorks } : null;
}

const SUGGESTIONS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    suggestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: { title: str, story: str, slots: { type: Type.ARRAY, items: str }, turns: int, sourceIndex: int },
        required: ['title', 'story', 'slots', 'turns', 'sourceIndex'],
      },
    },
  },
  required: ['suggestions'],
};

export async function suggestEpisodes(
  ai: GenAiLike,
  liteModel: string,
  brand: BrandProfile,
  items: { analysis: ShortAnalysis; evidence: TrendEvidence }[],
): Promise<EpisodeSuggestion[]> {
  if (items.length === 0) return [];
  const tr = brand.outputLanguage === 'TR';
  const cast = brand.cast ?? [];
  const world = brand.storyPersona?.storyWorld?.trim();
  const prompt = [
    `Suggest exactly 3 short vertical video episodes for the brand "${brand.name}" using its own characters.`,
    '',
    'Cast (name | role | personality | look):',
    cast.length ? cast.map((m) => `${m.name} | ${m.role} | ${m.personality} | ${m.look}`).join('\n') : 'No cast defined.',
    ...(world ? ['', `Story world: ${world}`] : []),
    '',
    'Analyses of trending videos:',
    ...items.map(({ analysis: a }, i) =>
      `${i + 1}. hook: ${a.hook} | turns: ${a.turns} | ending: ${a.ending} | structure: ${a.structure} | why: ${a.whyItWorks}`),
    '',
    'Rules:',
    '- Each suggestion adapts one analysis: keep its number of turns, its ending type and its hook mechanism. Set sourceIndex to that analysis number.',
    '- Use only the brand\'s cast. Never reuse the source video\'s characters, names, lines or exact plot.',
    '- slots lists the cast member names the suggestion uses.',
    `- Write title and story in ${tr ? 'Turkish' : 'English'}. Keep the story to 2-3 sentences.`,
  ].join('\n');
  const response = await ai.models.generateContent({
    model: liteModel,
    contents: prompt,
    config: { responseMimeType: 'application/json', responseSchema: SUGGESTIONS_SCHEMA },
  });
  const list = parse(response.text)?.suggestions;
  if (!Array.isArray(list)) return [];
  const names = new Map(cast.map((m) => [m.name.toLowerCase(), m.name]));
  return list
    .filter((s: Raw) => typeof s?.title === 'string' && s.title.trim() && typeof s.story === 'string' && s.story.trim())
    .slice(0, 3)
    .map((s: Raw) => {
      const duration = durationForTurns(Number(s.turns), false);
      const source = Number.isInteger(s.sourceIndex) ? items[s.sourceIndex - 1] : undefined;
      return {
        title: s.title.trim(),
        story: duration === null ? `${s.story.trim()}${tr ? ' (İki bölüme bölün.)' : ' (Split into two episodes.)'}` : s.story.trim(),
        slots: (Array.isArray(s.slots) ? s.slots : [])
          .map((n: unknown) => names.get(String(n).toLowerCase()))
          .filter((n: string | undefined): n is string => Boolean(n)),
        durationSec: duration ?? 16,
        evidence: source ? [{ ...source.evidence }] : [],
      };
    });
}
