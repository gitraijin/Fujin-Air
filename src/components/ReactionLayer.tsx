import { useEffect, useState, useSyncExternalStore } from 'react';
import { Animated, BackHandler, Easing, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { makeStyles, useTheme } from '@/theme';

/**
 * One layer above the whole app for reactions: the emoji bar of a long
 * press on ♡ and the little burst after reacting. Living at the root (not
 * inside a note) keeps both above neighbouring notes and list clipping, and
 * avoids Modal coordinate offsets: anchors are window coordinates from
 * measureInWindow.
 */

export type Anchor = { x: number; y: number; width: number; height: number };

type Picker = { anchor: Anchor; options: string[]; onPick: (emoji: string) => void };
/** `others`: emojis other people already reacted with; they fly out with yours. */
type Burst = { id: number; x: number; y: number; emoji: string; zap?: string; others?: string[] };

let picker: Picker | null = null;
let bursts: Burst[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** How a reaction looks on screen: a plain like ("+") is Fujin's purple heart. */
export function reactionGlyph(content: string): string {
  return content === '+' || content === '' ? '💜' : content;
}

export function openReactionPicker(anchor: Anchor, options: string[], onPick: (emoji: string) => void) {
  picker = { anchor, options, onPick };
  emit();
}

function closePicker() {
  picker = null;
  emit();
}

/** Plays the burst for `emoji` centred on an anchor; `others` (emojis the note already got) fly along. */
export function burst(anchor: Anchor, emoji: string, others: string[] = []) {
  const b = {
    id: nextId++,
    x: anchor.x + anchor.width / 2,
    y: anchor.y + anchor.height / 2,
    emoji: reactionGlyph(emoji),
    others: others.map(reactionGlyph),
  };
  bursts = [...bursts, b];
  emit();
  setTimeout(() => {
    bursts = bursts.filter((o) => o !== b);
    emit();
  }, 1300);
}

/** The zap effect: a bouncing ⚡, sparks flying out and falling, the amount rising. */
export function zapBurst(anchor: Anchor, sats: number) {
  const b = { id: nextId++, x: anchor.x + anchor.width / 2, y: anchor.y + anchor.height / 2, emoji: '⚡', zap: `+${compactSats(sats)}` };
  bursts = [...bursts, b];
  emit();
  setTimeout(() => {
    bursts = bursts.filter((o) => o !== b);
    emit();
  }, 1700);
}

function compactSats(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

export function ReactionLayer() {
  const current = useSyncExternalStore(subscribe, () => picker);
  const list = useSyncExternalStore(subscribe, () => bursts);

  useEffect(() => {
    if (!current) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closePicker();
      return true;
    });
    return () => sub.remove();
  }, [current]);

  if (!current && !list.length) return null;
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {current ? <PickerBar picker={current} /> : null}
      {list.map((b) => (
        <BurstView key={b.id} burst={b} />
      ))}
    </View>
  );
}

const CELL = 46;

