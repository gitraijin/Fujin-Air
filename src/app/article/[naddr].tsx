import { router, useLocalSearchParams } from 'expo-router';
import type { NostrEvent } from 'nostr-tools';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, type ScrollView, StyleSheet, Text, View } from 'react-native';

import { AddressDetails } from '@/components/AddressDetails';
import { Avatar } from '@/components/Avatar';
import { Markdown } from '@/components/Markdown';
import { NetImage as Image } from '@/components/NetImage';
import { NoteCard, ParentShown } from '@/components/NoteCard';
import { BookmarkIcon, ReaderButton, ReaderText } from '@/components/ReaderOptions';
import { Button, ErrorText, Header, Input, Screen, SectionLabel } from '@/components/ui';
import { ZapSheet } from '@/components/ZapSheet';
import { languageName } from '@/i18n';
import { clearVisible, reportVisible } from '@/media/visibility';
import { type Address, articleMeta, decodeAddress, kindLabel, MARKDOWN_KINDS, useAddress } from '@/nostr/address';
import { useAccount } from '@/nostr/account';
import { commentTemplate, threadComments, useComments } from '@/nostr/comments';
import { shortNpub } from '@/nostr/keys';
import { displayName, useProfile } from '@/nostr/profiles';
import { usePreferences } from '@/preferences/PreferencesContext';
import { useReadMark } from '@/reader/bookmarks';
import { fonts, makeStyles, space, useTheme } from '@/theme';
import { knownLanguage, skipTranslation, translateNote } from '@/translate/translate';
import type { TranslationSettings } from '@/translate/types';

/** Comments counted as on screen (auto translation, video autoplay); more would flood the translation server. */
const MAX_VISIBLE = 30;
/** The reading line: this far below the top of the screen counts as "here". */
const READ_LINE = 48;

/** Answers move right by this much per level, up to MAX_INDENT levels (a phone is narrow). */
const INDENT = 14;
const MAX_INDENT = 4;

type Translated = { title: string; summary: string; body: string; source: string };
type TState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error' } | { kind: 'same' } | { kind: 'done'; result: Translated };

/**
 * Title and summary go out as one small text of their own (a copy of the
 * event with another id, so the translation cache keeps them apart), the
 * body as the event itself.
 */
async function translateArticle(event: NostrEvent, title: string, summary: string, target: string, settings: TranslationSettings): Promise<Translated | null> {
  const head = { ...event, id: `${event.id}:head`, kind: 1, content: summary ? `${title}\n\n${summary}` : title };
  const [body, top] = await Promise.all([translateNote(event, target, settings), title ? translateNote(head, target, settings) : null]);
  if (body.status !== 'translated') return null;
  const [newTitle, ...summaryParts] = top?.status === 'translated' ? top.text.split('\n\n') : [title, summary];
  return { title: newTitle ?? title, summary: summaryParts.join('\n\n') || summary, body: body.text, source: body.source };
}

/** The field to write a comment: under the article, or right under the comment being answered. */
function Composer({ event, address, parent, onDone }: { event: NostrEvent; address: Address; parent?: NostrEvent; onDone?: () => void }) {
  const styles = useStyles();
  const { t } = usePreferences();
  const { publish } = useAccount();
  const parentAuthor = useProfile(parent?.pubkey);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    setError('');
    try {
      await publish(commentTemplate(event, address, text, parent), address.relays ?? []);
      setText('');
      onDone?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.compose}>
      {parent ? (
        <View style={styles.replyHead}>
          <Text style={styles.dim} numberOfLines={1}>
            {t('note.replyingTo', { name: displayName(parentAuthor, shortNpub(parent.pubkey)) })}
          </Text>
          <Text style={styles.translateLink} onPress={onDone}>
            {t('common.cancel')}
          </Text>
        </View>
      ) : null}
      <Input value={text} onChangeText={setText} placeholder={t('article.commentPlaceholder')} multiline autoCapitalize="sentences" autoCorrect autoFocus={!!parent} />
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button label={t('article.commentSend')} onPress={send} loading={busy} disabled={!text.trim()} />
    </View>
  );
}

/**
 * Comments as a conversation: answers indented under what they answer. The
 * reply button of a comment opens a field right under it (a NIP-22 answer);
 * when signed in, a field under the list comments on the article itself.
 */
