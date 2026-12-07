import { router } from 'expo-router';
import { createContext, useContext } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { shortAge } from '@/lib/time';
import { useAccount } from '@/nostr/account';
import { useEvent } from '@/nostr/feed';
import { shortNpub } from '@/nostr/keys';
import { uniq } from '@/nostr/pool';
import { displayName, useProfile } from '@/nostr/profiles';
import { usePreferences } from '@/preferences/PreferencesContext';
import { makeStyles, space, useTheme } from '@/theme';

import { Avatar } from './Avatar';
import { NoteActions } from './NoteActions';
import { NoteContent } from './NoteContent';

/** How deep inside quoted notes we are: a quote in a quote in a quote only shows its text. */
const QuoteDepth = createContext(0);
const MAX_DEPTH = 2;

/**
 * A quoted note (nostr:nevent / note) as a card, like Amethyst nests them: the
 * whole note with pictures, cut when long, and its own reply/repost/like/zap
 * row. Tap opens its thread.
 * `parent`: the note a reply answers, as a short card (three lines, no actions).
 * `hideMissing`: show nothing when no relay has it (long lists would be full of empty cards).
 */
export function EmbeddedNote({
  id,
  relays: hints = [],
  hideMissing = false,
  parent = false,
}: {
  id: string;
  relays?: string[];
  hideMissing?: boolean;
  parent?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, lang } = usePreferences();
  const { readRelays } = useAccount();
  const depth = useContext(QuoteDepth);
  const event = useEvent(id, uniq([...hints, ...readRelays]));
  const profile = useProfile(event?.pubkey);
  const brief = parent || depth >= MAX_DEPTH;

  if (event === null && (hideMissing || parent)) return null;
  const open = () => router.push({ pathname: '/note/[id]', params: { id } });
  return (
    <View style={[styles.card, parent && styles.parentCard]}>
      <Pressable onPress={open} style={styles.inner}>
        {event ? (
          <>
            <View style={styles.head}>
              <Avatar pubkey={event.pubkey} size={parent ? 18 : 22} />
              <Text style={styles.name} numberOfLines={1}>
                {displayName(profile, shortNpub(event.pubkey))}
              </Text>
              <Text style={styles.age}>{shortAge(event.created_at, undefined, lang)}</Text>
            </View>
            {brief ? (
              <NoteContent content={event.content} numberOfLines={parent ? 3 : 6} textOnly />
            ) : (
              <QuoteDepth.Provider value={depth + 1}>
                <NoteContent content={event.content} collapse collapseHeight={260} fadeColor={colors.surface} />
              </QuoteDepth.Provider>
            )}
          </>
        ) : (
          <Text style={styles.age}>{event === null ? t('note.notFound') : t('common.loading')}</Text>
        )}
      </Pressable>
      {event && !brief ? (
        <View style={styles.actions}>
          <NoteActions note={event} small />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    card: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 14, backgroundColor: colors.surface, overflow: 'hidden' },
    parentCard: { borderColor: colors.border, opacity: 0.9 },
    inner: { padding: space.sm, gap: 4 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    name: { flexShrink: 1, color: colors.text, fontWeight: '700', fontSize: 13 },
    age: { color: colors.textFaint, fontSize: 12 },
    actions: { paddingHorizontal: space.sm, paddingBottom: space.xs },
  }),
);
