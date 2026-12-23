import type { ContentPack, ReelsBlueprint, Shot, ShotPlan } from '../types/content';

export const WORDS_PER_MINUTE = 140;
export const MAX_EPISODE_SEC = 20;
export const LITE_SHOT_SEC = 4;
export const OMNI_MIN_SHOT_SEC = 3;
export const OMNI_MAX_SHOT_SEC = 5;
export const MAX_SHOTS = 4;

export type PlanIssue =
  | 'no_shots' | 'too_long' | 'bad_duration' | 'bad_turns' | 'gap_or_overlap' | 'end_mismatch'
  | 'shot_length' | 'too_many_shots' | 'too_many_words' | 'unknown_slot' | 'non_integer_time' | 'duplicate_shot';

export function allowedDurations(needsVoice: boolean): number[] {
  return needsVoice ? [8, 12, 15, 16, 20] : [8, 16];
}

export function durationForTurns(turns: number, needsVoice: boolean): number | null {
  if (turns > 3) return null;
  if (!needsVoice) return turns <= 1 ? 8 : 16;
  return turns <= 1 ? 8 : turns === 2 ? 15 : 20;
}

export function maxWords(sec: number): number {
  return Math.floor((sec * WORDS_PER_MINUTE) / 60);
}

export const countWords = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

export const shotLengthOk = (sec: number, needsVoice: boolean) =>
  needsVoice ? sec >= OMNI_MIN_SHOT_SEC && sec <= OMNI_MAX_SHOT_SEC : sec === LITE_SHOT_SEC;

export const dialogueWords = (shots: Shot[]) =>
  shots.reduce((sum, s) => sum + s.dialogue.reduce((w, d) => w + countWords(d.line), 0), 0);

export function validateShotPlan(plan: ShotPlan, needsVoice: boolean): PlanIssue[] {
  const issues = new Set<PlanIssue>();
  const shots = [...plan.shots].sort((a, b) => a.startSec - b.startSec);
  if (shots.length === 0) return ['no_shots'];
  if (plan.durationSec > MAX_EPISODE_SEC) issues.add('too_long');
  if (!allowedDurations(needsVoice).includes(plan.durationSec)) issues.add('bad_duration');
  if (!(plan.turns >= 1) || plan.turns > 3) issues.add('bad_turns');
  if ([plan.durationSec, ...shots.flatMap((s) => [s.startSec, s.endSec])].some((t) => !Number.isInteger(t))) issues.add('non_integer_time');
  if (new Set(shots.map((s) => s.n)).size !== shots.length) issues.add('duplicate_shot');
  if (shots.length > MAX_SHOTS) issues.add('too_many_shots');
  let cursor = 0;
  for (const shot of shots) {
    if (shot.startSec !== cursor || shot.endSec <= shot.startSec) issues.add('gap_or_overlap');
    cursor = shot.endSec;
    const sec = shot.endSec - shot.startSec;
    if (!shotLengthOk(sec, needsVoice)) issues.add('shot_length');
    if (dialogueWords([shot]) > maxWords(sec)) issues.add('too_many_words');
  }
  if (cursor !== plan.durationSec) issues.add('end_mismatch');
  if (dialogueWords(shots) > maxWords(plan.durationSec)) issues.add('too_many_words');
  const slots = new Set(plan.characters.map((c) => c.slot));
  if (shots.some((s) => [...s.characterSlots, ...s.dialogue.map((d) => d.slot)].some((slot) => !slots.has(slot)))) {
    issues.add('unknown_slot');
  }
  return [...issues];
}

export function planToReels(plan: ShotPlan, caption: string): ReelsBlueprint {
  return {
    hookTitle: plan.hook,
    ttsModel: '',
    ttsVoiceLabel: '',
    caption,
    aspectRatio: '9:16',
    targetDurationSec: plan.durationSec,
    captionPosition: 'center',
    scenes: [...plan.shots].sort((a, b) => a.startSec - b.startSec).map((shot, i) => ({
      id: `scene-${shot.n}`,
      sceneNumber: shot.n,
      startSec: shot.startSec,
      endSec: shot.endSec,
      type: i === 0 ? 'kinetic_title' : 'kinetic_typography',
      onScreenText: shot.onScreenText,
      voiceover: shot.dialogue.map((d) => d.line).join(' '),
    })),
  };
}

export function nextEpisodeNumber(packs: ContentPack[], brandId: string, series: string): number {
  const numbers = packs
    .flatMap((p) => {
      const episode = p.production?.plan.episode;
      return p.brandId === brandId && episode?.series === series ? [episode.n] : [];
    });
  return numbers.length ? Math.max(...numbers) + 1 : 1;
}