function Comments({ event, address }: { event: NostrEvent; address: Address }) {
  const styles = useStyles();
  const { t } = usePreferences();
  const { canSign, readRelays } = useAccount();
  const comments = useComments(address, readRelays);
  const threaded = useMemo(() => threadComments(comments, event.id), [comments, event.id]);
  const [answering, setAnswering] = useState<NostrEvent | null>(null);
  // Notes only translate (auto mode) and play videos while "visible", which
  // feeds report. The comments are no feed: report the first ones ourselves.
  const shownIds = threaded.slice(0, MAX_VISIBLE).map((c) => c.event.id).join(',');
  useEffect(() => {
    const feed = `comments:${event.id}`;
    reportVisible(feed, shownIds ? shownIds.split(',') : []);
    return () => clearVisible(feed);
  }, [event.id, shownIds]);

  return (
    <ParentShown.Provider value="all">
    <View style={styles.comments}>
      <SectionLabel icon="replies">{`${t('article.comments')} · ${comments.length}`}</SectionLabel>
      {comments.length ? null : <Text style={styles.dim}>{t('article.noComments')}</Text>}
      {threaded.map(({ event: c, depth }) => (
        <View key={c.id} style={depth ? [styles.answer, { marginLeft: Math.min(depth, MAX_INDENT) * INDENT }] : null}>
          <NoteCard event={c} onReply={canSign ? setAnswering : undefined} />
          {answering?.id === c.id ? <Composer event={event} address={address} parent={c} onDone={() => setAnswering(null)} /> : null}
        </View>
      ))}
      {canSign && !answering ? <Composer event={event} address={address} /> : null}
    </View>
    </ParentShown.Provider>
  );
}

/**
 * An addressable event (nostr:naddr) other than a live stream: article,
 * calendar event, listing or list. Picture, title, author, date, zap,
 * translation, summary, the kind's details, the text and the comments.
 */
