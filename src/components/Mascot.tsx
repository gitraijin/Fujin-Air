import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { mixHex, useTheme } from '@/theme';

/**
 * The Fujin Air mascot: a small wind spirit in pixels, after Fujin, who carries
 * the winds in a bag over his head. Drawn as rows of letters, one per pixel:
 * P body, L light (bag, belt), H horns, K dark, W glint, C cheeks,
 * O coin, D its shaded edge.
 */
const COLS = 18;
const ROWS = 16;
/** Rows the bag takes at the top; the hands hold it below that. */
const BAG_ROWS = 4;

const BAG = [
  '....LLLLLLLLLL....',
  '..LLLLLLLLLLLLLL..',
  '.LLLL........LLLL.',
  '.LL............LL.',
];
/** Lies on his head, between the horns. */
const COIN = [
  '.......OOOO.......',
  '......OOWWOD......',
  '......OOWWOD......',
  '......OOWWOD......',
  '......OOWWOD......',
  '.......DDDD.......',
];
const BODY = [
  '.P..H........H..P.',
  '.P..HH......HH..P.',
  '.PP..PPPPPPPP..PP.',
  '..PPPPPPPPPPPPPP..',
  '...PPPPPPPPPPPP...',
  '...PPPPPPPPPPPP...',
  '...PPPPPPPPPPPP...',
  '...PCCPPKKPPCCP...',
  '...PPPPPPPPPPPP...',
  '....LLLLLLLLLL....',
];
const EYES_OPEN = ['.....KW....KW.....', '.....KK....KK.....', '.....KK....KK.....'];
const EYES_SHUT = ['..................', '..................', '....KKK....KKK....'];
const FEET_STAND = ['....PPP....PPP....', '....PPP....PPP....'];
const FEET_LEFT = ['....PPP....PPP....', '...........PPP....'];
const FEET_RIGHT = ['....PPP....PPP....', '....PPP...........'];

const BODY_ROW = BAG_ROWS;
const EYES_ROW = 8;
const FEET_ROW = 14;

/** One path per color; neighbours in a row become one box, slightly taller so no seams show. */
function pathsOf(rows: string[], top: number): { ink: string; d: string }[] {
  const paths = new Map<string, string>();
  rows.forEach((row, y) => {
    for (const run of row.matchAll(/([A-Z])\1*/g)) {
      const box = `M${run.index} ${top + y}h${run[0].length}v1.04h-${run[0].length}z`;
      paths.set(run[1], (paths.get(run[1]) ?? '') + box);
    }
  });
  return [...paths].map(([ink, d]) => ({ ink, d }));
}

const LAYERS = {
  bag: pathsOf(BAG, 0),
  coin: pathsOf(COIN, 0),
  body: pathsOf(BODY, BODY_ROW),
  open: pathsOf(EYES_OPEN, EYES_ROW),
  shut: pathsOf(EYES_SHUT, EYES_ROW),
  stand: pathsOf(FEET_STAND, FEET_ROW),
  left: pathsOf(FEET_LEFT, FEET_ROW),
  right: pathsOf(FEET_RIGHT, FEET_ROW),
};

function Layer({ name, width, palette }: { name: keyof typeof LAYERS; width: number; palette: Record<string, string> }) {
  return (
    <Svg style={StyleSheet.absoluteFill} width={width} height={(width * ROWS) / COLS} viewBox={`0 0 ${COLS} ${ROWS}`}>
      {LAYERS[name].map(({ ink, d }) => (
        <Path key={ink} d={d} fill={palette[ink]} />
      ))}
    </Svg>
  );
}

/** On for the first or the second half of a turn, without fading: pixel figures change in frames. */
const half = (v: Animated.Value, second: boolean) =>
  v.interpolate({ inputRange: [0, 0.499, 0.5, 1], outputRange: second ? [0, 0, 1, 1] : [1, 1, 0, 0] });

/** What he does: carry the wind, or (in the wallet) toss a coin and catch it. */
export type MascotAct = 'wind' | 'coin';

/** The coin's flight, in pixels up, and its turning (width) on the way: one toss per turn. */
const TOSS = { at: [0, 0.12, 0.3, 0.5, 0.7, 0.88, 1], up: [0, 0, -3.6, -5, -3.6, 0, 0] };
const FLIP = { at: [0, 0.12, 0.25, 0.38, 0.5, 0.63, 0.76, 0.88, 1], width: [1, 1, 0.15, 1, 0.15, 1, 0.15, 1, 1] };

/**
 * `running`: he trots with the wind blowing past, for loading. `breath` (0 to 1)
 * fills his bag, for pulling down; without it the bag is full. With `act`
 * "coin" the coin sinks onto his head instead, then he tosses it.
 */
