import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { NoteContent } from '@/components/NoteContent';
import { Button, ErrorText, Header, Input, Mono, Screen } from '@/components/ui';
import { shortAge } from '@/lib/time';
import { type DirectMessage, useMessages } from '@/nostr/dm';
import { setOpenChat } from '@/notify/open-chat';
import { shortNpub } from '@/nostr/keys';
import { displayName, useProfile } from '@/nostr/profiles';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';

function Bubble({ m }: { m: DirectMessage }) {
  const styles = useStyles();
  const { t, lang } = usePreferences();
  return (
    <View style={[styles.bubble, m.fromMe ? styles.mine : styles.theirs]}>
      <NoteContent content={m.content} />
      <Text style={styles.meta}>
        {shortAge(m.created_at, undefined, lang)}
        {m.legacy ? ` · ${t('dm.legacy')}` : ''}
      </Text>
    </View>
  );
}

/** One conversation: messages oldest to newest, input at the bottom. */
export default function Chat() {
  const styles = useStyles();
  const { t } = usePreferences();
  const { pubkey } = useLocalSearchParams<{ pubkey: string }>();
  const profile = useProfile(pubkey);
  const { activate, available, messagesWith, send, markRead } = useMessages();
  useEffect(activate, [activate]);
  // While the chat is open its messages are read, and need no notification.
  useEffect(() => {
    setOpenChat(pubkey);
    return () => setOpenChat(null);
  }, [pubkey]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = useRef<FlatList<DirectMessage>>(null);
  const messages = useMemo(() => messagesWith(pubkey).slice().reverse(), [messagesWith, pubkey]);
  useEffect(() => {
    markRead(pubkey);
  }, [markRead, pubkey, messages.length]);

  const submit = async () => {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    setError('');
    try {
      await send(pubkey, body);
      setText('');
    } catch (e) {
      setError(t('common.error', { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded={false}>
      <View style={styles.top}>
        <Header
          title={displayName(profile, shortNpub(pubkey))}
          right={
            <Pressable onPress={() => router.push({ pathname: '/profile/[pubkey]', params: { pubkey } })}>
              <Avatar pubkey={pubkey} size={30} />
            </Pressable>
          }
        />
        <Mono style={styles.privacy}>{t('dm.privacy')}</Mono>
      </View>
      {/* Inverted: newest at the bottom, the list starts there. */}
      <FlatList ref={list} inverted style={styles.fill} contentContainerStyle={styles.list} data={messages} keyExtractor={(m) => m.id} renderItem={({ item }) => <Bubble m={item} />} />
      {available ? (
        <View style={styles.compose}>
          <ErrorText>{error}</ErrorText>
          <View style={styles.row}>
            <View style={styles.fill}>
              <Input value={text} onChangeText={setText} placeholder={t('dm.placeholder')} multiline autoCapitalize="sentences" autoCorrect style={styles.input} />
            </View>
            <Button label={t('dm.send')} onPress={submit} loading={busy} disabled={!text.trim()} />
          </View>
        </View>
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    top: { paddingHorizontal: space.md },
    privacy: { color: colors.textFaint, fontSize: 10, paddingBottom: space.xs },
    fill: { flex: 1 },
    list: { padding: space.md, gap: space.sm },
    bubble: { maxWidth: '85%', padding: 10, borderRadius: 12, gap: 4 },
    mine: { alignSelf: 'flex-end', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.primary },
    theirs: { alignSelf: 'flex-start', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
    meta: { color: colors.textFaint, fontSize: 10, fontFamily: fonts.regular, alignSelf: 'flex-end' },
    compose: { paddingHorizontal: space.md, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    row: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
    input: { minHeight: 48, maxHeight: 140, fontFamily: undefined, fontSize: 15 },
  }),
);
