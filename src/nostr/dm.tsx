import * as nip04 from 'nostr-tools/nip04';
import * as nip17 from 'nostr-tools/nip17';
import * as nip59 from 'nostr-tools/nip59';
import { type EventTemplate, finalizeEvent, type NostrEvent, type VerifiedEvent } from 'nostr-tools/pure';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { cachedPrivate, cacheEvents } from '@/lib/cache';
import * as SecureStore from '@/lib/secure-store';
import { asyncQueue, sliceQueue } from '@/lib/slices';

import { useAccount } from './account';
import { secretBytes, secretMatches } from './keys';
import { pool, uniq } from './pool';
import { BOOTSTRAP_RELAYS, INDEXER_RELAYS, normalizeRelay } from './relays';
import { type Rumor, SignerRejected, SignerTimeout, unwrapGift, wrapMessage } from './signer';

/**
 * Private messages. New messages are NIP-17: a kind-14 rumor, sealed and
 * gift-wrapped (kind 1059, NIP-59/NIP-44), sent to the inbox relays of the
 * recipient (kind 10050). Old NIP-04 messages (kind 4) are still read and
 * shown as "old encryption". Everything is decrypted on the device; nothing
 * is stored yet, the inbox is fetched again on start. Accounts with a signer
 * app (NIP-46) decrypt through it, one message after the other.
 */
export type DirectMessage = {
  id: string;
  /** The other person in the conversation. */
  peer: string;
  fromMe: boolean;
  content: string;
  created_at: number;
  legacy: boolean;
};

/**
 * `known`: someone you follow or wrote to yourself; the others are requests.
 * `unread`: their messages since you last had the chat open.
 */
export type Conversation = { peer: string; last: DirectMessage; lastIn: DirectMessage | null; count: number; known: boolean; unread: number };

/** Messages written after this (the app's start) are new: they may bring a notification. */
const SESSION_START = Math.floor(Date.now() / 1000);
/** Read state per account: when each chat was last open. */
const readKey = (pubkey: string) => `fujin.dmread.${pubkey.slice(0, 16)}`;
type ReadState = { since: number; peers: Record<string, number> };
/** Not more chats than this are remembered as read (the oldest go first). */
const MAX_READ = 300;

type DmContextValue = {
  /** False for read-only accounts: they cannot decrypt. */
  available: boolean;
  loading: boolean;
  conversations: Conversation[];
  messagesWith: (peer: string) => DirectMessage[];
  send: (peer: string, text: string) => Promise<void>;
  /** The account's own inbox relays (kind 10050); empty if it has none. */
  inbox: string[];
  setupInbox: () => Promise<void>;
  /** Starts loading the inbox; called by the chat screens (not at app start). */
  activate: () => void;
  /** The signer app did not answer ('timeout') or refused ('rejected'); messages stay locked. */
  signerProblem: SignerProblem;
  /** Tries the signer app again after a problem. */
  retry: () => void;
  /** Called for each message that arrives from someone else while the app runs. */
  onIncoming: (listener: (message: DirectMessage, known: boolean) => void) => () => void;
  /** The chat with `peer` is open: its messages count as read. */
  markRead: (peer: string) => void;
  /** Chats with unread messages from people you know, and requests. */
  unread: { known: number; requests: number };
};

export type SignerProblem = 'timeout' | 'rejected' | null;

const DmContext = createContext<DmContextValue | null>(null);

type State = { pubkey: string; messages: Map<string, DirectMessage>; inbox: string[]; loading: boolean; problem: SignerProblem };

/** The state of this account; a different account starts empty. */
function fresh(s: State | null, pubkey: string): State {
  return s && s.pubkey === pubkey ? s : { pubkey, messages: new Map(), inbox: [], loading: true, problem: null };
}

function inboxRelaysOf(event: NostrEvent | null): string[] {
  return (event?.tags ?? [])
    .filter((t) => t[0] === 'relay' && t[1])
    .map((t) => normalizeRelay(t[1]))
    .filter((r): r is string => !!r);
}

