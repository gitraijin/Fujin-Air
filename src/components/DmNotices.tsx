import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { shortAge } from '@/lib/time';
import { type Conversation, previewOf, useMessages } from '@/nostr/dm';
import { shortNpub } from '@/nostr/keys';
import { displayName, useProfile } from '@/nostr/profiles';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';

/** Private messages of the last days are notices too. */
const WITHIN_DAYS = 14;
const MAX_SHOWN = 5;

function Envelope({ color }: { color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M3.5 6.5 H20.5 V18 H3.5 Z M4 7 L12 13 L20 7" />
    </Svg>
  );
}

function Lock({ color }: { color: string }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M6 11 H18 V20 H6 Z M8.5 11 V8 C8.5 6 10 4.5 12 4.5 C14 4.5 15.5 6 15.5 8 V11" />
    </Svg>
  );
}

function Notice({ c }: { c: Conversation }) {
  const styles = useStyles();
  const { t, lang } = usePreferences();
  const { colors } = useTheme();
  const profile = useProfile(c.peer);
  const m = c.lastIn!;
  return (
    <Pressable style={styles.row} onPress={() => router.push({ pathname: '/chat/[pubkey]', params: { pubkey: c.peer } })}>
      <Envelope color={colors.primary} />
      <View style={styles.main}>
        <View style={styles.head}>
          <Text style={styles.name} numberOfLines={1}>
            {displayName(profile, shortNpub(c.peer))}
          </Text>
          {!c.known ? <Text style={styles.request}>{t('dm.request')}</Text> : null}
          <Lock color={colors.textDim} />
          <Text style={[styles.age, c.unread > 0 && styles.ageNew]}>{shortAge(m.created_at, undefined, lang)}</Text>
          {c.unread > 0 ? <View style={styles.dot} /> : null}
        </View>
        <Text style={[styles.text, c.unread > 0 && styles.textNew]} numberOfLines={3}>
          {previewOf(m)}
        </Text>
      </View>
    </Pressable>
  );
}

/**
 * Above the notices: private messages that came in lately, newest first, one
 * per person (like Amethyst shows them among the notices). A tap opens the chat.
 */
export function DmNotices() {
  const styles = useStyles();
  const { conversations } = useMessages();
  const [since] = useState(() => Date.now() / 1000 - WITHIN_DAYS * 86400);
  const recent = conversations
    .filter((c) => c.lastIn && c.lastIn.created_at > since)
    .sort((a, b) => b.lastIn!.created_at - a.lastIn!.created_at)
    .slice(0, MAX_SHOWN);
  if (!recent.length) return null;
  return (
    <View style={styles.wrap}>
      {recent.map((c) => (
        <Notice key={c.peer} c={c} />
      ))}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    wrap: { borderBottomWidth: 1, borderBottomColor: colors.border },
    row: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.md, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    main: { flex: 1, gap: 4 },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    name: { flexShrink: 1, color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
    request: { color: colors.accent, fontFamily: fonts.medium, fontSize: 12, borderWidth: 1, borderColor: colors.accent, borderRadius: 8, paddingHorizontal: 6 },
    age: { marginLeft: 'auto', color: colors.textFaint, fontFamily: fonts.regular, fontSize: 12 },
    ageNew: { color: colors.primary },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
    text: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 },
    textNew: { color: colors.text },
  }),
);
