import { useSyncExternalStore } from 'react';
import { Animated } from 'react-native';

/**
 * Whether the screen's chrome (header, tab bar, feather) is tucked away so a
 * feed fills the screen. Scrolling down hides it, scrolling up brings it back.
 * One animated value for all of them: 0 = shown, 1 = hidden. The chrome lies
 * over the feed and only slides (transform, native driver): the list never
 * changes size, so nothing is laid out again while it moves.
 */
export const chromeAnim = new Animated.Value(0);
let hidden = false;

export function setChromeHidden(value: boolean) {
  if (hidden === value) return;
  hidden = value;
  Animated.timing(chromeAnim, { toValue: value ? 1 : 0, duration: 200, useNativeDriver: true }).start();
}

export const showChrome = () => setChromeHidden(false);

/** Moves with the chrome: 0 while it shows, `distance` px once hidden (negative = up). */
export const chromeSlide = (distance: number) => ({
  transform: [{ translateY: chromeAnim.interpolate({ inputRange: [0, 1], outputRange: [0, distance] }) }],
});

// Height of the tab bar (with the mini player and the bottom inset), which lies over the screens.
let barHeight = 0;
const listeners = new Set<() => void>();

export function setTabBarHeight(h: number) {
  if (h === barHeight) return;
  barHeight = h;
  for (const l of listeners) l();
}

export function useTabBarHeight(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => barHeight,
  );
}