export function DmProvider({ children }: { children: ReactNode }) {
  const { account, readRelays, writeRelays, publish, canSign, getSigner, follows } = useAccount();
  const me = account?.pubkey;
  const secret = account?.secret;
  // A new way of signing (e.g. switched from bunker to the phone signer) restarts the inbox.
  const signerKey = `${account?.nip55?.package ?? ''}:${account?.bunker?.client ?? ''}`;
  const [state, setState] = useState<State | null>(null);
  // Decrypting hundreds of gift wraps is heavy: only once a chat screen is opened.
  const [active, setActive] = useState(false);
  const activate = useCallback(() => setActive(true), []);
  // With the key on this phone or a phone signer app, the inbox loads right away
  // (for the notices and notifications). A remote signer (bunker) asks over the
  // network for every message: there only once a chat screen is opened.
  const startsAtOnce = canSign && (!!account?.secret || !!account?.nip55);
  const loadNow = active || startsAtOnce;

  // New messages from others, for the notices and notifications.
  const incoming = useRef(new Set<(m: DirectMessage, known: boolean) => void>());
  const notified = useRef(new Set<string>());
  const knownRef = useRef<(peer: string) => boolean>(() => false);
  const onIncoming = useCallback((listener: (m: DirectMessage, known: boolean) => void) => {
    incoming.current.add(listener);
    return () => {
      incoming.current.delete(listener);
    };
  }, []);
  const announce = useCallback((m: DirectMessage) => {
    if (m.fromMe || m.created_at < SESSION_START - 60 || notified.current.has(m.id)) return;
    notified.current.add(m.id);
    const known = knownRef.current(m.peer);
    incoming.current.forEach((l) => l(m, known));
  }, []);

  // Read state: when each chat was last open. Messages from before the first
  // start with this feature count as read.
  const [read, setRead] = useState<{ pubkey: string; state: ReadState } | null>(null);
  useEffect(() => {
    if (!me) return;
    let alive = true;
    SecureStore.getItemAsync(readKey(me))
      .then((raw) => {
        const saved = raw ? (JSON.parse(raw) as ReadState) : null;
        const state = saved && typeof saved.since === 'number' ? saved : { since: SESSION_START, peers: {} };
        if (!saved) SecureStore.setItemAsync(readKey(me), JSON.stringify(state)).catch(() => {});
        if (alive) setRead({ pubkey: me, state });
      })
      .catch(() => alive && setRead({ pubkey: me, state: { since: SESSION_START, peers: {} } }));
    return () => {
      alive = false;
    };
  }, [me]);
  const readState = read && read.pubkey === me ? read.state : null;
  const markRead = useCallback(
    (peer: string) => {
      if (!me) return;
      setRead((prev) => {
        if (!prev || prev.pubkey !== me) return prev;
        const now = Math.floor(Date.now() / 1000);
        const peers = { ...prev.state.peers, [peer]: now };
        const keys = Object.keys(peers);
        if (keys.length > MAX_READ) keys.sort((a, b) => peers[a] - peers[b]).slice(0, keys.length - MAX_READ).forEach((k) => delete peers[k]);
        const state = { ...prev.state, peers };
        SecureStore.setItemAsync(readKey(me), JSON.stringify(state)).catch(() => {});
        return { pubkey: me, state };
      });
    },
    [me],
  );
  // Bumped by retry(): restarts the inbox with the signer app.
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setState((st) => (st ? { ...st, loading: true, problem: null } : st));
    setAttempt((n) => n + 1);
  }, []);
  const inboxCache = useRef(new Map<string, Promise<string[]>>());
  const current = state && state.pubkey === me ? state : null;

  const add = useCallback((pubkey: string, msg: DirectMessage) => {
    setState((prev) => {
      const s = fresh(prev, pubkey);
      if (s.messages.has(msg.id)) return s;
      const messages = new Map(s.messages);
      messages.set(msg.id, msg);
      return { ...s, messages };
    });
  }, []);

  useEffect(() => {
    if (!me || !canSign || !loadNow) return;
    // Key on the device: decrypt right here. Otherwise the signer app does it.
    const sk = secret ? secretBytes(secret) : null;
    const signer = sk ? null : getSigner();
    const subs: { close: () => void }[] = [];
    let alive = true;
    const onRumor = (rumor: Rumor) => {
      if (rumor.kind !== 14) return;
      const fromMe = rumor.pubkey === me;
      // Our own message: the first person it went to other than us. Copies that
      // name only us came from the old send (see send) and are left out.
      const peer = fromMe ? rumor.tags.find((t) => t[0] === 'p' && t[1] !== me)?.[1] : rumor.pubkey;
      if (!peer) return;
      const msg = { id: rumor.id, peer, fromMe, content: rumor.content, created_at: rumor.created_at, legacy: false };
      add(me, msg);
      announce(msg);
    };
    const peerOf = (event: NostrEvent) => (event.pubkey === me ? event.tags.find((t) => t[0] === 'p')?.[1] : event.pubkey);
    const onLegacy = (event: NostrEvent, peer: string, content: string) => {
      const msg = { id: event.id, peer, fromMe: event.pubkey === me, content, created_at: event.created_at, legacy: true };
      add(me, msg);
      announce(msg);
    };
    // A signer app that does not answer (or refuses) would make every further message wait 30 s: stop and say so.
    const failed = (e: unknown) => {
      const problem: SignerProblem = e instanceof SignerTimeout ? 'timeout' : e instanceof SignerRejected ? 'rejected' : null;
      if (!problem || !alive) return;
      alive = false;
      wraps.stop();
      legacyQueue.stop();
      setState((st) => ({ ...fresh(st, me), loading: false, problem }));
    };
    // Decrypt in small slices so the app stays responsive while the inbox loads.
    const wraps = sk
      ? sliceQueue<NostrEvent>((wrap) => onRumor(nip17.unwrapEvent(wrap, sk)))
      : asyncQueue<NostrEvent>(async (wrap) => {
          const s = await signer;
          if (s && alive) onRumor(await unwrapGift(s, wrap).catch((e) => (failed(e), Promise.reject(e))));
        });
    // Each encrypted event is decrypted once, whether it comes from the cache or a relay.
    const handled = new Set<string>();
    const take = (queue: { push: (e: NostrEvent) => void }, fromCache: boolean) => (event: NostrEvent) => {
      if (handled.has(event.id)) return;
      handled.add(event.id);
      if (!fromCache) cacheEvents([event], me);
      queue.push(event);
    };
    const legacyQueue = sk
      ? sliceQueue<NostrEvent>((event) => {
          const peer = peerOf(event);
          if (peer) onLegacy(event, peer, nip04.decrypt(sk, peer, event.content));
        })
      : asyncQueue<NostrEvent>(async (event) => {
          const peer = peerOf(event);
          const s = await signer;
          if (peer && s && alive) onLegacy(event, peer, await s.nip04Decrypt(peer, event.content).catch((e) => (failed(e), Promise.reject(e))));
        });
    // NIP-42: some relays hand out private messages only to their logged-in recipient.
    const onauth = async (template: EventTemplate) => {
      const s = sk ? null : await signer;
      return (sk ? finalizeEvent(template, sk) : await s!.signEvent(template)) as VerifiedEvent;
    };

    (async () => {
      // Stored (still encrypted) messages first: the chat list is there at once.
      for (const e of await cachedPrivate(me)) {
        if (!alive) return;
        take(e.kind === 1059 ? wraps : legacyQueue, true)(e);
      }
      const own = await pool.get(uniq([...INDEXER_RELAYS, ...BOOTSTRAP_RELAYS]), { kinds: [10050], authors: [me] }, { maxWait: 5000 });
      const inbox = inboxRelaysOf(own);
      if (!alive) return;
      setState((s) => ({ ...fresh(s, me), inbox }));
      const relays = uniq([...inbox, ...readRelays, ...BOOTSTRAP_RELAYS]);

      // NIP-17: gift wraps addressed to us. Their created_at is randomized, so no "since".
      subs.push(
        pool.subscribeMany(relays, { kinds: [1059], '#p': [me], limit: 1000 }, {
          onauth,
          onevent: take(wraps, false),
          oneose() {
            setState((s) => ({ ...fresh(s, me), loading: false }));
          },
        }),
      );
      // NIP-04 (old): kind 4 to us and from us.
      subs.push(pool.subscribeMany(relays, { kinds: [4], '#p': [me], limit: 500 }, { onauth, onevent: take(legacyQueue, false) }));
      subs.push(pool.subscribeMany(relays, { kinds: [4], authors: [me], limit: 500 }, { onauth, onevent: take(legacyQueue, false) }));
    })();

    return () => {
      alive = false;
      wraps.stop();
      legacyQueue.stop();
      subs.forEach((s) => s.close());
    };
    // Relay changes do not restart the inbox; a restart of the app does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, secret, signerKey, canSign, add, announce, loadNow, attempt]);

  const inboxOf = useCallback((pubkey: string) => {
    let p = inboxCache.current.get(pubkey);
    if (!p) {
      p = pool
        .get(uniq([...INDEXER_RELAYS, ...BOOTSTRAP_RELAYS]), { kinds: [10050], authors: [pubkey] }, { maxWait: 5000 })
        .then(inboxRelaysOf);
      inboxCache.current.set(pubkey, p);
    }
    return p;
  }, []);

  const send = useCallback(
    async (peer: string, text: string) => {
      if (!me || !canSign) throw new Error('read-only account');
      const [theirs, mine] = await Promise.all([inboxOf(peer), Promise.resolve(current?.inbox ?? [])]);
      let forPeer: NostrEvent | null = null;
      let forMe: NostrEvent | null = null;
      let rumor: { id: string; created_at: number };
      if (secret) {
        // The key on this device must be the account's key, or the message
        // would go out signed as someone else.
        if (!secretMatches(me, secret)) throw new Error('the stored secret key does not belong to this account');
        const sk = secretBytes(secret);
        // One message, two envelopes. (nostr-tools' wrapManyEvents addresses our
        // own copy to ourselves, so after a restart it showed as a chat with
        // oneself and other apps could not tell who it went to.)
        const message = { kind: 14, content: text, created_at: Math.floor(Date.now() / 1000), tags: [['p', peer]] };
        forPeer = nip59.wrapEvent(message, sk, peer);
        forMe = nip59.wrapEvent(message, sk, me);
        rumor = nip17.unwrapEvent(forMe, sk);
      } else {
        const signer = await getSigner();
        if (!signer) throw new Error('read-only account');
        ({ rumor, forPeer, forMe } = await wrapMessage(signer, me, peer, text));
      }
      // To their inbox if they have one, else where they are likely to read.
      const peerRelays = theirs.length ? theirs : uniq([...BOOTSTRAP_RELAYS, ...writeRelays]);
      const results = await Promise.allSettled(pool.publish(peerRelays, forPeer));
      if (!results.some((r) => r.status === 'fulfilled')) throw new Error('no relay took the message');
      await Promise.allSettled(pool.publish(uniq([...mine, ...readRelays, ...BOOTSTRAP_RELAYS]), forMe));
      cacheEvents([forMe], me);
      add(me, { id: rumor.id, peer, fromMe: true, content: text, created_at: rumor.created_at, legacy: false });
    },
    [me, secret, canSign, getSigner, current?.inbox, inboxOf, writeRelays, readRelays, add],
  );

  const setupInbox = useCallback(async () => {
    const relays = uniq([...readRelays]).slice(0, 3);
    const event = await publish({ kind: 10050, created_at: Math.floor(Date.now() / 1000), content: '', tags: relays.map((r) => ['relay', r]) }, INDEXER_RELAYS);
    const inbox = inboxRelaysOf(event);
    if (me) setState((s) => ({ ...fresh(s, me), inbox }));
  }, [readRelays, publish, me]);

  const followSet = useMemo(() => new Set(follows), [follows]);
  const conversations = useMemo(() => {
    const byPeer = new Map<string, Conversation>();
    const readSince = (peer: string) => Math.max(readState?.since ?? Infinity, readState?.peers[peer] ?? 0);
    for (const m of current?.messages.values() ?? []) {
      const c = byPeer.get(m.peer) ?? { peer: m.peer, last: m, lastIn: null, count: 0, known: followSet.has(m.peer), unread: 0 };
      c.count += 1;
      if (m.created_at > c.last.created_at) c.last = m;
      if (m.fromMe) c.known = true;
      else {
        if (!c.lastIn || m.created_at > c.lastIn.created_at) c.lastIn = m;
        if (m.created_at > readSince(m.peer)) c.unread += 1;
      }
      byPeer.set(m.peer, c);
    }
    return [...byPeer.values()].sort((a, b) => b.last.created_at - a.last.created_at);
  }, [current?.messages, followSet, readState]);
  // For announce(): known right now (follows, or a chat you wrote in).
  useEffect(() => {
    const wrote = new Set(conversations.filter((c) => c.known).map((c) => c.peer));
    knownRef.current = (peer) => followSet.has(peer) || wrote.has(peer);
  }, [conversations, followSet]);
  const unread = useMemo(
    () => ({
      known: conversations.filter((c) => c.known && c.unread).length,
      requests: conversations.filter((c) => !c.known && c.unread).length,
    }),
    [conversations],
  );

  const messagesWith = useCallback(
    (peer: string) => [...(current?.messages.values() ?? [])].filter((m) => m.peer === peer).sort((a, b) => a.created_at - b.created_at),
    [current?.messages],
  );

  const value = useMemo(
    () => ({
      available: canSign,
      loading: current?.loading ?? canSign,
      conversations,
      messagesWith,
      send,
      inbox: current?.inbox ?? [],
      setupInbox,
      activate,
      signerProblem: current?.problem ?? null,
      retry,
      onIncoming,
      markRead,
      unread,
    }),
    [canSign, current?.loading, current?.inbox, current?.problem, conversations, messagesWith, send, setupInbox, activate, retry, onIncoming, markRead, unread],
  );
  return <DmContext.Provider value={value}>{children}</DmContext.Provider>;
}

export function useMessages(): DmContextValue {
  const ctx = useContext(DmContext);
  if (!ctx) throw new Error('useMessages must be used inside <DmProvider>');
  return ctx;
}
