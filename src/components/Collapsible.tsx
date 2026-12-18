import { createContext, type ReactNode, useContext, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';

/** Steps of the fade over the cut-off end (no gradient library needed). */
const FADE = [0.15, 0.35, 0.55, 0.75, 0.9];

/**
 * Measured heights and opened texts, by content. The feed list recycles its
 * rows (state stays with the row, not with the note) and drops rows far off
 * screen: without this, a long note would show whole for a frame and then
 * snap shut every time it comes into view.
 */
/** Inside a cut text a quoted note is not cut again: one "Show more" per note. */
const Nested = createContext(false);

const heights = new Map<string, number>();
const opened = new Set<string>();
function remember(id: string, height: number) {
  if (heights.size > 2000) heights.delete(heights.keys().next().value!);
  heights.set(id, height);
}

/**
 * Long content is cut at `maxHeight` with a fade and a "Show more" pill, like
 * Amethyst does it in feeds; the pill opens (and closes) the rest in place.
 * Content only a little longer than the limit is shown whole: cutting off
 * three lines would only annoy.
 */
export function Collapsible({
  children,
  id,
  maxHeight = 380,
  enabled = true,
  fadeColor,
}: {
  children: ReactNode;
  /** What is shown (the note text): the measured height and the open state belong to it. */
  id?: string;
  maxHeight?: number;
  enabled?: boolean;
  /** The background the content lies on (cards are not the page colour). */
  fadeColor?: string;
}) {
  const styles = useStyles();
  const { t } = usePreferences();
  const nested = useContext(Nested);
  enabled = enabled && !nested;
  const [state, setState] = useState(() => ({ id, height: id ? (heights.get(id) ?? 0) : 0, open: !!id && opened.has(id) }));
  // A recycled row now shows another note: start from what is known about that one.
  if (state.id !== id) setState({ id, height: id ? (heights.get(id) ?? 0) : 0, open: !!id && opened.has(id) });
  const { height, open } = state;
  const measured = height > 0;
  const long = enabled && height > maxHeight * 1.15;
  const cut = long && !open;
  // Until measured, stay at the limit: growing a little later is calmer than snapping shut.
  const clip = cut || (enabled && !measured);
  const onLayout = (h: number) => {
    // While clipped, Android measures the text squeezed (shorter than it is,
    // even with flexShrink 0): a note of 477 measured 423 inside a 380 clip.
    // Taking that would open the clip, the note would measure 477 again and
    // flip between cut and whole on every frame. So while clipped a height
    // only ever grows, and one right at the limit is the clip itself; only an
    // open (unclipped) note gives its true height, which may also shrink.
    if (clip && Math.abs(h - maxHeight) <= 1) return;
    setState((s) => {
      const next = clip ? Math.max(s.height, h) : h;
      if (id) remember(id, next);
      return s.height === next ? s : { ...s, height: next };
    });
  };
  const toggle = () =>
    setState((s) => {
      if (id) {
        if (s.open) opened.delete(id);
        else opened.add(id);
      }
      return { ...s, open: !s.open };
    });

  // collapsable={false}: the clip view comes and goes with its style (overflow
  // on, then off). Fabric then flattened it away and later put it back, and
  // with recycled rows it could insert a view it had already deleted: the app
  // crashed ("Unable to find parentView"). Never flattened, it stays one view.
  return (
    <View collapsable={false}>
      <View collapsable={false} style={clip ? [styles.clip, { maxHeight }] : null}>
        <View style={styles.content} onLayout={(e) => onLayout(e.nativeEvent.layout.height)}>
          <Nested.Provider value={enabled || nested}>{children}</Nested.Provider>
        </View>
        {cut ? (
          <View style={styles.fade} pointerEvents="none">
            {FADE.map((o) => (
              <View key={o} style={[styles.fadeStep, fadeColor ? { backgroundColor: fadeColor } : null, { opacity: o }]} />
            ))}
          </View>
        ) : null}
      </View>
      {long ? (
        <Pressable style={[styles.pill, cut && styles.pillOver]} onPress={toggle} hitSlop={8} accessibilityRole="button">
          <Text style={styles.pillText}>{open ? t('note.showLess') : t('note.showMore')}</Text>
          <Text style={styles.pillIcon}>{open ? '⌃' : '⌄'}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    clip: { overflow: 'hidden' },
    // Keeps its whole height inside the clip, so it can be measured there.
    content: { flexShrink: 0 },
    fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
    fadeStep: { height: 14, backgroundColor: colors.bg },
    pill: {
      alignSelf: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      marginTop: space.xs,
      paddingHorizontal: space.lg,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.primary,
    },
    pillOver: { marginTop: -22 },
    pillText: { color: colors.text, fontFamily: fonts.medium, fontSize: 14 },
    pillIcon: { color: colors.text, fontSize: 14 },
  }),
);
