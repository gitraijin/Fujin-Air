import { normalizeURL } from 'nostr-tools/utils';
import { useSyncExternalStore } from 'react';

import { cachedRoutes, saveRoute } from '@/lib/cache';

/**
 * The way a private message took: for our own messages which relays took the
 * envelope for the other person (their inbox, kind 10050) and our own copy,
 * with answer time and error; for messages from others the relays it came
 * from. Shown above each bubble (Chat → RouteLine) and in its details.
 *
 * What it can and cannot say: "accepted" is the relay's OK to our upload,
 * "checked" means the envelope was found there again later. Nostr has no read
 * receipts, so nothing here says the other person read it.
 */
export type Hop = {
  relay: string;
  /** undefined while waiting for the relay's answer. */
  ok?: boolean;
  error?: string;
  /** Milliseconds from sending to the relay's OK. */
  ms?: number;
  /** Result of a later check: the envelope is (not) on this relay. */
  present?: boolean;
};

export type Route = {
  dir: 'in' | 'out';
  scheme: 'nip17' | 'nip04';
  /** The envelope for the other person (gift wrap id, or the kind-4 event id). */
  wrapId?: string;
  /** Our own copy (NIP-17 only). */
  ownWrapId?: string;
  /** Out: the other person's inbox relays, and whether they come from their kind 10050. */
  peerInbox?: string[];
  inboxFrom10050?: boolean;
  toPeer?: Hop[];
  toMe?: Hop[];
  /** In: the relays the envelope came from. */
  seenOn?: string[];
  /** When this phone sent it / first saw it (ms). */
  at: number;
  /** When the last check ran (ms). */
  checkedAt?: number;
};

const routes = new Map<string, Route>();
const listeners = new Map<string, Set<() => void>>();
let owner: string | null = null;

const emit = (id: string) => listeners.get(id)?.forEach((l) => l());

/** Short relay name for the route line: host only. */
export function relayHost(url: string): string {
  return url.replace(/^wss?:\/\//, '').replace(/\/+$/, '');
}

export function normRelay(url: string): string {
  try {
    return normalizeURL(url);
  } catch {
    return url;
  }
}

let saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
function persist(id: string) {
  if (!owner) return;
  const o = owner;
  clearTimeout(saveTimers.get(id));
  saveTimers.set(
    id,
    setTimeout(() => {
      saveTimers.delete(id);
      const r = routes.get(id);
      if (r) saveRoute(id, o, JSON.stringify(r));
    }, 400),
  );
}

/** Loads the stored routes of an account (called when its inbox opens). */
export async function loadRoutes(pubkey: string): Promise<void> {
  if (owner !== pubkey) {
    owner = pubkey;
    routes.clear();
    saveTimers.forEach(clearTimeout);
    saveTimers = new Map();
  }
  for (const row of await cachedRoutes(pubkey)) {
    if (routes.has(row.id)) continue;
    try {
      routes.set(row.id, JSON.parse(row.json) as Route);
      emit(row.id);
    } catch {
      // a broken row: ignore it
    }
  }
}

export function getRoute(id: string): Route | undefined {
  return routes.get(id);
}

/** Changes the route of message `id` (created when missing). */
export function updateRoute(id: string, change: (r: Route | undefined) => Route) {
  const next = change(routes.get(id));
  routes.set(id, next);
  emit(id);
  persist(id);
}

/** Sets the answer of one relay in `toPeer` or `toMe`. */
export function setHop(id: string, list: 'toPeer' | 'toMe', hop: Hop) {
  updateRoute(id, (r) => {
    const base: Route = r ?? { dir: 'out', scheme: 'nip17', at: Date.now() };
    const hops = (base[list] ?? []).filter((h) => h.relay !== hop.relay);
    const old = (base[list] ?? []).find((h) => h.relay === hop.relay);
    return { ...base, [list]: [...hops, { ...old, ...hop }].sort((a, b) => a.relay.localeCompare(b.relay)) };
  });
}

/** An incoming envelope was seen on `relay`. */
export function addSeen(id: string, relay: string, scheme: Route['scheme'], wrapId: string) {
  const url = normRelay(relay);
  const r = routes.get(id);
  if (r?.seenOn?.includes(url)) return;
  updateRoute(id, (cur) => ({
    ...(cur ?? { dir: 'in', scheme, wrapId, at: Date.now() }),
    seenOn: [...(cur?.seenOn ?? []), url].sort(),
  }));
}

export function useRoute(id: string): Route | undefined {
  return useSyncExternalStore(
    (l) => {
      let set = listeners.get(id);
      if (!set) listeners.set(id, (set = new Set()));
      set.add(l);
      return () => {
        set!.delete(l);
        if (!set!.size) listeners.delete(id);
      };
    },
    () => routes.get(id),
  );
}

/**
 * The tick state of our own message, like other messengers:
 * 'sending' (no answer yet), 'failed' (no relay took it for the other person),
 * 'sent' (some relay took it), 'delivered' (one of their inbox relays took it).
 */
export type Ticks = 'sending' | 'sent' | 'delivered' | 'failed';
export function ticksOf(r: Route | undefined): Ticks | null {
  if (!r || r.dir !== 'out' || !r.toPeer?.length) return null;
  const hops = r.toPeer;
  const inbox = new Set(r.inboxFrom10050 ? r.peerInbox ?? [] : []);
  if (hops.some((h) => (h.ok || h.present) && inbox.has(h.relay))) return 'delivered';
  if (hops.some((h) => h.ok || h.present)) return 'sent';
  if (hops.some((h) => h.ok === undefined)) return 'sending';
  return 'failed';
}
