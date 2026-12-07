import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Text } from 'react-native';

import { Feed } from '@/components/Feed';
import { NoteCard, ParentShown } from '@/components/NoteCard';
import { Header, Screen, SectionLabel } from '@/components/ui';
import { useAccount } from '@/nostr/account';
import { replyTarget, useEvent } from '@/nostr/feed';
import { uniq } from '@/nostr/pool';
import { BOOTSTRAP_RELAYS } from '@/nostr/relays';
import { useT } from '@/preferences/PreferencesContext';
import { space, useTheme } from '@/theme';

/** One note, the note it answers, and its direct replies. */
export default function Thread() {
  const t = useT();
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { readRelays } = useAccount();
  const relays = useMemo(() => uniq([...readRelays, ...BOOTSTRAP_RELAYS]), [readRelays]);
  const note = useEvent(id, relays);
  const parentId = note ? replyTarget(note).reply : undefined;
  const parent = useEvent(parentId, relays);
  const filter = useMemo(() => (id ? { kinds: [1], '#e': [id] } : null), [id]);
  // The note and its parent are on screen: replies to them need no card of them.
  const shownParents = useMemo(() => [id, parentId].filter((x): x is string => !!x), [id, parentId]);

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
      <Header title={t('thread.title')} />
      <ParentShown.Provider value={shownParents}>
        <Feed filter={filter} relays={relays} header={header} emptyText={t('thread.noReplies')} />
      </ParentShown.Provider>
    </Screen>
  );
}
