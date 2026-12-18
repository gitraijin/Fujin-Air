import type { Filter } from 'nostr-tools/filter';
import type { NostrEvent } from 'nostr-tools/pure';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { cachedFeed, cacheEvents } from '@/lib/cache';

import { checkDeletions, isDeleted, shown, useDeletions } from './deletions';

import { pool } from './pool';

const PAGE = 40;
/** The first page shows after this long with what the fastest relays sent. */
const EARLY_MS = 900;

/**
 * Live feed for one filter: loads the newest PAGE events, keeps a live
 * subscription for new ones (shown after `showNew()`), and pages back with
 * `loadMore()`. Events are deduplicated and sorted newest first.
 */
type FeedState = { key: string; events: NostrEvent[]; pending: NostrEvent[]; loading: boolean; exhausted: boolean };

/** Most new notes kept waiting behind the "N new" pill. */
export const MAX_PENDING = 99;

export type FeedOptions = {
  /**
   * 'stream' keeps a live subscription (following, threads: few notes).
   * 'poll' asks every `pollSeconds` for what is new (global: the whole network
   * would otherwise flood in and keep the app busy verifying it).
   */
  mode?: 'stream' | 'poll';
  page?: number;
  pollSeconds?: number;
  /** Load the cached notes around this time first (where the user left off). */
  around?: number;
  /**
   * No notes from the device cache: the cache does not know which relay a
   * note came from, so a feed of one relay (RaijinHub) would show others too.
   */
  noCache?: boolean;
  /**
   * Only events this accepts (the picture grid: notes with a picture). Applied
   * while loading, so the "new" count and paging see only those; paging goes
   * on through older pages until enough came together. Keep it a stable function.
   */
  keep?: (event: NostrEvent) => boolean;
};

/** With `keep`, one loadMore gathers at least this many accepted events (or gives up after KEEP_ROUNDS pages). */
const KEEP_WANT = 30;
const KEEP_ROUNDS = 5;
/**
 * A live subscription can die quietly (the phone slept, the network changed,
 * a relay dropped the socket without a word): every so often, and whenever the
 * app comes back to the front, the feed asks once for what is newer than what
 * it has. Overlap catches notes stamped a little in the past.
 */
const CATCH_UP_SECONDS = 60;
const CATCH_UP_OVERLAP = 120;
/** Back from the background after this long: catch up at once. */
const RESUME_AFTER_MS = 5000;
/** How many of the newest notes on screen each catch-up asks about deletions again. */
const RECHECK = 200;

