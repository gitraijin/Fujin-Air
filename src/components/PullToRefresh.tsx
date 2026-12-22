import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Animated, RefreshControl, StyleSheet, View } from 'react-native';

import { FujinPullView } from '../../modules/fujin-pull';

import { Mascot, type MascotAct } from './Mascot';

/** The list follows the finger at half its way, up to this far (dp). */
const DRAG = 0.5;
const MAX_PULL = 130;
/** Pulled this far, letting go refreshes; the list then rests here meanwhile. */
const TRIGGER = 84;
/** Even a very quick answer shows the mascot running this long. */
const MIN_RUN_MS = 900;
/** A server that never answers does not keep the list down for good. */
const MAX_RUN_MS = 15_000;
const MASCOT_WIDTH = 64;

/** Whether PullToRefresh works here; elsewhere lists keep the system's refresh control. */
export const canPull = FujinPullView !== null;

/** For a list inside PullToRefresh: the system's refresh control where the mascot is missing. */
export const systemRefresh = (onRefresh: () => unknown) => (canPull ? undefined : <RefreshControl refreshing={false} onRefresh={() => void onRefresh()} />);

/**
 * Pull to refresh with the mascot: he stands behind the top of the list, his
 * wind bag fills while the list is pulled down, and he runs while it loads.
 * `inverted`: for chats, whose newest is at the bottom; pulled up there, he
 * stands below the list.
 * `busy`: for lists whose reload returns nothing but tells when it is loading.
 */
export function PullToRefresh({
  onRefresh,
  busy = false,
  active = true,
  inverted = false,
  insetTop = 0,
  act = 'wind',
  children,
}: {
  onRefresh: () => unknown;
  busy?: boolean;
  active?: boolean;
  inverted?: boolean;
  insetTop?: number;
  act?: MascotAct;
  children: ReactNode;
}) {
  const [pull] = useState(() => new Animated.Value(0));
  // Which way the list is pulled: 1 down, -1 up.
  const [side, setSide] = useState<1 | -1>(1);
  const [phase, setPhase] = useState<'idle' | 'pull' | 'run'>('idle');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const stillBusy = useRef(busy);
  useEffect(() => {
    stillBusy.current = busy;
  }, [busy]);
  if (!FujinPullView) return children;

  const back = () =>
    Animated.timing(pull, { toValue: 0, duration: 220, useNativeDriver: true }).start(({ finished }) => {
      if (finished && alive.current) setPhase('idle');
    });
  const refresh = async (to: 1 | -1) => {
    setPhase('run');
    Animated.timing(pull, { toValue: to * TRIGGER, duration: 160, useNativeDriver: true }).start();
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const until = Date.now() + MAX_RUN_MS;
    await Promise.allSettled([Promise.race([onRefresh(), wait(MAX_RUN_MS)]), wait(MIN_RUN_MS)]);
    while (alive.current && stillBusy.current && Date.now() < until) await wait(150);
    if (alive.current) back();
  };
  const pulled = Animated.multiply(pull, side);
  const breath = pulled.interpolate({ inputRange: [TRIGGER * 0.3, TRIGGER], outputRange: [0, 1], extrapolate: 'clamp' });
  return (
    <View style={[styles.fill, inverted && styles.clip]}>
      {phase === 'idle' ? null : (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.mascot,
            {
              ...(side > 0 ? { top: insetTop } : { bottom: 0 }),
              opacity: pulled.interpolate({ inputRange: [TRIGGER * 0.3, TRIGGER * 0.7], outputRange: [0, 1], extrapolate: 'clamp' }),
              // Stays in the middle of the gap the list leaves.
              transform: [{ translateY: Animated.divide(Animated.subtract(pull, side * TRIGGER), 2) }],
            },
          ]}>
          <Mascot width={MASCOT_WIDTH} act={act} running={phase === 'run'} breath={phase === 'run' ? undefined : breath} />
        </Animated.View>
      )}
      <FujinPullView
        style={styles.fill}
        active={active && phase !== 'run'}
        inverted={inverted}
        onPull={(e) => {
          if (phase === 'run') return;
          if (phase === 'idle') setPhase('pull');
          const { distance } = e.nativeEvent;
          if (distance) setSide(distance > 0 ? 1 : -1);
          pull.setValue(Math.max(-MAX_PULL, Math.min(MAX_PULL, distance * DRAG)));
        }}
        onRelease={(e) => {
          if (phase === 'run') return;
          const { distance } = e.nativeEvent;
          if (Math.abs(distance) * DRAG >= TRIGGER) refresh(distance > 0 ? 1 : -1);
          else back();
        }}>
        <Animated.View style={[styles.fill, { transform: [{ translateY: pull }] }]}>{children}</Animated.View>
      </FujinPullView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // A chat's list moves up under the header, not over it.
  clip: { overflow: 'hidden' },
  mascot: { position: 'absolute', left: 0, right: 0, height: TRIGGER, alignItems: 'center', justifyContent: 'center' },
});
