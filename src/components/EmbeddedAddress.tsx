import { Pressable, StyleSheet, Text, View } from 'react-native';

import { NetImage as Image } from '@/components/NetImage';
import { openNostrRef } from '@/lib/nostr-link';
import { shortAge } from '@/lib/time';
import { type Address, articleMeta, CALENDAR_KINDS, encodeAddress, eventWhen, kindLabel, useAddress } from '@/nostr/address';
import { useAccount } from '@/nostr/account';
import { shortNpub } from '@/nostr/keys';
import { displayName, useProfile } from '@/nostr/profiles';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';

import { Avatar } from './Avatar';

/**
 * A linked addressable event (nostr:naddr) as a card: picture, kind, title,
 * date (calendar events), summary and author. Tap opens it: live streams in
 * their own screen, everything else in the address screen.
 */
export function EmbeddedAddress({ address }: { address: Address }) {
  const styles = useStyles();
  const { t, lang } = usePreferences();
  const { readRelays } = useAccount();
  const event = useAddress(address, readRelays);
  const author = useProfile(address.pubkey);
  const name = displayName(author, shortNpub(address.pubkey));
  const meta = event ? articleMeta(event) : null;
  const { key, kind } = kindLabel(address.kind);
  const label = t(key, { kind });
  // Calendar events: the date says more than a summary.
  const when = event && CALENDAR_KINDS.has(event.kind) ? eventWhen(event, lang) : null;

  return (
    <Pressable style={styles.card} onPress={() => openNostrRef(encodeAddress(address))}>
      {meta?.image ? <Image source={{ uri: meta.image }} style={styles.image} contentFit="cover" cachePolicy="memory-disk" /> : null}
      <View style={styles.body}>
        <Text style={styles.label}>{label}</Text>
        {event ? (
          <>
            <Text style={styles.title} numberOfLines={3}>
              {meta?.title || address.identifier}
            </Text>
            {when ? <Text style={styles.when}>{when}</Text> : null}
            {meta?.summary ? (
              <Text style={styles.summary} numberOfLines={3}>
                {meta.summary}
              </Text>
            ) : null}
          </>
        ) : (
          <Text style={styles.summary}>{event === null ? t('article.notFound') : t('common.loading')}</Text>
        )}
        <View style={styles.head}>
          <Avatar pubkey={address.pubkey} size={18} />
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          {meta ? <Text style={styles.age}>{shortAge(meta.publishedAt, undefined, lang)}</Text> : null}
        </View>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    card: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.surface },
    image: { width: '100%', aspectRatio: 1.91 },
    body: { padding: space.sm + 2, gap: 4 },
    label: { color: colors.primary, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase' },
    title: { color: colors.text, fontFamily: fonts.bold, fontSize: 16, lineHeight: 21 },
    when: { color: colors.text, fontFamily: fonts.medium, fontSize: 13 },
    summary: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 2 },
    name: { flexShrink: 1, color: colors.text, fontFamily: fonts.medium, fontSize: 12 },
    age: { color: colors.textFaint, fontSize: 12 },
  }),
);
