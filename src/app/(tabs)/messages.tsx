import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { GroupList } from '@/components/GroupList';
import { PullToRefresh, systemRefresh } from '@/components/PullToRefresh';
import { Button, Header, Mono, Screen, Segmented, Spinner } from '@/components/ui';
import { shortAge } from '@/lib/time';
import { useAccount } from '@/nostr/account';
import { type Conversation, previewOf, useMessages } from '@/nostr/dm';
import { useGroupAuth } from '@/nostr/group-auth';
import { refreshGroupMetas } from '@/nostr/groups';
import { connectPhoneSigner, phoneSignerApps } from '@/nostr/signer';
import { shortNpub } from '@/nostr/keys';
import { displayName, useProfile } from '@/nostr/profiles';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';

function Row({ c }: { c: Conversation }) {
  const styles = useStyles();
  const { lang } = usePreferences();
  const profile = useProfile(c.peer);
  return (
    <Pressable style={styles.row} onPress={() => router.push({ pathname: '/chat/[pubkey]', params: { pubkey: c.peer } })}>
      <Avatar pubkey={c.peer} size={46} />
      <View style={styles.text}>
        <View style={styles.head}>
          <Text style={styles.name} numberOfLines={1}>
            {displayName(profile, shortNpub(c.peer))}
          </Text>
          <Text style={[styles.age, c.unread > 0 && styles.ageNew]}>{shortAge(c.last.created_at, undefined, lang)}</Text>
        </View>
        <View style={styles.head}>
          <Text style={[styles.preview, c.unread > 0 && styles.previewNew]} numberOfLines={1}>
            {(c.last.fromMe ? '↗ ' : '') + previewOf(c.last)}
          </Text>
          {c.unread > 0 ? <Text style={styles.badge}>{c.unread}</Text> : null}
        </View>
      </View>
    </Pressable>
  );
}

/** Chats tab: direct messages (NIP-17) and groups (NIP-29). */
export default function Messages() {
  const styles = useStyles();
  const { t } = usePreferences();
  const { available, refresh } = useMessages();
  const { groups } = useAccount();
  const onauth = useGroupAuth();
  const refreshGroups = () => refreshGroupMetas(groups, onauth);
  const [mode, setMode] = useState<'direct' | 'groups'>('direct');
  return (
    <Screen padded={false}>
      <View style={styles.top}>
        <Header title={t('dm.title')} back={false} />
      </View>
      {/* Around all below the title: a pull may also start above the list. */}
      <PullToRefresh onRefresh={mode === 'direct' ? refresh : refreshGroups} active={mode === 'groups' || available}>
        <View style={styles.top}>
          <Segmented
            options={[
              { value: 'direct', label: t('groups.segmentDirect') },
              { value: 'groups', label: t('groups.segmentGroups') },
            ]}
            value={mode}
            onChange={setMode}
          />
        </View>
        {mode === 'direct' ? <Direct /> : <GroupList refresh={refreshGroups} />}
      </PullToRefresh>
    </Screen>
  );
}

/**
 * The signer app did not answer or refused: say so, offer a retry, and (when
 * the account still goes through a bunker) the signer app on this phone.
 */
function SignerProblemBox() {
  const styles = useStyles();
  const { t } = usePreferences();
  const { signerProblem, retry } = useMessages();
  const { account, login } = useAccount();
  const [apps] = useState(phoneSignerApps);
  const [error, setError] = useState('');
  if (!signerProblem || !account) return null;
  const switchToPhone = async (pkg: string) => {
    setError('');
    try {
      const next = await connectPhoneSigner(pkg);
      if (next.pubkey !== account.pubkey) return setError(t('dm.phoneSignerOther'));
      await login(next);
      retry();
    } catch {
      setError(t('onboarding.phoneSignerFail'));
    }
  };
  return (
    <View style={styles.problem}>
      <Mono style={styles.problemText}>{t(signerProblem === 'timeout' ? 'dm.signerTimeout' : 'dm.signerRejected')}</Mono>
      {!account.nip55
        ? apps.map((app) => <Button key={app.package} label={t('onboarding.phoneSigner', { name: app.label })} onPress={() => switchToPhone(app.package)} />)
        : null}
      <Button label={t('dm.retry')} variant="secondary" onPress={retry} />
      {error ? <Mono style={styles.problemText}>{error}</Mono> : null}
    </View>
  );
}