export function Mascot({ width = 72, running = false, act = 'wind', breath }: { width?: number; running?: boolean; act?: MascotAct; breath?: Animated.AnimatedInterpolation<number> }) {
  const { colors } = useTheme();
  // The chosen accent color, or the theme's own while none is chosen.
  const accent = colors.primary;
  const palette = useMemo(
    () => ({
      P: accent,
      L: mixHex(accent, '#FFFFFF', 0.45),
      H: mixHex(accent, '#FFFFFF', 0.8),
      K: mixHex(accent, '#000000', 0.86),
      W: '#FFFFFF',
      C: mixHex(accent, '#FF8AB4', 0.75),
      O: '#F7931A',
      D: '#B8640A',
    }),
    [accent],
  );
  const [step] = useState(() => new Animated.Value(0));
  const [blink] = useState(() => new Animated.Value(0));
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((r) => alive && setReduced(r));
    return () => {
      alive = false;
    };
  }, []);
  const moving = running && !reduced;
  const coin = act === 'coin';
  useEffect(() => {
    if (!moving) return;
    const turn = (v: Animated.Value, duration: number) => Animated.loop(Animated.timing(v, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }));
    step.setValue(0);
    blink.setValue(0);
    const both = [turn(step, coin ? 900 : 460), turn(blink, 2600)];
    both.forEach((a) => a.start());
    return () => both.forEach((a) => a.stop());
  }, [moving, coin, step, blink]);

  const px = width / COLS;
  const height = px * ROWS;
  const shut = blink.interpolate({ inputRange: [0, 0.899, 0.9, 0.96, 0.961, 1], outputRange: [0, 0, 1, 1, 0, 0] });
  const open = Animated.subtract(1, shut);
  // Trotting; with the coin he dips as it lands and pushes it off again.
  const hop = coin
    ? step.interpolate({ inputRange: [0, 0.06, 0.12, 0.2, 0.88, 0.94, 1], outputRange: [px, px, 0, -px, 0, px, px] })
    : step.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, -px, 0, -px, 0] });
  const full = breath ?? step.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.8, 1] });
  const wind = colors.textFaint;
  return (
    <View style={{ width, height }} accessible={false} importantForAccessibility="no-hide-descendants">
      {moving && !coin
        ? [3, 7.5, 12].map((y, i) => (
            // The wind he lets out: short lines blowing off to both sides.
            <View key={y} style={StyleSheet.absoluteFill}>
              {[-1, 1].map((side) => (
                <Animated.View
                  key={side}
                  style={{
                    position: 'absolute',
                    top: y * px,
                    left: side < 0 ? -4 * px : width + px,
                    width: (i === 1 ? 4 : 3) * px,
                    height: Math.max(1, px * 0.7),
                    backgroundColor: wind,
                    opacity: step.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0.9, 0] }),
                    transform: [{ translateX: step.interpolate({ inputRange: [0, 1], outputRange: [0, side * (4 + i) * px] }) }],
                  }}
                />
              ))}
            </View>
          ))
        : null}
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateY: hop }] }]}>
        {coin ? null : (
          <Animated.View
            style={[
              styles.bag,
              { height: BAG_ROWS * px, transform: [{ scaleY: full.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] }) }] },
            ]}>
            <Layer name="bag" width={width} palette={palette} />
          </Animated.View>
        )}
        <Layer name="body" width={width} palette={palette} />
        {coin ? (
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              {
                transform: [
                  {
                    translateY: breath
                      ? breath.interpolate({ inputRange: [0, 1], outputRange: [-5 * px, 0] })
                      : step.interpolate({ inputRange: TOSS.at, outputRange: TOSS.up.map((up) => up * px) }),
                  },
                  { scaleX: breath ? 1 : step.interpolate({ inputRange: FLIP.at, outputRange: FLIP.width }) },
                ],
              },
            ]}>
            <Layer name="coin" width={width} palette={palette} />
          </Animated.View>
        ) : null}
        <Animated.View style={[StyleSheet.absoluteFill, moving && { opacity: open }]}>
          <Layer name="open" width={width} palette={palette} />
        </Animated.View>
        {moving ? (
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: shut }]}>
            <Layer name="shut" width={width} palette={palette} />
          </Animated.View>
        ) : null}
        {moving && !coin ? (
          [false, true].map((second) => (
            <Animated.View key={String(second)} style={[StyleSheet.absoluteFill, { opacity: half(step, second) }]}>
              <Layer name={second ? 'right' : 'left'} width={width} palette={palette} />
            </Animated.View>
          ))
        ) : (
          <Layer name="stand" width={width} palette={palette} />
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Grows upward out of his hands.
  bag: { position: 'absolute', left: 0, right: 0, top: 0, transformOrigin: 'bottom' },
});
