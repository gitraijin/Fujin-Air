import * as nip19 from 'nostr-tools/nip19';
import type { EventTemplate, NostrEvent, VerifiedEvent } from 'nostr-tools/pure';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { pool } from './pool';
import { getRelayInfo } from './relay-info';
import { normalizeRelay } from './relays';

/**
 * Relay-based groups (NIP-29). A group lives on exactly one relay and is
 * addressed as relay + id; the relay keeps members and admins and signs the
 * group's metadata (kinds 39000–39003) with its own key. Shared code for the
 * phone and the planned desktop app — only the screens differ.
 */

export type GroupRef = { id: string; relay: string; name?: string };

export type GroupMeta = {
  id: string;
  relay: string;
  name: string;
  picture?: string;
  about?: string;
  /** Only members may read. */
  isPrivate: boolean;
  /** Joining needs an admin (or an invite code). */
  isClosed: boolean;
  /** Only members may write. */
  restricted: boolean;
  parent?: string;
  /** Subgroups ("channels") in the order the admins chose. */
  children: string[];
  created_at: number;
};

/** A chat message (kind 9) exactly as signed, so it can be zapped, quoted and reacted to. */
export type GroupMessage = NostrEvent;

/** Signs NIP-42 login events; passed only to group requests. */
export type AuthSigner = (template: EventTemplate) => Promise<VerifiedEvent>;

/** Relays known to host public groups (checked 2026-11-30). */
export const SUGGESTED_GROUP_RELAYS = ['wss://pyramid.fiatjaf.com', 'wss://groups.hzrd149.com'];

export const GROUP_LIST_KIND = 10009;
export const GROUP_CHAT_KIND = 9;

export function groupKey(ref: { relay: string; id: string }): string {
  return `${ref.relay}'${ref.id}`;
}

/** The shareable group code (host'id), as Nostrord, Chachi and Flotilla use it. */
export function groupCode(ref: { relay: string; id: string }): string {
  return `${ref.relay.startsWith('wss://') ? relayHost(ref.relay) : ref.relay}'${ref.id}`;
}

export function relayHost(relay: string): string {
  return relay.replace(/^wss?:\/\//, '');
}

/** Group codes as Nostrord, Chachi and Flotilla share them: "host'id" or "wss://host'id". */
export function parseGroupCode(code: string): GroupRef | null {
  const [host, id] = code.trim().split("'");
  if (!host || !id || !/^[a-zA-Z0-9_-]+$/.test(id)) return null;
  const relay = normalizeRelay(/^wss?:\/\//.test(host) ? host : `wss://${host}`);
  return relay ? { relay, id } : null;
}

/** Groups in a NIP-51 kind 10009 list: ["group", id, relay, name?]. */
export function parseGroupList(tags: string[][]): GroupRef[] {
  const seen = new Set<string>();
  const out: GroupRef[] = [];
  for (const [name, id, url, label] of tags) {
    if (name !== 'group' || !id || !url) continue;
    const relay = normalizeRelay(url);
    if (!relay) continue;
    const key = groupKey({ relay, id });
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id, relay, name: label || undefined });
  }
  return out;
}

export function groupListTag(ref: GroupRef): string[] {
  return ref.name ? ['group', ref.id, ref.relay, ref.name] : ['group', ref.id, ref.relay];
}

export function parseGroupMeta(event: NostrEvent, relay: string): GroupMeta | null {
  const tag = (n: string) => event.tags.find((t) => t[0] === n);
  const id = tag('d')?.[1];
  if (!id) return null;
  return {
    id,
    relay,
    name: tag('name')?.[1]?.trim() || id,
    picture: tag('picture')?.[1] || undefined,
    about: tag('about')?.[1] || undefined,
    isPrivate: !!tag('private'),
    isClosed: !!tag('closed'),
    restricted: !!tag('restricted'),
    parent: tag('parent')?.[1] || undefined,
    children: event.tags.filter((t) => t[0] === 'child' && t[1]).map((t) => t[1]),
    created_at: event.created_at,
  };
}

/* ------------------------------------------------------------------ */
/* Metadata store (module cache, read through useSyncExternalStore)    */
/* ------------------------------------------------------------------ */

