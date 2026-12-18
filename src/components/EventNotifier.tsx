import type { NostrEvent } from 'nostr-tools';
import { useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';

import { FujinBackground } from '../../modules/fujin-background';
import { bolt11Sats } from '@/lib/bolt11';
import { useAccount } from '@/nostr/account';
import { previewOf, useMessages } from '@/nostr/dm';
import { shortNpub } from '@/nostr/keys';
import { pool, uniq } from '@/nostr/pool';
import { displayName, getProfile, requestProfile } from '@/nostr/profiles';
import { BOOTSTRAP_RELAYS } from '@/nostr/relays';
import { isChatOpen } from '@/notify/open-chat';
import { getNotify, useNotify } from '@/notify/settings';
import { usePreferences } from '@/preferences/PreferencesContext';

/** A notification id from an event id (the ongoing connection notification is 7071). */
function idFor(eventId: string): number {
  const n = parseInt(eventId.slice(0, 7), 16);
  return Number.isFinite(n) && n !== 7071 ? n : 7072;
}

/** The name to show; waits a moment for a profile not loaded yet. */
async function nameOf(pubkey: string): Promise<string> {
  let profile = getProfile(pubkey);
  if (!profile) {
    requestProfile(pubkey);
    for (let i = 0; i < 10 && !profile; i++) {
      await new Promise((r) => setTimeout(r, 250));
      profile = getProfile(pubkey);
    }
  }
  return displayName(profile, shortNpub(pubkey));
}

/** The sender of a zap: the zap request inside the receipt. */
function zapSender(event: NostrEvent): string {
  try {
    const request = JSON.parse(event.tags.find((x) => x[0] === 'description')?.[1] ?? '') as { pubkey?: string };
    return request.pubkey ?? event.pubkey;
  } catch {
    return event.pubkey;
  }
}

/** Note text for a notification: nostr: links shortened, one paragraph, not too long. */
function snippet(text: string): string {
  const flat = text.replace(/nostr:(npub|nprofile|note|nevent|naddr)1[0-9a-z]+/g, '…').replace(/\s+/g, ' ').trim();
  return flat.length > 240 ? `${flat.slice(0, 239)}…` : flat;
}

/**
 * System notifications while Fujin Air is in the background (it stays
 * connected there, see BackgroundService): new private messages, and the
 * replies, zaps, reactions and reposts chosen in the settings. In the app the
 * notices tab and the chat list show them instead. Renders nothing.
 */
export function EventNotifier() {
  const { t, lang } = usePreferences();
  const { account, readRelays, muted } = useAccount();
  const me = account?.pubkey;
  const { onIncoming } = useMessages();
  const prefs = useNotify();
  const mutedRef = useRef(muted);
  useEffect(() => {
    mutedRef.current = muted;
  });

  const show = (id: number, channel: string, channelName: string, title: string, text: string, url: string) => {
    try {
      FujinBackground?.notify(id, channel, channelName, title, text, url);
    } catch {
      // notifications off or not allowed: nothing to do
    }
  };

  // Private messages.
  useEffect(
    () =>
      onIncoming((m, known) => {
        // In the foreground the chat list and notices show it; in the background every chat notifies.
        if (AppState.currentState === 'active' || isChatOpen(m.peer) || mutedRef.current.includes(m.peer)) return;
        const p = getNotify();
        if (known ? !p.dm : !p.dmRequests) return;
        nameOf(m.peer).then((name) =>
          show(
            idFor(m.id),
            known ? 'fujin_dm' : 'fujin_dm_requests',
            t(known ? 'notify.channelDm' : 'notify.channelRequests'),
            known ? name : t('notify.requestFrom', { name }),
            p.showText ? snippet(previewOf(m)) : t('notify.dmHidden'),
            `fujin:///chat/${m.peer}`,
          ),
        );
      }),
    [onIncoming, t],
  );

  // Replies and mentions, zaps, reactions, reposts.
  const kinds = useMemo(
    () => [...(prefs.replies ? [1, 1111] : []), ...(prefs.reposts ? [6] : []), ...(prefs.reactions ? [7] : []), ...(prefs.zaps ? [9735] : [])],
    [prefs.replies, prefs.reposts, prefs.reactions, prefs.zaps],
  );
  const relayKey = useMemo(() => uniq([...readRelays, ...BOOTSTRAP_RELAYS]).slice(0, 10).join(','), [readRelays]);
  useEffect(() => {
    if (!me || !kinds.length || !FujinBackground) return;
    const seen = new Set<string>();
    const since = Math.floor(Date.now() / 1000);
    const sub = pool.subscribeMany(relayKey.split(','), { kinds, '#p': [me], since }, {
      onevent(e) {
        if (seen.has(e.id) || e.created_at < since - 60) return;
        seen.add(e.id);
        const who = e.kind === 9735 ? zapSender(e) : e.pubkey;
        if (who === me || AppState.currentState === 'active' || mutedRef.current.includes(who)) return;
        const target = e.tags.filter((x) => x[0] === 'e').pop()?.[1];
        nameOf(who).then((name) => {
          if (e.kind === 1 || e.kind === 1111) {
            const reply = e.tags.some((x) => x[0] === 'e' || x[0] === 'E');
            show(idFor(e.id), 'fujin_replies', t('notify.channelReplies'), t(reply ? 'notify.replied' : 'notify.mentioned', { name }), snippet(e.content), `fujin:///note/${e.id}`);
          } else if (e.kind === 9735) {
            const sats = bolt11Sats(e.tags.find((x) => x[0] === 'bolt11')?.[1] ?? '') ?? 0;
            show(idFor(e.id), 'fujin_zaps', t('notify.channelZaps'), `⚡ ${t('notif.zapped', { name, amount: sats.toLocaleString(lang) })}`, '', target ? `fujin:///note/${target}` : 'fujin:///');
          } else if (e.kind === 7) {
            const emoji = e.content && e.content !== '+' && e.content.length <= 4 ? e.content : '♥';
            show(idFor(e.id), 'fujin_reactions', t('notify.channelReactions'), `${emoji} ${t('notif.liked', { name })}`, '', target ? `fujin:///note/${target}` : 'fujin:///');
          } else if (e.kind === 6) {
            show(idFor(e.id), 'fujin_reposts', t('notify.channelReposts'), `⟳ ${t('notif.reposted', { name })}`, '', target ? `fujin:///note/${target}` : 'fujin:///');
          }
        });
      },
    });
    return () => sub.close();
  }, [me, kinds, relayKey, t, lang]);

  return null;
}
