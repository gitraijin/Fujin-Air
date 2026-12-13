import { router } from 'expo-router';
import type { NostrEvent } from 'nostr-tools/pure';
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { languageName } from '@/i18n';
import { shortAge } from '@/lib/time';
import { useAccount } from '@/nostr/account';
import { replyTarget, useEvent } from '@/nostr/feed';
import { shortNpub } from '@/nostr/keys';
import { uniq } from '@/nostr/pool';
import { BOOTSTRAP_RELAYS } from '@/nostr/relays';
import { displayName, useProfile } from '@/nostr/profiles';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';
import { knownLanguage, skipTranslation, translateNote } from '@/translate/translate';
import type { TranslationResult } from '@/translate/types';

import { Avatar } from './Avatar';
import { NoteActions } from './NoteActions';
import { NoteContent } from './NoteContent';
import { NoteMenu } from './NoteMenu';
import { NoteIdContext, useNoteVisible } from '@/media/visibility';

/**
 * Notes whose replies need no card of the note they answer: the thread screen
 * (its note stands right above its replies) and threaded comments ('all').
 */
export const ParentShown = createContext<string[] | 'all'>([]);

/** Kind 6 reposts carry the original note as JSON (or only its id). */
function repostedEvent(event: NostrEvent): { inline: NostrEvent | null; id?: string } {
  try {
    const inner = JSON.parse(event.content) as NostrEvent;
    if (inner?.id && inner.kind === 1) return { inline: inner };
  } catch {
    /* only an e tag */
  }
  return { inline: null, id: event.tags.find((t) => t[0] === 'e')?.[1] };
}

/**
 * `onReply`: what the reply button does instead of opening a reply note
 * (comments under an article answer with a NIP-22 comment in place).
 */
export const NoteCard = memo(function NoteCard({
  event,
  highlight = false,
  onReply,
}: {
  event: NostrEvent;
  highlight?: boolean;
  onReply?: (note: NostrEvent) => void;
}) {
  const styles = useStyles();
  const { t } = usePreferences();
  const { readRelays } = useAccount();
  const repost = event.kind === 6 ? repostedEvent(event) : null;
  const fetched = useEvent(repost && !repost.inline ? repost.id : undefined, readRelays);
  const note = repost ? (repost.inline ?? fetched ?? null) : event;

  return (
    <NoteIdContext.Provider value={event.id}>
      <View style={[styles.card, highlight && styles.highlight]}>
        {note ? (
          <NoteBody note={note} current={highlight} onReply={onReply} repost={repost ? event : undefined} />
        ) : (
          <Text style={styles.meta}>{t('common.loading')}</Text>
        )}
      </View>
    </NoteIdContext.Provider>
  );
});

/**
 * `current`: this note is the one the thread screen shows; tapping it does nothing.
 * `repost`: the kind-6 event that brought this note: shown as in Amethyst, the
 * reposter's picture with the author's on top and both names with their times.
 */
