import type { ContentPack } from '../types/content';

// Browsers cap the bodies of all in-flight keepalive requests of a page at 64 KB together.
export const KEEPALIVE_BODY_LIMIT = 64 * 1024;

export type SettleResult = 'retry' | 'next' | 'idle';

// Pack edits waiting for their debounced PUT. At most one save per pack is in flight, so saves reach
// the server in edit order. `latest` remembers the newest edit per pack: a failed save goes back in
// line only while it is still the newest, so it never overwrites a later edit.
export function createPendingSaves() {
  const pending = new Map<string, ContentPack>();
  const latest = new Map<string, ContentPack>();
  const inFlight = new Map<string, ContentPack>();
  return {
    edit(pack: ContentPack) {
      pending.set(pack.id, pack);
      latest.set(pack.id, pack);
    },
    take(packId: string): ContentPack | undefined {
      const pack = pending.get(packId);
      if (!pack || inFlight.has(packId)) return undefined;
      pending.delete(packId);
      inFlight.set(packId, pack);
      return pack;
    },
    // 'retry': this failed save is queued again; 'next': a newer edit can be sent now; 'idle': nothing to do.
    // 'gone': the server no longer has the pack (404), so every edit of it is dropped.
    settle(pack: ContentPack, ok: boolean | 'gone'): SettleResult {
      if (ok === 'gone') {
        pending.delete(pack.id);
        latest.delete(pack.id);
        inFlight.delete(pack.id);
        return 'idle';
      }
      if (inFlight.get(pack.id) === pack) inFlight.delete(pack.id);
      if (!ok && latest.get(pack.id) === pack) pending.set(pack.id, pack);
      if (inFlight.has(pack.id) || !pending.has(pack.id)) return 'idle';
      return !ok && pending.get(pack.id) === pack ? 'retry' : 'next';
    },
    forget(packId?: string) {
      if (packId === undefined) {
        pending.clear();
        latest.clear();
        inFlight.clear();
        return;
      }
      pending.delete(packId);
      latest.delete(packId);
      inFlight.delete(packId);
    },
    // Page is going away: hand over everything, even edits queued behind an in-flight save.
    drain(): ContentPack[] {
      const packs = [...pending.values()];
      for (const pack of packs) inFlight.set(pack.id, pack);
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