export default function ArticleScreen() {
  const styles = useStyles();
  const { t, lang, translation, translateTarget, updateTranslation } = usePreferences();
  const { naddr } = useLocalSearchParams<{ naddr: string }>();
  const address = useMemo(() => decodeAddress(naddr), [naddr]);
  const { readRelays } = useAccount();
  const event = useAddress(address, readRelays);
  const author = useProfile(address?.pubkey);
  const meta = event ? articleMeta(event) : null;
  const [zapping, setZapping] = useState(false);
  const label = address ? kindLabel(address.kind) : null;
  const { colors } = useTheme();

  // Reading bookmark: where in the article (title to last line) reading stopped.
  const markKey = address ? `${address.kind}:${address.pubkey}:${address.identifier}` : null;
  const { mark, save: saveMark, remove: removeMark } = useReadMark(markKey);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollY = useRef(0);
  const [wrapY, setWrapY] = useState(0);
  const [article, setArticle] = useState({ y: 0, height: 0 });
  const articleTop = wrapY + article.y;
  const markY = mark && article.height ? articleTop + mark.at * article.height : null;
  // Offered when opening an article with a bookmark further down, until used or scrolled past.
  const [resumeDone, setResumeDone] = useState(false);
  const showResume = markY !== null && !resumeDone && markY > READ_LINE + 200;
  const onScroll = (y: number) => {
    scrollY.current = y;
    if (showResume && y + READ_LINE >= markY - 100) setResumeDone(true);
  };
  const jumpToMark = () => {
    setResumeDone(true);
    if (markY !== null) scrollRef.current?.scrollTo({ y: Math.max(0, markY - READ_LINE), animated: true });
  };
  const bookmark = {
    has: !!mark,
    onSet: () => {
      if (!article.height) return;
      saveMark((scrollY.current + READ_LINE - articleTop) / article.height);
      setResumeDone(true);
    },
    onJump: jumpToMark,
    onRemove: removeMark,
  };

  // Translation, like under a note: by tap, or by itself in auto mode.
  const tkey = event ? `${event.id}:${translateTarget}:${translation.provider}` : '';
  const [stored, setStored] = useState<{ key: string; state: TState }>({ key: '', state: { kind: 'idle' } });
  const [original, setOriginal] = useState(false);
  const skip = !event || translation.mode === 'off' || skipTranslation(event, translateTarget, translation.neverFrom);
  const auto = !skip && translation.mode === 'auto';
  // In auto mode the translation counts as loading right away.
  const state: TState = stored.key === tkey ? stored.state : { kind: auto ? 'loading' : 'idle' };
  const start = () => {
    if (!event || !meta) return;
    translateArticle(event, meta.title, meta.summary, translateTarget, translation)
      .then((result) => setStored({ key: tkey, state: result ? { kind: 'done', result } : { kind: 'same' } }))
      .catch(() => setStored({ key: tkey, state: { kind: 'error' } }));
  };
  const run = () => {
    setStored({ key: tkey, state: { kind: 'loading' } });
    setOriginal(false);
    start();
  };
  useEffect(() => {
    if (auto && stored.key !== tkey) start();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per event and target
  }, [tkey, auto]);
  const translated = state.kind === 'done' && !original ? state.result : null;
  const source = state.kind === 'done' ? state.result.source : event ? knownLanguage(event) : null;
  const sourceName = source ? languageName(source, lang) : '?';

  const title = translated?.title ?? (meta?.title || address?.identifier || '');
  const summary = translated?.summary ?? meta?.summary ?? '';
  const body = translated?.body ?? event?.content ?? '';
  // Some events repeat their summary as the first lines of the text: show it once.
  const squash = (x: string) => x.replace(/\s+/g, ' ').trim();
  // Compared on the originals: summary and text are translated separately and may come out a little different.
  const repeatsSummary = !!meta?.summary && squash(event?.content ?? '').startsWith(squash(meta.summary));

  return (
    <View style={styles.fill}>
    <Screen scroll scrollRef={scrollRef} onScroll={onScroll}>
      <Header title={label ? t(label.key, { kind: label.kind }) : t('article.label')} busy={event === undefined && !!address} />
      {!address || event === null ? <Text style={styles.dim}>{t('article.notFound')}</Text> : null}
      {event && meta && address ? (
        <View style={styles.wrap} onLayout={(e) => setWrapY(e.nativeEvent.layout.y)}>
          <ReaderText>
          <View
            style={styles.wrap}
            onLayout={(e) => {
              const { y, height } = e.nativeEvent.layout;
              setArticle((a) => (a.y === y && a.height === height ? a : { y, height }));
            }}>
          {/* The bookmark, in the margin at its place in the text. */}
          {mark && article.height ? (
            <View style={[styles.ribbon, { top: mark.at * article.height - 9 }]} pointerEvents="none">
              <BookmarkIcon color={colors.primary} size={16} />
            </View>
          ) : null}
          {meta.image ? <Image source={{ uri: meta.image }} style={styles.image} contentFit="cover" cachePolicy="memory-disk" /> : null}
          <Text style={styles.title} selectable>
            {title}
          </Text>
          <View style={styles.byline}>
            <Pressable style={styles.author} onPress={() => router.push({ pathname: '/profile/[pubkey]', params: { pubkey: address.pubkey } })}>
              <Avatar pubkey={address.pubkey} size={28} />
              <Text style={styles.name} numberOfLines={1}>
                {displayName(author, shortNpub(address.pubkey))}
              </Text>
            </Pressable>
            <Text style={styles.dim}>{new Date(meta.publishedAt * 1000).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' })}</Text>
            <Pressable onPress={() => setZapping(true)} hitSlop={10} accessibilityLabel="Zap">
              <Text style={styles.bolt}>⚡</Text>
            </Pressable>
          </View>
          {skip && state.kind !== 'done' ? null : (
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
              {state.kind === 'done' ? (
                <>
                  <Text style={styles.translateMeta}>{t('note.translatedFrom', { lang: sourceName })}</Text>
                  <Text style={styles.translateLink} onPress={() => setOriginal((o) => !o)}>
                    {original ? t('note.showTranslation') : t('note.showOriginal')}
                  </Text>
                  {source ? (
                    <Text style={styles.translateLink} onPress={() => updateTranslation({ neverFrom: [...new Set([...translation.neverFrom, source])] })}>
                      {t('note.neverTranslate', { lang: sourceName })}
                    </Text>
                  ) : null}
                </>
              ) : null}
            </View>
          )}
          {summary && !repeatsSummary ? <Text style={styles.summary}>{summary}</Text> : null}
          <AddressDetails event={event} />
          {body.trim() ? MARKDOWN_KINDS.has(event.kind) ? <Markdown text={body} /> : <Text style={styles.plain} selectable>{body}</Text> : null}
          </View>
          </ReaderText>
          <Comments event={event} address={address} />
          {/* Room for the reader button, so it does not cover the last lines. */}
          <View style={styles.buttonSpace} />
        </View>
      ) : null}
      {zapping && event ? <ZapSheet recipient={event.pubkey} event={event} onClose={() => setZapping(false)} /> : null}
    </Screen>
    {event && meta && showResume ? (
      <Pressable style={styles.resume} onPress={jumpToMark}>
        <BookmarkIcon color={colors.onPrimary} size={16} />
        <Text style={styles.resumeText}>{t('reader.resume')}</Text>
      </Pressable>
    ) : null}
    {event && meta ? <ReaderButton bookmark={bookmark} /> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    fill: { flex: 1, backgroundColor: colors.bg },
    wrap: { gap: space.md },
    buttonSpace: { height: 56 },
    // In the screen's side padding, left of the text.
    ribbon: { position: 'absolute', left: -space.md + 1, zIndex: 1 },
    resume: {
      position: 'absolute',
      left: space.lg,
      right: space.lg + 46 + space.sm,
      bottom: space.lg,
      height: 46,
      borderRadius: 23,
      backgroundColor: colors.primary,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: space.sm,
      elevation: 4,
    },
    resumeText: { color: colors.onPrimary, fontFamily: fonts.medium, fontSize: 14 },
    image: { width: '100%', aspectRatio: 1.91, borderRadius: 10, backgroundColor: colors.surface },
    title: { color: colors.text, fontFamily: fonts.bold, fontSize: 26, lineHeight: 32 },
    byline: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    author: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
    name: { flexShrink: 1, color: colors.text, fontFamily: fonts.medium, fontSize: 14 },
    dim: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 13 },
    bolt: { fontSize: 20, paddingLeft: space.sm },
    summary: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, fontStyle: 'italic' },
    plain: { color: colors.text, fontFamily: fonts.regular, fontSize: 16, lineHeight: 25 },
    translateRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 2, marginTop: -space.sm },
    translateLink: { color: colors.primary, fontSize: 13, fontFamily: fonts.medium },
    translateMeta: { color: colors.textDim, fontSize: 13, fontFamily: fonts.regular },
    comments: { gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.border },
    compose: { gap: space.sm },
    replyHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
    answer: { borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: space.xs },
  }),
);
