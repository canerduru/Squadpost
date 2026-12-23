import type { CastMember } from '../types/content';

const LEGACY_KEYS = ['characterName', 'characterRole', 'visualIdentityPrompt', 'referenceImagePath', 'referenceImagePublicUrl'] as const;

export function flowSafeName(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .slice(0, 32)
    .replace(/^_+|_+$/g, '');
}

export function migrateLegacyPersona<T extends { storyPersona?: unknown; cast?: CastMember[] }>(ext: T): { ext: T; changed: boolean } {
  const persona = ext.storyPersona as Record<string, unknown> | undefined;
  if (!persona || typeof persona !== 'object' || Array.isArray(persona) || !LEGACY_KEYS.some((k) => k in persona)) return { ext, changed: false };
  const str = (k: string) => (typeof persona[k] === 'string' ? (persona[k] as string) : '');
  const kept: Record<string, unknown> = Object.fromEntries(Object.entries(persona).filter(([k]) => !(LEGACY_KEYS as readonly string[]).includes(k)));
  const hasCharacter = [str('characterName'), str('characterRole'), str('visualIdentityPrompt'), str('referenceImagePath')].some(Boolean);
  const main: CastMember | null = hasCharacter
    ? {
        id: 'cast-main',
        name: flowSafeName(str('characterName')) || 'Main',
        role: str('characterRole'),
        personality: '',
        look: str('visualIdentityPrompt'),
        voice: '',
        references: str('referenceImagePath')
          ? [{ path: str('referenceImagePath'), publicUrl: str('referenceImagePublicUrl'), view: 'front' }]
          : [],
      }
    : null;
  const cast = ext.cast?.length ? ext.cast : main ? [main] : undefined;
  return { ext: { ...ext, storyPersona: kept, ...(cast ? { cast } : {}) }, changed: true };
}
