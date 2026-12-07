import { router, useLocalSearchParams } from 'expo-router';
import * as nip19 from 'nostr-tools/nip19';
import type { NostrEvent } from 'nostr-tools/pure';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { cachedLive } from '@/components/live-cache';
import { LiveBlock } from '@/components/MediaBlocks';
import { Header, Input, Mono, Screen } from '@/components/ui';
import { ZapSheet } from '@/components/ZapSheet';
import { useKeyboardVisible } from '@/lib/keyboard';
import { useAccount } from '@/nostr/account';
import { type LiveStream, parseLive } from '@/nostr/discover';
import { shortNpub } from '@/nostr/keys';
import { pool, uniq } from '@/nostr/pool';
import { displayName, useProfile } from '@/nostr/profiles';
import { LIVE_RELAYS } from '@/nostr/relays';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';
import { canZap } from '@/zap/zap';

const nowSeconds = () => Math.floor(Date.now() / 1000);

function ChatLine({ event }: { event: NostrEvent }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const profile = useProfile(event.pubkey);
  return (
    <View style={styles.chatLine}>
      <Avatar pubkey={event.pubkey} size={22} />
      <Text style={styles.chatText}>
        <Text style={[styles.chatName, { color: colors.primary }]}>{displayName(profile, shortNpub(event.pubkey))} </Text>
        {event.content}
      </Text>
    </View>
  );
}

/** A live stream (NIP-53): the video, who hosts it, a zap button and the live chat (kind 1311). */
export default function LiveScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = usePreferences();
  const { naddr } = useLocalSearchParams<{ naddr: string }>();
  const { canSign, publish, readRelays } = useAccount();
  const pointer = useMemo(() => {
    try {
      const d = nip19.decode(naddr);
      return d.type === 'naddr' ? d.data : null;
    } catch {
      return null;
    }
  }, [naddr]);
  const address = pointer ? `${pointer.kind}:${pointer.pubkey}:${pointer.identifier}` : '';
  const relays = useMemo(() => uniq([...(pointer?.relays ?? []), ...LIVE_RELAYS, ...readRelays.slice(0, 3)]), [pointer, readRelays]);
  const [stream, setStream] = useState<LiveStream | null>(() => (address ? (cachedLive(address) ?? null) : null));
  const [chat, setChat] = useState<NostrEvent[]>([]);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [zapping, setZapping] = useState(false);
  const host = useProfile(stream?.host);

  // The stream event (title, status, viewers change while live) and its chat.
  useEffect(() => {
    if (!pointer) return;
    const sub = pool.subscribeMany(relays, { kinds: [30311], authors: [pointer.pubkey], '#d': [pointer.identifier] }, {
      onevent(e) {
        const s = parseLive(e);
        if (s) setStream((old) => (!old || e.created_at >= old.event.created_at ? s : old));
      },
    });
    const chatSub = pool.subscribeMany(relays, { kinds: [1311], '#a': [address], limit: 150 }, {
      onevent(e) {
        setChat((list) => (list.some((x) => x.id === e.id) ? list : [e, ...list].sort((a, b) => b.created_at - a.created_at).slice(0, 300)));
      },
    });
    return () => {
      sub.close();
      chatSub.close();
    };
  }, [pointer, address, relays]);

  const send = async () => {
    const text = message.trim();
    if (!text) return;
    setSending(true);
    try {
      await publish({ kind: 1311, created_at: nowSeconds(), content: text, tags: [['a', address, LIVE_RELAYS[0], 'root']] }, LIVE_RELAYS);
      setMessage('');
    } finally {
      setSending(false);
    }
  };

  // With the keyboard up the video, host card and input no longer fit: drop the
  // host card and chat label so the input stays above the keyboard.
  const typing = useKeyboardVisible();

  if (!pointer) return null;
  return (
    <Screen padded={false}>
      <View style={styles.top}>
        <Header title={stream?.title ?? t('discover.live')} />
      </View>
      {stream?.stream ? (
        <LiveBlock
          track={{ url: stream.stream, title: stream.title || displayName(host, shortNpub(stream.host)), poster: stream.image ?? undefined, naddr: naddr }}
          label={stream.status === 'live' ? `● ${t('discover.live')}` : t('discover.planned')}
        />
      ) : (
        <View style={styles.noStream}>
          <Text style={styles.meta}>{stream ? t('discover.noStream') : '…'}</Text>
        </View>
      )}
      {stream && !typing ? (
        <View style={styles.info}>
          <Pressable style={styles.hostRow} onPress={() => router.push({ pathname: '/profile/[pubkey]', params: { pubkey: stream.host } })}>
            <Avatar pubkey={stream.host} size={40} />
            <View style={styles.grow}>
              <Text style={styles.title} numberOfLines={2}>
                {stream.title}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {displayName(host, shortNpub(stream.host))}
                {stream.viewers !== null ? ` · 👁 ${stream.viewers}` : ''}
              </Text>
            </View>
            {canSign && canZap(host) ? (
              <Pressable style={styles.zap} onPress={() => setZapping(true)} accessibilityLabel={t('zap.button')}>
                <Text style={styles.zapText}>⚡</Text>
              </Pressable>
            ) : null}
          </Pressable>
          {stream.summary ? (
            <Text style={styles.summary} numberOfLines={3}>
              {stream.summary}
            </Text>
          ) : null}
        </View>
      ) : null}
      {typing ? null : <Mono style={styles.chatHead}>{t('discover.chat')}</Mono>}
      <FlatList
        style={styles.grow}
        inverted
        data={chat}
        keyExtractor={(e) => e.id}
        contentContainerStyle={styles.chatList}
        renderItem={({ item }) => <ChatLine event={item} />}
        ListEmptyComponent={<Text style={[styles.meta, styles.center]}>{t('discover.chatEmpty')}</Text>}
      />
      {canSign ? (
        <View style={styles.inputRow}>
          <View style={styles.grow}>
            <Input value={message} onChangeText={setMessage} placeholder={t('discover.chatPlaceholder')} onSubmitEditing={send} returnKeyType="send" maxLength={500} />
          </View>
          <Pressable style={[styles.send, { backgroundColor: colors.primary }]} onPress={send} disabled={sending || !message.trim()}>
            <Text style={[styles.sendText, { color: colors.onPrimary }]}>{sending ? '…' : '↑'}</Text>
          </Pressable>
        </View>
      ) : null}
      {zapping && stream ? (
        <ZapSheet
          recipient={stream.host}
          // Zap the stream itself only when the host signed it; services sign for others.
          event={stream.event.pubkey === stream.host ? stream.event : undefined}
          onClose={() => setZapping(false)}
        />
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    top: { paddingHorizontal: space.md },
    grow: { flex: 1 },
    noStream: { aspectRatio: 16 / 9, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
    info: { padding: space.md, gap: space.sm },
    hostRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 2 },
    title: { color: colors.text, fontFamily: fonts.bold, fontSize: 16 },
    meta: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12 },
    summary: { color: colors.text, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
    zap: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFB00022', alignItems: 'center', justifyContent: 'center' },
    zapText: { fontSize: 22 },
    chatHead: { paddingHorizontal: space.md, color: colors.textDim, fontSize: 12 },
    chatList: { paddingHorizontal: space.md, paddingVertical: space.sm, gap: 6 },
    chatLine: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
    chatText: { color: colors.text, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19, flex: 1 },
    chatName: { fontFamily: fonts.bold },
    center: { textAlign: 'center', padding: space.md },
    inputRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center', paddingHorizontal: space.md, paddingBottom: space.sm },
    send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    sendText: { fontSize: 20, fontFamily: fonts.bold },
  }),
);
