import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { mixHex, useTheme } from '@/theme';

import { MARK_LAYERS } from './brand-mark-paths';

// The colors the generated mark is drawn in (Fujin purple).
const PURPLE = '#9B4DFF';
const PURPLE_LIGHT = '#C4A0FF';
const PURPLE_DARK = '#160D28';

/** The mark's colors for an accent: ring and face in the accent, ticks lighter, the drum skin almost black. */
function markColors(accent: string | null): Record<string, string> {
  if (!accent || accent.toUpperCase() === PURPLE) return {};
  return {
    [PURPLE]: accent,
    [PURPLE_LIGHT]: mixHex(accent, '#FFFFFF', 0.45),
    [PURPLE_DARK]: mixHex(mixHex(accent, '#000000', 0.86), '#0A0A0A', 0.3),
  };
}

/** Loading often flickers on and off; keep turning this long after the last "on". */
const LINGER_MS = 700;

/**
 * The Fujin mark: one taiko drum from the spinning drum ring on raijinhub.com,
 * in the user's accent color (Fujin purple by default). `spin` turns it (not
 * with reduced motion): fast while something loads, or slowly like on the site
 * with a long `period`. It keeps turning through short gaps and, when it stops,
 * finishes its turn, so it always comes to rest upright.
 */
export function BrandMark({ size = 40, spin = false, face = true, period = 1200 }: { size?: number; spin?: boolean; face?: boolean; period?: number }) {
  const [turn] = useState(() => new Animated.Value(0));
  const [turning, setTurning] = useState(false);
  const [reduced, setReduced] = useState(false);
  const { settings } = useTheme();
  const palette = useMemo(() => markColors(settings.accent), [settings.accent]);

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((r) => alive && setReduced(r));
    return () => {
      alive = false;
    };
  }, []);

  // Start at once, stop only after a quiet moment.
  useEffect(() => {
    if (spin) {
      const start = setTimeout(() => setTurning(true), 0);
      return () => clearTimeout(start);
    }
    const stop = setTimeout(() => setTurning(false), LINGER_MS);
    return () => clearTimeout(stop);
  }, [spin]);

  useEffect(() => {
    if (!turning || reduced) return;
    let running = true;
    // Whole turns from wherever the drum is now (no jump back to 0°).
    const step = () => {
      turn.stopAnimation((value) => {
        if (!running) return;
        const target = Math.floor(value) + 1;
        Animated.timing(turn, { toValue: target, duration: (target - value) * period, easing: Easing.linear, useNativeDriver: true }).start(
          ({ finished }) => finished && running && step(),
        );
      });
    };
    step();
    return () => {
      running = false;
      // Finish this turn with a soft landing, upright.
      turn.stopAnimation((value) => {
        const target = Math.ceil(value - 0.001);
        if (target - value < 0.001) return;
        Animated.timing(turn, { toValue: target, duration: Math.max(150, (target - value) * period * 1.6), easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      });
    };
  }, [turning, reduced, turn, period]);

  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'], extrapolate: 'extend' });
  return (
    <Animated.View style={{ width: size, height: size, transform: [{ rotate }] }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Fujin Air logo">
        {MARK_LAYERS.filter((layer) => face || !layer.face).map((layer) => (
          <Path key={layer.color + layer.d.length} d={layer.d} fill={palette[layer.color] ?? layer.color} fillRule="evenodd" />
        ))}
      </Svg>
    </Animated.View>
  );
}
