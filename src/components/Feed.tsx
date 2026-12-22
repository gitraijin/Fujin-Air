import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { NetImage as Image } from '@/components/NetImage';
import { useIsFocused } from 'expo-router';
import type { Filter } from 'nostr-tools/filter';
import type { NostrEvent } from 'nostr-tools/pure';
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useAccount } from '@/nostr/account';
import { type FeedOptions, MAX_PENDING, replyTarget, useFeed } from '@/nostr/feed';
import { chromeSlide, setChromeHidden, showChrome } from '@/lib/chrome';
import { type FeedPosition, loadPosition, savePosition } from '@/lib/feed-position';
import { onTabReselect } from '@/lib/tab-events';
import { clearVisible, reportVisible } from '@/media/visibility';
import { useT } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';

import { NoteCard } from './NoteCard';
import { canPull, PullToRefresh } from './PullToRefresh';
import { ReaderButton } from './ReaderOptions';
import { Spinner } from './ui';
import { openNote } from '@/lib/open-note';

/** Scrolled this far (px), an arrow back to the top shows up. */
const UP_ARROW_AFTER = 1500;
/** autoHide: this far in one direction (px) hides or brings back the chrome. */
const CHROME_TRAVEL = 24;
/** autoHide: near the top the chrome always shows. */
const CHROME_TOP = 80;

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
/** How far the corner buttons slide down to leave the screen: two buttons, gaps, the feather. */
const CORNER_HIDE = space.lg + 56 + space.md + 2 * 46 + space.md + 24;

// A note counts as on screen when half of it is visible.
const VIEWABILITY = { itemVisiblePercentThreshold: 50 };

const IMAGE_URL = /https?:\/\/\S+?\.(?:jpe?g|png|gif|webp|avif)(?:\?\S*)?(?=\s|$)/i;

/** The first picture of a note (a link to an image file). */
export function firstImage(event: NostrEvent): string | null {
  return IMAGE_URL.exec(event.content)?.[0] ?? null;
}

const hasPicture = (event: NostrEvent) => event.kind === 1 && firstImage(event) !== null;

/** A square thumbnail of a note's first picture; opens the note. */
function Thumb({ event }: { event: NostrEvent }) {
  const styles = useStyles();
  const url = firstImage(event);
  return (
    <Pressable style={styles.thumb} onPress={() => openNote(event.id)}>
      {url ? <Image source={{ uri: url }} style={styles.thumbImage} contentFit="cover" cachePolicy="memory-disk" recyclingKey={event.id} /> : null}
    </Pressable>
  );
}

