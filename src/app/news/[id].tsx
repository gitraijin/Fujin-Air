import { router, useLocalSearchParams } from 'expo-router';
import { openLink } from '@/lib/open-link';
import { type ComponentRef, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { CornerButtons, UP_ARROW_AFTER } from '@/components/CornerButtons';
import { LinkPreview } from '@/components/LinkPreview';
import { compactSats } from '@/components/NewsSection';
import { Markdown } from '@/components/Markdown';
import { PullToRefresh, systemRefresh } from '@/components/PullToRefresh';
import { RaijinMark } from '@/components/RaijinMark';
import { ReaderText } from '@/components/ReaderOptions';
import { Button, ErrorText, Header, Input, Mono, Screen } from '@/components/ui';
import { ZapSheet } from '@/components/ZapSheet';
import { TranslateRow, usePostTranslation } from '@/translate/TranslatePost';
import { relativeTime } from '@/lib/time';
import { type NewsComment, NewsLimit, newsMarkdown, TeamOnly, publishToNews, useNewsItem } from '@/news/news';
import { useAccount } from '@/nostr/account';
import { shortNpub } from '@/nostr/keys';
import { STORM_RELAY } from '@/nostr/relays';
import { displayName, useProfile } from '@/nostr/profiles';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';

const nowSeconds = () => Math.floor(Date.now() / 1000);

type Target = { id: string; pubkey: string; kind: number; name: string };

function CommentView({ c, depth, onReply }: { c: NewsComment; depth: number; onReply: (t: Target) => void }) {
  const styles = useStyles();
  const { t, lang } = usePreferences();
  const author = useProfile(c.event.pubkey);
  const name = displayName(author, shortNpub(c.event.pubkey));
  const [zapping, setZapping] = useState(false);
  return (
    <View style={[styles.comment, { marginLeft: Math.min(depth, 5) * 12 }]}>
      <View style={styles.cHead}>
        <Pressable onPress={() => setZapping(true)} hitSlop={8}>
          <Text style={styles.bolt}>⚡</Text>
        </Pressable>
        <Pressable onPress={() => router.push({ pathname: '/profile/[pubkey]', params: { pubkey: c.event.pubkey } })}>
          <Text style={styles.cName}>@{name}</Text>
        </Pressable>
        <Text style={styles.sats}>{`${compactSats(c.sats)} sats`}</Text>
        <Text style={styles.muted}>{relativeTime(c.event.created_at, lang)}</Text>
      </View>
      <Markdown text={newsMarkdown(c.event.content)} />
      <Pressable onPress={() => onReply({ id: c.event.id, pubkey: c.event.pubkey, kind: 1111, name })}>
        <Text style={styles.replyLink}>{t('news.reply')}</Text>
      </Pressable>
      {(c.children ?? []).map((child) => (
        <CommentView key={child.event.id} c={child} depth={depth + 1} onReply={onReply} />
      ))}
      {zapping ? <ZapSheet recipient={c.event.pubkey} event={c.event} onClose={() => setZapping(false)} /> : null}
    </View>
  );
}

/** One News post: link or text, zaps, and the comment tree with replies. */
export default function NewsItemScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, lang } = usePreferences();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, reload } = useNewsItem(id);
  const { canSign, sign } = useAccount();
  const author = useProfile(data?.item.event.pubkey);
  const [text, setText] = useState('');
  const [target, setTarget] = useState<Target | null>(null);
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState('');
  // The free allowance is used up: supporters comment without one.
  const [limited, setLimited] = useState(false);
  const [zapping, setZapping] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [farDown, setFarDown] = useState(false);
  // Title and text translated, by tap or in auto mode (as articles).
  const tr = usePostTranslation(data?.item.event, data?.item.title ?? '');

  const send = async () => {
    if (!data || !text.trim()) return;
    const item = data.item.event;
    const parent = target ?? { id: item.id, pubkey: item.pubkey, kind: 11, name: '' };
    setBusy(true);
    setSendError('');
    setLimited(false);
    try {
      await publishToNews(sign, {
        kind: 1111,
        created_at: nowSeconds(),
        content: text.trim(),
        tags: [
          ['E', item.id, STORM_RELAY, item.pubkey],
          ['K', '11'],
          ['P', item.pubkey],
          ['e', parent.id, STORM_RELAY, parent.pubkey],
          ['k', String(parent.kind)],
          ['p', parent.pubkey],
        ],
      });
      setText('');
      setTarget(null);
      setTimeout(reload, 800);
    } catch (e) {
      setLimited(e instanceof NewsLimit);
      setSendError(e instanceof NewsLimit ? t(e.what === 'posts' ? 'news.limitPosts' : 'news.limitComments') : e instanceof TeamOnly ? t('news.notSupporter') : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const item = data?.item;
  return (
    <Screen padded={false}>
      <View style={styles.top}>
        <Header title={t('news.title')} />
      </View>
      <PullToRefresh onRefresh={reload} busy={loading}>
        <ScrollView
          ref={scrollRef}
          scrollEventThrottle={100}
          onScroll={(e) => {
            const far = e.nativeEvent.contentOffset.y > UP_ARROW_AFTER;
            if (far !== farDown) setFarDown(far);
          }}
          contentContainerStyle={styles.body}
          refreshControl={systemRefresh(reload)} keyboardShouldPersistTaps="handled">
          {!item ? <Text style={styles.muted}>{loading ? '…' : t('common.error', { message: error })}</Text> : null}
          {item ? (
            <>
              <View style={styles.itemHead}>
                <Pressable onPress={() => setZapping(true)} hitSlop={8}>
                  <Text style={styles.bigBolt}>⚡</Text>
                </Pressable>
                <View style={styles.grow}>
                  <Pressable onPress={() => item.url && openLink(item.url)} disabled={!item.url}>
                    <Text style={styles.title}>
                      {tr.translated?.title ?? item.title}
                      {item.domain ? <Text style={styles.domain}>{`  (${item.domain})`}</Text> : null}
                    </Text>
                  </Pressable>
                  <Text style={styles.meta}>
                    <Text style={styles.sats}>{`${compactSats(item.sats)} sats`}</Text>
                    {`  ·  ${t('news.comments', { count: item.comments })}  ·  ${relativeTime(item.event.created_at, lang)}  ·  ~${item.territory}`}
                  </Text>
                </View>
              </View>
              <Pressable style={styles.authorRow} onPress={() => router.push({ pathname: '/profile/[pubkey]', params: { pubkey: item.event.pubkey } })}>
                <Avatar pubkey={item.event.pubkey} size={28} />
                <Text style={styles.cName}>@{displayName(author, shortNpub(item.event.pubkey))}</Text>
              </Pressable>
              {item.url ? <LinkPreview url={item.url} /> : null}
              <TranslateRow tr={tr} />
              {item.event.content ? (
                <ReaderText>
                  <Markdown text={newsMarkdown(tr.translated?.body ?? item.event.content)} />
                </ReaderText>
              ) : null}

              {canSign ? (
                <View style={styles.compose}>
                  {target ? (
                    <Pressable onPress={() => setTarget(null)}>
                      <Mono style={styles.muted}>{`${t('news.replyTo', { name: target.name })}  ✕`}</Mono>
                    </Pressable>
                  ) : null}
                  <Input value={text} onChangeText={setText} placeholder={t('news.commentPlaceholder')} multiline maxLength={20000} />
                  <ErrorText>{sendError}</ErrorText>
                  {limited ? <Button label={t('news.supportNoLimit')} icon={<RaijinMark size={22} />} variant="ghost" onPress={() => router.push('/storm')} /> : null}
                  <Button label={t('news.comment')} onPress={send} loading={busy} disabled={!text.trim()} />
                </View>
              ) : null}

              <ReaderText>
                {data.comments.map((c) => (
                  <CommentView key={c.event.id} c={c} depth={0} onReply={setTarget} />
                ))}
              </ReaderText>
              <Pressable onPress={() => openLink(`https://news.raijinhub.com/item/${item.event.id}`)}>
                <Text style={[styles.web, { color: colors.primary }]}>news.raijinhub.com ↗</Text>
              </Pressable>
            </>
          ) : null}
        </ScrollView>
      </PullToRefresh>
      {item ? <CornerButtons showTop={farDown} onTop={() => scrollRef.current?.scrollTo({ y: 0, animated: true })} /> : null}
      {zapping && item ? <ZapSheet recipient={item.event.pubkey} event={item.event} onClose={() => setZapping(false)} onPaid={() => setTimeout(reload, 5000)} /> : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    top: { paddingHorizontal: space.md },
    body: { padding: space.md, gap: space.md, paddingBottom: space.xl * 2 },
    grow: { flex: 1 },
    itemHead: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
    bigBolt: { fontSize: 26 },
    title: { color: colors.text, fontFamily: fonts.bold, fontSize: 20, lineHeight: 26 },
    domain: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 13 },
    meta: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12, marginTop: 4 },
    sats: { color: '#FFB000', fontFamily: fonts.bold, fontSize: 12 },
    authorRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    compose: { gap: space.sm },
    comment: { borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: space.sm, gap: 4, marginTop: space.sm },
    cHead: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    bolt: { fontSize: 16 },
    cName: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
    muted: { color: colors.textDim, fontSize: 12 },
    replyLink: { color: colors.textDim, fontSize: 12, fontFamily: fonts.medium },
    web: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 13, marginTop: space.md },
  }),
);
