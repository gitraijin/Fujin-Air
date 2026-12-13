import { SimplePool } from 'nostr-tools/pool';
import type { NostrEvent } from 'nostr-tools/pure';
import { useEffect, useSyncExternalStore } from 'react';

import { bolt11Sats } from '@/lib/bolt11';

import { replyTarget } from './feed';
import { uniq } from './pool';
import { BOOTSTRAP_RELAYS } from './relays';
import { followTorMode, poolOptions } from '@/net/pools';

/**
 * Reaction counts per note: replies, reposts, likes, zaps. Notes on screen
 * ask with useNoteStats(id); ids are collected for a moment and fetched in
 * one subscription ({"#e": [...]}) per batch. Counts are what the relays
 * return (popular notes may be undercounted when a relay caps results).
 */
export type NoteStats = {
  replies: number;
  reposts: number;
  likes: number;
  zapSats: number;
  zaps: number;
  /** Pubkeys that liked / reposted, to mark your own reaction. */
  likedBy: ReadonlySet<string>;
  /** What each pubkey reacted with ("+" for a plain like). */
  reactions: ReadonlyMap<string, string>;
  /** Up to six most used emoji reactions, most used first (plain likes and custom :shortcodes: left out). */
  topEmojis: string[];
  repostedBy: ReadonlySet<string>;
};

type Raw = { seen: Set<string>; replies: number; reposts: Set<string>; likes: Map<string, string>; zapSats: number; zaps: number };

/**
 * Own relay pool WITHOUT signature checks: verifying thousands of likes and
 * reposts blocked the UI. Counts are only numbers; a forged reaction can
 * change a count, never what a note says. Notes, profiles and messages still
 * go through the verifying pool in pool.ts.
 */
const statsPool = new SimplePool({ enablePing: true, enableReconnect: true, verifyEvent: () => true, ...poolOptions } as ConstructorParameters<typeof SimplePool>[0]);
followTorMode(statsPool);

const raw = new Map<string, Raw>();
const snapshots = new Map<string, NoteStats>();
const listeners = new Set<() => void>();
const requested = new Set<string>();
let queue: string[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let relays: string[] = BOOTSTRAP_RELAYS;

const EMPTY: NoteStats = { replies: 0, reposts: 0, likes: 0, zapSats: 0, zaps: 0, likedBy: new Set(), reactions: new Map(), topEmojis: [], repostedBy: new Set() };

function entry(id: string): Raw {
  let r = raw.get(id);
  if (!r) {
    r = { seen: new Set(), replies: 0, reposts: new Set(), likes: new Map(), zapSats: 0, zaps: 0 };
    raw.set(id, r);
  }
  return r;
}

/** True for reactions shown as an emoji (not "+", "", or a :custom: shortcode). */
export function isEmojiReaction(content: string): boolean {
  return content !== '+' && content !== '' && !/^:[\w-]+:$/.test(content);
}

function topEmojis(likes: Map<string, string>): string[] {
  const counts = new Map<string, number>();
  for (const c of likes.values()) if (isEmojiReaction(c)) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([c]) => c);
}

function publishSnapshot(id: string) {
  const r = entry(id);
  // A new object on every change: snapshots must be replaced, never mutated.
  snapshots.set(id, {
    replies: r.replies,
    reposts: r.reposts.size,
    likes: r.likes.size,
    zapSats: r.zapSats,
    zaps: r.zaps,
    likedBy: new Set(r.likes.keys()),
    reactions: new Map(r.likes),
    topEmojis: topEmojis(r.likes),
    repostedBy: new Set(r.reposts),
  });
}

/** Which note an event reacts to (the last e tag for reactions/reposts/zaps). */
function targetOf(event: NostrEvent): string | undefined {
  if (event.kind === 1) return replyTarget(event).reply;
  return event.tags.filter((t) => t[0] === 'e' && t[1]).pop()?.[1];
}

/** Counts one event; also used for your own likes/reposts right after publishing. */
export function recordReaction(event: NostrEvent) {
  const id = targetOf(event);
  if (!id) return;
  const r = entry(id);
  if (r.seen.has(event.id)) return;
  r.seen.add(event.id);
  if (event.kind === 1) r.replies++;
  else if (event.kind === 6) r.reposts.add(event.pubkey);
  else if (event.kind === 7) {
    if (event.content === '-') return;
    r.likes.set(event.pubkey, event.content.trim());
  } else if (event.kind === 9735) {
    const sats = bolt11Sats(event.tags.find((t) => t[0] === 'bolt11')?.[1] ?? '');
    if (!sats) return;
    r.zapSats += sats;
    r.zaps++;
  } else return;
  dirty.add(id);
  if (!notifyTimer) notifyTimer = setTimeout(notify, 100);
}

/** Notes whose counts changed since the last notify. */
const dirty = new Set<string>();
let notifyTimer: ReturnType<typeof setTimeout> | null = null;

/** Hundreds of reactions arrive in a burst: new snapshots and one wake-up for the screen per moment. */
function notify() {
  notifyTimer = null;
  for (const id of dirty) publishSnapshot(id);
  dirty.clear();
  for (const l of listeners) l();
}

function flush() {
  timer = null;
  const batch = queue.splice(0, 60);
  if (queue.length) timer = setTimeout(flush, 100);
  if (!batch.length) return;
  // Only when the UI is idle: navigation stays snappy.
  const whenIdle: (fn: () => void) => void =
    typeof globalThis.requestIdleCallback === 'function' ? (fn) => globalThis.requestIdleCallback(fn, { timeout: 1500 }) : (fn) => setTimeout(fn, 0);
  whenIdle(() => {
    statsPool.subscribeManyEose(relays, { kinds: [1, 6, 7, 9735], '#e': batch, limit: 1000 }, {
      maxWait: 6000,
      onevent: recordReaction,
    });
  });
}

function request(id: string, readRelays: string[]) {
  if (requested.has(id)) return;
  requested.add(id);
  relays = uniq([...readRelays, ...BOOTSTRAP_RELAYS]);
  queue.push(id);
  if (!timer) timer = setTimeout(flush, 300);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useNoteStats(id: string, readRelays: string[]): NoteStats {
  const stats = useSyncExternalStore(subscribe, () => snapshots.get(id) ?? EMPTY);
  useEffect(() => {
    request(id, readRelays);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return stats;
}

/** 999 → "999", 1234 → "1.2k", 2100000 → "2.1M". */
export function compact(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1e6) return `${(n / 1000).toFixed(n < 1e4 ? 1 : 0).replace(/\.0$/, '')}k`;
  return `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0).replace(/\.0$/, '')}M`;
}

/** Asks the relays again after a while, e.g. for the receipt of a zap you just sent. */
export function refreshStats(id: string, delayMs = 4000) {
  setTimeout(() => {
    requested.delete(id);
    request(id, relays);
  }, delayMs);
}
