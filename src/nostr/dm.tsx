import * as nip04 from 'nostr-tools/nip04';
import * as nip17 from 'nostr-tools/nip17';
import * as nip59 from 'nostr-tools/nip59';
import type { Filter } from 'nostr-tools/filter';
import { type EventTemplate, finalizeEvent, type NostrEvent, type VerifiedEvent } from 'nostr-tools/pure';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import type { AbstractRelay } from 'nostr-tools/abstract-relay';

import { cachedPrivate, cacheEvents } from '@/lib/cache';
import * as SecureStore from '@/lib/secure-store';
import { asyncQueue, sliceQueue } from '@/lib/slices';

import { useAccount } from './account';
import { addSeen, getRoute, loadRoutes, normRelay, type Route, setHop, updateRoute } from './dm-route';
import { secretBytes, secretMatches } from './keys';
import { pool, uniq } from './pool';
import { BOOTSTRAP_RELAYS, INDEXER_RELAYS, normalizeRelay } from './relays';
import { buildRumor, type Rumor, SignerRejected, SignerTimeout, unwrapGift, wrapRumor } from './signer';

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
  /** 14 text, 15 file (content = link, tags = key etc., see dm-file.ts), 4 old NIP-04. */
  kind: number;
  tags: string[][];
  /** The message this one answers (e tag). */
  replyTo?: string;
};

/** An emoji reaction (kind 7 inside a gift wrap) to a message. */
export type DmReaction = { id: string; target: string; peer: string; fromMe: boolean; emoji: string; emojiUrl?: string; created_at: number };

/** One line for lists and notifications: text, or what kind of file it is. */
export function previewOf(m: Pick<DirectMessage, 'kind' | 'content' | 'tags'>): string {
  if (m.kind !== 15) return m.content;
  const mime = m.tags.find((t) => t[0] === 'file-type')?.[1] ?? '';
  const name = m.tags.find((t) => t[0] === 'name')?.[1];
  const icon = mime === 'image/gif' ? '🎞️ GIF' : mime.startsWith('image/') ? '🖼️' : mime.startsWith('video/') ? '🎬' : mime.startsWith('audio/') ? '🎵' : mime === 'application/pdf' ? '📄 PDF' : '📎';
  return name ? `${icon} ${name}` : icon;
}

/** What to send: text, a file (see dm-file.ts prepareFile) or a reaction. */
export type Outgoing = { kind: 14 | 15 | 7; content: string; tags?: string[][] };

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
  send: (peer: string, text: string, replyTo?: string) => Promise<void>;
  /** Sends a prepared message (file, reaction, …). Resolves once some relay took it. */
  sendRumor: (peer: string, out: Outgoing) => Promise<void>;
  /** Sends a failed message again (the same envelopes). */
  resend: (id: string) => Promise<void>;
  /** Looks on the other person's inbox relays whether the envelope is there. */
  checkDelivery: (id: string) => Promise<void>;
  /** Reactions to the messages with `peer`, by message id. */
  reactionsWith: (peer: string) => Map<string, DmReaction[]>;
  /** The account's own inbox relays (kind 10050); empty if it has none. */
  inbox: string[];
  setupInbox: () => Promise<void>;
  /** Starts loading the inbox; called by the chat screens (not at app start). */
  activate: () => void;
  /** The signer app did not answer ('timeout') or refused ('rejected'); messages stay locked. */
  signerProblem: SignerProblem;
  /** Tries the signer app again after a problem. */
  retry: () => void;
  /** Asks the relays for messages that did not arrive by themselves. */
  refresh: () => Promise<void>;
  /** Called for each message that arrives from someone else while the app runs. */
  onIncoming: (listener: (message: DirectMessage, known: boolean) => void) => () => void;
  /** The chat with `peer` is open: its messages count as read. */
  markRead: (peer: string) => void;
  /** Chats with unread messages from people you know, and requests. */
  unread: { known: number; requests: number };
};

export type SignerProblem = 'timeout' | 'rejected' | null;

const DmContext = createContext<DmContextValue | null>(null);

type State = { pubkey: string; messages: Map<string, DirectMessage>; reactions: Map<string, DmReaction>; inbox: string[]; loading: boolean; problem: SignerProblem };

/** The state of this account; a different account starts empty. */
function fresh(s: State | null, pubkey: string): State {
  return s && s.pubkey === pubkey ? s : { pubkey, messages: new Map(), reactions: new Map(), inbox: [], loading: true, problem: null };
}

