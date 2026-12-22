import { router } from 'expo-router';
import { openLink } from '@/lib/open-link';
import { useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { relativeTime } from '@/lib/time';
import { type NewsItem, type NewsSort, useNewsList, useTerritories } from '@/news/news';
import { shortNpub } from '@/nostr/keys';
import { displayName, useProfile } from '@/nostr/profiles';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';

import { CornerButtons, UP_ARROW_AFTER } from './CornerButtons';
import { PullToRefresh, systemRefresh } from './PullToRefresh';
import { ReaderText } from './ReaderOptions';
import { Chips } from './ui';
import { ZapSheet } from './ZapSheet';

export function compactSats(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

/** Discover → News: RaijinNews (like stacker.news) with territories, hot/new/top and zaps. */
export function NewsSection() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, lang } = usePreferences();
  const [sort, setSort] = useState<NewsSort>('hot');
  const [territory, setTerritory] = useState('');
  const [when, setWhen] = useState('week');
  const list = useNewsList(sort, territory, when);
  const terr = useTerritories();
  const listRef = useRef<FlatList<NewsItem>>(null);
  const [farDown, setFarDown] = useState(false);

  return (
    <View style={styles.fill}>
      <View style={styles.bar}>
        <Chips<NewsSort>
          options={[
            { value: 'hot', label: t('news.hot') },
            { value: 'recent', label: t('news.recent') },
            { value: 'top', label: t('news.top') },
          ]}
          value={sort}
          onChange={setSort}
        />
        <Pressable style={[styles.post, { backgroundColor: colors.primary }]} onPress={() => router.push({ pathname: '/news/post', params: { t: territory } })}>
          <Text style={[styles.postText, { color: colors.onPrimary }]}>＋ {t('news.post')}</Text>
        </Pressable>
      </View>
      {sort === 'top' ? (
        <View style={styles.bar}>
          <Chips
            options={['day', 'week', 'month', 'year', 'all'].map((w) => ({ value: w, label: t(`news.when.${w}` as 'news.when.day') }))}
            value={when}
            onChange={setWhen}
          />
        </View>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.terrRow} contentContainerStyle={styles.terrContent}>
        <Pressable onPress={() => setTerritory('')}>
          <Text style={[styles.terr, territory === '' && { color: colors.primary }]}>{t('news.all')}</Text>
        </Pressable>
        {(terr.data?.territories ?? []).map((x) => (
          <Pressable key={x.slug} onPress={() => setTerritory(x.slug)}>
            <Text style={[styles.terr, territory === x.slug && { color: colors.primary }]}>~{x.slug}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {/* Titles and lines follow the reading settings (text size, font). */}
      <ReaderText>
      <PullToRefresh onRefresh={list.reload} busy={list.loading}>
        <FlatList
          ref={listRef}
          scrollEventThrottle={100}
          onScroll={(e) => {
            const far = e.nativeEvent.contentOffset.y > UP_ARROW_AFTER;
            if (far !== farDown) setFarDown(far);
          }}
          data={list.data ?? []}
          keyExtractor={(i) => i.event.id}
          contentContainerStyle={styles.list}
          refreshControl={systemRefresh(list.reload)}
          ListEmptyComponent={<Text style={styles.empty}>{list.loading ? '…' : list.error ? t('common.error', { message: list.error }) : t('news.empty')}</Text>}
          renderItem={({ item, index }) => <NewsRow item={item} rank={index + 1} lang={lang} />}
        />
      </PullToRefresh>
      </ReaderText>
      <CornerButtons showTop={farDown} onTop={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })} />
    </View>
  );
}

function NewsRow({ item, rank, lang }: { item: NewsItem; rank: number; lang: string }) {
  const styles = useStyles();
  const { t } = usePreferences();
  const author = useProfile(item.event.pubkey);
  const [zapping, setZapping] = useState(false);
  const open = () => router.push({ pathname: '/news/[id]', params: { id: item.event.id } });
  return (
    <View style={styles.row}>
      <Text style={styles.rank}>{item.pinned ? '📌' : rank}</Text>
      <Pressable onPress={() => setZapping(true)} hitSlop={8} accessibilityLabel={t('zap.button')}>
        <Text style={styles.bolt}>⚡</Text>
      </Pressable>
      <View style={styles.grow}>
        <Pressable onPress={() => (item.url ? openLink(item.url) : open())}>
          <Text style={styles.title}>
            {item.title}
            {item.domain ? <Text style={styles.domain}>{`  (${item.domain})`}</Text> : null}
          </Text>
        </Pressable>
        <Pressable onPress={open}>
          <Text style={styles.meta} numberOfLines={2}>
            <Text style={styles.sats}>{`${compactSats(item.sats)} sats`}</Text>
            {`  ·  ${t('news.comments', { count: item.comments })}  ·  @${displayName(author, shortNpub(item.event.pubkey))}  ·  ${relativeTime(item.event.created_at, lang)}  ·  ~${item.territory}`}
          </Text>
        </Pressable>
      </View>
      {zapping ? <ZapSheet recipient={item.event.pubkey} event={item.event} onClose={() => setZapping(false)} /> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    grow: { flex: 1 },
    bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, paddingHorizontal: space.md, paddingTop: space.sm },
    post: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
    postText: { fontFamily: fonts.bold, fontSize: 13 },
    terrRow: { flexGrow: 0, marginTop: space.sm },
    terrContent: { gap: 14, paddingHorizontal: space.md, paddingVertical: 4 },
    terr: { color: colors.textDim, fontFamily: fonts.medium, fontSize: 13 },
    list: { paddingHorizontal: space.sm, paddingBottom: space.xl * 2 },
    empty: { color: colors.textDim, textAlign: 'center', padding: space.xl },
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, paddingVertical: 9, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    rank: { width: 24, textAlign: 'right', color: colors.textDim, fontSize: 13, paddingTop: 3 },
    bolt: { fontSize: 20, paddingHorizontal: 2 },
    title: { color: colors.text, fontFamily: fonts.bold, fontSize: 15, lineHeight: 20 },
    domain: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12 },
    meta: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12, marginTop: 3, lineHeight: 17 },
    sats: { color: '#FFB000', fontFamily: fonts.bold },
  }),
);
