import type { EventTemplate, NostrEvent } from 'nostr-tools/pure';
import { verifyEvent } from '@/nostr/verify';
import { useCallback, useEffect, useState } from 'react';

import { pool } from '@/nostr/pool';
import { STORM_RELAY } from '@/nostr/relays';
import { STORM_API } from '@/storm/storm';

/**
 * RaijinNews (news.raijinhub.com) in Fujin. Ranking, sats (verified zap
 * receipts) and comment counts come ready from storm's API; the events inside
 * are checked here like any note.
 */
export type NewsItem = {
  event: NostrEvent;
  title: string;
  url?: string;
  domain?: string;
  territory: string;
  sats: number;
  comments: number;
  pinned?: boolean;
};
export type NewsComment = { event: NostrEvent; sats: number; children?: NewsComment[] };
export type Territory = { slug: string; emoji: string; name: Record<string, string>; about: Record<string, string>; modsOnly?: boolean };
export type NewsSort = 'hot' | 'recent' | 'top';

async function get<T>(path: string): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(STORM_API + path, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

const valid = (e: NostrEvent) => {
  try {
    return verifyEvent(e);
  } catch {
    return false;
  }
};

function useLoad<T>(key: string, load: () => Promise<T>) {
  const [state, setState] = useState<{ key: string; data: T | null; error: string } | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let alive = true;
    load().then(
      (data) => alive && setState({ key, data, error: '' }),
      (e) => alive && setState((s) => ({ key, data: s?.key === key ? s.data : null, error: e instanceof Error ? e.message : String(e) })),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, round]);
  const current = state?.key === key ? state : null;
  return { data: current?.data ?? null, error: current?.error ?? '', loading: !current, reload: useCallback(() => setRound((r) => r + 1), []) };
}

export function useNewsList(sort: NewsSort, territory: string, when: string) {
  const qs = `sort=${sort}${territory ? `&t=${territory}` : ''}${sort === 'top' ? `&when=${when}` : ''}`;
  return useLoad(qs, async () => (await get<{ items: NewsItem[] }>(`/api/news?${qs}`)).items.filter((i) => valid(i.event)));
}

export function useNewsItem(id: string) {
  return useLoad(id, async () => {
    const body = await get<{ item: NewsItem; comments: NewsComment[] }>(`/api/news/item/${id}`);
    const clean = (list: NewsComment[] = []): NewsComment[] => list.filter((c) => valid(c.event)).map((c) => ({ ...c, children: clean(c.children) }));
    if (!valid(body.item.event)) throw new Error('invalid event');
    return { item: body.item, comments: clean(body.comments) };
  });
}

const territoryCache: { p: Promise<{ territories: Territory[]; owner: string }> | null } = { p: null };
function loadTerritories() {
  if (!territoryCache.p) {
    territoryCache.p = get<{ territories: Territory[]; owner: string }>('/api/news/territories').catch((e) => {
      territoryCache.p = null;
      throw e;
    });
  }
  return territoryCache.p;
}
export function useTerritories() {
  return useLoad('territories', loadTerritories);
}

/** Restricted relay answers come back as "restricted: …" (for News: posting in ~meta, team only, which a donation does not change); Fujin shows its own text. */
export class TeamOnly extends Error {}

/** "rate-limited: monthly …" (posts) or "rate-limited: daily …" (comments): the free allowance is used up. */
export class NewsLimit extends Error {
  constructor(
    reason: string,
    readonly what: 'posts' | 'comments',
  ) {
    super(reason);
  }
}

/** Publishes only to relay.raijinhub.com (posts elsewhere would never show up in News). */
export async function publishToNews(sign: (t: EventTemplate) => Promise<NostrEvent>, template: EventTemplate): Promise<NostrEvent> {
  const event = await sign(template);
  // One relay only: its answer decides. (No Promise.any: not on every Hermes.)
  const [result] = await Promise.allSettled(pool.publish([STORM_RELAY], event));
  if (result.status === 'rejected') {
    const reason = String(result.reason instanceof Error ? result.reason.message : result.reason);
    if (/rate-limited: monthly/i.test(reason)) throw new NewsLimit(reason, 'posts');
    if (/rate-limited: daily/i.test(reason)) throw new NewsLimit(reason, 'comments');
    if (/restricted/i.test(reason)) throw new TeamOnly(reason);
    throw new Error(reason || 'relay did not accept the post');
  }
  return event;
}

/**
 * Posts and comments are written in RaijinNews' Markdown, where a bare https
 * link to a picture shows the picture (like most Nostr clients). Turn those
 * links into Markdown images so the Markdown view shows them too.
 */
export function newsMarkdown(text: string): string {
  return text.replace(/(^|\s)(https:\/\/[^\s<>"'()]+\.(?:jpe?g|png|gif|webp|avif)(?:\?[^\s<>"'()]*)?)(?=\s|$)/gi, (_m, pre: string, url: string) => `${pre}![](${url})`);
}