/** Envelopes of messages sent in this session, for "send again". */
type Sending = { forPeer: NostrEvent; forMe: NostrEvent | null; peerRelays: string[]; myRelays: string[]; peer: string; /** Reactions have no bubble and no route. */ track: boolean };

/**
 * The message is in the chat but no relay took it: the bubble shows that and
 * offers "send again" (see resend); the text is not needed back in the input.
 */
export class DeliveryFailed extends Error {}

/** Waits before trying a relay again that said "rate-limited" (ms). */
const RATE_RETRY_MS = [2500, 7000];

/** Refresh: the newest envelopes are enough (their times are up to two days off), and slow relays are not waited for. */
const REFRESH_LIMIT = 300;
const REFRESH_MS = 8000;

/** How long a relay may take to answer a check. */
const CHECK_MS = 6000;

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
  // Set while the inbox runs: asks its relays once more (see refresh).
  const askAgain = useRef<(() => Promise<void>) | null>(null);
  const problem = state?.pubkey === me ? state?.problem : null;
  const refresh = useCallback(async () => {
    if (problem) retry();
    else await askAgain.current?.();
  }, [problem, retry]);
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
  const addReaction = useCallback((pubkey: string, r: DmReaction) => {
    setState((prev) => {
      const s = fresh(prev, pubkey);
      if (s.reactions.has(r.id)) return s;
      const reactions = new Map(s.reactions);
      reactions.set(r.id, r);
      return { ...s, reactions };
    });
  }, []);
  const remove = useCallback((pubkey: string, id: string) => {
    setState((prev) => {
      const s = fresh(prev, pubkey);
      if (!s.messages.has(id)) return s;
      const messages = new Map(s.messages);
      messages.delete(id);
      return { ...s, messages };
    });
  }, []);
  const sending = useRef(new Map<string, Sending>());

  useEffect(() => {
    if (!me || !canSign || !loadNow) return;
    // Key on the device: decrypt right here. Otherwise the signer app does it.
    const sk = secret ? secretBytes(secret) : null;
    const signer = sk ? null : getSigner();
    const subs: { close: () => void }[] = [];
    let alive = true;
    // Which relays brought which envelope (also the copies a second relay
    // brings, which the pool drops as duplicates): for the route of a message.
    const wrapSeen = new Map<string, Set<string>>();
    const wrapToMsg = new Map<string, { id: string; fromMe: boolean; scheme: Route['scheme'] }>();
    const noteSeen = (wrapId: string, relay: string) => {
      const target = wrapToMsg.get(wrapId);
      if (target) {
        if (target.fromMe) markOwnCopy(target.id, wrapId, relay, target.scheme);
        else addSeen(target.id, relay, target.scheme, wrapId);
        return;
      }
      let set = wrapSeen.get(wrapId);
      if (!set) wrapSeen.set(wrapId, (set = new Set()));
      set.add(relay);
    };
    const markOwnCopy = (id: string, wrapId: string, relay: string, scheme: Route['scheme']) => {
      const url = normRelay(relay);
      const r = getRoute(id);
      if (r?.toMe?.some((h) => h.relay === url && (h.present || h.ok))) return;
      if (!r) updateRoute(id, () => ({ dir: 'out', scheme, ownWrapId: wrapId, at: Date.now() }));
      setHop(id, 'toMe', { relay: url, present: true });
    };
    const linkWrap = (wrapId: string, id: string, fromMe: boolean, scheme: Route['scheme']) => {
      wrapToMsg.set(wrapId, { id, fromMe, scheme });
      for (const relay of wrapSeen.get(wrapId) ?? []) noteSeen(wrapId, relay);
      wrapSeen.delete(wrapId);
    };
    const onRumor = (rumor: Rumor, wrap: NostrEvent) => {
      if (rumor.kind !== 14 && rumor.kind !== 15 && rumor.kind !== 7) return;
      const fromMe = rumor.pubkey === me;
      // Our own message: the first person it went to other than us. Copies that
      // name only us came from the old send (see send) and are left out.
      const peer = fromMe ? rumor.tags.find((t) => t[0] === 'p' && t[1] !== me)?.[1] : rumor.pubkey;
      if (!peer) return;
      const target = rumor.tags.filter((t) => t[0] === 'e').pop()?.[1];
      if (rumor.kind === 7) {
        wrapSeen.delete(wrap.id);
        if (!target) return;
        const custom = /^:([\w-]+):$/.exec(rumor.content)?.[1];
        const emojiUrl = custom ? rumor.tags.find((t) => t[0] === 'emoji' && t[1] === custom)?.[2] : undefined;
        addReaction(me, { id: rumor.id, target, peer, fromMe, emoji: !rumor.content || rumor.content === '+' ? '💜' : rumor.content, emojiUrl, created_at: rumor.created_at });
        return;
      }
      linkWrap(wrap.id, rumor.id, fromMe, 'nip17');
      const msg: DirectMessage = { id: rumor.id, peer, fromMe, content: rumor.content, created_at: rumor.created_at, legacy: false, kind: rumor.kind, tags: rumor.tags, replyTo: target };
      add(me, msg);
      announce(msg);
    };
    const peerOf = (event: NostrEvent) => (event.pubkey === me ? event.tags.find((t) => t[0] === 'p')?.[1] : event.pubkey);
    const onLegacy = (event: NostrEvent, peer: string, content: string) => {
      const msg: DirectMessage = { id: event.id, peer, fromMe: event.pubkey === me, content, created_at: event.created_at, legacy: true, kind: 4, tags: event.tags };
      linkWrap(event.id, event.id, msg.fromMe, 'nip04');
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
      ? sliceQueue<NostrEvent>((wrap) => onRumor(nip17.unwrapEvent(wrap, sk), wrap))
      : asyncQueue<NostrEvent>(async (wrap) => {
          const s = await signer;
          if (s && alive) onRumor(await unwrapGift(s, wrap).catch((e) => (failed(e), Promise.reject(e))), wrap);
        });
    // Each encrypted event is decrypted once, whether it comes from the cache or a relay.
    const handled = new Set<string>();
    const take = (queue: { push: (e: NostrEvent) => void }, fromCache: boolean) => (event: NostrEvent) => {
      if (handled.has(event.id)) return;
      handled.add(event.id);
      if (!fromCache) cacheEvents([event], me);
      queue.push(event);
    };
    /**
     * For relay subscriptions. Gift wraps carry a random time up to two days
     * in the past (NIP-59). After a reconnect nostr-tools asks again "since
     * the newest event seen", and the relay then filters out every new
     * message with an earlier random time: in the background, after the
     * phone dropped the connection, messages went missing. Forgetting that
     * cursor makes the pool ask again without "since" (the ids already
     * handled are skipped above).
     */
    const live = (queue: { push: (e: NostrEvent) => void }) => {
      const handle = take(queue, false);
      return function (this: { lastEmitted?: number } | undefined, event: NostrEvent) {
        // eslint-disable-next-line react/no-this-in-sfc -- `this` is the relay subscription
        if (this) this.lastEmitted = undefined;
        handle(event);
      };
    };
    const receivedEvent = (relay: AbstractRelay, id: string) => noteSeen(id, relay.url);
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
      await loadRoutes(me);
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
          onevent: live(wraps),
          receivedEvent,
          oneose() {
            setState((s) => ({ ...fresh(s, me), loading: false }));
          },
        }),
      );
      // NIP-04 (old): kind 4 to us and from us.
      subs.push(pool.subscribeMany(relays, { kinds: [4], '#p': [me], limit: 500 }, { onauth, onevent: take(legacyQueue, false), receivedEvent }));
      subs.push(pool.subscribeMany(relays, { kinds: [4], authors: [me], limit: 500 }, { onauth, onevent: take(legacyQueue, false), receivedEvent }));

      // Messages already here are skipped before decrypting (see take).
      const once = (filter: Filter, queue: { push: (e: NostrEvent) => void }) =>
        new Promise<void>((resolve) => {
          const sub = pool.subscribeMany(relays, filter, {
            onauth,
            maxWait: REFRESH_MS,
            onevent: take(queue, false),
            receivedEvent,
            oneose: () => {
              sub.close();
              resolve();
            },
            onclose: () => resolve(),
          });
          subs.push(sub);
        });
      askAgain.current = async () => {
        await Promise.all([
          once({ kinds: [1059], '#p': [me], limit: REFRESH_LIMIT }, wraps),
          once({ kinds: [4], '#p': [me], limit: REFRESH_LIMIT }, legacyQueue),
          once({ kinds: [4], authors: [me], limit: REFRESH_LIMIT }, legacyQueue),
        ]);
      };
    })();

    return () => {
      alive = false;
      askAgain.current = null;
      wraps.stop();
      legacyQueue.stop();
      subs.forEach((s) => s.close());
    };
    // Relay changes do not restart the inbox; a restart of the app does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, secret, signerKey, canSign, add, addReaction, announce, loadNow, attempt]);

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

  /**
   * Uploads the envelopes; every relay's answer goes into the route. A relay
   * that says "rate-limited" (they count per IP, so other devices behind the
   * same address use up the allowance too) is asked again after a pause.
   */
  const deliver = useCallback(async (id: string, job: Sending) => {
    const timed = (list: 'toPeer' | 'toMe', relays: string[], event: NostrEvent) => {
      if (job.track) for (const relay of relays) setHop(id, list, { relay, ok: undefined, error: undefined, ms: undefined, present: undefined });
      return pool.publish(relays, event).map((p, i) => {
        const relay = normRelay(relays[i]);
        const started = Date.now();
        return p.then(
          () => {
            if (job.track) setHop(id, list, { relay, ok: true, error: undefined, ms: Date.now() - started });
            return relay;
          },
          (e: unknown) => {
            const error = String(e instanceof Error ? e.message : e).slice(0, 160);
            if (job.track) setHop(id, list, { relay, ok: false, error, ms: Date.now() - started });
            throw new Error(`${relay} ${error}`);
          },
        );
      });
    };
    let relays = job.peerRelays;
    let took = false;
    for (let attempt = 0; ; attempt++) {
      const results = await Promise.allSettled(timed('toPeer', relays, job.forPeer));
      took ||= results.some((r) => r.status === 'fulfilled');
      const limited = relays.filter((_, i) => {
        const r = results[i];
        return r.status === 'rejected' && String(r.reason).includes('rate-limited');
      });
      if (!limited.length || attempt >= RATE_RETRY_MS.length) break;
      await new Promise((r) => setTimeout(r, RATE_RETRY_MS[attempt]));
      relays = limited;
    }
    if (!took) throw new DeliveryFailed('no relay took the message');
    sending.current.delete(id);
    if (job.forMe) {
      await Promise.allSettled(timed('toMe', job.myRelays, job.forMe));
      cacheEvents([job.forMe], me);
    }
  }, [me]);

  const sendRumor = useCallback(
    async (peer: string, out: Outgoing) => {
      if (!me || !canSign) throw new Error('read-only account');
      if (secret && !secretMatches(me, secret)) throw new Error('the stored secret key does not belong to this account');
      // The message shows at once; the route above it follows the relays' answers.
      const rumor = buildRumor(me, peer, out);
      const replyTo = out.tags?.filter((t) => t[0] === 'e').pop()?.[1];
      if (out.kind === 7) {
        if (replyTo) addReaction(me, { id: rumor.id, target: replyTo, peer, fromMe: true, emoji: out.content, created_at: rumor.created_at });
      } else {
        add(me, { id: rumor.id, peer, fromMe: true, content: out.content, created_at: rumor.created_at, legacy: false, kind: out.kind, tags: rumor.tags, replyTo });
      }
      const theirs = await inboxOf(peer);
      // To their inbox if they have one, else where they are likely to read.
      const peerRelays = (theirs.length ? theirs : uniq([...BOOTSTRAP_RELAYS, ...writeRelays])).map(normRelay);
      const myRelays = uniq([...(current?.inbox ?? []), ...readRelays, ...BOOTSTRAP_RELAYS].map(normRelay));
      if (out.kind !== 7) {
        updateRoute(rumor.id, () => ({
          dir: 'out',
          scheme: 'nip17',
          at: Date.now(),
          peerInbox: theirs.map(normRelay),
          inboxFrom10050: theirs.length > 0,
          toPeer: peerRelays.map((relay) => ({ relay })),
        }));
      }
      let forPeer: NostrEvent;
      let forMe: NostrEvent;
      try {
        if (secret) {
          const sk = secretBytes(secret);
          // One message, two envelopes (our own copy is addressed to us, not to
          // them: nostr-tools' wrapManyEvents did that wrong).
          forPeer = nip59.createWrap(nip59.createSeal(rumor as Parameters<typeof nip59.createSeal>[0], sk, peer), peer);
          forMe = nip59.createWrap(nip59.createSeal(rumor as Parameters<typeof nip59.createSeal>[0], sk, me), me);
        } else {
          const signer = await getSigner();
          if (!signer) throw new Error('read-only account');
          forPeer = await wrapRumor(signer, rumor, peer);
          forMe = await wrapRumor(signer, rumor, me);
        }
      } catch (e) {
        // Nothing left the phone: take the message back.
        remove(me, rumor.id);
        throw e;
      }
      const track = out.kind !== 7;
      if (track) updateRoute(rumor.id, (r) => ({ ...(r ?? { dir: 'out', scheme: 'nip17', at: Date.now() }), wrapId: forPeer.id, ownWrapId: forMe.id }));
      const job: Sending = { forPeer, forMe, peerRelays, myRelays, peer, track };
      sending.current.set(rumor.id, job);
      await deliver(rumor.id, job);
    },
    [me, secret, canSign, getSigner, current?.inbox, inboxOf, writeRelays, readRelays, add, addReaction, remove, deliver],
  );

  const send = useCallback(
    (peer: string, text: string, replyTo?: string) => sendRumor(peer, { kind: 14, content: text, tags: replyTo ? [['e', replyTo]] : [] }),
    [sendRumor],
  );

  const resend = useCallback(
    async (id: string) => {
      const job = sending.current.get(id);
      if (!job) throw new Error('nothing to send again');
      await deliver(id, job);
    },
    [deliver],
  );

  const checkDelivery = useCallback(async (id: string) => {
    const r = getRoute(id);
    if (!r?.wrapId) return;
    const wrapId = r.wrapId;
    const relays = uniq([...(r.toPeer ?? []).map((h) => h.relay), ...(r.peerInbox ?? [])]);
    await Promise.all(
      relays.map(
        (relay) =>
          new Promise<void>((resolve) => {
            let found = false;
            let done = false;
            const finish = (present: boolean | undefined, error?: string) => {
              if (done) return;
              done = true;
              clearTimeout(timer);
              sub.close();
              setHop(id, 'toPeer', { relay, present, ...(error ? { error } : {}) });
              resolve();
            };
            const timer = setTimeout(() => finish(found ? true : undefined, found ? undefined : 'no answer'), CHECK_MS);
            const sub = pool.subscribeMany([relay], { ids: [wrapId], limit: 1 }, {
              onevent() {
                found = true;
                finish(true);
              },
              oneose() {
                finish(found);
              },
              onclose(reasons) {
                // Inbox relays often show envelopes only to their recipient (NIP-42).
                const reason = reasons.map((x) => x.reason).join(' ');
                finish(found ? true : undefined, reason.includes('auth') || reason.includes('restricted') ? 'only the recipient may look' : reason.slice(0, 120));
              },
            });
          }),
      ),
    );
    updateRoute(id, (cur) => ({ ...(cur ?? r), checkedAt: Date.now() }));
  }, []);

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
  const reactionsWith = useCallback(
    (peer: string) => {
      const out = new Map<string, DmReaction[]>();
      for (const r of current?.reactions.values() ?? []) {
        if (r.peer !== peer) continue;
        const list = out.get(r.target) ?? [];
        // One reaction per person and emoji.
        if (!list.some((x) => x.fromMe === r.fromMe && x.emoji === r.emoji)) list.push(r);
        out.set(r.target, list);
      }
      return out;
    },
    [current?.reactions],
  );

  const value = useMemo(
    () => ({
      available: canSign,
      loading: current?.loading ?? canSign,
      conversations,
      messagesWith,
      send,
      sendRumor,
      resend,
      checkDelivery,
      reactionsWith,
      inbox: current?.inbox ?? [],
      setupInbox,
      activate,
      signerProblem: current?.problem ?? null,
      retry,
      refresh,
      onIncoming,
      markRead,
      unread,
    }),
    [canSign, current?.loading, current?.inbox, current?.problem, conversations, messagesWith, send, sendRumor, resend, checkDelivery, reactionsWith, setupInbox, activate, retry, refresh, onIncoming, markRead, unread],
  );
  return <DmContext.Provider value={value}>{children}</DmContext.Provider>;
}

export function useMessages(): DmContextValue {
  const ctx = useContext(DmContext);
  if (!ctx) throw new Error('useMessages must be used inside <DmProvider>');
  return ctx;
}
