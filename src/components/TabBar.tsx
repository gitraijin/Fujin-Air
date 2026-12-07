import type { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { setTabBarHeight, showChrome } from '@/lib/chrome';
import { emitTabReselect } from '@/lib/tab-events';
import { MiniPlayer } from '@/media/audio';
import { useMessages } from '@/nostr/dm';
import { useT } from '@/preferences/PreferencesContext';
import { makeStyles, useTheme } from '@/theme';

import { AutoHide } from './AutoHide';

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

/** Line icons in a 24 box, drawn with a 2.2 stroke. */
const ICONS: Record<string, (color: string) => React.ReactNode> = {
  home: (c) => <Path d="M4 11 L12 4 L20 11 V20 H14.5 V14.5 H9.5 V20 H4 Z" stroke={c} />,
  // A compass: search plus live streams, podcasts and runs.
  search: (c) => (
    <>
      <Circle cx="12" cy="12" r="8.5" stroke={c} />
      <Path d="M15.5 8.5 L13.4 13.4 L8.5 15.5 L10.6 10.6 Z" stroke={c} />
    </>
  ),
  // An envelope: messages are letters between two people.
  messages: (c) => <Path d="M3.5 6.5 H20.5 V18 H3.5 Z M4 7 L12 13 L20 7" stroke={c} />,
  wallet: (c) => (
    <>
      <Path d="M3.5 8 H20.5 V19.5 H3.5 Z M6 8 L16 4.5 L17.3 8" stroke={c} />
      <Path d="M15.5 12 H20.5 V15.5 H15.5 Z" stroke={c} />
    </>
  ),
  notifications: (c) => <Path d="M6 17 V11 C6 7.5 8.5 5 12 5 C15.5 5 18 7.5 18 11 V17 L19.5 18.5 H4.5 Z M10 20.5 H14" stroke={c} />,
  me: (c) => (
    <>
      <Circle cx="12" cy="8.5" r="3.8" stroke={c} />
      <Path d="M4.5 20 C5.5 15.5 8.5 13.5 12 13.5 C15.5 13.5 18.5 15.5 19.5 20" stroke={c} />
    </>
  ),
};

/** The tabs in the bar; "me" is a tab too, but opened from the avatar in the home header. */
const LABELS = { home: 'tab.home', search: 'tab.discover', messages: 'tab.messages', wallet: 'tab.wallet', notifications: 'tab.notifications' } as const;

/** Bottom navigation of the main tabs (custom bar for expo-router Tabs). */
export function TabBar({ state, emitter, navigateToTab }: TabBarProps) {
  const styles = useStyles();
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  // Chats with unread messages from people you know (requests do not count here).
  const unreadChats = useMessages().unread.known;
  return (
    // Lies over the screens (they leave room for it) and sinks away while a feed scrolls down.
    <AutoHide edge="bottom" onHeight={setTabBarHeight}>
      <MiniPlayer />
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 6) }]}>
      {state.routes.map((route, index) => {
        const name = route.name as keyof typeof LABELS;
        if (!(name in LABELS)) return null;
        const active = state.index === index;
        const color = active ? colors.primary : colors.textDim;
        return (
          <Pressable
            key={route.key}
            style={styles.tab}
            accessibilityRole="tab"
            accessibilityLabel={t(LABELS[name])}
            accessibilityState={{ selected: active }}
            onPress={() => {
              const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (event.defaultPrevented) return;
              showChrome();
              if (active) emitTabReselect(name);
              else navigateToTab(route.key);
            }}>
            {/* Icons only: the names are for screen readers. */}
            <Svg width={28} height={28} viewBox="0 0 24 24" fill="none" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
              {ICONS[name](color)}
            </Svg>
            {name === 'messages' && unreadChats ? <Text style={styles.badge}>{unreadChats > 9 ? '9+' : unreadChats}</Text> : null}
            <View style={[styles.dot, active && { backgroundColor: colors.primary }]} />
          </Pressable>
        );
      })}
    </View>
    </AutoHide>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderStrong,
      backgroundColor: colors.bg,
      paddingTop: 7,
    },
    tab: { flex: 1, alignItems: 'center', gap: 5, paddingHorizontal: 2, paddingTop: 4 },
    // Marks the active tab now that there are no labels.
    dot: { width: 5, height: 5, borderRadius: 3 },
    badge: {
      position: 'absolute',
      top: 0,
      left: '52%',
      minWidth: 18,
      paddingHorizontal: 4,
      borderRadius: 9,
      overflow: 'hidden',
      backgroundColor: colors.primary,
      color: colors.onPrimary,
      fontSize: 11,
      fontWeight: '700',
      lineHeight: 18,
      textAlign: 'center',
    },
  }),
);
