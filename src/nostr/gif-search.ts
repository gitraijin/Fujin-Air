import type { NostrEvent } from 'nostr-tools/pure';

import { pool } from './pool';

/**
 * GIFs without a GIF company or API key: GIF file events (kind 1063, NIP-94)
 * on Nostr. Two ways, merged: a NIP-50 search on relay.ditto.pub (the only
 * relay that answered GIF searches when checked 2026-12-18; nostr.wine,
 * nos.today and nostr.band gave nothing), and the newest GIF events from a few
 * big relays, matched against the words they carry. Only these relays see the
 * search words. There are not many GIFs on Nostr yet, so expect few hits.
 */
export const GIF_SEARCH_RELAYS = ['wss://relay.ditto.pub'];
const GIF_POOL_RELAYS = ['wss://relay.primal.net', 'wss://nos.lol', 'wss://relay.ditto.pub'];

export type GifHit = { url: string; thumb?: string; dim?: { w: number; h: number } };

const usable = (u?: string) => !!u && /^https:\/\/\S+$/.test(u);
const isGif = (e: NostrEvent) => e.tags.some((t) => (t[0] === 'm' && t[1] === 'image/gif') || (t[0] === 'url' && /\.gif(\?|$)/i.test(t[1] ?? '')));
const wordsOf = (e: NostrEvent) =>
  `${e.content} ${e.tags
    .filter((t) => ['alt', 'summary', 't', 'title'].includes(t[0]))
    .map((t) => t[1])
    .join(' ')}`.toLowerCase();

function hitsOf(events: NostrEvent[], out: GifHit[] = []): GifHit[] {
  for (const e of events) {
    const tag = (n: string) => e.tags.find((t) => t[0] === n)?.[1];
    const url = tag('url');
    if (!usable(url) || out.some((h) => h.url === url)) continue;
    const dim = /^(\d+)x(\d+)$/.exec(tag('dim') ?? '');
    out.push({ url: url!, thumb: usable(tag('thumb')) ? tag('thumb') : undefined, dim: dim ? { w: Number(dim[1]), h: Number(dim[2]) } : undefined });
  }
  return out;
}

// The newest GIF events, fetched once per 10 minutes.
let recent: { at: number; events: Promise<NostrEvent[]> } | null = null;
function recentGifs(): Promise<NostrEvent[]> {
  if (!recent || Date.now() - recent.at > 10 * 60_000) {
    recent = {
      at: Date.now(),
      events: pool
        .querySync(GIF_POOL_RELAYS, { kinds: [1063], '#m': ['image/gif'], limit: 300 }, { maxWait: 6000 })
        .then((list) => list.filter(isGif).sort((a, b) => b.created_at - a.created_at)),
    };
  }
  return recent.events;
}

/** GIFs for a search word; an empty word gives the newest GIFs. */
export async function searchGifs(query: string): Promise<GifHit[]> {
  const q = query.trim().toLowerCase();
  if (!q) return hitsOf((await recentGifs()).slice(0, 30));
  const words = q.split(/\s+/);
  const [searched, latest] = await Promise.all([
    pool.querySync(GIF_SEARCH_RELAYS, { kinds: [1063], search: q, limit: 60 }, { maxWait: 6000 }).catch(() => [] as NostrEvent[]),
    recentGifs().catch(() => [] as NostrEvent[]),
  ]);
  const matching = latest.filter((e) => {
    const w = wordsOf(e);
    return words.every((x) => w.includes(x));
  });
  return hitsOf(matching, hitsOf(searched.filter(isGif))).slice(0, 30);
}