function NoteBody({ note, current, onReply, repost }: { note: NostrEvent; current: boolean; onReply?: (note: NostrEvent) => void; repost?: NostrEvent }) {
  const styles = useStyles();
  const { t, lang } = usePreferences();
  const profile = useProfile(note.pubkey);
  const reposter = useProfile(repost?.pubkey);
  const { readRelays } = useAccount();
  const parent = replyTarget(note);
  // The relay the reply names for its parent comes first: often the only one that has it.
  const hint = (id?: string) => {
    const url = note.tags.find((t) => t[0] === 'e' && t[1] === id)?.[2];
    return url && /^wss?:\/\//.test(url) ? [url] : [];
  };
  const parentHint = hint(parent.reply).join();
  const rootHint = hint(parent.root).join();
  const parentRelays = useMemo(
    () => uniq([...(parentHint ? [parentHint] : []), ...(rootHint ? [rootHint] : []), ...readRelays, ...BOOTSTRAP_RELAYS]),
    [parentHint, rootHint, readRelays],
  );
  const parentEvent = useEvent(parent.reply, parentRelays);
  // Deeper in a thread: the note that started it shows on top as well.
  const rootId = parent.root && parent.root !== parent.reply ? parent.root : undefined;
  const parentProfile = useProfile(parentEvent?.pubkey);
  const shown = useContext(ParentShown);
  // In feeds a reply shows the note it answers above it (the thread screen lists the parents itself).
  const parentAbove = !!parent.reply && !current && shown !== 'all' && !shown.includes(parent.reply) && !!parentEvent;
  const rootEvent = useEvent(parentAbove ? rootId : undefined, parentRelays);
  const rootAbove = parentAbove && !!rootEvent && !(shown as string[]).includes(rootEvent.id);
  // More notes between the start and the note answered here (not shown, the thread has them).
  const gap = rootAbove && replyTarget(parentEvent!).reply !== rootEvent!.id;
  const open = () => {
    if (!current) router.push({ pathname: '/note/[id]', params: { id: note.id } });
  };
  const toProfile = (pubkey: string) => router.push({ pathname: '/profile/[pubkey]', params: { pubkey } });

  return (
    <View>
      {rootAbove ? <ParentAbove parent={rootEvent!} /> : null}
      {gap ? <ThreadGap id={parentEvent!.id} /> : null}
      {parentAbove ? <ParentAbove parent={parentEvent!} /> : null}
    <View style={styles.row}>
      {repost ? (
        <View style={styles.avatarStack}>
          <Pressable onPress={() => toProfile(repost.pubkey)} style={styles.reposterAvatar}>
            <Avatar pubkey={repost.pubkey} size={34} />
          </Pressable>
          <Pressable onPress={() => toProfile(note.pubkey)} style={styles.authorOnTop}>
            <Avatar pubkey={note.pubkey} size={34} />
          </Pressable>
          <Text style={styles.repostMark}>⟳</Text>
        </View>
      ) : (
        <Pressable onPress={() => toProfile(note.pubkey)}>
          <Avatar pubkey={note.pubkey} />
        </Pressable>
      )}
      <View style={styles.main}>
        <Pressable onPress={open}>
          {repost ? (
            <View style={styles.head}>
              <Text style={styles.reposterName} numberOfLines={1}>
                {displayName(reposter, shortNpub(repost.pubkey))}
              </Text>
              <Text style={styles.age}>{shortAge(repost.created_at, undefined, lang)}</Text>
              <View style={styles.fill} />
            </View>
          ) : null}
          <View style={styles.head}>
            <Text style={styles.name} numberOfLines={1}>
              {displayName(profile, shortNpub(note.pubkey))}
            </Text>
            <Text style={styles.age}>{shortAge(note.created_at, undefined, lang)}</Text>
            <View style={styles.fill} />
            <NoteMenu note={note} />
          </View>
          {parent.reply && !parentAbove ? (
            <Text style={styles.meta} numberOfLines={1}>
              {t('note.replyingTo', {
                name: parentEvent ? displayName(parentProfile, shortNpub(parentEvent.pubkey)) : '…',
              })}
            </Text>
          ) : null}
        </Pressable>
        {/* Tapping the text opens the thread; links, mentions and hashtags inside keep their own action. */}
        <Pressable onPress={open} disabled={current}>
          <TranslatedContent note={note} collapse={!current} />
        </Pressable>
        <NoteActions note={note} onReply={onReply} />
      </View>
    </View>
    </View>
  );
}

/** Between the start of a thread and the note answered: more replies, tap to see them all. */
function ThreadGap({ id }: { id: string }) {
  const styles = useStyles();
  const { t } = usePreferences();
  return (
    <Pressable style={styles.parentRow} onPress={() => router.push({ pathname: '/note/[id]', params: { id } })}>
      <View style={styles.parentSide}>
        <View style={styles.gapDots}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.gapDot} />
          ))}
        </View>
      </View>
      <Text style={styles.gapText}>{t('note.moreInThread')}</Text>
    </Pressable>
  );
}

/**
 * The note a reply answers, as its own row right above it: picture, name,
 * time and text (long ones cut), joined to the reply by a line between the
 * pictures. Tapping it opens the parent's thread.
 */
function ParentAbove({ parent }: { parent: NostrEvent }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { lang } = usePreferences();
  const profile = useProfile(parent.pubkey);
  const open = () => router.push({ pathname: '/note/[id]', params: { id: parent.id } });
  return (
    <Pressable style={styles.parentRow} onPress={open}>
      <View style={styles.parentSide}>
        <Pressable onPress={() => router.push({ pathname: '/profile/[pubkey]', params: { pubkey: parent.pubkey } })}>
          <Avatar pubkey={parent.pubkey} />
        </Pressable>
        <View style={styles.threadLine} />
      </View>
      <View style={styles.parentMain}>
        <View style={styles.head}>
          <Text style={styles.name} numberOfLines={1}>
            {displayName(profile, shortNpub(parent.pubkey))}
          </Text>
          <Text style={styles.age}>{shortAge(parent.created_at, undefined, lang)}</Text>
        </View>
        <NoteContent content={parent.content} collapse collapseHeight={180} fadeColor={colors.bg} />
      </View>
    </Pressable>
  );
}

type TState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error' } | { kind: 'done'; result: TranslationResult };

