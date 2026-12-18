import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import * as nip19 from 'nostr-tools/nip19';
import type { NostrEvent } from 'nostr-tools/pure';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { useAccount } from '@/nostr/account';
import { markDeleted } from '@/nostr/deletions';
import { pool, uniq } from '@/nostr/pool';
import { BOOTSTRAP_RELAYS } from '@/nostr/relays';
import { shortNpub } from '@/nostr/keys';
import { displayName, useProfile } from '@/nostr/profiles';
import { useT } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** NIP-56 report reasons. */
const REPORTS = ['spam', 'nudity', 'profanity', 'illegal', 'impersonation', 'other'] as const;
type Report = (typeof REPORTS)[number];

type View_ = 'menu' | 'delete' | 'report' | 'raw';

/** "…" button of a note: bookmark, follow, copy, share, raw data, broadcast, report, mute, delete. */
export function NoteMenu({ note }: { note: NostrEvent }) {
  const styles = useStyles();
  const t = useT();
  const { account, canSign, publish, setMuted, followsLoaded, writeRelays, follows, setFollowing, bookmarks, setBookmarked } = useAccount();
  const profile = useProfile(note.pubkey);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View_>('menu');
  const [flash, setFlash] = useState('');
  const mine = note.pubkey === account?.pubkey;
  const name = displayName(profile, shortNpub(note.pubkey));
  const link = 'nostr:' + nip19.neventEncode({ id: note.id, author: note.pubkey, relays: writeRelays.slice(0, 2) });

  const bookmarked = bookmarks.includes(note.id);
  const following = follows.includes(note.pubkey);

  const close = () => {
    setOpen(false);
    setView('menu');
    setFlash('');
  };
  const act = (fn: () => unknown) => () => {
    close();
    fn();
  };

  /** Sends the signed note again to your write relays (and the usual ones). */
  const broadcast = async () => {
    const results = await Promise.allSettled(pool.publish(uniq([...writeRelays, ...BOOTSTRAP_RELAYS]), note));
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    setFlash(t('note.broadcastDone', { count: ok }));
  };

  const report = (reason: Report) => {
    close();
    publish({
      kind: 1984,
      created_at: nowSeconds(),
      content: '',
      tags: [
        ['e', note.id, reason],
        ['p', note.pubkey, reason],
      ],
    }).catch(() => {});
  };

  const items: { label: string; onPress: () => void; danger?: boolean }[] = [];
  if (canSign && followsLoaded) {
    items.push({
      label: bookmarked ? t('note.unbookmark') : t('note.bookmark'),
      onPress: act(() => setBookmarked(note.id, !bookmarked).catch(() => {})),
    });
    if (!mine) {
      items.push({
        label: following ? t('note.unfollowAuthor', { name }) : t('note.followAuthor', { name }),
        onPress: act(() => setFollowing(note.pubkey, !following).catch(() => {})),
      });
    }
  }
  items.push(
    { label: t('note.copyLink'), onPress: act(() => Clipboard.setStringAsync(link)) },
    { label: t('note.copyText'), onPress: act(() => Clipboard.setStringAsync(note.content)) },
    { label: t('note.copyId'), onPress: act(() => Clipboard.setStringAsync(nip19.noteEncode(note.id))) },
    { label: t('note.copyAuthor'), onPress: act(() => Clipboard.setStringAsync(nip19.npubEncode(note.pubkey))) },
    { label: t('note.share'), onPress: act(() => Share.share({ message: link })) },
    { label: t('note.openProfile'), onPress: act(() => router.push({ pathname: '/profile/[pubkey]', params: { pubkey: note.pubkey } })) },
    { label: t('note.raw'), onPress: () => setView('raw') },
    { label: t('note.broadcast'), onPress: () => broadcast().catch(() => setFlash(t('note.broadcastDone', { count: 0 }))) },
  );
  if (canSign && !mine) {
    items.push({ label: t('note.report'), onPress: () => setView('report'), danger: true });
  }
  if (canSign && !mine && followsLoaded) {
    items.push({ label: t('note.muteAuthor', { name }), onPress: act(() => setMuted(note.pubkey, true).catch(() => {})), danger: true });
  }
  if (canSign && mine) {
    items.push({ label: t('note.delete'), onPress: () => setView('delete'), danger: true });
  }

  const remove = () => {
    close();
    publish({ kind: 5, created_at: Math.floor(Date.now() / 1000), content: '', tags: [['e', note.id], ['k', String(note.kind)]] }).catch(() => {});
    // Gone from the lists and the device cache at once, not only after the relays dropped it.
    markDeleted([note.id]);
  };

  return (
    <>
      <Pressable hitSlop={10} onPress={() => setOpen(true)} accessibilityLabel={t('note.menu')}>
        <Text style={styles.dots}>⋯</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <Pressable style={styles.backdrop} onPress={close}>
          <View style={styles.sheet}>
            {view === 'raw' ? (
              <>
                <ScrollView style={styles.raw} contentContainerStyle={styles.rawInner}>
                  <Text style={styles.rawText} selectable>
                    {JSON.stringify(note, null, 2)}
                  </Text>
                </ScrollView>
                <Pressable style={styles.item} onPress={act(() => Clipboard.setStringAsync(JSON.stringify(note)))}>
                  <Text style={styles.itemText}>{t('note.copyRaw')}</Text>
                </Pressable>
                <Pressable style={styles.item} onPress={close}>
                  <Text style={styles.itemText}>{t('common.done')}</Text>
                </Pressable>
              </>
            ) : view === 'report' ? (
              <>
                <Text style={styles.warn}>{t('note.reportWhy', { name })}</Text>
                {REPORTS.map((r) => (
                  <Pressable key={r} style={styles.item} onPress={() => report(r)}>
                    <Text style={styles.itemText}>{t(`report.${r}`)}</Text>
                  </Pressable>
                ))}
                <Pressable style={styles.item} onPress={close}>
                  <Text style={styles.itemText}>{t('common.cancel')}</Text>
                </Pressable>
              </>
            ) : view === 'delete' ? (
              <>
                <Text style={styles.warn}>{t('note.deleteConfirm')}</Text>
                <Pressable style={styles.item} onPress={remove}>
                  <Text style={[styles.itemText, styles.danger]}>{t('note.delete')}</Text>
                </Pressable>
                <Pressable style={styles.item} onPress={close}>
                  <Text style={styles.itemText}>{t('common.cancel')}</Text>
                </Pressable>
              </>
            ) : (
              <ScrollView style={styles.list}>
                {flash ? <Text style={styles.flash}>{flash}</Text> : null}
                {items.map((item) => (
                  <Pressable key={item.label} style={styles.item} onPress={item.onPress}>
                    <Text style={[styles.itemText, item.danger && styles.danger]}>{item.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    dots: { color: colors.textDim, fontSize: 18, paddingHorizontal: 4 },
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.surface,
      borderTopWidth: 1,
      borderColor: colors.borderStrong,
      paddingVertical: space.sm,
      paddingBottom: space.xl,
    },
    item: { paddingVertical: 13, paddingHorizontal: space.lg },
    list: { maxHeight: 520 },
    flash: { color: colors.success, fontFamily: fonts.medium, fontSize: 13, paddingHorizontal: space.lg, paddingVertical: space.sm },
    raw: { maxHeight: 380, marginHorizontal: space.md, borderRadius: 12, backgroundColor: colors.bg },
    rawInner: { padding: space.md },
    rawText: { color: colors.textDim, fontFamily: 'monospace', fontSize: 11, lineHeight: 16 },
    itemText: { color: colors.text, fontFamily: fonts.medium, fontSize: 14 },
    danger: { color: colors.danger },
    warn: { color: colors.textDim, fontSize: 13, paddingHorizontal: space.lg, paddingVertical: space.sm },
  }),
);
