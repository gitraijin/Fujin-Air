import type { EventTemplate, NostrEvent } from 'nostr-tools/pure';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { cachedLatest, cacheEvents, forgetPrivate } from '@/lib/cache';
import * as SecureStore from '@/lib/secure-store';

import { GROUP_LIST_KIND, type GroupRef, groupKey, groupListTag, parseGroupList } from './groups';
import type { StoredAccount } from './keys';
import { pool, uniq } from './pool';
import { rememberProfile } from './profiles';
import { BOOTSTRAP_RELAYS, INDEXER_RELAYS, parseRelayList, getMemberRelays, MEMBER_KINDS, normalizeRelay } from './relays';
import { forgetSigner, type Signer, signerFor } from './signer';
import { verifyEvent } from './verify';

const KEY = 'fujin.accounts.v1';
const LEGACY_KEY = 'fujin.account.v1';

export type RelayEntry = { url: string; read: boolean; write: boolean };

type Stored = { accounts: StoredAccount[]; active: string | null };

type AccountContextValue = {
  loaded: boolean;
  /** The active account. */
  account: StoredAccount | null;
  accounts: StoredAccount[];
  /** The account can sign: with its key on this device or through a signer app (NIP-46). */
  canSign: boolean;
  /** The key is on this device (needed for the on-chain wallet and the nsec backup). */
  hasKey: boolean;
  /** A signer app signs for this account: requests may take a moment or need a tap there. */
  remoteSigner: boolean;
  /** The signer of the active account (null when read-only). */
  getSigner: () => Promise<Signer | null>;
  /** Pubkeys the account follows (kind 3), the account itself included. */
  follows: string[];
  /** True once kind 3 / 10000 / 10002 of the active account were looked up. */
  followsLoaded: boolean;
  /** A contact list is there (cached or from a relay): enough to show the feed. */
  followsKnown: boolean;
  muted: string[];
  /** Bookmarked note ids (public part of kind 10003), newest last. */
  bookmarks: string[];
  /** Groups the account keeps (NIP-51 kind 10009), shared with every client. */
  groups: GroupRef[];
  relayList: RelayEntry[];
  readRelays: string[];
  writeRelays: string[];
  /** Adds the account (or updates it) and makes it active. */
  login: (account: StoredAccount) => Promise<void>;
  switchAccount: (pubkey: string) => Promise<void>;
  /** Removes an account from this device; the next one becomes active. */
  removeAccount: (pubkey: string) => Promise<void>;
  /** Signs without publishing (e.g. upload authorizations). */
  sign: (template: EventTemplate) => Promise<NostrEvent>;
  /** Signs and publishes; resolves once at least one relay accepted it. */
  publish: (template: EventTemplate, extraRelays?: string[]) => Promise<NostrEvent>;
  setFollowing: (pubkey: string, follow: boolean) => Promise<void>;
  setMuted: (pubkey: string, mute: boolean) => Promise<void>;
  setBookmarked: (noteId: string, bookmarked: boolean) => Promise<void>;
  setGroupSaved: (group: GroupRef, saved: boolean) => Promise<void>;
  saveRelays: (relays: RelayEntry[]) => Promise<void>;
};

const AccountContext = createContext<AccountContextValue | null>(null);

const now = () => Math.floor(Date.now() / 1000);

/** Lists of the active account, tagged with the pubkey they belong to. */
type Lists = {
  pubkey: string;
  contacts: NostrEvent | null;
  mutes: NostrEvent | null;
  relays: NostrEvent | null;
  bookmarks: NostrEvent | null;
  groups: NostrEvent | null;
  /** The relays were asked (answered or not): the feed may show what is known. */
  loaded: boolean;
  /** A relay really answered: only then may a list be replaced (published). */
  confirmed: boolean;
};
type ListField = 'contacts' | 'mutes' | 'relays' | 'bookmarks' | 'groups';

const LIST_FIELDS: Record<number, ListField> = { 3: 'contacts', 10000: 'mutes', 10002: 'relays', 10003: 'bookmarks', [GROUP_LIST_KIND]: 'groups' };

const emptyLists = (pubkey: string): Lists => ({ pubkey, contacts: null, mutes: null, relays: null, bookmarks: null, groups: null, loaded: false, confirmed: false });