function PickerBar({ picker: p }: { picker: Picker }) {
  const styles = useStyles();
  const { width: screenW } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // One row when the emojis fit at 36 px or more, else rows of full-size cells.
  // 12 px padding + 2 px border around the cells.
  const fit = Math.floor((screenW - 16 - 14) / p.options.length);
  const cell = Math.min(CELL, fit >= 36 ? fit : CELL);
  const barW = Math.min(screenW - 16, p.options.length * cell + 14);
  const perRow = Math.max(1, Math.floor((barW - 14) / cell));
  const rows = Math.ceil(p.options.length / perRow);
  const barH = rows * cell + 14;
  const emojiSize = cell < 42 ? 24 : 28;
  const left = Math.max(8, Math.min(screenW - barW - 8, p.anchor.x + p.anchor.width / 2 - barW / 2));
  // Above the button, or below it when there is no room at the top.
  const above = p.anchor.y - barH - 10;
  const top = above > insets.top + 8 ? above : p.anchor.y + p.anchor.height + 10;

  const [bar] = useState(() => new Animated.Value(0));
  const [pops] = useState(() => p.options.map(() => new Animated.Value(0)));
  useEffect(() => {
    Animated.parallel([
      Animated.timing(bar, { toValue: 1, duration: 140, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.stagger(
        28,
        pops.map((v) => Animated.spring(v, { toValue: 1, friction: 5, tension: 160, useNativeDriver: true })),
      ),
    ]).start();
  }, [bar, pops]);

  return (
    <>
      <Pressable style={StyleSheet.absoluteFill} onPress={closePicker} />
      <Animated.View
        style={[
          styles.bar,
          { left, top, width: barW },
          { opacity: bar, transform: [{ scale: bar.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] },
        ]}>
        {p.options.map((emoji, i) => (
          <Pressable
            key={emoji}
            hitSlop={2}
            style={[styles.cell, { width: cell, height: cell }]}
            accessibilityLabel={emoji}
            onPress={() => {
              closePicker();
              p.onPick(emoji);
            }}>
            {({ pressed }) => (
              <Animated.Text
                style={[
                  styles.emoji,
                  { fontSize: emojiSize, lineHeight: emojiSize + 8 },
                  {
                    transform: [
                      { scale: pops[i].interpolate({ inputRange: [0, 1], outputRange: [0.2, pressed ? 1.35 : 1] }) },
                      { translateY: pops[i].interpolate({ inputRange: [0, 1], outputRange: [12, pressed ? -4 : 0] }) },
                    ],
                  },
                ]}>
                {reactionGlyph(emoji)}
              </Animated.Text>
            )}
          </Pressable>
        ))}
      </Animated.View>
    </>
  );
}

const PARTICLES = 8;

const SPARKS = 12;
const ZAP_GOLD = '#FFB000';

function ZapBurstView({ burst: b }: { burst: Burst }) {
  const styles = useStyles();
  const [t] = useState(() => new Animated.Value(0));
  const [bounce] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: 1500, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    // The bolt drops in and bounces like a ball: big, small, a bit big, rest.
    Animated.spring(bounce, { toValue: 1, friction: 3, tension: 160, useNativeDriver: true }).start();
  }, [t, bounce]);
  const box = { left: b.x - 30, top: b.y - 30 };
  return (
    <>
      {[0, 1].map((ring) => (
        <Animated.View
          key={ring}
          style={[
            styles.ring,
            box,
            { borderColor: ZAP_GOLD, borderWidth: ring ? 2 : 3 },
            {
              opacity: t.interpolate({ inputRange: [0, 0.05 + ring * 0.12, 0.55 + ring * 0.15], outputRange: [0, 0.9, 0], extrapolate: 'clamp' }),
              transform: [{ scale: t.interpolate({ inputRange: [ring * 0.12, 0.6 + ring * 0.15], outputRange: [0.2, 2.4 + ring], extrapolate: 'clamp' }) }],
            },
          ]}
        />
      ))}
      {Array.from({ length: SPARKS }, (_, i) => {
        const a = (i / SPARKS) * Math.PI * 2 - Math.PI / 2;
        const d = 60 + (i % 3) * 16;
        return (
          <Animated.Text
            key={i}
            style={[
              styles.burstBox,
              styles.particle,
              box,
              {
                opacity: t.interpolate({ inputRange: [0, 0.1, 0.8], outputRange: [0, 1, 0], extrapolate: 'clamp' }),
                transform: [
                  { translateX: t.interpolate({ inputRange: [0, 0.8], outputRange: [0, Math.cos(a) * d], extrapolate: 'clamp' }) },
                  // Out first, then falling a little: sparks with weight.
                  { translateY: t.interpolate({ inputRange: [0, 0.45, 0.8], outputRange: [0, Math.sin(a) * d, Math.sin(a) * d + 34], extrapolate: 'clamp' }) },
                  { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${i % 2 ? 200 : -200}deg`] }) },
                  { scale: t.interpolate({ inputRange: [0, 0.8], outputRange: [1, 0.3], extrapolate: 'clamp' }) },
                ],
              },
            ]}>
            ⚡
          </Animated.Text>
        );
      })}
      <Animated.Text
        style={[
          styles.burstBox,
          styles.main,
          box,
          {
            opacity: t.interpolate({ inputRange: [0, 0.05, 0.8, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -70] }) },
              { scale: bounce.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1.7] }) },
            ],
          },
        ]}>
        ⚡
      </Animated.Text>
      <Animated.Text
        style={[
          styles.amount,
          { left: b.x - 60, top: b.y - 40 },
          {
            opacity: t.interpolate({ inputRange: [0.1, 0.25, 0.85, 1], outputRange: [0, 1, 1, 0], extrapolate: 'clamp' }),
            transform: [
              { translateY: t.interpolate({ inputRange: [0.1, 1], outputRange: [0, -95], extrapolate: 'clamp' }) },
              { scale: bounce.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) },
            ],
          },
        ]}>
        {b.zap}
      </Animated.Text>
    </>
  );
}

function BurstView({ burst: b }: { burst: Burst }) {
  if (b.zap) return <ZapBurstView burst={b} />;
  return <EmojiBurstView burst={b} />;
}

function EmojiBurstView({ burst: b }: { burst: Burst }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: 1000, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [t]);

  const box = { left: b.x - 30, top: b.y - 30 };
  return (
    <>
      {/* Ring */}
      <Animated.View
        style={[
          styles.ring,
          box,
          { borderColor: colors.primary },
          {
            opacity: t.interpolate({ inputRange: [0, 0.1, 0.6], outputRange: [0, 0.8, 0], extrapolate: 'clamp' }),
            transform: [{ scale: t.interpolate({ inputRange: [0, 0.6], outputRange: [0.2, 2], extrapolate: 'clamp' }) }],
          },
        ]}
      />
      {/* Small copies flying outwards, mixed with what others reacted with */}
      {Array.from({ length: PARTICLES }, (_, i) => {
        const mix = b.others?.length ? [b.emoji, ...b.others] : [b.emoji];
        const a = (i / PARTICLES) * Math.PI * 2 - Math.PI / 2;
        const d = 52 + (i % 2) * 14;
        return (
          <Animated.Text
            key={i}
            style={[
              styles.burstBox,
              styles.particle,
              box,
              {
                opacity: t.interpolate({ inputRange: [0, 0.12, 0.75], outputRange: [0, 1, 0], extrapolate: 'clamp' }),
                transform: [
                  { translateX: t.interpolate({ inputRange: [0, 0.75], outputRange: [0, Math.cos(a) * d], extrapolate: 'clamp' }) },
                  { translateY: t.interpolate({ inputRange: [0, 0.75], outputRange: [0, Math.sin(a) * d], extrapolate: 'clamp' }) },
                  { scale: t.interpolate({ inputRange: [0, 0.75], outputRange: [0.9, 0.35], extrapolate: 'clamp' }) },
                ],
              },
            ]}>
            {mix[i % mix.length]}
          </Animated.Text>
        );
      })}
      {/* The emoji itself: pops, rises and fades */}
      <Animated.Text
        style={[
          styles.burstBox,
          styles.main,
          box,
          {
            opacity: t.interpolate({ inputRange: [0, 0.08, 0.7, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -80] }) },
              { scale: t.interpolate({ inputRange: [0, 0.22, 0.45, 1], outputRange: [0.3, 1.9, 1.3, 1.1] }) },
            ],
          },
        ]}>
        {b.emoji}
      </Animated.Text>
    </>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    amount: {
      position: 'absolute',
      width: 120,
      textAlign: 'center',
      color: ZAP_GOLD,
      fontSize: 22,
      fontWeight: '800',
      textShadowColor: 'rgba(0,0,0,0.6)',
      textShadowRadius: 6,
    },
    bar: {
      position: 'absolute',
      flexDirection: 'row',
      flexWrap: 'wrap',
      padding: 6,
      borderRadius: 28,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      elevation: 10,
      shadowColor: '#000',
      shadowOpacity: 0.35,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
    },
    cell: { width: CELL, height: CELL, alignItems: 'center', justifyContent: 'center' },
    emoji: { fontSize: 28, lineHeight: 36, textAlign: 'center' },
    burstBox: { position: 'absolute', width: 60, height: 60, textAlign: 'center', textAlignVertical: 'center' },
    main: { fontSize: 30, lineHeight: 60 },
    particle: { fontSize: 18, lineHeight: 60 },
    ring: { position: 'absolute', width: 60, height: 60, borderRadius: 30, borderWidth: 2 },
  }),
);