function TranslatedContent({ note, collapse }: { note: NostrEvent; collapse: boolean }) {
  const styles = useStyles();
  const { t, lang, translation, translateTarget, updateTranslation } = usePreferences();
  const key = `${note.id}:${translateTarget}:${translation.provider}`;
  const [stored, setState] = useState<{ key: string; state: TState }>({ key: '', state: { kind: 'idle' } });
  const [original, setOriginal] = useState(false);
  const skip = translation.mode === 'off' || skipTranslation(note, translateTarget, translation.neverFrom);
  // Auto mode translates notes on screen only, not every note the list prepares.
  const visible = useNoteVisible();
  const auto = !skip && translation.mode === 'auto';
  // In auto mode a fresh note counts as loading right away.
  const state: TState = stored.key === key ? stored.state : { kind: auto ? 'loading' : 'idle' };

  const start = useCallback(() => {
    translateNote(note, translateTarget, translation)
      .then((result) => setState({ key, state: { kind: 'done', result } }))
      .catch(() => setState({ key, state: { kind: 'error' } }));
  }, [note, translateTarget, translation, key]);

  const run = () => {
    setState({ key, state: { kind: 'loading' } });
    setOriginal(false);
    start();
  };

  useEffect(() => {
    if (auto && visible && stored.key !== key) start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, auto, visible]);

  const translated = state.kind === 'done' && state.result.status === 'translated' ? state.result : null;
  const source = translated?.source ?? knownLanguage(note);
  const sourceName = source ? languageName(source, lang) : '?';

  return (
    <View style={styles.content}>
      <NoteContent content={translated && !original ? translated.text : note.content} collapse={collapse} />
      {skip && !translated ? null : (
        <View style={styles.translateRow}>
          {state.kind === 'idle' ? (
            <Text style={styles.translateLink} onPress={run}>
              {t('note.translate')}
            </Text>
          ) : null}
          {state.kind === 'loading' ? <Text style={styles.translateMeta}>{t('note.translating')}</Text> : null}
          {state.kind === 'error' ? (
            <Text style={styles.translateLink} onPress={run}>
              {t('note.translateFailed')} ↻
            </Text>
          ) : null}
          {translated ? (
            <>
              <Text style={styles.translateMeta}>{t('note.translatedFrom', { lang: sourceName })}</Text>
              <Text style={styles.translateLink} onPress={() => setOriginal((o) => !o)}>
                {original ? t('note.showTranslation') : t('note.showOriginal')}
              </Text>
              {source ? (
                <Text
                  style={styles.translateLink}
                  onPress={() => updateTranslation({ neverFrom: [...new Set([...translation.neverFrom, source])] })}>
                  {t('note.neverTranslate', { lang: sourceName })}
                </Text>
              ) : null}
            </>
          ) : null}
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    card: {
      paddingHorizontal: space.md,
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      gap: 6,
    },
    highlight: { backgroundColor: colors.surface },
    row: { flexDirection: 'row', gap: 12 },
    parentRow: { flexDirection: 'row', gap: 12, opacity: 0.92 },
    // As wide as the avatar (42), the line runs down to the reply's picture.
    parentSide: { width: 42, alignItems: 'center' },
    threadLine: { flex: 1, width: 2, minHeight: 10, marginTop: 4, marginBottom: -2, borderRadius: 1, backgroundColor: colors.borderStrong },
    parentMain: { flex: 1, gap: 4, paddingBottom: 10 },
    gapDots: { paddingVertical: 4, gap: 4, alignItems: 'center' },
    gapDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: colors.borderStrong },
    gapText: { alignSelf: 'center', color: colors.primary, fontSize: 13, fontFamily: fonts.medium, paddingBottom: 6 },
    main: { flex: 1, gap: 4 },
    head: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
    fill: { flex: 1 },
    name: { flexShrink: 1, color: colors.text, fontWeight: '700', fontSize: 15 },
    reposterName: { flexShrink: 1, color: colors.textDim, fontWeight: '700', fontSize: 14 },
    avatarStack: { width: 42, height: 72 },
    reposterAvatar: { position: 'absolute', left: 0, top: 0, opacity: 0.6 },
    authorOnTop: { position: 'absolute', left: 10, top: 16, borderRadius: 999, borderWidth: 2, borderColor: colors.bg },
    repostMark: { position: 'absolute', left: 0, top: 54, color: colors.textDim, fontSize: 13 },
    age: { color: colors.textFaint, fontSize: 13 },
    meta: { color: colors.textDim, fontSize: 12, fontFamily: fonts.regular },
    content: { gap: 6 },
    translateRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 2 },
    translateLink: { color: colors.primary, fontSize: 12, fontFamily: fonts.medium },
    translateMeta: { color: colors.textDim, fontSize: 12, fontFamily: fonts.regular },
  }),
);