export function AccountProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [stored, setStored] = useState<Stored>({ accounts: [], active: null });
  const [lists, setLists] = useState<Lists | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    (async () => {
      const raw = await SecureStore.getItemAsync(KEY);
      if (raw) return JSON.parse(raw) as Stored;
      // Before multi-account: one account under the old key.
      const legacy = await SecureStore.getItemAsync(LEGACY_KEY);
      const one = legacy ? (JSON.parse(legacy) as StoredAccount) : null;
      const next: Stored = one ? { accounts: [one], active: one.pubkey } : { accounts: [], active: null };
      if (one) {
        await SecureStore.setItemAsync(KEY, JSON.stringify(next));
        await SecureStore.deleteItemAsync(LEGACY_KEY);
      }
      return next;
    })()
      .then((v) => {
        const accounts = (v.accounts ?? []).filter((a) => /^[0-9a-f]{64}$/.test(a.pubkey));
        const active = accounts.some((a) => a.pubkey === v.active) ? v.active : (accounts[0]?.pubkey ?? null);
        setStored({ accounts, active });
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const save = useCallback(async (next: Stored) => {
    await SecureStore.setItemAsync(KEY, JSON.stringify(next));
    setStored(next);
  }, []);

  const account = stored.accounts.find((a) => a.pubkey === stored.active) ?? null;
  const me = account?.pubkey;
  const current = lists && lists.pubkey === me ? lists : null;

  // Contact list, mute list and relay list of the active account (newest wins).
  useEffect(() => {
    if (!me) return;
    // The cached lists show the feed at once; `loaded` waits for the relays,
    // so nothing is ever published on top of a possibly stale cached list.
    Promise.all([3, 10000, 10002, 10003, GROUP_LIST_KIND].map((k) => cachedLatest(k, me))).then(([contacts, mutes, relays, bookmarks, groups]) => {
      setLists((l) => {
        const base = l && l.pubkey === me ? l : emptyLists(me);
        const newer = (a: NostrEvent | null, b: NostrEvent | null) => (b && (!a || b.created_at > a.created_at) ? b : a);
        return {
          ...base,
          contacts: newer(base.contacts, contacts),
          mutes: newer(base.mutes, mutes),
          relays: newer(base.relays, relays),
          bookmarks: newer(base.bookmarks, bookmarks),
          groups: newer(base.groups, groups),
        };
      });
    });
    const newest: Record<number, number> = {};
    let answered = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const sub = pool.subscribeManyEose(
      uniq([...INDEXER_RELAYS, ...BOOTSTRAP_RELAYS]),
      { kinds: [0, 3, 10000, 10002, 10003, GROUP_LIST_KIND], authors: [me] },
      {
        maxWait: 6000,
        onevent(event) {
          answered = true;
          if (event.kind === 0) return rememberProfile(event);
          if ((newest[event.kind] ?? 0) >= event.created_at) return;
          newest[event.kind] = event.created_at;
          const field = LIST_FIELDS[event.kind];
          if (!field) return;
          cacheEvents([event]);
          setLists((l) => {
            const base = l && l.pubkey === me ? l : emptyLists(me);
            const known = base[field];
            // A relay may still have an older version than the cache.
            return known && known.created_at >= event.created_at ? base : { ...base, [field]: event };
          });
        },
        onclose(reasons) {
          // Only a real answer (events, or a relay saying "that's all") confirms the
          // lists: after timeouts alone (offline, Tor still starting) a follow would
          // publish a contact list built from nothing. Ask again a little later.
          const confirmed = answered || reasons.some((r) => r.reason === 'closed automatically on eose');
          if (!confirmed) retryTimer = setTimeout(() => setRetry((n) => n + 1), 20_000);
          setLists((l) => ({
            ...(l && l.pubkey === me ? l : emptyLists(me)),
            loaded: true,
            confirmed: confirmed || !!(l && l.pubkey === me && l.confirmed),
          }));
        },
      },
    );
    return () => {
      clearTimeout(retryTimer);
      sub.close();
    };
  }, [me, retry]);

  const followsLoaded = !!current?.loaded;
  // The feed can start as soon as a contact list is known (from the cache or the first relay);
  // `followsLoaded` waits for every relay and is for writing on top of the list.
  const followsKnown = followsLoaded || !!current?.contacts;
  const listsConfirmed = !!current?.confirmed;
  const follows = useMemo(() => {
    const list = (current?.contacts?.tags ?? []).filter((t) => t[0] === 'p' && /^[0-9a-f]{64}$/.test(t[1] ?? '')).map((t) => t[1]);
    return me ? uniq([me, ...list]) : [];
  }, [current?.contacts, me]);
  const muted = useMemo(
    () => (current?.mutes?.tags ?? []).filter((t) => t[0] === 'p' && t[1]).map((t) => t[1]),
    [current?.mutes],
  );
  const bookmarks = useMemo(
    () => (current?.bookmarks?.tags ?? []).filter((t) => t[0] === 'e' && /^[0-9a-f]{64}$/.test(t[1] ?? '')).map((t) => t[1]),
    [current?.bookmarks],
  );
  const groups = useMemo(() => parseGroupList(current?.groups?.tags ?? []), [current?.groups]);
  const relayList = useMemo<RelayEntry[]>(() => {
    const { read, write } = parseRelayList(current?.relays?.tags ?? []);
    return uniq([...read, ...write]).map((url) => ({ url, read: read.includes(url), write: write.includes(url) }));
  }, [current?.relays]);

  const readRelays = useMemo(() => {
    const r = relayList.filter((x) => x.read).map((x) => x.url);
    return r.length ? r : BOOTSTRAP_RELAYS;
  }, [relayList]);
  const writeRelays = useMemo(() => {
    const w = relayList.filter((x) => x.write).map((x) => x.url);
    return w.length ? w : BOOTSTRAP_RELAYS;
  }, [relayList]);

  const login = useCallback(
    async (next: StoredAccount) => {
      const others = stored.accounts.filter((a) => a.pubkey !== next.pubkey);
      // Never downgrade: logging in again with an npub keeps a known secret key.
      const known = stored.accounts.find((a) => a.pubkey === next.pubkey);
      const merged = { ...next, secret: next.secret ?? known?.secret, nip55: next.nip55 ?? known?.nip55, bunker: next.bunker ?? known?.bunker };
      await save({ accounts: [...others, merged], active: next.pubkey });
    },
    [stored, save],
  );

  const switchAccount = useCallback(
    async (pubkey: string) => {
      if (stored.accounts.some((a) => a.pubkey === pubkey)) await save({ ...stored, active: pubkey });
    },
    [stored, save],
  );

  const removeAccount = useCallback(
    async (pubkey: string) => {
      await forgetPrivate(pubkey);
      const gone = stored.accounts.find((a) => a.pubkey === pubkey);
      if (gone) forgetSigner(gone);
      const accounts = stored.accounts.filter((a) => a.pubkey !== pubkey);
      const active = stored.active === pubkey ? (accounts[0]?.pubkey ?? null) : stored.active;
      await save({ accounts, active });
    },
    [stored, save],
  );

  const getSigner = useCallback(() => signerFor(account), [account]);

  const sign = useCallback(
    async (template: EventTemplate) => {
      const signer = await signerFor(account);
      if (!signer) throw new Error('read-only account');
      const event = await signer.signEvent(template);
      // Before anything goes out: the event must be signed by this account and
      // carry a valid signature (a signer answering with another key, or a
      // broken signature, would otherwise reach the relays).
      if (!account || event.pubkey !== account.pubkey) throw new Error('the signed event is not from this account');
      if (!verifyEvent(event)) throw new Error('the signature of the event is invalid');
      return event;
    },
    [account],
  );

  const publish = useCallback(
    async (template: EventTemplate, extraRelays: string[] = []) => {
      const event = await sign(template);
      const member = MEMBER_KINDS.has(template.kind) ? getMemberRelays() : [];
      const targets = uniq([...writeRelays, ...BOOTSTRAP_RELAYS, ...extraRelays, ...member]);
      const results = await Promise.allSettled(pool.publish(targets, event));
      if (!results.some((r) => r.status === 'fulfilled')) throw new Error('no relay accepted the event');
      return event;
    },
    [sign, writeRelays],
  );

  /** Replaces one list event and keeps it as the current one. */
  const replaceList = useCallback(
    async (field: ListField, kind: number, tags: string[][], content: string, extra: string[] = []) => {
      // Never publish a list built from nothing: that would wipe the real one.
      if (!me || !listsConfirmed) throw new Error('lists not loaded yet');
      const event = await publish({ kind, created_at: now(), tags, content }, extra);
      cacheEvents([event]);
      setLists((l) => (l && l.pubkey === me ? { ...l, [field]: event } : l));
    },
    [me, listsConfirmed, publish],
  );

  const setFollowing = useCallback(
    async (pubkey: string, follow: boolean) => {
      const base = current?.contacts?.tags ?? [];
      const others = base.filter((t) => !(t[0] === 'p' && t[1] === pubkey));
      await replaceList('contacts', 3, follow ? [...others, ['p', pubkey]] : others, current?.contacts?.content ?? '');
    },
    [current?.contacts, replaceList],
  );

  const setMuted = useCallback(
    async (pubkey: string, mute: boolean) => {
      // Public entries only; private (encrypted) entries in content are kept as they are.
      const base = current?.mutes?.tags ?? [];
      const others = base.filter((t) => !(t[0] === 'p' && t[1] === pubkey));
      await replaceList('mutes', 10000, mute ? [...others, ['p', pubkey]] : others, current?.mutes?.content ?? '');
    },
    [current?.mutes, replaceList],
  );

  const setBookmarked = useCallback(
    async (noteId: string, bookmarked: boolean) => {
      // Public entries only; private (encrypted) bookmarks in content are kept as they are.
      const base = current?.bookmarks?.tags ?? [];
      const others = base.filter((t) => !(t[0] === 'e' && t[1] === noteId));
      await replaceList('bookmarks', 10003, bookmarked ? [...others, ['e', noteId]] : others, current?.bookmarks?.content ?? '');
    },
    [current?.bookmarks, replaceList],
  );

  const setGroupSaved = useCallback(
    async (group: GroupRef, saved: boolean) => {
      // Keeps other tags (e.g. "r" relay hints) and encrypted entries as they are.
      const base = current?.groups?.tags ?? [];
      const key = groupKey(group);
      const others = base.filter((t) => !(t[0] === 'group' && t[1] && t[2] && groupKey({ id: t[1], relay: normalizeRelay(t[2]) ?? t[2] }) === key));
      await replaceList('groups', GROUP_LIST_KIND, saved ? [...others, groupListTag(group)] : others, current?.groups?.content ?? '');
    },
    [current?.groups, replaceList],
  );

  const saveRelays = useCallback(
    async (relays: RelayEntry[]) => {
      const tags = relays
        .filter((r) => r.read || r.write)
        .map((r) => (r.read && r.write ? ['r', r.url] : ['r', r.url, r.read ? 'read' : 'write']));
      // The relay list also goes to the indexers, so other clients find it.
      await replaceList('relays', 10002, tags, '', INDEXER_RELAYS);
    },
    [replaceList],
  );

  const value = useMemo(
    () => ({
      loaded,
      account,
      accounts: stored.accounts,
      canSign: !!(account?.secret || account?.nip55 || account?.bunker),
      hasKey: !!account?.secret,
      remoteSigner: !account?.secret && !!(account?.nip55 || account?.bunker),
      getSigner,
      follows,
      followsLoaded,
      followsKnown,
      muted,
      bookmarks,
      groups,
      relayList,
      readRelays,
      writeRelays,
      login,
      switchAccount,
      removeAccount,
      sign,
      publish,
      setFollowing,
      setMuted,
      setBookmarked,
      setGroupSaved,
      saveRelays,
    }),
    [loaded, account, stored.accounts, getSigner, follows, followsLoaded, followsKnown, muted, bookmarks, groups, relayList, readRelays, writeRelays, login, switchAccount, removeAccount, sign, publish, setFollowing, setMuted, setBookmarked, setGroupSaved, saveRelays],
  );
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountContextValue {
  const ctx = useContext(AccountContext);
  if (!ctx) throw new Error('useAccount must be used inside <AccountProvider>');
  return ctx;
}
