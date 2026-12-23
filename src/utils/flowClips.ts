import type { CastMember, ContentPack, FlowClip, Shot, ShotPlan } from '../types/content';
import { dialogueWords, maxWords, shotLengthOk } from './episodeRules';

// Flow credits, Google AI Pro. Source: support.google.com/flow/answer/16526234 (checked 2026-12-23, subject to change).
export const LITE_CREDITS_PER_CLIP = 10;
export const OMNI_720_CREDITS_PER_SEC = 3; // first 10 s of a clip; our clips are at most 5 s
export const OMNI_360_CREDITS_PER_SEC = 1;
export const PRO_MONTHLY_CREDITS = 1000;
export const DAILY_CREDITS = 50;

export type ClipIssue = 'missing_reference' | 'missing_look' | 'too_many_words' | 'lite_length' | 'omni_length' | 'negative_phrasing';
export type CastBySlot = Record<string, CastMember | undefined>;

export function splitIntoClips(plan: ShotPlan, needsVoice: boolean): FlowClip[] {
  const model = needsVoice ? 'omni-1.2' : 'veo-3.1-lite';
  return byTime(plan.shots).map((shot, i) => ({
    n: i + 1,
    startSec: shot.startSec,
    endSec: shot.endSec,
    shotNumbers: [shot.n],
    model,
    credits: needsVoice ? (shot.endSec - shot.startSec) * OMNI_720_CREDITS_PER_SEC : LITE_CREDITS_PER_CLIP,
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

const byTime = (shots: Shot[]) => [...shots].sort((a, b) => a.startSec - b.startSec);

function shotsInClip(clip: FlowClip, plan: ShotPlan): Shot[] {
  return byTime(plan.shots.filter((s) => clip.shotNumbers.includes(s.n)));
}

const slotsIn = (shots: Shot[]) => [...new Set(shots.flatMap((s) => [...s.characterSlots, ...s.dialogue.map((d) => d.slot)]))];

function handle(slot: string, cast: CastBySlot): string {
  return `@${cast[slot]?.name || slot}`;
}

const named = (text: string, cast: CastBySlot) => text.replace(/\b[Cc]haracter ([A-Z])\b/g, (_, slot: string) => handle(slot, cast));

const sentences = (parts: string[]) => `${parts.map((p) => p.trim().replace(/\.$/, '')).filter(Boolean).join('. ')}.`;

function sceneSlots(plan: ShotPlan): string[] {
  const first = byTime(plan.shots)[0];
  const slots = first ? slotsIn([first]) : [];
  if (!slots.length) return plan.characters.map((c) => c.slot);
  const known = new Set(plan.characters.map((c) => c.slot));
  const mentioned = [...(plan.scene ?? '').matchAll(/\b[Cc]haracter ([A-Z])\b/g)].map((m) => m[1]).filter((s) => known.has(s));
  return [...new Set([...slots, ...mentioned])];
}

function newSlots(clip: FlowClip, plan: ShotPlan): string[] {
  const seen = new Set([...sceneSlots(plan), ...slotsIn(plan.shots.filter((s) => s.endSec <= clip.startSec))]);
  return slotsIn(shotsInClip(clip, plan)).filter((s) => !seen.has(s));
}

function sceneText(plan: ShotPlan): string {
  const first = byTime(plan.shots)[0];
  return plan.scene?.trim() || (first ? sentences([first.camera, first.action]) : '');
}

export function buildScenePrompt(plan: ShotPlan, cast: CastBySlot): string {
  const slots = sceneSlots(plan);
  const lines = ['Vertical 9:16 still image.'];
  if (slots.length) {
    lines.push(`Using the provided images for ${slots.map((s) => handle(s, cast)).join(' and ')}.`);
    for (const slot of slots) {
      const description = cast[slot]?.look || plan.characters.find((c) => c.slot === slot)?.description || '';
      lines.push(`${handle(slot, cast)}: ${description}`);
    }
  }
  lines.push(`Scene: ${named(sceneText(plan), cast)}`, 'Keep every character exactly as in the reference images.');
  return lines.join('\n');
}

export function buildClipPrompt(clip: FlowClip, plan: ShotPlan, cast: CastBySlot): string {
  const shots = shotsInClip(clip, plan);
  const slots = slotsIn(shots);
  const lines = [
    `Vertical 9:16 video, ${clip.endSec - clip.startSec} seconds.`,
    clip.n === 1 ? 'Start from the provided scene image.' : `Start from the last frame of clip ${clip.n - 1}.`,
  ];
  if (slots.length) lines.push(`Characters: ${slots.map((s) => handle(s, cast)).join(', ')}.`);
  for (const slot of newSlots(clip, plan)) {
    const description = cast[slot]?.look || plan.characters.find((c) => c.slot === slot)?.description || '';
    lines.push(`Using the provided image for ${handle(slot, cast)}.`, `${handle(slot, cast)}: ${description}`);
  }
  for (const shot of shots) {
    const said = shot.dialogue.map((d) => `${cast[d.slot]?.name || d.slot} says: ${d.line.replace(/["“”]/g, '')}`).join(' ');
    const line = sentences([named(shot.camera, cast), named(shot.action, cast), said, shot.sfx ? `SFX: ${named(shot.sfx, cast)}` : '']);
    // Packs planned before one-clip-per-shot keep several shots in one clip; they need the timing.
    lines.push(shots.length > 1 ? `[${mmss(shot.startSec - clip.startSec)}-${mmss(shot.endSec - clip.startSec)}] ${line}` : line);
  }
  return lines.join('\n');
}

const NEGATIVE = /\b(no|not|never|without|nobody|nothing|nowhere|none|cannot|avoid)\b|n['’]t\b/i;

function lintCharacters(slots: string[], cast: CastBySlot, issues: Set<ClipIssue>) {
  for (const slot of slots) {
    const member = cast[slot];
    if (!member || member.references.length === 0) issues.add('missing_reference');
    else if (!member.look.trim()) issues.add('missing_look');
  }
}

export function lintScene(plan: ShotPlan, cast: CastBySlot): ClipIssue[] {
  const issues = new Set<ClipIssue>();
  lintCharacters(sceneSlots(plan), cast, issues);
  if (NEGATIVE.test(sceneText(plan))) issues.add('negative_phrasing');
  return [...issues];
}

export function lintClip(clip: FlowClip, plan: ShotPlan, cast: CastBySlot): ClipIssue[] {
  const issues = new Set<ClipIssue>();
  lintCharacters(newSlots(clip, plan), cast, issues);
  const shots = shotsInClip(clip, plan);
  const sec = clip.endSec - clip.startSec;
  if (dialogueWords(shots) > maxWords(sec)) issues.add('too_many_words');
  // Packs planned before one-clip-per-shot have multi-shot clips; the panel cannot fix their length.
  if (clip.shotNumbers.length === 1 && !shotLengthOk(sec, clip.model === 'omni-1.2')) issues.add(clip.model === 'omni-1.2' ? 'omni_length' : 'lite_length');
  if (shots.some((s) => [s.camera, s.action, s.sfx].some((f) => NEGATIVE.test(f)))) issues.add('negative_phrasing');
  return [...issues];
}

export function castBySlot(plan: ShotPlan, cast: CastMember[] = []): CastBySlot {
  return Object.fromEntries(plan.characters.map((c) => [c.slot, cast.find((m) => m.id === c.castId)]));
}

export const localMonth = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

export function monthlyCreditEstimate(packs: ContentPack[], month: string): number {
  return packs.reduce(
    (sum, p) => sum + (p.production?.clips ?? []).filter((c) => c.producedAt && localMonth(new Date(c.producedAt)) === month).reduce((s, c) => s + c.credits, 0),
    0,
  );
}

export function monthlyBudget(month: string): number {
  const [year, m] = month.split('-').map(Number);
  return PRO_MONTHLY_CREDITS + DAILY_CREDITS * new Date(year, m, 0).getDate();
}
