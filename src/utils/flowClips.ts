import type { CastMember, ContentPack, FlowClip, ShotPlan } from '../types/content';
import { LITE_CLIP_SEC, OMNI_MAX_CLIP_SEC, maxWords } from './episodeRules';

// Flow credits, Google AI Pro. Source: support.google.com/flow/answer/16526234 (checked 2026-12-23, subject to change).
export const LITE_CREDITS_PER_CLIP = 10;
export const OMNI_720_CREDITS_PER_SEC = 3; // first 10 s of a clip; we never go past 10 s
export const OMNI_360_CREDITS_PER_SEC = 1;
export const PRO_MONTHLY_CREDITS = 1000;
export const DAILY_CREDITS = 50;

export type ClipIssue = 'missing_reference' | 'missing_look' | 'too_many_words' | 'lite_length' | 'negative_phrasing';
export type CastBySlot = Record<string, CastMember | undefined>;

export function splitIntoClips(plan: ShotPlan, needsVoice: boolean): FlowClip[] {
  const limit = needsVoice ? OMNI_MAX_CLIP_SEC : LITE_CLIP_SEC;
  const clips: FlowClip[] = [];
  for (const shot of [...plan.shots].sort((a, b) => a.startSec - b.startSec)) {
    const last = clips[clips.length - 1];
    if (last && shot.endSec - last.startSec <= limit) {
      last.endSec = shot.endSec;
      last.shotNumbers.push(shot.n);
    } else {
      clips.push({ n: clips.length + 1, startSec: shot.startSec, endSec: shot.endSec, shotNumbers: [shot.n], model: needsVoice ? 'omni-1.2' : 'veo-3.1-lite', credits: 0 });
    }
  }
  return clips.map((clip) => ({
    ...clip,
    credits: clip.model === 'veo-3.1-lite' ? LITE_CREDITS_PER_CLIP : (clip.endSec - clip.startSec) * OMNI_720_CREDITS_PER_SEC,
  }));
}

export const episodeCredits = (clips: FlowClip[]) => clips.reduce((sum, c) => sum + c.credits, 0);
export const draftCredits = (clips: FlowClip[]) =>
  clips.filter((c) => c.model === 'omni-1.2').reduce((sum, c) => sum + (c.endSec - c.startSec) * OMNI_360_CREDITS_PER_SEC, 0);

export function buildReferencePrompt(description: string, style: string): string {
  return [
    `Character reference sheet for an animated short video. ${description.trim()}`,
    'Show the same character four times side by side: front view, three-quarter view, side profile, full body.',
    `Style: ${style.trim() || 'consistent with the description'}. Same proportions, colors and outfit in every view, neutral expression.`,
    'Plain light grey background, soft even studio lighting, a clean sheet with only the character on it.',
  ].join('\n');
}

const mmss = (sec: number) => `00:${String(sec).padStart(2, '0')}`;

function slotsInClip(clip: FlowClip, plan: ShotPlan): string[] {
  const shots = plan.shots.filter((s) => clip.shotNumbers.includes(s.n));
  return [...new Set(shots.flatMap((s) => [...s.characterSlots, ...s.dialogue.map((d) => d.slot)]))];
}

function handle(slot: string, cast: CastBySlot): string {
  return `@${cast[slot]?.name || slot}`;
}

export function buildClipPrompt(clip: FlowClip, plan: ShotPlan, cast: CastBySlot): string {
  const slots = slotsInClip(clip, plan);
  const lines = [`Vertical 9:16 video, ${clip.endSec - clip.startSec} seconds.`];
  if (slots.length) {
    lines.push(`Using the provided images for ${slots.map((s) => handle(s, cast)).join(' and ')}.`);
    for (const slot of slots) {
      const description = cast[slot]?.look || plan.characters.find((c) => c.slot === slot)?.description || '';
      lines.push(`${handle(slot, cast)}: ${description}`);
    }
  }
  for (const shot of plan.shots.filter((s) => clip.shotNumbers.includes(s.n))) {
    const said = shot.dialogue.map((d) => `${cast[d.slot]?.name || d.slot} says: ${d.line.replace(/["“”]/g, '')}`).join(' ');
    const parts = [shot.camera, shot.action, said, shot.sfx ? `SFX: ${shot.sfx}` : ''].filter(Boolean).map((p) => p.trim().replace(/\.$/, ''));
    lines.push(`[${mmss(shot.startSec - clip.startSec)}-${mmss(shot.endSec - clip.startSec)}] ${parts.join('. ')}.`);
  }
  return lines.join('\n');
}

const NEGATIVE = /\b(no|not|don't|do not|without|never)\b/i;

export function lintClip(clip: FlowClip, plan: ShotPlan, cast: CastBySlot): ClipIssue[] {
  const issues = new Set<ClipIssue>();
  const slots = slotsInClip(clip, plan);
  for (const slot of slots) {
    const member = cast[slot];
    if (!member || member.references.length === 0) issues.add('missing_reference');
    else if (!member.look.trim()) issues.add('missing_look');
  }
  const shots = plan.shots.filter((s) => clip.shotNumbers.includes(s.n));
  const words = shots.reduce((sum, s) => sum + s.dialogue.reduce((w, d) => w + d.line.trim().split(/\s+/).filter(Boolean).length, 0), 0);
  if (words > maxWords(clip.endSec - clip.startSec)) issues.add('too_many_words');
  if (clip.model === 'veo-3.1-lite' && slots.length > 0 && clip.endSec - clip.startSec !== LITE_CLIP_SEC) issues.add('lite_length');
  if (shots.some((s) => [s.camera, s.action, s.sfx].some((f) => NEGATIVE.test(f)))) issues.add('negative_phrasing');
  return [...issues];
}

export function castBySlot(plan: ShotPlan, cast: CastMember[] = []): CastBySlot {
  return Object.fromEntries(plan.characters.map((c) => [c.slot, cast.find((m) => m.id === c.castId)]));
}

export function monthlyCreditEstimate(packs: ContentPack[], month: string): number {
  return packs.reduce(
    (sum, p) => sum + (p.production?.clips ?? []).filter((c) => c.producedAt?.startsWith(month)).reduce((s, c) => s + c.credits, 0),
    0,
  );
}

export function monthlyBudget(year: number, month: number): number {
  return PRO_MONTHLY_CREDITS + DAILY_CREDITS * new Date(year, month, 0).getDate();
}
