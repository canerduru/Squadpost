import type { ReelsScene, VisualWorld, WorldAsset } from '../types/content';

const HERO_KINDS = new Set<WorldAsset['kind']>(['sample', 'scene']);

export function assignReelBackgrounds(
  scenes: Array<Pick<ReelsScene, 'mediaPath'>>,
  world: VisualWorld,
): Array<WorldAsset | undefined> {
  if (world.family === 'typographic' || world.library.length === 0) return scenes.map(() => undefined);
  const order = [...world.library].sort(
    (a, b) => (a.lastUsedAt ?? '').localeCompare(b.lastUsedAt ?? '') || a.id.localeCompare(b.id),
  );
  const heroes = order.filter((asset) => HERO_KINDS.has(asset.kind));
  const plates = order.filter((asset) => !HERO_KINDS.has(asset.kind));
  let used = new Set<string>();
  let previous: WorldAsset | undefined;
  return scenes.map((scene, idx) => {
    if (scene.mediaPath) return undefined;
    const preferred = idx === 0 ? [...heroes, ...plates] : [...plates, ...heroes];
    let pick = preferred.find((asset) => !used.has(asset.id));
    if (!pick) {
      used = new Set(previous && order.length > 1 ? [previous.id] : []);
      pick = preferred.find((asset) => !used.has(asset.id))!;
    }
    used.add(pick.id);
    previous = pick;
    return pick;
  });
}

export function splitCaptionWords(voiceover: string): string[] {
  return voiceover.split(/\s+/).filter(Boolean);
}

const MIN_WORD_SEC = 0.12;

export function buildCaptionTimeline(
  words: string[],
  durationSec: number,
): Array<{ startSec: number; endSec: number; wordIndex: number }> {
  const n = words.length;
  if (n === 0) return [];
  const totalChars = words.reduce((sum, word) => sum + word.length, 0);
  const spare = durationSec - n * MIN_WORD_SEC;
  let cursor = 0;
  return words.map((word, wordIndex) => {
    const slice = spare <= 0 ? durationSec / n : MIN_WORD_SEC + (spare * word.length) / totalChars;
    const startSec = cursor;
    cursor = wordIndex === n - 1 ? durationSec : cursor + slice;
    return { startSec, endSec: cursor, wordIndex };
  });
}

export function chunkWords(words: string[], size = 4): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < words.length; i += size) chunks.push(words.slice(i, i + size));
  return chunks;
}

export function deriveReelEmphasis(onScreenText: string): { before: string; em: string; after: string } {
  const breakAt = onScreenText.indexOf('\n');
  const head = breakAt >= 0 ? onScreenText.slice(0, breakAt + 1) : '';
  const rest = breakAt >= 0 ? onScreenText.slice(breakAt + 1) : onScreenText;
  const trailing = rest.match(/[\s.!?…,:;]*$/u)![0];
  const core = rest.slice(0, rest.length - trailing.length);
  const words = core.split(/\s+/).filter(Boolean);
  if (!head && words.length < 2) return { before: onScreenText, em: '', after: '' };
  const take = head ? words.length : words.length >= 5 ? 2 : 1;
  const em = words.slice(-take).join(' ');
  const emAt = core.lastIndexOf(em);
  return { before: head + core.slice(0, emAt), em, after: trailing };
}

export function buildXfadeOffsets(durations: number[], fadeSec: number): number[] {
  const offsets: number[] = [];
  let sum = 0;
  for (let i = 0; i < durations.length - 1; i++) {
    sum += durations[i];
    offsets.push(Number((sum - (i + 1) * fadeSec).toFixed(6)));
  }
  return offsets;
}

export function frameAlignDurations(durations: number[], fps: number): number[] {
  let cum = 0;
  let prevFrame = 0;
  return durations.map((sec) => {
    cum += sec;
    const endFrame = Math.round(Number(cum.toFixed(2)) * fps);
    const frames = endFrame - prevFrame;
    prevFrame = endFrame;
    return frames / fps;
  });
}

export function markAssetsUsed(world: VisualWorld, ids: string[], nowIso: string): VisualWorld {
  const used = new Set(ids);
  return {
    ...world,
    library: world.library.map((asset) => (used.has(asset.id) ? { ...asset, lastUsedAt: nowIso } : asset)),
  };
}
