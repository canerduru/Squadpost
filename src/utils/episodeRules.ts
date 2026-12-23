import type { ContentPack, ReelsBlueprint, Shot, ShotPlan } from '../types/content';

export const WORDS_PER_MINUTE = 140;
export const MAX_EPISODE_SEC = 20;
export const LITE_CLIP_SEC = 8;
export const OMNI_MAX_CLIP_SEC = 10;

export type PlanIssue =
  | 'no_shots' | 'too_long' | 'bad_duration' | 'bad_turns' | 'gap_or_overlap' | 'end_mismatch'
  | 'shot_too_long' | 'clip_boundary' | 'too_many_words' | 'unknown_slot' | 'non_integer_time' | 'duplicate_shot';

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

export const dialogueWords = (shots: Shot[]) =>
  shots.reduce((sum, s) => sum + s.dialogue.reduce((w, d) => w + countWords(d.line), 0), 0);

export function groupShots(shots: Shot[], limitSec: number): Shot[][] {
  const groups: Shot[][] = [];
  for (const shot of [...shots].sort((a, b) => a.startSec - b.startSec)) {
    const group = groups[groups.length - 1];
    if (group && shot.endSec - group[0].startSec <= limitSec) group.push(shot);
    else groups.push([shot]);
  }
  return groups;
}

export function validateShotPlan(plan: ShotPlan, needsVoice: boolean): PlanIssue[] {
  const issues = new Set<PlanIssue>();
  const shots = [...plan.shots].sort((a, b) => a.startSec - b.startSec);
  if (shots.length === 0) return ['no_shots'];
  if (plan.durationSec > MAX_EPISODE_SEC) issues.add('too_long');
  if (!allowedDurations(needsVoice).includes(plan.durationSec)) issues.add('bad_duration');
  if (!(plan.turns >= 1) || plan.turns > 3) issues.add('bad_turns');
  if ([plan.durationSec, ...shots.flatMap((s) => [s.startSec, s.endSec])].some((t) => !Number.isInteger(t))) issues.add('non_integer_time');
  if (new Set(shots.map((s) => s.n)).size !== shots.length) issues.add('duplicate_shot');
  let cursor = 0;
  for (const shot of shots) {
    if (shot.startSec !== cursor || shot.endSec <= shot.startSec) issues.add('gap_or_overlap');
    cursor = shot.endSec;
    if (shot.endSec - shot.startSec > (needsVoice ? OMNI_MAX_CLIP_SEC : LITE_CLIP_SEC)) issues.add('shot_too_long');
  }
  if (cursor !== plan.durationSec) issues.add('end_mismatch');
  if (!needsVoice && plan.durationSec === 16 && !shots.some((s) => s.endSec === LITE_CLIP_SEC)) issues.add('clip_boundary');
  if (dialogueWords(shots) > maxWords(plan.durationSec)) issues.add('too_many_words');
  for (const group of groupShots(shots, needsVoice ? OMNI_MAX_CLIP_SEC : LITE_CLIP_SEC)) {
    if (dialogueWords(group) > maxWords(group[group.length - 1].endSec - group[0].startSec)) issues.add('too_many_words');
  }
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
