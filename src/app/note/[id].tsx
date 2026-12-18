import { router, useFocusEffect, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { Feed } from '@/components/Feed';
import { Icon } from '@/components/Icon';
import { NoteCard, ParentShown } from '@/components/NoteCard';
import { Header, Screen, SectionLabel } from '@/components/ui';
import { takeNoteOpening } from '@/lib/open-note';
import { useAccount } from '@/nostr/account';
import { replyTarget, useEvent } from '@/nostr/feed';
import { uniq } from '@/nostr/pool';
import { BOOTSTRAP_RELAYS } from '@/nostr/relays';
import { useT } from '@/preferences/PreferencesContext';
import { fonts, space, useTheme } from '@/theme';

/**
 * One note, the note it answers, and its direct replies.
 *
 * Notes opened from here (a reply, the parent, a quoted or linked note) load
 * in this same screen instead of stacking screens: back steps through the
 * notes read one by one, and "To the feed" leaves the thread at once.
 */
export default function Thread() {
  const t = useT();
  const { colors } = useTheme();
  const { id: first } = useLocalSearchParams<{ id: string }>();
  const [history, setHistory] = useState<string[]>(() => (first ? [first] : []));
  const id = history[history.length - 1] ?? first;
  const { readRelays } = useAccount();
  const relays = useMemo(() => uniq([...readRelays, ...BOOTSTRAP_RELAYS]), [readRelays]);
  const note = useEvent(id, relays);
  const parentId = note ? replyTarget(note).reply : undefined;
  const parent = useEvent(parentId, relays);
  const filter = useMemo(() => (id ? { kinds: [1], '#e': [id] } : null), [id]);
  // The note and its parent are on screen: replies to them need no card of them.
  const shownParents = useMemo(() => [id, parentId].filter((x): x is string => !!x), [id, parentId]);

  // While this screen is in front, notes open here.
  useFocusEffect(
    useCallback(
      () =>
        takeNoteOpening((next) =>
          setHistory((h) => (h[h.length - 1] === next ? h : [...h, next])),
        ),
      [],
    ),
  );

  // Back (button, gesture, system back) first steps through the notes read here.
  const allowLeave = usePreventRemove(history.length > 1, () => setHistory((h) => h.slice(0, -1)));
  const toFeed = () => {
    allowLeave();
    if (router.canDismiss()) router.dismissAll();
    else router.back();
  };

  const header = (
    <>
      {parent ? <NoteCard event={parent} /> : null}
      {note ? <NoteCard event={note} highlight /> : null}
      {note === null ? <Text style={{ color: colors.textDim, padding: space.md }}>{t('note.notFound')}</Text> : null}
      <SectionLabel icon="replies" style={{ paddingHorizontal: space.md, paddingTop: space.md }}>{t('thread.replies')}</SectionLabel>
    </>
  );

  return (
    <Screen padded={false}>
      <Header
        title={t('thread.title')}
        right={
          <Pressable onPress={toFeed} hitSlop={10} style={styles.toFeed} accessibilityLabel={t('thread.toFeed')}>
            <Icon name="home" color={colors.primary} size={20} />
            <Text style={[styles.toFeedText, { color: colors.primary }]}>{t('thread.toFeed')}</Text>
          </Pressable>
        }
      />
      <ParentShown.Provider value={shownParents}>
        {/* A new note starts at the top, with its own replies. */}
        <Feed key={id} filter={filter} relays={relays} header={header} emptyText={t('thread.noReplies')} />
      </ParentShown.Provider>
    </Screen>
  );
}

const styles = StyleSheet.create({
  toFeed: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  toFeedText: { fontFamily: fonts.medium, fontSize: 13 },
});
