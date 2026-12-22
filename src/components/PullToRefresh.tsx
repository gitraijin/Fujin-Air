import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { FujinPullView } from '../../modules/fujin-pull';

import { Mascot } from './Mascot';

/** The list follows the finger at half its way, up to this far (dp). */
const DRAG = 0.5;
const MAX_PULL = 130;
/** Pulled this far, letting go refreshes; the list then rests here meanwhile. */
const TRIGGER = 84;
/** Even a very quick answer shows the mascot running this long. */
const MIN_RUN_MS = 900;
const MASCOT_WIDTH = 64;

/** Whether PullToRefresh works here; elsewhere lists keep the system's refresh control. */
export const canPull = FujinPullView !== null;

/**
 * Pull to refresh with the mascot: he stands behind the top of the list, his
 * wind bag fills while the list is pulled down, and he runs while it loads.
 */
export function PullToRefresh({ onRefresh, active = true, insetTop = 0, children }: { onRefresh: () => Promise<unknown>; active?: boolean; insetTop?: number; children: ReactNode }) {
  const [pull] = useState(() => new Animated.Value(0));
  const [phase, setPhase] = useState<'idle' | 'pull' | 'run'>('idle');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  if (!FujinPullView) return children;

  const back = () =>
    Animated.timing(pull, { toValue: 0, duration: 220, useNativeDriver: true }).start(({ finished }) => {
      if (finished && alive.current) setPhase('idle');
    });
  const refresh = async () => {
    setPhase('run');
    Animated.timing(pull, { toValue: TRIGGER, duration: 160, useNativeDriver: true }).start();
    await Promise.allSettled([onRefresh(), new Promise((r) => setTimeout(r, MIN_RUN_MS))]);
    if (alive.current) back();
  };
  const breath = pull.interpolate({ inputRange: [TRIGGER * 0.3, TRIGGER], outputRange: [0, 1], extrapolate: 'clamp' });
  return (
    <View style={styles.fill}>
      {phase === 'idle' ? null : (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.mascot,
            {
              top: insetTop,
              opacity: pull.interpolate({ inputRange: [TRIGGER * 0.3, TRIGGER * 0.7], outputRange: [0, 1], extrapolate: 'clamp' }),
              // Stays in the middle of the gap above the list.
              transform: [{ translateY: Animated.divide(Animated.subtract(pull, TRIGGER), 2) }],
            },
          ]}>
          <Mascot width={MASCOT_WIDTH} running={phase === 'run'} breath={phase === 'run' ? undefined : breath} />
        </Animated.View>
      )}
      <FujinPullView
        style={styles.fill}
        active={active && phase !== 'run'}
        onPull={(e) => {
          if (phase === 'run') return;
          if (phase === 'idle') setPhase('pull');
          pull.setValue(Math.min(MAX_PULL, e.nativeEvent.distance * DRAG));
        }}
        onRelease={(e) => {
          if (phase === 'run') return;
          if (e.nativeEvent.distance * DRAG >= TRIGGER) refresh();
          else back();
        }}>
        <Animated.View style={[styles.fill, { transform: [{ translateY: pull }] }]}>{children}</Animated.View>
      </FujinPullView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  mascot: { position: 'absolute', left: 0, right: 0, height: TRIGGER, alignItems: 'center', justifyContent: 'center' },
});