export function useFeed(filter: Filter | null, relays: string[], options: FeedOptions = {}) {
  const { mode = 'stream', page = PAGE, pollSeconds = 60, around, noCache = false, keep } = options;
  const key = filter ? JSON.stringify(filter) + relays.join(',') : '';
  const [state, setState] = useState<FeedState>({ key: '', events: [], pending: [], loading: false, exhausted: false });
  const seen = useRef(new Set<string>());
  // Asks the relays for what is newer than the newest note known (set by the effect below).
  const catchUpRef = useRef<() => Promise<void>>(async () => {});
  // The oldest time loaded so far, kept or not: with `keep`, paging goes on from there.
  const oldest = useRef(Infinity);
  // The events on screen, for the deletion re-check of a catch-up.
  const shownRef = useRef<NostrEvent[]>([]);
  // State of another filter is never shown: a new key starts empty and loading.
  const current: FeedState =
    state.key === key ? state : { key, events: [], pending: [], loading: !!filter, exhausted: false };
  const update = useCallback(
    (fn: (s: FeedState) => FeedState) =>
      setState((s) => fn(s.key === key ? s : { key, events: [], pending: [], loading: true, exhausted: false })),
    [key],
  );

  useEffect(() => {
    if (!filter) return;
    seen.current = new Set();
    oldest.current = Infinity;
    const accepted = (e: NostrEvent) => !keep || keep(e);
    let initial: NostrEvent[] = [];
    let live = false;
    let alive = true;
    const byTime = (a: NostrEvent, b: NostrEvent) => b.created_at - a.created_at;
    // What the device already has shows at once, the relays fill in the rest.
    (noCache ? Promise.resolve([] as NostrEvent[]) : cachedFeed(filter, PAGE, around)).then((cached) => {
      if (!alive || !cached.length) return;
      const fresh = cached.filter((e) => !seen.current.has(e.id) && accepted(e));
      fresh.forEach((e) => seen.current.add(e.id));
      // The cache may still hold notes their authors deleted since.
      checkDeletions(fresh, relays);
      update((s) => ({ ...s, events: [...s.events, ...fresh].sort(byTime) }));
    });
    const goLive = () => {
      if (live) return;
      live = true;
      const events = initial;
      initial = [];
      newestShown = events.reduce((m, e) => Math.max(m, e.created_at), Math.floor(Date.now() / 1000) - 60);
      cacheEvents(events.filter((e) => e.kind === 1 || e.kind === 6));
      checkDeletions(events, relays);
      update((s) => ({ ...s, events: [...events, ...s.events].sort(byTime), loading: false }));
    };
    let newestShown = 0;
    // The newest note time seen (never ahead of the clock: some notes are stamped in the future).
    let newestKnown = 0;
    const addPending = (events: NostrEvent[]) => {
      const fresh = events.filter((e) => !seen.current.has(e.id) && accepted(e));
      if (!fresh.length) return;
      fresh.forEach((e) => seen.current.add(e.id));
      newestKnown = Math.min(Math.floor(Date.now() / 1000), Math.max(newestKnown, ...fresh.map((e) => e.created_at)));
      cacheEvents(fresh.filter((e) => e.kind === 1 || e.kind === 6));
      checkDeletions(fresh, relays);
      // Late answers of slow relays are not "new": they go quietly into the list.
      const newer = fresh.filter((e) => e.created_at > newestShown);
      const older = fresh.filter((e) => e.created_at <= newestShown);
      update((s) => ({
        ...s,
        events: older.length ? [...s.events, ...older].sort(byTime) : s.events,
        pending: newer.length ? [...newer, ...s.pending].sort(byTime).slice(0, MAX_PENDING) : s.pending,
      }));
    };
    let quiet: NostrEvent[] = [];
    let quietTimer: ReturnType<typeof setTimeout> | null = null;
    /** Late answers of the first page, collected for a moment and sorted into the list in one go. */
    const addQuietly = (event: NostrEvent) => {
      if (seen.current.has(event.id)) return;
      seen.current.add(event.id);
      quiet.push(event);
      if (quietTimer) return;
      quietTimer = setTimeout(() => {
        quietTimer = null;
        const batch = quiet;
        quiet = [];
        if (!alive) return;
        cacheEvents(batch.filter((e) => e.kind === 1 || e.kind === 6));
        checkDeletions(batch, relays);
        newestShown = batch.reduce((m, e) => Math.max(m, e.created_at), newestShown);
        update((s) => ({ ...s, events: [...s.events, ...batch].sort(byTime) }));
      }, 300);
    };
    // Until every relay has answered, late notes join the list instead of waiting behind the "new" pill.
    let settled = false;
    const onevent = (event: NostrEvent) => {
      if (!live) oldest.current = Math.min(oldest.current, event.created_at);
      newestKnown = Math.min(Math.floor(Date.now() / 1000), Math.max(newestKnown, event.created_at));
      if (!accepted(event)) {
        seen.current.add(event.id);
        return;
      }
      if (live && !settled) return addQuietly(event);
      if (live) return addPending([event]);
      if (seen.current.has(event.id)) return;
      seen.current.add(event.id);
      initial.push(event);
      // Nothing had come by the early moment: show the first notes shortly after they arrive.
      if (earlyPassed && !lateTimer) lateTimer = setTimeout(goLive, 200);
    };
    let earlyPassed = false;
    let lateTimer: ReturnType<typeof setTimeout> | null = null;
    // 'poll' closes the subscription after the first page; 'stream' keeps it open.
    const settle = () => {
      goLive();
      settled = true;
    };
    const sub =
      mode === 'poll'
        ? pool.subscribeManyEose(relays, { ...filter, limit: page }, { onevent, onclose: settle, maxWait: 8000 })
        : pool.subscribeMany(relays, { ...filter, limit: page }, { onevent, oneose: settle, maxWait: 8000 });
    // Show the first answers early instead of waiting for the slowest relay (it may never send EOSE).
    const early = setTimeout(() => {
      earlyPassed = true;
      if (initial.length) goLive();
    }, EARLY_MS);
    const fallback = setTimeout(settle, 8000);
    let catching = false;
    const catchUp = async () => {
      if (!alive || catching || !live) return;
      catching = true;
      try {
        const now = Math.floor(Date.now() / 1000);
        const from = Math.min(newestKnown || now, now) - CATCH_UP_OVERLAP;
        const events = await pool.querySync(relays, { ...filter, since: from, limit: Math.min(page, 50) }, { maxWait: 5000 }).catch(() => []);
        if (alive) addPending(events);
        // Deleted meanwhile? Ask again about the newest notes on screen.
        if (alive) checkDeletions(shownRef.current.slice(0, RECHECK), relays, true);
      } finally {
        catching = false;
      }
    };
    catchUpRef.current = catchUp;
    const poller = setInterval(() => AppState.currentState === 'active' && catchUp(), (mode === 'poll' ? pollSeconds : CATCH_UP_SECONDS) * 1000);
    // Back in the front after a while: relays may have hung up meanwhile.
    let leftAt = 0;
    const appSub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') {
        if (!leftAt) leftAt = Date.now();
        return;
      }
      const away = leftAt ? Date.now() - leftAt : 0;
      leftAt = 0;
      if (away <= RESUME_AFTER_MS) return;
      catchUp();
      // Sockets that died while away are only noticed by the next ping: ask once more after that.
      resumeTimer = setTimeout(catchUp, 20_000);
    });
    let resumeTimer: ReturnType<typeof setTimeout> | null = null;
    return () => {
      alive = false;
      clearTimeout(fallback);
      clearTimeout(early);
      if (lateTimer) clearTimeout(lateTimer);
      if (quietTimer) clearTimeout(quietTimer);
      clearInterval(poller);
      if (resumeTimer) clearTimeout(resumeTimer);
      appSub.remove();
      catchUpRef.current = async () => {};
      sub.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const showNew = useCallback(() => {
    update((s) =>
      s.pending.length
        ? { ...s, events: [...s.pending.filter(shown), ...s.events].sort((a, b) => b.created_at - a.created_at), pending: [] }
        : s,
    );
  }, [update]);

  const loadMore = useCallback(async () => {
    const last = current.events[current.events.length - 1]?.created_at ?? Infinity;
    const from = Math.min(last, oldest.current);
    if (!filter || current.loading || current.exhausted || from === Infinity) return;
    update((s) => ({ ...s, loading: true }));
    let until = from - 1;
    const gathered: NostrEvent[] = [];
    let exhausted = false;
    try {
      // Without `keep` one page; with it, page after page until enough were accepted.
      for (let round = 0; round < (keep ? KEEP_ROUNDS : 1); round++) {
        // With `keep` several rounds may follow: do not wait long for the slowest relay.
        const older = await pool.querySync(relays, { ...filter, until, limit: page }, { maxWait: keep ? 3000 : 6000 });
        const fresh = older.filter((e) => !seen.current.has(e.id));
        fresh.forEach((e) => seen.current.add(e.id));
        cacheEvents(fresh.filter((e) => e.kind === 1 || e.kind === 6));
        checkDeletions(fresh, relays);
        if (!fresh.length) {
          exhausted = true;
          break;
        }
        until = Math.min(...fresh.map((e) => e.created_at)) - 1;
        oldest.current = until + 1;
        gathered.push(...(keep ? fresh.filter(keep) : fresh));
        if (!keep || gathered.length >= KEEP_WANT) break;
      }
    } finally {
      update((s) => ({
        ...s,
        loading: false,
        exhausted,
        events: [...s.events, ...gathered].sort((a, b) => b.created_at - a.created_at),
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, current.loading, current.exhausted, current.events, update]);

  /** Pull to refresh: whatever the relays have that is newer, then shown at once. */
  const refresh = useCallback(async () => {
    await catchUpRef.current();
    showNew();
  }, [showNew]);

  // Notes deleted by their authors (NIP-09) leave the list at once.
  const deletions = useDeletions();
  const events = useMemo(
    () => (deletions ? current.events.filter(shown) : current.events),
    [current.events, deletions],
  );
  const pending = useMemo(() => current.pending.filter(shown), [current.pending, deletions]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    shownRef.current = events;
  }, [events]);

  return {
    events,
    pending: pending.length,
    showNew,
    refresh,
    loadMore,
    loading: current.loading,
    exhausted: current.exhausted,
  };
}

/**
 * Looks up events by id. Requests are collected for a moment and fetched in
 * one subscription; results are cached for the session.
 */
const eventCache = new Map<string, Promise<NostrEvent | null>>();
let idQueue: { id: string; resolve: (e: NostrEvent | null) => void }[] = [];
let idTimer: ReturnType<typeof setTimeout> | null = null;
let idRelays: string[] = [];

function flushIds() {
  idTimer = null;
  const batch = idQueue.splice(0, 100);
  if (idQueue.length) idTimer = setTimeout(flushIds, 50);
  // Each note shows as soon as the first relay has it, not when the slowest one is done.
  const waiting = new Map(batch.map((b) => [b.id, b.resolve]));
  pool.subscribeManyEose(idRelays, { ids: batch.map((b) => b.id) }, {
    maxWait: 5000,
    onevent(e) {
      const resolve = waiting.get(e.id);
      if (!resolve) return;
      waiting.delete(e.id);
      resolve(e);
    },
    onclose() {
      for (const resolve of waiting.values()) resolve(null);
    },
  });
}

export function fetchEvent(id: string, relays: string[]): Promise<NostrEvent | null> {
  let p = eventCache.get(id);
  if (!p) {
    p = new Promise((resolve) => {
      idQueue.push({ id, resolve });
      idRelays = relays;
      if (!idTimer) idTimer = setTimeout(flushIds, 150);
    });
    eventCache.set(id, p);
    p.then((e) => {
      if (!e) eventCache.delete(id);
    });
  }
  return p;
}

/** undefined while loading, null when not found. */
export function useEvent(id: string | undefined, relays: string[]): NostrEvent | null | undefined {
  const [found, setFound] = useState<{ id: string; event: NostrEvent | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    fetchEvent(id, relays).then((event) => {
      if (!alive) return;
      setFound({ id, event });
      if (event) checkDeletions([event], relays);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useDeletions();
  if (id && isDeleted(id)) return null;
  return id && found?.id === id ? found.event : undefined;
}

/** NIP-10: the event this note replies to (marked "reply", else "root", else last e tag). */
export function replyTarget(event: NostrEvent): { root?: string; reply?: string } {
  const e = event.tags.filter((t) => t[0] === 'e' && t[1]);
  const root = e.find((t) => t[3] === 'root')?.[1];
  const reply = e.find((t) => t[3] === 'reply')?.[1];
  if (root || reply) return { root: root ?? reply, reply: reply ?? root };
  if (!e.length) return {};
  return { root: e[0][1], reply: e[e.length - 1][1] };
}
