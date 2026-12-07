import { type NostrEvent, nip19 } from 'nostr-tools';
import { useEffect, useState } from 'react';

import { pool, uniq } from './pool';
import { BOOTSTRAP_RELAYS } from './relays';

/**
 * Addressable events (NIP-01, kinds 30000–39999): found by kind, author and
 * name (the `d` tag), not by id, so an edit keeps the same address. Linked
 * as `nostr:naddr1…` (NIP-19).
 */
export type Address = { kind: number; pubkey: string; identifier: string; relays?: string[] };

/** An `a` tag value ("kind:pubkey:identifier", the name may itself contain ":") back into an address. */
export function decodeAddressTag(value: string, relay?: string): Address | null {
  const [kind, pubkey, ...rest] = value.split(':');
  const k = Number(kind);
  if (!Number.isInteger(k) || !/^[0-9a-f]{64}$/.test(pubkey ?? '')) return null;
  return { kind: k, pubkey, identifier: rest.join(':'), relays: relay ? [relay] : [] };
}

/** "kind:pubkey:identifier", the form used in `a` tags. */
export function addressKey(a: Address): string {
  return `${a.kind}:${a.pubkey}:${a.identifier}`;
}

export function encodeAddress(a: Address): string {
  return nip19.naddrEncode({ kind: a.kind, pubkey: a.pubkey, identifier: a.identifier, relays: (a.relays ?? []).slice(0, 2) });
}

/** The address in an naddr string, or null when it is something else or broken. */
export function decodeAddress(naddr: string): Address | null {
  try {
    const d = nip19.decode(naddr);
    return d.type === 'naddr' ? d.data : null;
  } catch {
    return null;
  }
}

/** One lookup per address and session; a miss is forgotten so it can be tried again. */
const cache = new Map<string, Promise<NostrEvent | null>>();

/** The newest version of an addressable event (relays may still hold older ones). */
export function fetchAddress(a: Address, relays: string[]): Promise<NostrEvent | null> {
  const key = addressKey(a);
  let p = cache.get(key);
  if (!p) {
    p = pool
      .querySync(uniq([...(a.relays ?? []), ...relays, ...BOOTSTRAP_RELAYS]), { kinds: [a.kind], authors: [a.pubkey], '#d': [a.identifier] }, { maxWait: 6000 })
      .then((events) => events.reduce<NostrEvent | null>((best, e) => (!best || e.created_at > best.created_at ? e : best), null))
      .catch(() => null);
    cache.set(key, p);
    p.then((e) => {
      if (!e) cache.delete(key);
    });
  }
  return p;
}

/** undefined while loading, null when not found. */
export function useAddress(a: Address | null, relays: string[]): NostrEvent | null | undefined {
  const key = a ? addressKey(a) : null;
  const [found, setFound] = useState<{ key: string; event: NostrEvent | null } | null>(null);
  useEffect(() => {
    if (!a || !key) return;
    let alive = true;
    fetchAddress(a, relays).then((event) => alive && setFound({ key, event }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for the address; relays only add hints
  }, [key]);
  return key && found?.key === key ? found.event : undefined;
}

/** Long-form article (NIP-23, kind 30023; 30024 is a draft). */
export const ARTICLE_KINDS = new Set([30023, 30024]);
export const LIVE_KIND = 30311;
/** Calendar events (NIP-52): 31922 all-day (dates), 31923 with a time. */
export const CALENDAR_KINDS = new Set([31922, 31923]);
/** Classified listing (NIP-99): something offered, with a price. */
export const LISTING_KIND = 30402;

/**
 * Sets (NIP-51): follows 30000, relays 30002, bookmarks 30003, curated
 * articles 30004, curated videos 30005, kind mutes 30007, interests 30015,
 * emojis 30030. Not a range: 30023 (article) lies between them.
 */
const LIST_KINDS = new Set([30000, 30002, 30003, 30004, 30005, 30007, 30015, 30030]);
export const isListKind = (kind: number) => LIST_KINDS.has(kind);

/** Texts in Markdown (articles, listings): translated with their syntax kept. */
export const MARKDOWN_KINDS = new Set([30023, 30024, LISTING_KIND]);

/** The small heading of a card or screen, as a translation key and its parameters. */
export function kindLabel(kind: number): { key: 'article.label' | 'article.live' | 'article.calendar' | 'article.listing' | 'article.list' | 'article.other'; kind: number } {
  if (ARTICLE_KINDS.has(kind)) return { key: 'article.label', kind };
  if (kind === LIVE_KIND) return { key: 'article.live', kind };
  if (CALENDAR_KINDS.has(kind)) return { key: 'article.calendar', kind };
  if (kind === LISTING_KIND) return { key: 'article.listing', kind };
  if (isListKind(kind)) return { key: 'article.list', kind };
  return { key: 'article.other', kind };
}

export type ArticleMeta = { title: string; summary: string; image?: string; publishedAt: number };

const tag = (e: NostrEvent, name: string) => e.tags.find((t) => t[0] === name)?.[1];

/** Title, summary, picture and date of an article; the date falls back to the last edit. */
export function articleMeta(e: NostrEvent): ArticleMeta {
  const published = Number(tag(e, 'published_at'));
  return {
    title: tag(e, 'title') || tag(e, 'name') || tag(e, 'd') || '',
    summary: tag(e, 'summary') || tag(e, 'description') || '',
    image: tag(e, 'image') || tag(e, 'thumb') || undefined,
    publishedAt: Number.isFinite(published) && published > 0 ? published : e.created_at,
  };
}

/**
 * When a calendar event takes place. 31922: dates as YYYY-MM-DD (all day);
 * 31923: unix seconds, shown in the event's time zone when the phone knows it.
 */
export function eventWhen(e: NostrEvent, lang: string): string | null {
  const start = tag(e, 'start');
  if (!start) return null;
  const end = tag(e, 'end');
  if (e.kind === 31922) {
    const day = (s: string) => {
      const [y, m, d] = s.split('-').map(Number);
      return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
    };
    return end && end !== start ? `${day(start)} – ${day(end)}` : day(start);
  }
  const zone = tag(e, 'start_tzid');
  const format = (seconds: string, opts: Intl.DateTimeFormatOptions) => {
    const date = new Date(Number(seconds) * 1000);
    try {
      return date.toLocaleString(lang, zone ? { ...opts, timeZone: zone, timeZoneName: 'short' } : opts);
    } catch {
      // An unknown zone name: the phone's own time instead.
      return date.toLocaleString(lang, opts);
    }
  };
  const day: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' };
  const time: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
  const from = format(start, { ...day, ...time });
  if (!end) return from;
  // Ends the same day: only the time again ("Fr., 11. Dezember 2026, 18:30 – 22:00 MEZ").
  const sameDay = format(start, day) === format(end, day);
  return `${from} – ${format(end, sameDay ? time : { ...day, ...time })}`;
}
