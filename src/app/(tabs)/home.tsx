import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Animated, BackHandler, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { AutoHide } from '@/components/AutoHide';
import { Avatar } from '@/components/Avatar';
import { Feed } from '@/components/Feed';
import { Chevron, Header, Screen, Segmented } from '@/components/ui';
import { chromeSlide, useTabBarHeight } from '@/lib/chrome';
import { openSideMenu } from '@/lib/side-menu';
import { useAccount } from '@/nostr/account';
import { uniq } from '@/nostr/pool';
import { BOOTSTRAP_RELAYS } from '@/nostr/relays';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';

type Tab = 'following' | 'global';

/** Global: a small first page, then a quiet look for new notes once a minute. */
const GLOBAL_FEED = { mode: 'poll', page: 20, pollSeconds: 60 } as const;

/** After a choice the picker stays this long, so the new selection is seen before it moves up. */
const PICKED_MS = 260;
/** How far the choice moves between the header and the row below it. */
const PICKER_TRAVEL = 48;

/** A bird's feather (quill) for writing a note. */
function Feather({ color, cut }: { color: string; cut: string }) {
  return (
    <Svg width={30} height={30} viewBox="0 0 24 24">
      <Path d="M20.5 2.5 C13 3 7.5 7.5 6 15 L5.2 18.8 L8.5 17.8 C15.5 16.5 20 10.5 20.5 2.5 Z" fill={color} />
      {/* The shaft, running down through the vane to the quill tip */}
      <Path d="M17 6.5 C13 10 9.5 14 4 21" stroke={cut} strokeWidth={1.4} strokeLinecap="round" fill="none" />
      <Path d="M6.4 17.6 L3.6 21" stroke={color} strokeWidth={1.8} strokeLinecap="round" fill="none" />
      {/* Notches in the vane */}
      <Path d="M15.5 4.6 L14.6 7.6 M12.4 6.4 L12.2 10 M18.6 7.6 L15.6 8.8" stroke={cut} strokeWidth={1} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

export default function Home() {
  const styles = useStyles();
  const { colors } = useTheme();
  // The feed choice: only the active one stands in the header; a tap moves it
  // down into a row with all of them, a choice there moves back up.
  const [picking, setPicking] = useState(false);
  const [pick] = useState(() => new Animated.Value(0));
  const showPicker = useCallback(
    (open: boolean, delay = 0) => {
      setPicking(open);
      Animated.timing(pick, { toValue: open ? 1 : 0, duration: 220, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    },
    [pick],
  );
  // On the home screen, back (the swipe from the edge) opens the side menu instead of closing the app.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (picking) showPicker(false);
        else openSideMenu();
        return true;
      });
      return () => sub.remove();
    }, [picking, showPicker]),
  );
  const { t, showReplies } = usePreferences();
  const insets = useSafeAreaInsets();
  const { account, follows, followsLoaded, followsKnown, readRelays, canSign } = useAccount();
  const hasFollows = follows.length > 1;
  const [tab, setTab] = useState<Tab | null>(null);
  const [busy, setBusy] = useState(false);
  const [headHeight, setHeadHeight] = useState(0);
  // The tab bar lies over the feed; the screen itself already keeps clear of the bottom inset.
  const barSpace = Math.max(0, useTabBarHeight() - insets.bottom);
  const active: Tab = tab ?? (followsLoaded && !hasFollows ? 'global' : 'following');

  const filter = useMemo(() => {
    if (active === 'global') return { kinds: [1] };
    if (!followsKnown) return null;
    // Relays limit filter size; the newest follows are at the end of a contact list.
    return { kinds: [1, 6], authors: follows.slice(-1000) };
  }, [active, follows, followsKnown]);
  // Every relay is a connection with its own stream of events: keep the home feed to ten.
  const relays = useMemo(() => uniq([...readRelays, ...BOOTSTRAP_RELAYS]).slice(0, 10), [readRelays]);

  return (
    <Screen padded={false}>
      <View style={styles.stage}>
      {/* Lies over the feed and slides away while scrolling down. */}
      <AutoHide style={styles.top} onHeight={setHeadHeight}>
        <Header
          title="Fujin Air"
          titleNode={
            // The button itself stays in place (a second tap closes); only its label moves.
            <Pressable
              style={styles.current}
              onPress={() => showPicker(!picking)}
              accessibilityRole="button"
              accessibilityLabel={t(active === 'global' ? 'home.global' : 'home.following')}
              accessibilityState={{ expanded: picking }}>
              <Animated.View
                style={[
                  styles.currentLabel,
                  {
                    opacity: pick.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: 'clamp' }),
                    transform: [{ translateY: pick.interpolate({ inputRange: [0, 1], outputRange: [0, PICKER_TRAVEL] }) }],
                  },
                ]}
                pointerEvents="none">
                <Text style={styles.currentText} numberOfLines={1}>
                  {t(active === 'global' ? 'home.global' : 'home.following')}
                </Text>
                <Chevron dir="down" color={colors.textDim} size={16} />
              </Animated.View>
            </Pressable>
          }
          back={false}
          busy={busy}
          right={
            <View style={styles.headRight}>
              {account ? (
                <Pressable
                  onPress={() => router.push('/me')}
                  onLongPress={() => router.push('/accounts')}
                  hitSlop={8}
                  accessibilityLabel={t('tab.me')}
                  accessibilityHint={t('home.avatarHint')}>
                  <Avatar pubkey={account.pubkey} size={30} />
                </Pressable>
              ) : null}
            </View>
          }
        />
        {!canSign ? <Text style={styles.readonly}>{t('home.readonly')}</Text> : null}
      </AutoHide>
      <View style={styles.fill}>
        <Feed
          filter={filter}
          relays={relays}
          onLoading={setBusy}
          options={active === 'global' ? GLOBAL_FEED : undefined}
          tab="home"
          hideReplies={!showReplies}
          restoreKey={`home.${active}`}
          aboveFab={canSign}
          autoHide
          insetTop={headHeight}
          insetBottom={barSpace}
        />
        {canSign ? (
          // Sinks below the screen edge together with the tab bar.
          <Animated.View style={[styles.fab, { bottom: space.lg + barSpace }, chromeSlide(barSpace + space.lg + 56 + 16)]}>
            <Pressable style={styles.fabButton} onPress={() => router.push('/compose')} accessibilityLabel={t('compose.title')}>
              <Feather color={colors.onPrimary} cut={colors.primary} />
            </Pressable>
          </Animated.View>
        ) : null}
      </View>
      {/* A tap beside the choice closes it. */}
      {picking ? <Pressable style={StyleSheet.absoluteFill} onPress={() => showPicker(false)} accessible={false} /> : null}
      {/* Comes out from under the header, over the feed (which keeps its place). */}
      <Animated.View
        style={[
          styles.picker,
          { top: headHeight, opacity: pick, transform: [{ translateY: pick.interpolate({ inputRange: [0, 1], outputRange: [-PICKER_TRAVEL, 0] }) }] },
        ]}
        pointerEvents={picking ? 'auto' : 'none'}
        importantForAccessibility={picking ? 'auto' : 'no-hide-descendants'}>
        <Segmented
          options={[
            { value: 'following', label: t('home.following') },
            { value: 'global', label: t('home.global') },
          ]}
          value={active}
          onChange={(next) => {
            setTab(next);
            showPicker(false, PICKED_MS);
          }}
        />
      </Animated.View>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    // Clips the header while it slides up under the status bar.
    stage: { flex: 1, overflow: 'hidden' },
    top: { paddingHorizontal: space.md, gap: space.sm, paddingBottom: space.sm, backgroundColor: colors.bg },
    headRight: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    fill: { flex: 1 },
    current: { flex: 1, alignItems: 'center' },
    currentLabel: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: space.md },
    currentText: { color: colors.text, fontFamily: fonts.bold, fontSize: 17 },
    picker: { position: 'absolute', left: 0, right: 0, paddingHorizontal: space.md, paddingBottom: space.sm, backgroundColor: colors.bg },
    readonly: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12 },
    fab: {
      position: 'absolute',
      right: space.lg,
      bottom: space.lg,
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: colors.primary,
      elevation: 4,
    },
    fabButton: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  }),
);
