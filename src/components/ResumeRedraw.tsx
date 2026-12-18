import { useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

/**
 * Back in the front after a while, the screen could stay blank (white) until
 * it was touched: the views were there, but nothing made Android draw a new
 * frame (a touch did). On return this changes one invisible pixel a few times,
 * so a real change reaches the screen and the whole window is drawn again.
 */
const KICKS_MS = [0, 120, 400, 1000];

export function ResumeRedraw() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let timers: ReturnType<typeof setTimeout>[] = [];
    const sub = AppState.addEventListener('change', (state) => {
      timers.forEach(clearTimeout);
      timers = [];
      if (state !== 'active') return;
      timers = KICKS_MS.map((ms) => setTimeout(() => requestAnimationFrame(() => setTick((n) => n + 1)), ms));
    });
    return () => {
      timers.forEach(clearTimeout);
      sub.remove();
    };
  }, []);
  return (
    <View
      pointerEvents="none"
      collapsable={false}
      style={[styles.pixel, { backgroundColor: tick % 2 ? 'rgba(0,0,0,0.01)' : 'rgba(0,0,0,0.02)' }]}
    />
  );
}

const styles = StyleSheet.create({
  pixel: { position: 'absolute', top: 0, left: 0, width: 1, height: 1 },
});