/** Scrolling list of notes for one filter, with "N new notes" and paging. */
export function Feed({
  filter,
  relays,
  header,
  render,
  exclude,
  hideIds,
  showMuted = false,
  onLoading,
  options,
  tab,
  hideReplies = false,
  onlyReplies = false,
  gallery = false,
  restoreKey,
  emptyText,
  aboveFab = false,
  reader = true,
  autoHide = false,
  insetTop = 0,
  insetBottom = 0,
}: {
  filter: Filter | null;
  relays: string[];
  header?: ReactElement;
  /** Custom row; default is a NoteCard. */
  render?: (event: NostrEvent) => ReactElement | null;
  /** Hide these authors (e.g. yourself in notifications). */
  exclude?: string;
  /** Leave out these notes (e.g. bookmarks just removed), without loading the list again. */
  hideIds?: ReadonlySet<string>;
  /** Show muted authors anyway (their own profile page). */
  showMuted?: boolean;
  /** Told when loading starts and ends (the header logo spins meanwhile). */
  onLoading?: (loading: boolean) => void;
  /** Live stream or polling, page size (see useFeed). */
  options?: FeedOptions;
  /** Tapping this tab again shows new notes and jumps to the top. */
  tab?: string;
  /** Leave out replies (kind 1 with a reply target); reposts stay. */
  hideReplies?: boolean;
  /** Only replies. */
  onlyReplies?: boolean;
  /** Only notes with pictures, as a grid of thumbnails. */
  gallery?: boolean;
  /** Remember the scroll position under this name and come back to it when the app opens again. */
  restoreKey?: string;
  /** What an empty list says (default: follow people to fill your feed). */
  emptyText?: string;
  /** A round button (the feather) sits in the bottom right corner: the back-to-top arrow goes above it. */
  aboveFab?: boolean;
  /** The "Aa" button for the reading settings (text size, font, background); on by default. */
  reader?: boolean;
  /** Scrolling down hides header, tab bar and feather (full screen); scrolling up brings them back. */
  autoHide?: boolean;
  /** Chrome lying over the top of the list (px): the first note starts below it. */
  insetTop?: number;
  /** Chrome lying over the bottom (the tab bar, px): the last note can scroll above it. */
  insetBottom?: number;
}) {
  const styles = useStyles();
  const t = useT();
  // undefined while the saved position is read (a few ms), then null or the position.
  const [anchor, setAnchor] = useState<{ key: string; pos: FeedPosition | null } | null>(null);
  const anchorPos = restoreKey ? (anchor?.key === restoreKey ? anchor.pos : undefined) : null;
  useEffect(() => {
    if (!restoreKey) return;
    let alive = true;
    loadPosition(restoreKey).then((pos) => alive && setAnchor({ key: restoreKey, pos }));
    return () => {
      alive = false;
    };
  }, [restoreKey]);
  const feedOptions = useMemo(() => {
    const base = anchorPos ? { ...options, around: anchorPos.at } : options;
    // The grid keeps only notes with a picture already while loading, in bigger pages.
    return gallery ? { ...base, page: 120, keep: hasPicture } : base;
  }, [options, anchorPos, gallery]);
  const { events: all, pending, showNew, refresh, loadMore, loading, exhausted } = useFeed(anchorPos === undefined ? null : filter, relays, feedOptions);
  const { muted } = useAccount();
  const listRef = useRef<FlashListRef<NostrEvent>>(null);
  const offset = useRef(0);
  const [farDown, setFarDown] = useState(false);
  const { colors } = useTheme();
  // Distance scrolled in the current direction (negative = up), for autoHide.
  const travel = useRef(0);

  const scrollUp = useCallback(() => {
    const far = offset.current > 4000;
    listRef.current?.scrollToOffset({ offset: 0, animated: !far });
    setFarDown(false);
  }, []);

  /** New notes in, then to the top: a short animated scroll, a jump when far down. */
  const toTop = useCallback(() => {
    showNew();
    const far = offset.current > 4000;
    requestAnimationFrame(() => listRef.current?.scrollToOffset({ offset: 0, animated: !far }));
  }, [showNew]);

  useEffect(() => (tab ? onTabReselect(tab, toTop) : undefined), [tab, toTop]);
  // Pull down at the top: ask the relays for what is new and show it.
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    refresh().finally(() => setRefreshing(false));
  }, [refresh]);
  // A grid with only a few pictures does not reach its end to load more: fill it up.
  useEffect(() => {
    if (gallery && filter && !loading && !exhausted && all.length < 30) loadMore();
  }, [gallery, filter, loading, exhausted, all.length, loadMore]);
  useEffect(() => {
    onLoading?.(loading);
  }, [loading, onLoading]);
  // Muted authors disappear everywhere, also as reposters and as reposted authors.
  const events = useMemo(() => {
    const hidden = showMuted ? [] : muted;
    const base = all.filter((e) => {
      const reply = e.kind === 1 && !!replyTarget(e).reply;
      if (hideReplies && reply) return false;
      if (onlyReplies && !reply) return false;
      if (gallery && (e.kind !== 1 || !firstImage(e))) return false;
      if (hideIds?.has(e.id)) return false;
      return true;
    });
    if (!hidden.length && !exclude) return base;
    const set = new Set(exclude ? [...hidden, exclude] : hidden);
    return base.filter((e) => !set.has(e.pubkey) && !(e.kind === 6 && e.tags.some((t) => t[0] === 'p' && set.has(t[1]))));
  }, [all, muted, exclude, showMuted, hideReplies, onlyReplies, gallery, hideIds]);

  // Videos play only in the feed on screen: another tab or screen on top pauses them.
  const [feedId] = useState(() => `feed${Math.random().toString(36).slice(2)}`);
  const focused = useIsFocused();
  const visibleIds = useRef<string[]>([]);
  useEffect(() => {
    if (focused) reportVisible(feedId, visibleIds.current);
    else clearVisible(feedId);
    return () => clearVisible(feedId);
  }, [focused, feedId]);
  // Leaving the screen (another tab, a note on top) brings the chrome back.
  useEffect(() => {
    if (!autoHide || !focused) return;
    return showChrome;
  }, [autoHide, focused]);

  // Back to where the user left off: once, as soon as that note is in the list.
  const restored = useRef<string | null>(null);
  useEffect(() => {
    if (!restoreKey || restored.current === restoreKey || anchorPos === undefined) return;
    if (!anchorPos) {
      restored.current = restoreKey;
      return;
    }
    const index = events.findIndex((e) => e.id === anchorPos.id);
    if (index > 0) {
      restored.current = restoreKey;
      requestAnimationFrame(() => listRef.current?.scrollToIndex({ index, animated: false, viewOffset: insetTop }));
      // Item heights are only estimates until measured: correct once they are.
      setTimeout(() => listRef.current?.scrollToIndex({ index, animated: false, viewOffset: insetTop }), 350);
    } else if (!loading && events.length) {
      restored.current = restoreKey; // not there any more: stay at the top
    }
  }, [restoreKey, anchorPos, events, loading, insetTop]);

  // The "new notes" pill sits below the header and moves up with it.
  const pillShift = [{ marginTop: insetTop }, chromeSlide(-insetTop)];

  return (
    <View style={styles.fill}>
      <PullToRefresh onRefresh={refresh} active={!!filter} insetTop={insetTop}>
        <FlashList
          ref={listRef}
          data={events}
          onScroll={(e) => {
            const y = e.nativeEvent.contentOffset.y;
            const dy = y - offset.current;
            offset.current = y;
            if (autoHide) {
              if (y < CHROME_TOP) {
                travel.current = 0;
                setChromeHidden(false);
              } else if (Math.abs(dy) < 1500) {
                // (bigger jumps are scrollToIndex/scrollToOffset, not a finger)
                travel.current = Math.sign(dy) === Math.sign(travel.current) ? travel.current + dy : dy;
                if (travel.current > CHROME_TRAVEL) setChromeHidden(true);
                else if (travel.current < -CHROME_TRAVEL) setChromeHidden(false);
              }
            }
            const far = offset.current > UP_ARROW_AFTER;
            if (far !== farDown) setFarDown(far);
            if (restoreKey && offset.current < 40 && restored.current === restoreKey) savePosition(restoreKey, null);
          }}
          viewabilityConfig={VIEWABILITY}
          onViewableItemsChanged={({ viewableItems }) => {
            const shown = viewableItems.filter((v) => v.isViewable).map((v) => v.item as NostrEvent);
            visibleIds.current = shown.map((e) => e.id);
            if (focused) reportVisible(feedId, visibleIds.current);
            const first = shown[0];
            if (restoreKey && first && restored.current === restoreKey && offset.current >= 40) savePosition(restoreKey, { id: first.id, at: first.created_at });
          }}
          scrollEventThrottle={autoHide ? 32 : 200}
          keyExtractor={(e) => e.id}
          numColumns={gallery ? 3 : 1}
          // The grid is scrolled fast: draw further ahead so no empty squares show.
          drawDistance={gallery ? 2000 : undefined}
          renderItem={({ item }) => (gallery ? <Thumb event={item} /> : render ? render(item) : <NoteCard event={item} />)}
          refreshControl={
            // Android: the mascot (PullToRefresh) instead.
            filter && !canPull ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                progressViewOffset={insetTop}
                colors={[colors.primary]}
                tintColor={colors.primary}
                progressBackgroundColor={colors.surface}
              />
            ) : undefined
          }
          onEndReached={loadMore}
          // The grid moves fast (three pictures a row): start loading well before the end.
          onEndReachedThreshold={gallery ? 2 : 0.6}
          ListHeaderComponent={
            insetTop ? (
              <>
                <View style={{ height: insetTop }} />
                {header}
              </>
            ) : (
              header
            )
          }
          ListEmptyComponent={
            // Nothing there yet: the mascot running instead of an empty screen.
            loading || !filter || anchorPos === undefined ? <Spinner size={64} style={styles.loading} /> : <Text style={styles.empty}>{emptyText ?? t('home.empty')}</Text>
          }
          ListFooterComponent={
            <>
              {loading && events.length ? <Spinner /> : null}
              {insetBottom ? <View style={{ height: insetBottom }} /> : null}
            </>
          }
        />
      </PullToRefresh>
      {/* Bottom right, above the feather: the reading settings, and far down an
          arrow back to the top. Both slide away with the chrome while scrolling down. */}
      <Animated.View
        pointerEvents="box-none"
        style={[styles.corner, aboveFab && styles.cornerAboveFab, { marginBottom: insetBottom }, chromeSlide(insetBottom + CORNER_HIDE)]}>
        {farDown ? (
          <AnimatedPressable style={styles.up} onPress={scrollUp} accessibilityLabel={t('feed.toTop')} hitSlop={6}>
            <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={colors.primary} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M12 19 V5 M5.5 11.5 L12 5 L18.5 11.5" />
            </Svg>
          </AnimatedPressable>
        ) : null}
        {reader ? <ReaderButton inline /> : null}
      </Animated.View>
      {/* A few new notes: a clear pill. Many (global): small, faded, off to the right. */}
      {pending > 0 && pending < 10 ? (
        <AnimatedPressable style={[styles.pill, pillShift]} onPress={toTop}>
          <Text style={styles.pillText}>↑ {t('home.newNotes', { count: pending })}</Text>
        </AnimatedPressable>
      ) : null}
      {pending >= 10 ? (
        <AnimatedPressable style={[styles.pillSmall, pillShift]} onPress={toTop} accessibilityLabel={t('home.newNotes', { count: pending })}>
          <Text style={styles.pillSmallText}>↑ {pending >= MAX_PENDING ? `${MAX_PENDING}+` : pending}</Text>
        </AnimatedPressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    thumb: { flex: 1, aspectRatio: 1, margin: 1, backgroundColor: colors.surface },
    thumbImage: { width: '100%', height: '100%' },
    empty: { color: colors.textDim, textAlign: 'center', padding: space.xl },
    loading: { paddingTop: 96 },
    // Right side, centred over the 56 px feather where there is one.
    corner: { position: 'absolute', right: space.lg, bottom: space.lg, alignItems: 'center', gap: space.md },
    // Centered over the 56 dp feather, above it.
    cornerAboveFab: { right: space.lg + 5, bottom: space.lg + 56 + space.md },
    up: {
      width: 46,
      height: 46,
      borderRadius: 23,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
      elevation: 4,
    },
    pill: {
      position: 'absolute',
      top: space.sm,
      alignSelf: 'center',
      backgroundColor: colors.primary,
      paddingHorizontal: space.md,
      paddingVertical: 6,
      borderRadius: 16,
    },
    pillText: { color: colors.onPrimary, fontFamily: fonts.medium, fontSize: 12 },
    pillSmall: {
      position: 'absolute',
      top: space.xs,
      right: 64,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 12,
      opacity: 0.75,
    },
    pillSmallText: { color: colors.textDim, fontFamily: fonts.bold, fontSize: 11 },
  }),
);
