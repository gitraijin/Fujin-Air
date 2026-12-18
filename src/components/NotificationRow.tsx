import { router } from 'expo-router';
import type { NostrEvent } from 'nostr-tools/pure';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { bolt11Sats } from '@/lib/bolt11';
import { openNostrRef } from '@/lib/nostr-link';
import { shortAge } from '@/lib/time';
import { useAccount } from '@/nostr/account';
import { articleMeta, decodeAddressTag, encodeAddress, useAddress } from '@/nostr/address';
import { useEvent } from '@/nostr/feed';
import { shortNpub } from '@/nostr/keys';
import { displayName, useProfile } from '@/nostr/profiles';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';

import { Avatar } from './Avatar';
import { NoteCard } from './NoteCard';

/** Who sent a zap: the pubkey of the zap request inside the receipt. */
function zapSender(event: NostrEvent): string {
  try {
    const desc = event.tags.find((t) => t[0] === 'description')?.[1];
    const req = desc ? (JSON.parse(desc) as { pubkey?: string }) : null;
    if (req?.pubkey && /^[0-9a-f]{64}$/.test(req.pubkey)) return req.pubkey;
  } catch {
    /* fall through */
  }
  return event.tags.find((t) => t[0] === 'P')?.[1] ?? event.pubkey;
}

/** One notification: replies and mentions as full notes, comments with their article, reactions/reposts/zaps compact. */
export function NotificationRow({ event }: { event: NostrEvent }) {
  if (event.kind === 1) return <NoteCard event={event} />;
  if (event.kind === 1111) return <Comment event={event} />;
  return <Compact event={event} />;
}

/**
 * A NIP-22 comment on something of mine (an article, or an answer to my
 * comment): which article it belongs to, then the comment. Tapping the
 * article line, or answering, opens the article: only there an answer
 * becomes a proper comment in the conversation.
 */
function Comment({ event }: { event: NostrEvent }) {
  const styles = useStyles();
  const { t } = usePreferences();
  const { readRelays } = useAccount();
  // The root article: the upper-case A tag ("kind:pubkey:name") and its relay hint.
  const rootValue = event.tags.find((tag) => tag[0] === 'A')?.[1];
  const rootRelay = event.tags.find((tag) => tag[0] === 'A')?.[2];
  const address = useMemo(() => (rootValue ? decodeAddressTag(rootValue, rootRelay) : null), [rootValue, rootRelay]);
  const article = useAddress(address, readRelays);
  const title = article ? articleMeta(article).title : '…';
  const open = address ? () => openNostrRef(encodeAddress(address)) : undefined;
  return (
    <View>
      {open ? (
        <Pressable onPress={open} style={styles.commentOn}>
          <Text style={styles.commentOnText} numberOfLines={1}>
            {`💬 ${t('notif.commentOn', { title })}`}
          </Text>
        </Pressable>
      ) : null}
      <NoteCard event={event} onReply={open} />
    </View>
  );
}

function Compact({ event }: { event: NostrEvent }) {
  const styles = useStyles();
  const { t, lang } = usePreferences();
  const { readRelays } = useAccount();
  const who = event.kind === 9735 ? zapSender(event) : event.pubkey;
  const profile = useProfile(who);
  const name = displayName(profile, shortNpub(who));
  const targetId = event.tags.filter((x) => x[0] === 'e').pop()?.[1];
  const target = useEvent(targetId, readRelays);

  let icon = '♥';
  let text = t('notif.liked', { name });
  if (event.kind === 6) {
    icon = '⟳';
    text = t('notif.reposted', { name });
  } else if (event.kind === 9735) {
    icon = '⚡';
    const invoice = event.tags.find((x) => x[0] === 'bolt11')?.[1] ?? '';
    text = t('notif.zapped', { name, amount: (bolt11Sats(invoice) ?? 0).toLocaleString(lang) });
  } else if (event.kind === 7 && event.content && event.content !== '+') {
    icon = event.content.length <= 2 ? event.content : '♥';
  }

  // The person (picture or name) opens their profile, the rest of the row the note.
  const openProfile = () => router.push({ pathname: '/profile/[pubkey]', params: { pubkey: who } });
  const at = text.indexOf(name);

  return (
    <Pressable
      style={styles.row}
      onPress={() => targetId && router.push({ pathname: '/note/[id]', params: { id: targetId } })}>
      <Text style={[styles.icon, event.kind === 9735 && styles.zap]}>{icon}</Text>
      <View style={styles.main}>
        <View style={styles.head}>
          <Pressable onPress={openProfile} hitSlop={8} accessibilityRole="link" accessibilityLabel={name}>
            <Avatar pubkey={who} size={28} />
          </Pressable>
          <Text style={styles.text} numberOfLines={2}>
            {at < 0 ? (
              text
            ) : (
              <>
                {text.slice(0, at)}
                <Text style={styles.name} onPress={openProfile}>
                  {name}
                </Text>
                {text.slice(at + name.length)}
              </>
            )}
          </Text>
          <Text style={styles.age}>{shortAge(event.created_at, undefined, lang)}</Text>
        </View>
        {target ? (
          <Text style={styles.snippet} numberOfLines={2}>
            {target.content}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      gap: 12,
      paddingHorizontal: space.md,
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    icon: { width: 42, textAlign: 'center', fontSize: 20, color: colors.primary },
    zap: { color: '#FFB000' },
    main: { flex: 1, gap: 6 },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    text: { flex: 1, color: colors.text, fontSize: 14 },
    name: { fontFamily: fonts.bold },
    age: { color: colors.textFaint, fontSize: 12 },
    snippet: { color: colors.textDim, fontSize: 13 },
    commentOn: { paddingHorizontal: space.md, paddingTop: 12 },
    commentOnText: { color: colors.primary, fontSize: 13 },
  }),
);
