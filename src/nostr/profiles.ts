import type { NostrEvent } from 'nostr-tools/pure';
import { useEffect, useSyncExternalStore } from 'react';

import { cachedProfiles, cacheEvents } from '@/lib/cache';

import { pool, uniq } from './pool';
import { BOOTSTRAP_RELAYS, INDEXER_RELAYS } from './relays';

export type Profile = {
  name?: string;
  display_name?: string;
  picture?: string;
  banner?: string;
  about?: string;
  nip05?: string;
  lud16?: string;
  lud06?: string;
  website?: string;
  created_at: number;
};

/**
 * In-memory profile cache (kind 0). Components ask with useProfile(pubkey);
 * requests are collected for a moment and fetched in one subscription.
 */
const cache = new Map<string, Profile>();
const requested = new Set<string>();
const listeners = new Set<() => void>();
let queue: string[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let emitTimer: ReturnType<typeof setTimeout> | null = null;
/** Profiles arrive one by one from several relays: screens are told once per moment, not per profile. */
function emit() {
  if (emitTimer) return;
  emitTimer = setTimeout(() => {
    emitTimer = null;
    for (const l of listeners) l();
  }, 60);
}

function parse(event: NostrEvent): Profile | null {
  try {
    const v = JSON.parse(event.content) as Record<string, unknown>;
    const s = (k: string) => (typeof v[k] === 'string' && v[k] ? (v[k] as string) : undefined);
    return {
      name: s('name'),
      display_name: s('display_name') ?? s('displayName'),
      picture: s('picture'),
      banner: s('banner'),
      about: s('about'),
      nip05: s('nip05'),
      lud16: s('lud16'),
      lud06: s('lud06'),
      website: s('website'),
      created_at: event.created_at,
    };
  } catch {
    return null;
  }
}

/** Adds a kind-0 event to the cache if it is newer than what we have. */
export function rememberProfile(event: NostrEvent, persist = true) {
  if (event.kind !== 0) return;
  const known = cache.get(event.pubkey);
  if (known && known.created_at >= event.created_at) return;
  const profile = parse(event);
  if (profile) {
    cache.set(event.pubkey, profile);
    if (persist) cacheEvents([event]);
    emit();
  }
}

// Profiles from the device cache are there at once; relays refresh them after.
cachedProfiles()
  .then((events) => {
    for (const e of events) {
      const known = cache.get(e.pubkey);
      if (known && known.created_at >= e.created_at) continue;
      const profile = parse(e);
      if (profile) cache.set(e.pubkey, profile);
    }
    emit();
  })
  .catch(() => {});

function flush() {
  timer = null;
  const batch = queue.splice(0, 200);
  if (queue.length) timer = setTimeout(flush, 50);
  if (!batch.length) return;
  pool.subscribeManyEose(uniq([...INDEXER_RELAYS, ...BOOTSTRAP_RELAYS]), { kinds: [0], authors: batch }, {
    maxWait: 5000,
    onevent: (e) => rememberProfile(e),
  });
}

export function requestProfile(pubkey: string) {
  if (requested.has(pubkey)) return;
  requested.add(pubkey);
  queue.push(pubkey);
  if (!timer) timer = setTimeout(flush, 120);
}

/** Forces a fresh fetch, e.g. on the profile screen. */
export function refreshProfile(pubkey: string) {
  requested.delete(pubkey);
  requestProfile(pubkey);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useProfile(pubkey: string | undefined): Profile | undefined {
  // The snapshot must be the profile itself (cache entries are replaced, never
  // mutated): the React Compiler memoizes plain reads of module state.
  const profile = useSyncExternalStore(subscribe, () => (pubkey ? cache.get(pubkey) : undefined));
  useEffect(() => {
    if (pubkey) requestProfile(pubkey);
  }, [pubkey]);
  return profile;
}

export function getProfile(pubkey: string): Profile | undefined {
  return cache.get(pubkey);
}

export function displayName(profile: Profile | undefined, fallback: string): string {
  return profile?.display_name || profile?.name || fallback;
}
