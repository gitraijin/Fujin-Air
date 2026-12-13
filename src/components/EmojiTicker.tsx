import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { useNoteVisible } from '@/media/visibility';

import { reactionGlyph } from './ReactionLayer';

/** How long each received emoji stays before the next one rolls in. */
const STEP_MS = 1900;
/** With only one emoji: a heartbeat this often. */
const BEAT_MS = 3200;

/**
 * The emojis a note already got from other people, next to the ♡: one at a
 * time, each rolling up and popping in after the other. A single emoji beats
 * now and then; a new one arriving shows at once. Moves only while its note
 * is on screen.
 */
export function EmojiTicker({ emojis, size = 13 }: { emojis: string[]; size?: number }) {
  const visible = useNoteVisible();
  const [index, setIndex] = useState(0);
  const [prev, setPrev] = useState<string | null>(null);
  const [roll] = useState(() => new Animated.Value(1));
  const [beat] = useState(() => new Animated.Value(0));
  const count = emojis.length;
  const current = count ? emojis[index % count] : null;
  // Notes on screen should not all change in the same moment.
  const [offset] = useState(() => Math.floor(Math.random() * 900));

  const at = useRef(0);
  const show = (next: number, from: string | null) => {
    at.current = next;
    setPrev(from);
    setIndex(next);
    roll.setValue(0);
    Animated.spring(roll, { toValue: 1, friction: 5, tension: 140, useNativeDriver: true }).start();
  };

  // A new emoji (someone just reacted): straight to it.
  const known = useRef(emojis);
  useEffect(() => {
    const fresh = emojis.find((e) => !known.current.includes(e));
    known.current = emojis;
    if (fresh && visible) show(emojis.indexOf(fresh), current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emojis.join('')]);

  useEffect(() => {
    if (!visible || count === 0) return;
    if (count === 1) {
      const pulse = () =>
        Animated.sequence([
          Animated.timing(beat, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.spring(beat, { toValue: 0, friction: 3, tension: 120, useNativeDriver: true }),
        ]).start();
      let timer: ReturnType<typeof setInterval> | null = null;
      const start = setTimeout(() => {
        pulse();
        timer = setInterval(pulse, BEAT_MS);
      }, offset);
      return () => {
        clearTimeout(start);
        if (timer) clearInterval(timer);
      };
    }
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = setTimeout(() => {
      timer = setInterval(() => {
        const from = emojis[at.current % count];
        show((at.current + 1) % count, from);
      }, STEP_MS);
    }, offset);
    return () => {
      clearTimeout(start);
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, count, emojis.join('')]);

  if (!current) return null;
  const box = { width: size + 8, height: size + 9 };
  const text = { fontSize: size, lineHeight: size + 9 };
  return (
    <View style={[styles.box, box]}>
      {prev && prev !== current ? (
        <Animated.Text
          style={[
            styles.emoji,
            text,
            {
              opacity: roll.interpolate({ inputRange: [0, 0.5], outputRange: [1, 0], extrapolate: 'clamp' }),
              transform: [{ translateY: roll.interpolate({ inputRange: [0, 1], outputRange: [0, -size], extrapolate: 'clamp' }) }],
            },
          ]}>
          {reactionGlyph(prev)}
        </Animated.Text>
      ) : null}
      <Animated.Text
        style={[
          styles.emoji,
          text,
          {
            opacity: roll.interpolate({ inputRange: [0, 0.35], outputRange: [0, 1], extrapolate: 'clamp' }),
            transform: [
              { translateY: roll.interpolate({ inputRange: [0, 1], outputRange: [size, 0] }) },
              { scale: Animated.add(roll.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }), beat.interpolate({ inputRange: [0, 1], outputRange: [0, 0.35] })) },
            ],
          },
        ]}>
        {reactionGlyph(current)}
      </Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'visible', justifyContent: 'center', alignItems: 'center' },
  emoji: { position: 'absolute', left: 0, right: 0, textAlign: 'center' },
});
