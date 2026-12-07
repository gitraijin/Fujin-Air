import { type ReactNode, useState } from 'react';
import { Animated, type StyleProp, StyleSheet, type ViewStyle } from 'react-native';

import { chromeSlide } from '@/lib/chrome';

/**
 * Chrome that lies over a feed, pinned to the top or bottom edge, and slides
 * out over that edge while the chrome is hidden. Tells its height, so the
 * feed can leave that much room.
 */
export function AutoHide({
  children,
  style,
  edge = 'top',
  onHeight,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** The screen edge it slides out over: a header goes up, the tab bar down. */
  edge?: 'top' | 'bottom';
  onHeight?: (height: number) => void;
}) {
  const [height, setHeight] = useState(0);
  return (
    <Animated.View
      style={[styles.pin, edge === 'top' ? styles.top : styles.bottom, style, chromeSlide(edge === 'top' ? -height : height)]}
      onLayout={(e) => {
        const h = Math.round(e.nativeEvent.layout.height);
        setHeight(h);
        onHeight?.(h);
      }}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pin: { position: 'absolute', left: 0, right: 0, zIndex: 1 },
  top: { top: 0 },
  bottom: { bottom: 0 },
});
