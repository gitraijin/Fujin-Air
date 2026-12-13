import * as nip05 from 'nostr-tools/nip05';
import { useEffect, useState } from 'react';

import { pool, uniq } from './pool';
import { BOOTSTRAP_RELAYS, INDEXER_RELAYS } from './relays';

/** Remembers a promise per key for the session (profiles are opened again and again). */
function memo<T>(cache: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
  let p = cache.get(key);
  if (!p) {
    p = make();
    cache.set(key, p);
    p.catch(() => cache.delete(key));
  }
  return p;
}

function useAsync<T>(key: string | null, load: () => Promise<T>): T | undefined {
  const [state, setState] = useState<{ key: string; value: T } | null>(null);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    load().then((value) => alive && setState({ key, value }), () => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return key && state?.key === key ? state.value : undefined;
}

const networkCache = new Map<string, Promise<string[]>>();
/** Contact lists are big (up to hundreds of kB each): stop after this many. */
export const NETWORK_MAX = 25;

/**
 * Who of the accounts you follow also follows `pubkey`: their contact lists
 * (kind 3) that tag it. Stops at NETWORK_MAX lists and asks few relays, since
 * every list is large and must be verified (a full scan froze phones).
 */
export function useFollowedByNetwork(pubkey: string, follows: string[], _relays: string[]): string[] | undefined {
  const authors = follows.filter((f) => f !== pubkey).slice(-500);
  const key = authors.length ? `${pubkey}:${authors.length}` : null;
  return useAsync(key, () =>
    memo(
      networkCache,
      key!,
      () =>
        new Promise<string[]>((resolve) => {
          const found = new Set<string>();
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            sub.close();
            resolve([...found]);
          };
          const sub = pool.subscribeManyEose(INDEXER_RELAYS.slice(0, 2), { kinds: [3], authors, '#p': [pubkey], limit: NETWORK_MAX }, {
            maxWait: 5000,
            onevent(e) {
              found.add(e.pubkey);
              if (found.size >= NETWORK_MAX) finish();
            },
            onclose: finish,
          });
          const timer = setTimeout(finish, 6000);
        }),
    ),
  );
}

const seenCache = new Map<string, Promise<number | null>>();

/** When the account last published anything (its newest event of any kind). */
export function useLastSeen(pubkey: string, relays: string[]): number | null | undefined {
  return useAsync(pubkey, () =>
    memo(seenCache, pubkey, async () => {
      const events = await pool.querySync(uniq([...relays, ...BOOTSTRAP_RELAYS]), { authors: [pubkey], kinds: [1, 6, 7, 1111, 1311, 30023], limit: 3 }, { maxWait: 5000 });
      return events.reduce<number | null>((m, e) => (m === null || e.created_at > m ? e.created_at : m), null);
    }),
  );
}

const nip05Cache = new Map<string, Promise<boolean>>();

/** True when the NIP-05 address really points to this pubkey (checked at the domain). */
export function useNip05Verified(address: string | undefined, pubkey: string): boolean | undefined {
  const key = address ? `${address}|${pubkey}` : null;
  return useAsync(key, () => memo(nip05Cache, key!, () => nip05.isValid(pubkey, address as `${string}@${string}`)));
}

/**
 * Relays that answer NIP-45 COUNT for contact lists (tested 2026-12-13). Each
 * only knows the lists it stores, so the biggest answer is the best guess.
 */
const COUNT_RELAYS = ['wss://relay.ditto.pub', 'wss://relay.primal.net', 'wss://relay.damus.io', 'wss://offchain.pub', 'wss://nostr.bitcoiner.social'];
const COUNT_WAIT_MS = 7000;
const followerCounts = new Map<string, Promise<number | null>>();

async function countAt(url: string, pubkey: string): Promise<number | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), COUNT_WAIT_MS));
  const ask = (async () => {
    const relay = await pool.ensureRelay(url, { connectionTimeout: 4000 });
    // (a relay without COUNT answers CLOSED or NOTICE and never resolves: the timeout ends it)
    const n = await relay.count([{ kinds: [3], '#p': [pubkey] }], {});
    return typeof n === 'number' && Number.isFinite(n) ? n : null;
  })().catch(() => null);
  return Promise.race([ask, timeout]);
}

/** How many accounts follow this pubkey (NIP-45 COUNT on several relays, the largest answer). */
export function useFollowerCount(pubkey: string | undefined): number | null | undefined {
  return useAsync(pubkey ?? null, () =>
    memo(followerCounts, pubkey!, async () => {
      const answers = await Promise.all(COUNT_RELAYS.map((url) => countAt(url, pubkey!)));
      const known = answers.filter((n): n is number => n !== null);
      return known.length ? Math.max(...known) : null;
    }),
  );
}