/** Known (people you follow or wrote to) or new requests (everyone else), as Amethyst splits them. */
function Tabs({ value, onChange }: { value: 'known' | 'requests'; onChange: (v: 'known' | 'requests') => void }) {
  const styles = useStyles();
  const { t } = usePreferences();
  const { unread } = useMessages();
  const tab = (v: 'known' | 'requests', label: string, count: number) => (
    <Pressable style={styles.tab} onPress={() => onChange(v)} accessibilityRole="tab" accessibilityState={{ selected: value === v }}>
      <View style={styles.tabInner}>
        <Text style={[styles.tabText, value === v && styles.tabTextOn]}>{label}</Text>
        {count ? <Text style={styles.badge}>{count}</Text> : null}
      </View>
      <View style={[styles.tabLine, value === v && styles.tabLineOn]} />
    </Pressable>
  );
  return (
    <View style={styles.tabs}>
      {tab('known', t('dm.known'), unread.known)}
      {tab('requests', t('dm.requests'), unread.requests)}
    </View>
  );
}

function Direct() {
  const styles = useStyles();
  const { t } = usePreferences();
  const { activate, available, loading, conversations, inbox, setupInbox, signerProblem, refresh } = useMessages();
  useEffect(activate, [activate]);
  const [which, setWhich] = useState<'known' | 'requests'>('known');
  const shown = conversations.filter((c) => (which === 'known') === c.known);

  return (
    <>
      <View style={styles.top}>
        {!available ? <Mono style={styles.help}>{t('dm.readonly')}</Mono> : null}
        <SignerProblemBox />
        {available && !loading && !inbox.length ? (
          <View style={styles.setup}>
            <Mono style={styles.help}>{t('dm.noInbox')}</Mono>
            <Button label={t('dm.setupInbox')} variant="secondary" onPress={() => setupInbox().catch(() => {})} />
          </View>
        ) : null}
      </View>
      {available && !signerProblem ? <Tabs value={which} onChange={setWhich} /> : null}
      <FlatList
        style={styles.fill}
        data={shown}
        refreshControl={systemRefresh(refresh)}
        keyExtractor={(c) => c.peer}
        renderItem={({ item }) => <Row c={item} />}
        ListEmptyComponent={
          available && !signerProblem ? (
            loading ? (
              <Spinner size={56} style={styles.loading} />
            ) : (
              <Mono style={styles.help}>{t(which === 'known' ? 'dm.empty' : 'dm.noRequests')}</Mono>
            )
          ) : undefined
        }
      />
    </>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    top: { paddingHorizontal: space.md, gap: space.sm, paddingBottom: space.xs },
    fill: { flex: 1 },
    loading: { paddingTop: 80 },
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18, padding: space.md },
    setup: { gap: space.sm, paddingBottom: space.sm },
    problem: { gap: space.sm, padding: space.md, borderRadius: 16, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
    problemText: { color: colors.text, fontSize: 13, lineHeight: 19 },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: 10 },
    text: { flex: 1, gap: 2 },
    head: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
    name: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700' },
    age: { color: colors.textFaint, fontSize: 12, fontFamily: fonts.regular },
    preview: { flex: 1, color: colors.textDim, fontSize: 14 },
    previewNew: { color: colors.text, fontWeight: '600' },
    ageNew: { color: colors.primary },
    badge: {
      minWidth: 20,
      paddingHorizontal: 6,
      borderRadius: 10,
      overflow: 'hidden',
      backgroundColor: colors.primary,
      color: colors.onPrimary,
      fontSize: 12,
      fontFamily: fonts.bold,
      textAlign: 'center',
      lineHeight: 20,
    },
    tabs: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: space.xs },
    tab: { flex: 1, alignItems: 'center' },
    tabInner: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 10 },
    tabText: { color: colors.textDim, fontFamily: fonts.medium, fontSize: 15 },
    tabTextOn: { color: colors.text },
    tabLine: { height: 3, width: 72, borderRadius: 2, backgroundColor: 'transparent' },
    tabLineOn: { backgroundColor: colors.primary },
  }),
);
