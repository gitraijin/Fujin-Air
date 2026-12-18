import type { NostrEvent } from 'nostr-tools/pure';
import { useSyncExternalStore } from 'react';

import { cachedDeleted, rememberDeleted } from '@/lib/cache';

import { pool } from './pool';

/**
 * NIP-09 deletions. A note its author has deleted (kind 5 with an e tag
 * naming it, signed by the same key) disappears at once: from every list on
 * screen and from the device cache, so it does not come back on the next start.
 *
 * Relays that honour deletions simply stop sending the note, but the device
 * cache still had it: so the notes shown are asked about once, and the newest
 * ones again on every catch-up of a feed.
 */
const deleted = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

// Deletions remembered from earlier sessions.
cachedDeleted().then((ids) => {
  const fresh = ids.filter((id) => !deleted.has(id));
  if (!fresh.length) return;
  fresh.forEach((id) => deleted.add(id));
  bump();
});

function bump() {
  version++;
  listeners.forEach((l) => l());
}

export function isDeleted(id: string): boolean {
  return deleted.has(id);
}

/** Hides these notes everywhere and forgets them in the device cache. */
export function markDeleted(ids: string[]) {
  const fresh = ids.filter((id) => !deleted.has(id));
  if (!fresh.length) return;
  fresh.forEach((id) => deleted.add(id));
  rememberDeleted(fresh);
  bump();
}

/** A number that changes whenever notes were deleted: re-filter on it. */
export function useDeletions(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
}

/** For a kind 6 repost: the id and author of the reposted note. */
function repostTarget(e: NostrEvent): { id: string; pubkey?: string } | null {
  const id = e.tags.find((t) => t[0] === 'e')?.[1];
  return id ? { id, pubkey: e.tags.find((t) => t[0] === 'p')?.[1] } : null;
}

const CHUNK = 100;
/** Ids asked about this session (a forced check asks again). */
const asked = new Set<string>();
// id → author: a deletion counts only when signed by the note's own author.
let queue = new Map<string, string | undefined>();
let queueRelays: string[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  timer = null;
  const batch = queue;
  queue = new Map();
  const ids = [...batch.keys()];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    pool.subscribeManyEose(queueRelays, { kinds: [5], '#e': chunk }, {
      maxWait: 6000,
      onevent(del) {
        const hit = del.tags
          .filter((t) => t[0] === 'e' && t[1] && batch.has(t[1]))
          .map((t) => t[1])
          // Only the note's own author may delete it (a reposted note's author comes from the repost's p tag).
          .filter((id) => batch.get(id) === del.pubkey);
        if (hit.length) markDeleted(hit);
      },
    });
  }
}

/**
 * Asks the relays whether these events (and notes they repost) were deleted.
 * Requests are collected for a moment; `force` asks again about ids already checked.
 */
export function checkDeletions(events: NostrEvent[], relays: string[], force = false) {
  if (!relays.length) return;
  for (const e of events) {
    const targets: { id: string; pubkey?: string }[] = [{ id: e.id, pubkey: e.pubkey }];
    if (e.kind === 6) {
      const inner = repostTarget(e);
      if (inner) targets.push(inner);
    }
    for (const { id, pubkey } of targets) {
      if (deleted.has(id) || (!force && asked.has(id))) continue;
      asked.add(id);
      queue.set(id, pubkey);
    }
  }
  queueRelays = relays;
  if (queue.size && !timer) timer = setTimeout(flush, 400);
}

/** Whether an event should still be shown: neither it nor the note it reposts was deleted. */
export function shown(e: NostrEvent): boolean {
  if (deleted.has(e.id)) return false;
  if (e.kind === 6) {
    const inner = repostTarget(e);
    if (inner && deleted.has(inner.id)) return false;
  }
  return true;
}