// A new Map on every change: the snapshot itself is the data, so memoized
// readers (React Compiler) always see the current state.
let metas: ReadonlyMap<string, GroupMeta> = new Map();
const listeners = new Set<() => void>();

let pending: GroupMeta[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** Collects arrivals for a moment: a relay sends hundreds of groups at once. */
function remember(meta: GroupMeta) {
  pending.push(meta);
  if (!flushTimer) flushTimer = setTimeout(flushMetas, 60);
}

function flushMetas() {
  flushTimer = null;
  const batch = pending;
  pending = [];
  let next: Map<string, GroupMeta> | null = null;
  for (const meta of batch) {
    const key = groupKey(meta);
    const known = (next ?? metas).get(key);
    if (known && known.created_at >= meta.created_at) continue;
    next ??= new Map(metas);
    next.set(key, meta);
  }
  if (!next) return;
  metas = next;
  for (const l of listeners) l();
}

function subscribeStore(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function useMetas(): ReadonlyMap<string, GroupMeta> {
  return useSyncExternalStore(subscribeStore, () => metas);
}

/** The relay's own key (NIP-11 `self`, else `pubkey`): only it may sign group metadata. */
async function relaySigner(relay: string): Promise<string | null> {
  const info = (await getRelayInfo(relay)) as (Record<string, unknown> & { pubkey?: string }) | null;
  const self = typeof info?.self === 'string' ? info.self : info?.pubkey;
  return typeof self === 'string' && /^[0-9a-f]{64}$/.test(self) ? self : null;
}

function isAuthReason(reason: string) {
  return reason.startsWith('auth-required') || reason.startsWith('restricted');
}

type Load = {
  loading: boolean;
  /** The relay refused: private group and not a member (or no login possible). */
  refused: boolean;
  /** Nothing came back: relay offline, or no such group. */
  failed: boolean;
};

/** Fetches group metadata from one relay: all its groups, or only the given ids. */
function fetchMetas(relay: string, ids: string[] | null, onauth: AuthSigner | undefined, done: (state: Omit<Load, 'loading'>) => void) {
  let got = 0;
  let closed = false;
  const signerP = relaySigner(relay);
  const sub = pool.subscribeManyEose([relay], ids ? { kinds: [39000], '#d': ids } : { kinds: [39000], limit: 500 }, {
    maxWait: 8000,
    onauth,
    onevent(event) {
      got++;
      signerP.then((signer) => {
        // Unknown signer: accept (the relay is the only source anyway).
        if (signer && event.pubkey !== signer) return;
        const meta = parseGroupMeta(event, relay);
        if (meta) remember(meta);
      });
    },
    onclose(reasons) {
      if (closed) return;
      closed = true;
      const refused = reasons.some((r) => isAuthReason(r.reason));
      done({ refused, failed: !got && !refused });
    },
  });
  return () => {
    closed = true;
    sub.close();
  };
}

/** All groups of a relay as a tree: roots first, each followed by its channels. */
export function useRelayGroups(relay: string | null, onauth?: AuthSigner): Load & { groups: { meta: GroupMeta; depth: number }[] } {
  const all = useMetas();
  const [state, setState] = useState<Load & { relay: string | null }>({ relay: null, loading: false, refused: false, failed: false });

  useEffect(() => {
    if (!relay) return;
    return fetchMetas(relay, null, onauth, (s) => setState({ relay, loading: false, ...s }));
  }, [relay, onauth]);

  const groups = useMemo(() => {
    if (!relay) return [];
    // Some relays keep deleted groups as "[deleted]" stubs.
    const mine = [...all.values()].filter((m) => m.relay === relay && m.name !== '[deleted]');
    const byId = new Map(mine.map((m) => [m.id, m]));
    const out: { meta: GroupMeta; depth: number }[] = [];
    const placed = new Set<string>();
    const walk = (m: GroupMeta, depth: number) => {
      if (placed.has(m.id) || depth > 6) return;
      placed.add(m.id);
      out.push({ meta: m, depth });
      const kids = m.children.length ? m.children : mine.filter((c) => c.parent === m.id).map((c) => c.id);
      for (const id of kids) {
        const child = byId.get(id);
        if (child) walk(child, depth + 1);
      }
    };
    const roots = mine.filter((m) => !m.parent || !byId.has(m.parent)).sort((a, b) => b.created_at - a.created_at);
    for (const r of roots) walk(r, 0);
    return out;
  }, [all, relay]);

  const current = state.relay === relay ? state : { loading: !!relay, refused: false, failed: false };
  return { groups, loading: current.loading, refused: current.refused, failed: current.failed };
}

/** Metadata of one group (and of its parent, for the channel row). */
export function useGroupMeta(ref: GroupRef | null, onauth?: AuthSigner): Load & { meta: GroupMeta | null; parent: GroupMeta | null } {
  const all = useMetas();
  const key = ref ? groupKey(ref) : null;
  const [state, setState] = useState<Load & { key: string | null }>({ key: null, loading: false, refused: false, failed: false });

  useEffect(() => {
    if (!ref || !key) return;
    return fetchMetas(ref.relay, [ref.id], onauth, (s) => setState({ key, loading: false, ...s }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, onauth]);

  const meta = key ? (all.get(key) ?? null) : null;
  const parentId = meta?.parent;
  useEffect(() => {
    if (!ref || !parentId || all.has(groupKey({ relay: ref.relay, id: parentId }))) return;
    return fetchMetas(ref.relay, [parentId], onauth, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref?.relay, parentId, onauth]);
  const parent = ref && parentId ? (all.get(groupKey({ relay: ref.relay, id: parentId })) ?? null) : null;

  const current = state.key === key ? state : { loading: !!key, refused: false, failed: false };
  return { meta, parent, loading: current.loading, refused: current.refused, failed: current.failed };
}

/** Asks the relays again for the metadata of these groups; done once all answered (or gave up). */
export async function refreshGroupMetas(refs: GroupRef[], onauth?: AuthSigner): Promise<void> {
  const byRelay = new Map<string, string[]>();
  for (const r of refs) byRelay.set(r.relay, [...(byRelay.get(r.relay) ?? []), r.id]);
  await Promise.all([...byRelay].map(([relay, ids]) => new Promise<void>((resolve) => fetchMetas(relay, ids, onauth, () => resolve()))));
}

/** Looks up metadata of the given groups (the Chats list), grouped per relay. */
export function useGroupMetas(refs: GroupRef[], onauth?: AuthSigner): Map<string, GroupMeta> {
  const all = useMetas();
  const wanted = useMemo(() => {
    const byRelay = new Map<string, string[]>();
    for (const r of refs) byRelay.set(r.relay, [...(byRelay.get(r.relay) ?? []), r.id]);
    return byRelay;
  }, [refs]);
  const signature = [...wanted].map(([r, ids]) => `${r}:${ids.join(',')}`).join('|');

  useEffect(() => {
    const stops = [...wanted].map(([relay, ids]) => fetchMetas(relay, ids, onauth, () => {}));
    return () => stops.forEach((s) => s());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, onauth]);

  return useMemo(() => {
    const out = new Map<string, GroupMeta>();
    for (const r of refs) {
      const m = all.get(groupKey(r));
      if (m) out.set(groupKey(r), m);
    }
    return out;
  }, [all, refs]);
}

/** Raw group events (chat messages and reactions), newest first. */
type ChatState = { key: string | null; messages: GroupMessage[]; reactions: NostrEvent[]; loading: boolean; refused: boolean };

const emptyChat = (key: string | null, loading: boolean, refused = false): ChatState => ({ key, messages: [], reactions: [], loading, refused });

function merge(list: NostrEvent[], batch: NostrEvent[], max: number): NostrEvent[] {
  const known = new Set(list.map((m) => m.id));
  const fresh = batch.filter((m) => !known.has(m.id));
  if (!fresh.length) return list;
  return [...list, ...fresh].sort((a, b) => b.created_at - a.created_at).slice(0, max);
}

/** Reactions per message: emoji → who reacted. */
export type ReactionSummary = Map<string, Map<string, Set<string>>>;

/**
 * The chat of one group (kind 9, newest first) and the reactions to it
 * (kind 7 with the group's h tag); stays live, so own messages come back from
 * the relay like everyone else's.
 */
export function useGroupChat(ref: GroupRef | null, onauth?: AuthSigner, limit = 150) {
  const key = ref ? groupKey(ref) : null;
  const [state, setState] = useState<ChatState>(() => emptyChat(null, false));
  // Counts reloads: each one asks the relay anew, which also revives a
  // subscription it had closed. What is already there stays.
  const [round, setRound] = useState(0);
  const answered = useRef<(() => void) | null>(null);
  const reload = useCallback(
    () =>
      new Promise<void>((resolve) => {
        answered.current?.();
        answered.current = resolve;
        setRound((n) => n + 1);
      }),
    [],
  );

  useEffect(() => {
    if (!ref || !key) return;
    let alive = true;
    let buffer: NostrEvent[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Batch arrivals: the first page comes as a burst of events.
    const flush = () => {
      timer = null;
      const batch = buffer;
      buffer = [];
      setState((prev) => {
        // The first batch of a new group replaces the previous group's chat.
        const s = prev.key === key ? prev : emptyChat(key, true);
        const messages = merge(s.messages, batch.filter((e) => e.kind === GROUP_CHAT_KIND), 500);
        const reactions = merge(s.reactions, batch.filter((e) => e.kind === 7), 2000);
        return messages === s.messages && reactions === s.reactions ? s : { ...s, messages, reactions };
      });
    };
    const onevent = (e: NostrEvent) => {
      buffer.push(e);
      if (!timer) timer = setTimeout(flush, 120);
    };
    const sub = pool.subscribeMany([ref.relay], { kinds: [GROUP_CHAT_KIND], '#h': [ref.id], limit }, {
      onauth,
      onevent,
      oneose() {
        if (!alive) return;
        setState((s) => (s.key === key ? { ...s, loading: false, refused: false } : emptyChat(key, false)));
        answered.current?.();
      },
      onclose(reasons) {
        if (!alive) return;
        const refused = reasons.some((r) => isAuthReason(r.reason));
        setState((s) => (s.key === key ? { ...s, loading: false, refused } : emptyChat(key, false, refused)));
        answered.current?.();
      },
    });
    const reactSub = pool.subscribeMany([ref.relay], { kinds: [7], '#h': [ref.id], limit: limit * 4 }, { onauth, onevent });
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      sub.close();
      reactSub.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, onauth, limit, round]);

  const current = state.key === key ? state : emptyChat(key, !!key);
  const reactions = useMemo(() => {
    const out: ReactionSummary = new Map();
    for (const r of current.reactions) {
      // NIP-25: the last e tag is the reacted-to event.
      const target = [...r.tags].reverse().find((t) => t[0] === 'e')?.[1];
      if (!target) continue;
      const glyph = r.content === '+' || r.content === '' ? '+' : r.content;
      let perMessage = out.get(target);
      if (!perMessage) out.set(target, (perMessage = new Map()));
      let who = perMessage.get(glyph);
      if (!who) perMessage.set(glyph, (who = new Set()));
      who.add(r.pubkey);
    }
    return out;
  }, [current.reactions]);
  return { messages: current.messages, reactions, loading: current.loading, refused: current.refused, reload };
}

/** Members and admins as the relay publishes them (39002 / 39001); null while unknown or hidden. */
export function useGroupMembers(ref: GroupRef | null, onauth?: AuthSigner) {
  const key = ref ? groupKey(ref) : null;
  const [state, setState] = useState<{ key: string | null; members: Set<string> | null; admins: Set<string> | null; at: Record<number, number> }>({
    key: null,
    members: null,
    admins: null,
    at: {},
  });

  useEffect(() => {
    if (!ref || !key) return;
    const signerP = relaySigner(ref.relay);
    // Live: a join or leave shows up as a new member list.
    const sub = pool.subscribeMany([ref.relay], { kinds: [39001, 39002], '#d': [ref.id] }, {
      onauth,
      onevent(e) {
        signerP.then((signer) => {
          if (signer && e.pubkey !== signer) return;
          const set = new Set(e.tags.filter((t) => t[0] === 'p' && /^[0-9a-f]{64}$/.test(t[1] ?? '')).map((t) => t[1]));
          setState((prev) => {
            const s = prev.key === key ? prev : { key, members: null, admins: null, at: {} };
            if ((s.at[e.kind] ?? 0) > e.created_at) return s;
            return { ...s, at: { ...s.at, [e.kind]: e.created_at }, ...(e.kind === 39002 ? { members: set } : { admins: set }) };
          });
        });
      },
    });
    return () => sub.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, onauth]);

  const current = state.key === key ? state : { members: null, admins: null };
  return { members: current.members, admins: current.admins };
}

/* ------------------------------------------------------------------ */
/* Writing                                                             */
/* ------------------------------------------------------------------ */

type Signer = (template: EventTemplate) => Promise<NostrEvent>;

const now = () => Math.floor(Date.now() / 1000);

/**
 * Publishes to the group's relay only (never to the account's relays: group
 * events belong to their group). Logs in when the relay asks. Throws the
 * relay's reason when it refuses.
 */
export async function publishToGroup(relay: string, template: EventTemplate, sign: Signer): Promise<NostrEvent> {
  const event = await sign(template);
  const [result] = await Promise.allSettled(pool.publish([relay], event, { onauth: sign as AuthSigner }));
  if (result.status === 'rejected') throw new Error(String(result.reason instanceof Error ? result.reason.message : result.reason));
  return event;
}

/**
 * NIP-29 timeline references: the first 8 hex characters of up to three recent
 * events by others, so the message cannot be replayed out of context.
 */
export function previousTag(recent: NostrEvent[], me: string): string[] {
  const refs = recent.filter((e) => e.pubkey !== me).slice(0, 3).map((e) => e.id.slice(0, 8));
  return ['previous', ...refs];
}

/** A chat message, optionally as a reply (NIP-C7: q tag plus the quoted event in the text). */
export function chatTemplate(group: GroupRef, text: string, recent: NostrEvent[], me: string, replyTo?: NostrEvent): EventTemplate {
  const tags: string[][] = [['h', group.id]];
  let content = text;
  if (replyTo) {
    tags.push(['q', replyTo.id, group.relay, replyTo.pubkey]);
    content = `nostr:${nip19.neventEncode({ id: replyTo.id, relays: [group.relay], author: replyTo.pubkey, kind: replyTo.kind })}\n${text}`;
  }
  const previous = previousTag(recent, me);
  if (previous.length > 1) tags.push(previous);
  return { kind: GROUP_CHAT_KIND, created_at: now(), content, tags };
}

/** The reply target of a chat message (its q tag), if any. */
export function replyTarget(message: NostrEvent): string | null {
  return message.tags.find((t) => t[0] === 'q' && /^[0-9a-f]{64}$/.test(t[1] ?? ''))?.[1] ?? null;
}

/** Message text without the leading quote reference a reply carries. */
export function chatText(message: NostrEvent): string {
  return replyTarget(message) ? message.content.replace(/^\s*nostr:(nevent1|note1)[02-9ac-hj-np-z]+\s*/, '') : message.content;
}

export function reactionTemplate(group: GroupRef, target: NostrEvent, emoji: string): EventTemplate {
  return {
    kind: 7,
    created_at: now(),
    content: emoji,
    tags: [
      ['e', target.id, group.relay],
      ['p', target.pubkey],
      ['k', String(target.kind)],
      ['h', group.id],
    ],
  };
}

export function joinTemplate(group: GroupRef, code?: string): EventTemplate {
  const tags = [['h', group.id]];
  if (code) tags.push(['code', code]);
  return { kind: 9021, created_at: now(), content: '', tags };
}

export function leaveTemplate(group: GroupRef): EventTemplate {
  return { kind: 9022, created_at: now(), content: '', tags: [['h', group.id]] };
}

/** Relay answers to a join request: already a member counts as success. */
export function joinOutcome(error: unknown): 'member' | 'pending' | 'failed' {
  const message = error instanceof Error ? error.message : String(error);
  if (/^duplicate/i.test(message)) return 'member';
  if (/pending|review|approval|await/i.test(message)) return 'pending';
  return 'failed';
}
