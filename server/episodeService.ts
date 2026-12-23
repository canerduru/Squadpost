import { Type, type GoogleGenAI } from '@google/genai';
import type { BrandProfile, ContentPack, EpisodeInfo, Shot, ShotPlan } from '../src/types/content.ts';
import { allowedDurations, maxWords, validateShotPlan, type PlanIssue } from '../src/utils/episodeRules.ts';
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
  const clipSec = needsVoice ? 10 : 8;
  const budgets = allowedDurations(needsVoice).map((d) => `${d} s: ${maxWords(d)} words`).join(', ');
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
  const lite = needsVoice
    ? []
    : ['On a 16 second plan one shot must end exactly at 8 seconds.'];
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
    `- Use each shot at most ${clipSec} seconds.`,
    ...lite.map((l) => `- ${l}`),
    `- Spoken words must fit. Word budget for the whole episode: ${budgets}.`,
    `- Dialogue in each clip must fit the clip: at most ${maxWords(clipSec)} words in any ${clipSec} second stretch.`,
    '',
    'Language rules:',
    '- Write camera, action and sfx in English, because they go into a video model.',
    '- Describe what should be visible instead of using negative words (no "no", "not", "never", "without", "don\'t").',
    `- Write dialogue and onScreenText in ${language}.`,
    `- Set language to "${brand.outputLanguage === 'TR' ? 'TR' : 'EN'}".`,
    '',
    'Characters: use the cast when possible. Give each plan character a slot (A, B, C...) and, for a cast member, that member\'s castId. A character outside the cast has no castId and a short English visual description. Refer to characters by slot in shots.',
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
  required: ['title', 'caption', 'durationSec', 'turns', 'language', 'hook', 'ending', 'characters', 'shots'],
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
  return { ...plan, shots, characters, language: brand.outputLanguage === 'TR' ? 'TR' : 'EN' } as ShotPlan;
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
  'Describe this character for a video model in one English paragraph of at most 60 words: body or species, face, hair, outfit, colors, art style. Describe only what is visible. No names, no story.';

export async function describeLook(ai: GenAiLike, model: string, images: { mimeType: string; data: string }[]): Promise<string> {
  const response = await ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts: [...images.map((i) => ({ inlineData: i })), { text: LOOK_PROMPT }] }],
  });
  const look = (response.text ?? '').trim();
  if (!look) throw new Error('Gemini returned no look description.');
  return look;
}
