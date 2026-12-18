import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { type Anchor, burst } from '@/components/ReactionLayer';

/**
 * Animated emojis, like big emojis in other messengers: a message of only
 * one to three emojis is shown large, and each one moves the way it feels
 * (a heart beats, a laughing face shakes, a hand waves, a rocket lifts off…).
 * Pure Animated on the native driver: no animation files, nothing loaded from
 * anywhere. A tap plays it again with a little burst.
 */

const PIECE =
  /(?:[\u{1F1E6}-\u{1F1FF}]{2}|[#*0-9]\u{FE0F}?\u{20E3}|[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{3030}\u{303D}\u{3297}\u{3299}\u{00A9}\u{00AE}\u{2122}\u{2139}\u{24C2}][\u{FE0F}\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]*(?:\u{200D}[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2640}\u{2642}\u{2695}\u{2696}\u{2708}\u{2764}\u{1F5E8}][\u{FE0F}\u{1F3FB}-\u{1F3FF}]*)*)/gu;

/** The emojis of a text that is nothing but 1–3 emojis, else null. */
export function emojiOnly(text: string): string[] | null {
  const t = text.trim();
  if (!t || t.length > 40) return null;
  const parts = t.replace(/\s+/g, '').match(PIECE);
  if (!parts || parts.length > 3 || parts.join('') !== t.replace(/\s+/g, '')) return null;
  return parts;
}

type Motion = 'beat' | 'shake' | 'wave' | 'pop' | 'flicker' | 'launch' | 'drip' | 'jolt' | 'spin' | 'bounce';

const MOTIONS: [Motion, string][] = [
  ['beat', '❤️🧡💛💚💙💜🖤🤍🤎💖💗💓💞💕💘💝❣️♥️😍🥰😘💋🫶'],
  ['shake', '😂🤣😆😹😁😄😅🙈🤪😜😝😛'],
  ['wave', '👋🤚✋🖐️🙋💃🕺'],
  ['pop', '👍👎👏🙌💪🤝👌✌️🤞🫡✅💯🆗🎯'],
  ['flicker', '🔥⚡✨💥🌟⭐💫🎆🎇'],
  ['launch', '🚀🛸✈️🎈🕊️🪁'],
  ['drip', '😢😭🥺😿💧😓😥'],
  ['jolt', '😮😱🤯😲😳🙀‼️❗⁉️'],
  ['spin', '🌀🌍🌎🌏🪐🎡⚙️🧿💿🌻'],
];
const PARTY = '🎉🥳🎊🍾🥂🎂🎁';

function motionOf(emoji: string): Motion {
  const base = emoji.replace(/[\u{1F3FB}-\u{1F3FF}]/gu, '');
  for (const [m, list] of MOTIONS) if (list.includes(base)) return m;
  if (PARTY.includes(base)) return 'pop';
  return 'bounce';
}

/** One cycle of a motion as a single 0→1 run; the transforms interpolate it. */
function transformsOf(motion: Motion, v: Animated.Value) {
  const at = (input: number[], output: number[]) => v.interpolate({ inputRange: input, outputRange: output });
  const deg = (input: number[], output: number[]) => v.interpolate({ inputRange: input, outputRange: output.map((d) => `${d}deg`) });
  switch (motion) {
    case 'beat':
      return [{ scale: at([0, 0.12, 0.24, 0.36, 0.5, 1], [1, 1.28, 1.02, 1.2, 1, 1]) }];
    case 'shake':
      return [
        { rotate: deg([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 1], [0, -14, 12, -12, 10, -6, 0, 0]) },
        { translateY: at([0, 0.15, 0.3, 0.45, 0.6, 1], [0, -4, 0, -3, 0, 0]) },
      ];
    case 'wave':
      // Around the wrist: shift, rotate, shift back.
      return [
        { translateY: 14 },
        { rotate: deg([0, 0.12, 0.25, 0.37, 0.5, 0.62, 1], [0, 24, -8, 22, -6, 0, 0]) },
        { translateY: -14 },
      ];
    case 'pop':
      return [{ scale: at([0, 0.15, 0.3, 0.45, 1], [1, 1.35, 0.92, 1, 1]) }, { translateY: at([0, 0.15, 0.3, 1], [0, -8, 0, 0]) }];
    case 'flicker':
      return [
        { scale: at([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 1], [1, 1.12, 0.96, 1.1, 0.98, 1.06, 1, 1]) },
        { rotate: deg([0, 0.1, 0.2, 0.3, 0.4, 0.6, 1], [0, -4, 4, -3, 3, 0, 0]) },
      ];
    case 'launch':
      return [
        { translateY: at([0, 0.1, 0.45, 0.46, 0.7, 1], [0, 3, -60, 30, 0, 0]) },
        { translateX: at([0, 0.45, 0.46, 0.7, 1], [0, 30, -20, 0, 0]) },
        { scale: at([0, 0.4, 0.46, 0.7, 1], [1, 0.7, 0.4, 1, 1]) },
      ];
    case 'drip':
      return [{ translateY: at([0, 0.25, 0.5, 0.75, 1], [0, 3, 0, 3, 0]) }, { scale: at([0, 0.25, 0.5, 1], [1, 0.96, 1, 1]) }];
    case 'jolt':
      return [{ scale: at([0, 0.08, 0.2, 0.3, 1], [1, 1.4, 1.1, 1, 1]) }, { rotate: deg([0, 0.05, 0.1, 0.15, 0.2, 1], [0, -6, 6, -4, 0, 0]) }];
    case 'spin':
      return [{ rotate: deg([0, 0.6, 1], [0, 360, 360]) }];
    default:
      return [{ translateY: at([0, 0.15, 0.3, 0.42, 0.52, 1], [0, -10, 0, -4, 0, 0]) }, { scale: at([0, 0.15, 0.3, 1], [1, 1.06, 0.97, 1]) }];
  }
}

const CYCLE_MS: Record<Motion, number> = { beat: 1100, shake: 1100, wave: 1400, pop: 1000, flicker: 1200, launch: 1800, drip: 1600, jolt: 900, spin: 1500, bounce: 1100 };

/**
 * One animated emoji. `loop`: keeps playing with a pause between the cycles
 * (`delay` shifts the start, so emojis side by side do not move in step).
 */
export function AnimatedEmoji({ emoji, size, loop = true, delay = 0, playKey = 0 }: { emoji: string; size: number; loop?: boolean; delay?: number; playKey?: number }) {
  const [v] = useState(() => new Animated.Value(0));
  const motion = motionOf(emoji);
  useEffect(() => {
    v.setValue(0);
    const once = Animated.timing(v, { toValue: 1, duration: CYCLE_MS[motion], easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    const anim = loop
      ? Animated.sequence([Animated.delay(delay), Animated.loop(Animated.sequence([once, Animated.delay(1800), Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true })]))])
      : Animated.sequence([Animated.delay(delay), once]);
    anim.start();
    return () => anim.stop();
  }, [v, motion, loop, delay, playKey]);
  return (
    <Animated.View style={{ transform: transformsOf(motion, v) }}>
      <Text style={{ fontSize: size, lineHeight: size * 1.22 }} allowFontScaling={false}>
        {emoji}
      </Text>
    </Animated.View>
  );
}

/** A message of only emojis: large and moving; a tap plays them again with a burst. */
export function JumboEmoji({ emojis }: { emojis: string[] }) {
  const size = emojis.length === 1 ? 64 : emojis.length === 2 ? 50 : 42;
  const box = useRef<ComponentRef<typeof View>>(null);
  const [play, setPlay] = useState(0);
  const replay = useCallback(() => {
    setPlay((n) => n + 1);
    box.current?.measureInWindow((x, y, width, height) => {
      const a: Anchor = { x, y, width, height };
      burst(a, emojis[0], emojis.slice(1));
    });
  }, [emojis]);
  return (
    <Pressable ref={box} onPress={replay} style={jumbo.row} accessibilityRole="button">
      {emojis.map((e, i) => (
        <AnimatedEmoji key={`${i}${e}`} emoji={e} size={size} delay={i * 180} playKey={play} />
      ))}
    </Pressable>
  );
}

const jumbo = StyleSheet.create({
  row: { flexDirection: 'row', gap: 6, paddingVertical: 4, paddingHorizontal: 2 },
});
