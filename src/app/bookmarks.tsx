import type { NostrEvent } from 'nostr-tools/pure';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Avatar } from '@/components/Avatar';
import { Feed } from '@/components/Feed';
import { NoteCard } from '@/components/NoteCard';
import { Header, Screen, Spinner } from '@/components/ui';
import { shortAge } from '@/lib/time';
import { useAccount } from '@/nostr/account';
import { shortNpub } from '@/nostr/keys';
import { uniq } from '@/nostr/pool';
import { displayName, useProfile } from '@/nostr/profiles';
import { BOOTSTRAP_RELAYS } from '@/nostr/relays';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';

/** How long "Undo" stays after removing a bookmark. */
const UNDO_MS = 5000;

/** A note's text as one short line: links and nostr references shortened, whitespace folded. */
function preview(content: string): string {
  return content
    .replace(/nostr:(npub|nprofile)1\w+/g, '@…')
    .replace(/nostr:\w+1\w+/g, '↪')
    .replace(/https?:\/\/\S+/g, '🔗')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * One bookmark, folded: author, age and the start of the text. A tap unfolds
 * the whole note below it; the filled bookmark on the right removes it.
 */
function BookmarkRow({ event, onRemove }: { event: NostrEvent; onRemove: (id: string) => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, lang } = usePreferences();
  const [open, setOpen] = useState(false);
  const profile = useProfile(event.pubkey);
  const name = displayName(profile, shortNpub(event.pubkey));
  const text = preview(event.content);
  return (
    <View style={styles.row}>
      <View style={styles.head}>
        <Pressable
          style={styles.summary}
          onPress={() => setOpen((o) => !o)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityHint={t('bookmarks.toggle')}>
          <Avatar pubkey={event.pubkey} size={36} />
          <View style={styles.fill}>
            <Text style={styles.name} numberOfLines={1}>
              {name}
              <Text style={styles.age}>{`  ·  ${shortAge(event.created_at, undefined, lang)}`}</Text>
            </Text>
            {!open && text ? (
              <Text style={styles.text} numberOfLines={2}>
                {text}
              </Text>
            ) : null}
          </View>
          {/* Chevron: down while folded, up while open. */}
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={colors.textDim} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
            <Path d={open ? 'M6 15 L12 9 L18 15' : 'M6 9 L12 15 L18 9'} />
          </Svg>
        </Pressable>
        <Pressable style={styles.remove} onPress={() => onRemove(event.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('note.unbookmark')}>
          {/* A filled bookmark: it is set; tapping takes it away. */}
          <Svg width={22} height={22} viewBox="0 0 24 24">
            <Path d="M6.5 3.5 H17.5 V20.5 L12 16 L6.5 20.5 Z" fill={colors.primary} stroke={colors.primary} strokeWidth={2} strokeLinejoin="round" />
          </Svg>
        </Pressable>
      </View>
      {open ? <NoteCard event={event} /> : null}
    </View>
  );
}

/** Your bookmarked notes (public part of the NIP-51 bookmark list, kind 10003), folded to one line each. */
export default function Bookmarks() {
  const styles = useStyles();
  const { t } = usePreferences();
  const { bookmarks, readRelays, followsLoaded, setBookmarked } = useAccount();
  const relays = useMemo(() => uniq([...readRelays, ...BOOTSTRAP_RELAYS]), [readRelays]);

  // Every id seen on this screen stays in the filter: removing (and undoing) a
  // bookmark only hides its row instead of loading the whole list again.
  const seen = useRef<string[]>([]);
  const [seenKey, setSeenKey] = useState('');
  useEffect(() => {
    const fresh = bookmarks.filter((id) => !seen.current.includes(id));
    if (!fresh.length) return;
    seen.current = [...seen.current, ...fresh];
    setSeenKey(seen.current.join(','));
  }, [bookmarks]);
  // Relays limit filter size: the newest 500 bookmarks.
  const filter = useMemo(() => (seenKey ? { ids: seenKey.split(',').slice(-500) } : null), [seenKey]);
  // Seen here but no longer bookmarked: hidden.
  const gone = useMemo(() => new Set(seenKey.split(',').filter((id) => id && !bookmarks.includes(id))), [seenKey, bookmarks]);

  // The last removed bookmark, for "Undo".
  const [removed, setRemoved] = useState<string | null>(null);
  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [removed]);
  const remove = (id: string) => {
    setRemoved(id);
    setBookmarked(id, false).catch(() => setRemoved(null));
  };
  const undo = () => {
    if (removed) setBookmarked(removed, true).catch(() => {});
    setRemoved(null);
  };

  return (
    <Screen padded={false}>
      <View style={{ paddingHorizontal: space.md }}>
        <Header title={t('bookmarks.title')} />
      </View>
      {filter && bookmarks.length ? (
        <Feed filter={filter} relays={relays} showMuted hideIds={gone} render={(e) => <BookmarkRow event={e} onRemove={remove} />} />
      ) : followsLoaded ? (
        <Text style={styles.empty}>{t('bookmarks.empty')}</Text>
      ) : (
        <Spinner size={56} style={{ paddingTop: 80 }} />
      )}
      {removed ? (
        <View style={styles.toast}>
          <Text style={styles.toastText}>{t('bookmarks.removed')}</Text>
          <Pressable onPress={undo} hitSlop={8} accessibilityRole="button">
            <Text style={styles.undo}>{t('bookmarks.undo')}</Text>
          </Pressable>
        </View>
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    row: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    head: { flexDirection: 'row', alignItems: 'center', paddingRight: space.md },
    summary: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingLeft: space.md },
    name: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
    age: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12 },
    text: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, marginTop: 2 },
    remove: { paddingLeft: space.md, paddingVertical: space.sm },
    empty: { color: colors.textDim, textAlign: 'center', padding: space.xl },
    toast: {
      position: 'absolute',
      left: space.lg,
      right: space.lg,
      bottom: space.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space.md,
      paddingHorizontal: space.lg,
      paddingVertical: space.md,
      borderRadius: 16,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      elevation: 6,
    },
    toastText: { color: colors.text, fontFamily: fonts.medium, fontSize: 14, flexShrink: 1 },
    undo: { color: colors.primary, fontFamily: fonts.bold, fontSize: 14 },
  }),
);
