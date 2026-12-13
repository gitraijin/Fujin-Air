import { router } from 'expo-router';
import type { NostrEvent } from 'nostr-tools/pure';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAccount } from '@/nostr/account';
import { uniq } from '@/nostr/pool';
import { BOOTSTRAP_RELAYS } from '@/nostr/relays';
import { compact, isEmojiReaction, recordReaction, refreshStats, useNoteStats } from '@/nostr/stats';
import { useProfile } from '@/nostr/profiles';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';
import { useWallet } from '@/zap/wallet';
import { canZap, requestZapInvoice } from '@/zap/zap';

import { burst, openReactionPicker, zapBurst } from './ReactionLayer';
import { EmojiTicker } from './EmojiTicker';
import { ZapSheet } from './ZapSheet';

/**
 * Reply, repost/quote, react (long press: emoji) and zap, with counts.
 * `small`: the tighter row inside a quoted note's card.
 */
export function NoteActions({ note, onReply, small = false }: { note: NostrEvent; onReply?: (note: NostrEvent) => void; small?: boolean }) {
  const styles = useStyles();
  const { t, reactions, defaultReaction } = usePreferences();
  const likeRef = useRef<ComponentRef<typeof View>>(null);
  const zapRef = useRef<ComponentRef<typeof View>>(null);
  const [zapBounce] = useState(() => new Animated.Value(1));
  const { canSign, publish, sign, account, readRelays } = useAccount();
  const author = useProfile(note.pubkey);
  const stats = useNoteStats(note.id, readRelays);
  const [pending, setPending] = useState<{ like?: string; repost?: boolean }>({});
  const [zapping, setZapping] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const wallet = useWallet();
  const [quick, setQuick] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');

  /** Quick zap: the default amount at once, no dialog. */
  const quickZap = async () => {
    if (!author) return;
    setQuick('busy');
    try {
      const relays = uniq([...readRelays, ...BOOTSTRAP_RELAYS]);
      const invoice = await requestZapInvoice({ recipient: note.pubkey, profile: author, event: note, amountSats: wallet.defaultSats, comment: '', relays, sign });
      const result = await wallet.pay(invoice);
      setQuick('done');
      if (result === 'paid') celebrateZap(wallet.defaultSats);
      refreshStats(note.id, result === 'paid' ? 4000 : 30000);
    } catch {
      setQuick('failed');
    }
    setTimeout(() => setQuick('idle'), 2500);
  };
  /** Bolt effect from the zap button and a bounce of the button itself. */
  const celebrateZap = (sats: number) => {
    zapRef.current?.measureInWindow((x, y, width, height) => zapBurst({ x, y, width, height }, sats));
    bounceZap();
  };
  const bounceZap = () => {
    zapBounce.setValue(0.6);
    Animated.spring(zapBounce, { toValue: 1, friction: 3, tension: 220, useNativeDriver: true }).start();
  };
  // Zaps from others arriving while the note is on screen: the button bounces.
  const lastZapSats = useRef(stats.zapSats);
  useEffect(() => {
    if (stats.zapSats > lastZapSats.current && lastZapSats.current > 0) bounceZap();
    lastZapSats.current = stats.zapSats;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats.zapSats]);

  const me = account?.pubkey ?? '';
  const myReaction = pending.like ?? stats.reactions.get(me);
  const liked = myReaction !== undefined;
  const reposted = pending.repost || stats.repostedBy.has(me);
  const zappable = canSign && canZap(author) && note.pubkey !== me;
  // What other people reacted with (yours shows on the button itself).
  const received = stats.topEmojis.filter((e) => e !== myReaction);

  const repost = () => {
    if (!canSign || reposted) return;
    setPending((p) => ({ ...p, repost: true }));
    publish({ kind: 6, created_at: Math.floor(Date.now() / 1000), content: JSON.stringify(note), tags: [['e', note.id], ['p', note.pubkey]] })
      .then(recordReaction)
      .catch(() => setPending((p) => ({ ...p, repost: false })));
  };

  /** NIP-25 reaction: "+" is a plain like, anything else an emoji. */
  const react = (content: string) => {
    if (!canSign || liked) return;
    setPending((p) => ({ ...p, like: content }));
    likeRef.current?.measureInWindow((x, y, width, height) => burst({ x, y, width, height }, content, received));
    publish({
      kind: 7,
      created_at: Math.floor(Date.now() / 1000),
      content,
      tags: [['e', note.id], ['p', note.pubkey], ['k', String(note.kind)]],
    })
      .then(recordReaction)
      .catch(() => setPending((p) => ({ ...p, like: undefined })));
  };

  const pickReaction = () => {
    if (!canSign || liked) return;
    // Emojis others already used come first: joining in is one tap.
    const options = [...new Set([...received.slice(0, 3), ...reactions])];
    likeRef.current?.measureInWindow((x, y, width, height) => openReactionPicker({ x, y, width, height }, options, react));
  };

  const count = (n: number) => (n ? <Text style={styles.count}>{compact(n)}</Text> : null);

  return (
    <View style={[styles.actions, small && styles.actionsSmall]}>
      <Pressable
        style={styles.actionBox}
        hitSlop={8}
        disabled={!canSign}
        accessibilityLabel={t('note.reply')}
        onPress={() => (onReply ? onReply(note) : router.push({ pathname: '/compose', params: { reply: note.id } }))}>
        <Text style={styles.action}>↩</Text>
        {count(stats.replies)}
      </Pressable>
      <Pressable style={styles.actionBox} hitSlop={8} disabled={!canSign} accessibilityLabel={t('note.repost')} onPress={() => setChoosing(true)}>
        <Text style={[styles.action, reposted && styles.actionOn]}>⟳</Text>
        {count(stats.reposts)}
      </Pressable>
      <Pressable
        ref={likeRef}
        style={styles.actionBox}
        hitSlop={8}
        disabled={!canSign}
        accessibilityLabel={t('note.like')}
        accessibilityHint={t('note.reactHint')}
        delayLongPress={300}
        onPress={() => react(defaultReaction)}
        onLongPress={pickReaction}>
        {myReaction !== undefined && isEmojiReaction(myReaction) ? (
          <Text style={styles.myEmoji}>{myReaction}</Text>
        ) : (
          <Text style={[styles.action, liked && styles.actionOn]}>{liked ? '♥' : '♡'}</Text>
        )}
        {received.length ? <EmojiTicker emojis={received} size={small ? 11 : 13} /> : null}
        {count(stats.likes)}
      </Pressable>
      <Pressable
        ref={zapRef}
        style={styles.actionBox}
        hitSlop={8}
        disabled={!zappable || quick === 'busy'}
        accessibilityLabel={t('zap.button')}
        onPress={() => (wallet.quickZap ? quickZap() : setZapping(true))}
        onLongPress={() => setZapping(true)}>
        <Animated.View style={[styles.zapBox, { transform: [{ scale: zapBounce }] }]}>
          <Text style={[styles.action, (zappable || stats.zapSats > 0) && styles.zap, quick === 'busy' && styles.zapBusy]}>
            {quick === 'done' ? '✓' : quick === 'failed' ? '!' : '⚡'}
          </Text>
          {count(stats.zapSats)}
        </Animated.View>
      </Pressable>
      {zapping ? <ZapSheet recipient={note.pubkey} event={note} onClose={() => setZapping(false)} onPaid={celebrateZap} /> : null}
      <Modal visible={choosing} transparent animationType="fade" onRequestClose={() => setChoosing(false)}>
        <Pressable style={styles.backdrop} onPress={() => setChoosing(false)}>
          <View style={styles.sheet}>
            {!reposted ? (
              <Pressable
                style={styles.sheetItem}
                onPress={() => {
                  setChoosing(false);
                  repost();
                }}>
                <Text style={styles.sheetText}>{`⟳  ${t('note.repost')}`}</Text>
              </Pressable>
            ) : null}
            <Pressable
              style={styles.sheetItem}
              onPress={() => {
                setChoosing(false);
                router.push({ pathname: '/compose', params: { quote: note.id } });
              }}>
              <Text style={styles.sheetText}>{`❝  ${t('note.quote')}`}</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    actions: { flexDirection: 'row', paddingTop: 6, gap: space.sm },
    actionsSmall: { paddingTop: 2 },
    actionBox: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 64 },
    myEmoji: { fontSize: 17, lineHeight: 22 },
    count: { color: colors.textDim, fontSize: 12, fontFamily: fonts.regular },
    action: { color: colors.textDim, fontSize: 18 },
    actionOn: { color: colors.primary },
    zap: { color: '#FFB000' },
    zapBusy: { opacity: 0.4 },
    zapBox: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: colors.surface, borderTopWidth: 1, borderColor: colors.borderStrong, paddingVertical: space.sm, paddingBottom: space.xl },
    sheetItem: { paddingVertical: 14, paddingHorizontal: space.lg },
    sheetText: { color: colors.text, fontFamily: fonts.medium, fontSize: 14 },
  }),
);
