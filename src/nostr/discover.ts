import type { Filter } from 'nostr-tools/filter';
import type { NostrEvent } from 'nostr-tools/pure';
import { useCallback, useEffect, useState } from 'react';

import { pool } from './pool';

/** Readers for the Discover sections: live streams, podcast episodes, music, workouts. */

const tag = (e: NostrEvent, name: string) => e.tags.find((t) => t[0] === name)?.[1];
const tags = (e: NostrEvent, name: string) => e.tags.filter((t) => t[0] === name);

/** NIP-53 live event (kind 30311). */
export type LiveStream = {
  event: NostrEvent;
  address: string;
  title: string;
  summary: string;
  image: string | null;
  status: 'live' | 'planned' | 'ended';
  stream: string | null;
  host: string;
  viewers: number | null;
  starts: number | null;
  hashtags: string[];
};

export function parseLive(e: NostrEvent): LiveStream | null {
  const d = tag(e, 'd');
  if (e.kind !== 30311 || d === undefined) return null;
  const status = tag(e, 'status');
  const host = e.tags.find((t) => t[0] === 'p' && t[3]?.toLowerCase() === 'host')?.[1] ?? e.pubkey;
  const viewers = Number(tag(e, 'current_participants'));
  const starts = Number(tag(e, 'starts'));
  return {
    event: e,
    address: `30311:${e.pubkey}:${d}`,
    title: tag(e, 'title') || 'Live',
    summary: tag(e, 'summary') ?? '',
    image: tag(e, 'thumb') || tag(e, 'image') || null,
    status: status === 'live' ? 'live' : status === 'planned' ? 'planned' : 'ended',
    // HLS for the player; other protocols (moq://, rtmp) are left out.
    stream: tags(e, 'streaming').map((t) => t[1]).find((u) => /^https?:\/\/.+\.m3u8/i.test(u ?? '')) ?? null,
    host,
    viewers: Number.isFinite(viewers) ? viewers : null,
    starts: Number.isFinite(starts) && starts > 0 ? starts : null,
    hashtags: tags(e, 't')
      .map((t) => t[1])
      .filter((x) => x && !x.startsWith('internal:')),
  };
}

/** A podcast episode (kind 54 or 30054) or a music track (kind 31337). */
export type Episode = {
  event: NostrEvent;
  title: string;
  description: string;
  audio: string;
  image: string | null;
  duration: number | null;
  published: number;
  artist: string | null;
};

export function parseEpisode(e: NostrEvent): Episode | null {
  const audio = tag(e, 'audio') || tag(e, 'media') || (e.kind === 31337 || e.kind === 30055 ? tag(e, 'url') : undefined);
  if (!audio || !/^https:\/\//.test(audio)) return null;
  const duration = Number(tag(e, 'duration'));
  const published = Number(tag(e, 'published_at')) || Date.parse(tag(e, 'pubdate') ?? '') / 1000 || e.created_at;
  return {
    event: e,
    title: tag(e, 'title') || 'Episode',
    description: tag(e, 'description') || tag(e, 'summary') || '',
    audio,
    image: tag(e, 'image') || null,
    duration: Number.isFinite(duration) && duration > 0 ? duration : null,
    published: Math.floor(published),
    artist: tag(e, 'artist') ?? null,
  };
}

/** A workout (kind 1301, e.g. from RUNSTR). */
export type Workout = {
  event: NostrEvent;
  title: string;
  exercise: string;
  distance: { value: number; unit: string } | null;
  duration: string | null;
  seconds: number | null;
  calories: number | null;
  elevation: { value: number; unit: string } | null;
  started: number;
};

export function parseWorkout(e: NostrEvent): Workout | null {
  const exercise = tag(e, 'exercise');
  if (e.kind !== 1301 || !exercise) return null;
  const dist = e.tags.find((t) => t[0] === 'distance');
  const elev = e.tags.find((t) => t[0] === 'elevation_gain');
  const duration = tag(e, 'duration') ?? null;
  const parts = duration?.split(':').map(Number);
  const seconds = parts && parts.every(Number.isFinite) ? parts.reduce((s, p) => s * 60 + p, 0) : null;
  const calories = Number(tag(e, 'calories'));
  const distance = dist && Number(dist[1]) > 0 ? { value: Number(dist[1]), unit: dist[2] || 'km' } : null;
  return {
    event: e,
    title: tag(e, 'title') || exercise,
    exercise: exercise.toLowerCase(),
    distance,
    duration,
    seconds: seconds && seconds > 0 ? seconds : null,
    calories: Number.isFinite(calories) && calories > 0 ? calories : null,
    elevation: elev && Number(elev[1]) > 0 ? { value: Number(elev[1]), unit: elev[2] || 'm' } : null,
    started: Number(tag(e, 'workout_start_time')) || e.created_at,
  };
}

/** Newest version of each replaceable event (kind + author + d). */
export function latestReplaceable(events: NostrEvent[]): NostrEvent[] {
  const best = new Map<string, NostrEvent>();
  for (const e of events) {
    const key = e.kind >= 30000 ? `${e.kind}:${e.pubkey}:${tag(e, 'd') ?? ''}` : e.id;
    const have = best.get(key);
    if (!have || e.created_at > have.created_at) best.set(key, e);
  }
  return [...best.values()];
}

/**
 * Asks all relays and reports events as they arrive (every 400 ms), so fast
 * relays fill the list at once and slow ones add to it later. `done` is
 * called when every relay has answered or after maxWait.
 */
function streamQuery(filters: Filter[], relays: string[], onBatch: (events: NostrEvent[]) => void, done: () => void): () => void {
  const seen = new Set<string>();
  let buffer: NostrEvent[] = [];
  let open = filters.length;
  const flush = () => {
    if (!buffer.length) return;
    const batch = buffer;
    buffer = [];
    onBatch(batch);
  };
  const timer = setInterval(flush, 400);
  const subs = filters.map((f) =>
    pool.subscribeManyEose(relays, f, {
      maxWait: 8000,
      onevent(e) {
        if (seen.has(e.id)) return;
        seen.add(e.id);
        buffer.push(e);
      },
      onclose() {
        open--;
        if (open === 0) {
          clearInterval(timer);
          flush();
          done();
        }
      },
    }),
  );
  return () => {
    clearInterval(timer);
    subs.forEach((s) => s.close());
  };
}

/** One query, deduplicated, filling in as relays answer, with a reload function (pull to refresh). */
export function useQuery(filters: Filter[] | null, relays: string[]) {
  const [state, setState] = useState<{ key: string; events: NostrEvent[]; loading: boolean; round: number }>({ key: '', events: [], loading: false, round: 0 });
  const [round, setRound] = useState(0);
  const key = filters ? JSON.stringify(filters) + relays.join(',') : '';
  useEffect(() => {
    if (!filters) return;
    return streamQuery(
      filters,
      relays,
      (batch) =>
        setState((s) => {
          const base = s.key === key && s.round === round ? s.events : [];
          return { key, round, events: latestReplaceable([...base, ...batch]), loading: true };
        }),
      () => setState((s) => ({ key, round, events: s.key === key && s.round === round ? s.events : [], loading: false })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, round]);
  const reload = useCallback(async () => setRound((r) => r + 1), []);
  const current = state.key === key ? state : null;
  // While loading, keep showing what the last round found.
  return { events: current?.events ?? [], loading: !current || current.loading, reload };
}
