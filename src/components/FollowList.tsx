import { router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { useAccount } from '@/nostr/account';
import { shortNpub } from '@/nostr/keys';
import { useFollowerList, useFollowingList } from '@/nostr/profile-extras';
import { displayName, useProfile } from '@/nostr/profiles';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';

import { Header, Mono, Screen, Spinner } from './ui';

export type FollowKind = 'following' | 'followers';

/** One account in the list; tapping opens its profile. */
function FollowRow({ pubkey, followed }: { pubkey: string; followed: boolean }) {
  const styles = useStyles();
  const { t } = usePreferences();
  const profile = useProfile(pubkey);
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      onPress={() => router.push({ pathname: '/profile/[pubkey]', params: { pubkey } })}
      accessibilityRole="link">
      <Avatar pubkey={pubkey} size={40} />
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={1}>
          {displayName(profile, shortNpub(pubkey))}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {shortNpub(pubkey)}
        </Text>
      </View>
      {followed ? <Text style={styles.back}>{t('profile.following')}</Text> : null}
    </Pressable>
  );
}

/** Who follows who: the contact lists (kind 3) behind the profile's numbers. */
export function FollowList({ pubkey, kind }: { pubkey: string | undefined; kind: FollowKind }) {
  const styles = useStyles();
  const { t } = usePreferences();
  const { follows } = useAccount();
  const profile = useProfile(pubkey);
  const followingList = useFollowingList(kind === 'following' ? pubkey : undefined);
  const followerList = useFollowerList(kind === 'followers' ? pubkey : undefined);
  const list = kind === 'following' ? followingList : followerList;
  const title = t(kind === 'following' ? 'follows.followingTitle' : 'follows.followersTitle', {
    name: pubkey ? displayName(profile, shortNpub(pubkey)) : '',
  });
  return (
    <Screen padded={false}>
      <Header title={title} busy={list === undefined} />
      {list === undefined ? (
        <Spinner size={56} />
      ) : list.length === 0 ? (
        <View style={styles.empty}>
          <Mono style={styles.help}>{t('follows.empty')}</Mono>
        </View>
      ) : (
        <FlatList
          style={styles.fill}
          data={list}
          keyExtractor={(k) => k}
          renderItem={({ item }) => <FollowRow pubkey={item} followed={follows.includes(item)} />}
          contentContainerStyle={list.length < 6 ? styles.grow : undefined}
        />
      )}
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    grow: { flexGrow: 1 },
    empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.md },
    help: { color: colors.textDim, fontSize: 13, textAlign: 'center' },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: 10 },
    rowPressed: { backgroundColor: colors.bg },
    text: { flex: 1, gap: 2 },
    name: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
    sub: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 13 },
    back: { color: colors.primary, fontFamily: fonts.medium, fontSize: 12 },
  }),
);
