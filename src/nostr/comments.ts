import type { EventTemplate, NostrEvent } from 'nostr-tools';
import { useEffect, useState } from 'react';

import { type Address, addressKey } from './address';
import { replyTarget } from './feed';
import { pool, uniq } from './pool';
import { BOOTSTRAP_RELAYS } from './relays';

/**
 * Comments on an addressable event (an article). Two kinds are around:
 * NIP-22 comments (kind 1111, root in an upper-case `A` tag) and plain notes
 * (kind 1) that point at the article with a lower-case `a` tag, as older
 * clients write them. Both are shown, oldest first, like a conversation.
 */
export function useComments(address: Address | null, relays: string[]): NostrEvent[] {
  const key = address ? addressKey(address) : null;
  const [state, setState] = useState<{ key: string; events: NostrEvent[] } | null>(null);

  useEffect(() => {
    if (!address || !key) return;
    const targets = uniq([...(address.relays ?? []), ...relays, ...BOOTSTRAP_RELAYS]);
    const add = (e: NostrEvent) =>
      setState((old) => {
        const list = old?.key === key ? old.events : [];
        if (list.some((x) => x.id === e.id)) return old;
        return { key, events: [...list, e].sort((a, b) => a.created_at - b.created_at) };
      });
    // Live: a comment written here (or anywhere) shows up without reloading.
    const sub = pool.subscribeMany(targets, { kinds: [1111], '#A': [key], limit: 200 }, { onevent: add });
    const legacy = pool.subscribeMany(targets, { kinds: [1], '#a': [key], limit: 200 }, { onevent: add });
    return () => {
      sub.close();
      legacy.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for the address
  }, [key]);

  return key && state?.key === key ? state.events : [];
}

/** A comment with its place in the conversation: 0 = directly under the article. */
export type Threaded = { event: NostrEvent; depth: number };

/**
 * What a comment answers: its parent's id, or null when it answers the
 * article itself. NIP-22: the lower-case `e` tag names the parent (a comment
 * on the article may name the article's id there, or only its address).
 * Old-style notes: their reply target (NIP-10).
 */
function parentOf(e: NostrEvent, articleId: string): string | null {
  const id =
    e.kind === 1111
      ? e.tags.find((t) => t[0] === 'e')?.[1]
      : (replyTarget(e).reply ?? undefined);
  return id && id !== articleId ? id : null;
}

/**
 * Orders comments as a conversation: each top-level comment (oldest first)
 * followed by its answers, indented. An answer whose parent is unknown (not
 * loaded, deleted) is shown at the top level rather than lost.
 */
export function threadComments(events: NostrEvent[], articleId: string): Threaded[] {
  const ids = new Set(events.map((e) => e.id));
  const children = new Map<string | null, NostrEvent[]>();
  for (const e of events) {
    const parent = parentOf(e, articleId);
    const key = parent && ids.has(parent) ? parent : null;
    children.set(key, [...(children.get(key) ?? []), e]);
  }
  const out: Threaded[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const e of (children.get(parent) ?? []).sort((a, b) => a.created_at - b.created_at)) {
      if (seen.has(e.id)) continue; // guards against a loop of broken tags
      seen.add(e.id);
      out.push({ event: e, depth });
      walk(e.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/**
 * A NIP-22 comment. Upper-case tags always name the root (the article),
 * lower-case tags the direct parent: the article for a top-level comment,
 * otherwise the comment being answered.
 */
export function commentTemplate(article: NostrEvent, address: Address, text: string, parent?: NostrEvent): EventTemplate {
  const key = addressKey(address);
  const relay = address.relays?.[0] ?? '';
  const kind = String(article.kind);
  const parentTags = parent
    ? [
        ['e', parent.id, relay, parent.pubkey],
        ['k', String(parent.kind)],
        ['p', parent.pubkey, relay],
      ]
    : [
        ['a', key, relay],
        ['e', article.id, relay, article.pubkey],
        ['k', kind],
        ['p', article.pubkey, relay],
      ];
  return {
    kind: 1111,
    created_at: Math.floor(Date.now() / 1000),
    content: text.trim(),
    tags: [['A', key, relay], ['K', kind], ['P', article.pubkey, relay], ...parentTags],
  };
}
