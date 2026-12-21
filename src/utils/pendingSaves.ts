import type { ContentPack } from '../types/content';

// Browsers cap the bodies of all in-flight keepalive requests of a page at 64 KB together.
export const KEEPALIVE_BODY_LIMIT = 64 * 1024;

// Pack edits waiting for their debounced PUT. `latest` remembers the newest edit per pack, so a
// save that fails after a newer edit was already sent is dropped instead of overwriting it.
export function createPendingSaves() {
  const pending = new Map<string, ContentPack>();
  const latest = new Map<string, ContentPack>();
  return {
    edit(pack: ContentPack) {
      pending.set(pack.id, pack);
      latest.set(pack.id, pack);
    },
    take(packId: string): ContentPack | undefined {
      const pack = pending.get(packId);
      pending.delete(packId);
      return pack;
    },
    fail(pack: ContentPack): boolean {
      if (latest.get(pack.id) !== pack) return false;
      pending.set(pack.id, pack);
      return true;
    },
    forget(packId?: string) {
      if (packId === undefined) {
        pending.clear();
        latest.clear();
        return;
      }
      pending.delete(packId);
      latest.delete(packId);
    },
    drain(): ContentPack[] {
      const packs = [...pending.values()];
      pending.clear();
      return packs;
    },
  };
}

export function planUnloadSaves(packs: ContentPack[]): Array<{ pack: ContentPack; keepalive: boolean }> {
  let budget = KEEPALIVE_BODY_LIMIT;
  return packs.map((pack) => {
    const size = new TextEncoder().encode(JSON.stringify(pack)).length;
    const keepalive = size <= budget;
    if (keepalive) budget -= size;
    return { pack, keepalive };
  });
}
