import { router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { GroupAvatar } from '@/components/GroupAvatar';
import { PullToRefresh, systemRefresh } from '@/components/PullToRefresh';
import { Button, Mono, Spinner } from '@/components/ui';
import { useAccount } from '@/nostr/account';
import { useGroupAuth } from '@/nostr/group-auth';
import { type GroupMeta, type GroupRef, groupKey, refreshGroupMetas, relayHost, useGroupMetas } from '@/nostr/groups';
import { usePreferences } from '@/preferences/PreferencesContext';
import { makeStyles, space } from '@/theme';

export function openGroup(ref: { relay: string; id: string }) {
  router.push({ pathname: '/group/[id]', params: { id: ref.id, relay: ref.relay } });
}

/** One group in a list: picture, name, relay and badges. */
export function GroupRow({ group, meta, depth = 0 }: { group: GroupRef; meta?: GroupMeta | null; depth?: number }) {
  const styles = useStyles();
  const { t } = usePreferences();
  const name = meta?.name ?? group.name ?? group.id;
  const badges = [meta?.isPrivate ? t('groups.private') : null, meta?.isClosed ? t('groups.closed') : null].filter(Boolean).join(' · ');
  return (
    <Pressable style={[styles.row, depth ? { paddingLeft: space.md + depth * 22 } : null]} onPress={() => openGroup(group)}>
      {depth ? <Text style={styles.hash}>#</Text> : <GroupAvatar id={group.id} name={name} picture={meta?.picture} />}
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {depth ? meta?.about ?? '' : [relayHost(group.relay), badges].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </Pressable>
  );
}

/** The Groups segment of the Chats tab: the account's groups (kind 10009). */
export function GroupList() {
  const styles = useStyles();
  const { t } = usePreferences();
  const { groups, followsLoaded } = useAccount();
  const onauth = useGroupAuth();
  const metas = useGroupMetas(groups, onauth);
  const refresh = () => refreshGroupMetas(groups, onauth);
  return (
    <PullToRefresh onRefresh={refresh}>
      <FlatList
        style={styles.fill}
        data={groups}
        refreshControl={systemRefresh(refresh)}
        keyExtractor={(g) => groupKey(g)}
        renderItem={({ item }) => <GroupRow group={item} meta={metas.get(groupKey(item))} />}
        ListEmptyComponent={followsLoaded ? <Mono style={styles.help}>{t('groups.empty')}</Mono> : <Spinner size={56} style={styles.loading} />}
        ListFooterComponent={
          <View style={styles.footer}>
            <Button label={t('groups.discover')} variant="secondary" onPress={() => router.push('/groups')} />
          </View>
        }
      />
    </PullToRefresh>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    loading: { paddingTop: 80 },
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18, padding: space.md },
    footer: { padding: space.md },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: 10 },
    hash: { color: colors.textFaint, fontSize: 22, width: 24, textAlign: 'center' },
    text: { flex: 1, gap: 2 },
    name: { color: colors.text, fontSize: 15, fontWeight: '700' },
    sub: { color: colors.textDim, fontSize: 13 },
  }),
);
