import { router, usePathname } from 'expo-router';
import { type ComponentRef, type ReactNode, type Ref, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  type TextProps,
  TextInput,
  type TextInputProps,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useT } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, type ThemeColors, useTheme } from '@/theme';

import { openSideMenu } from '@/lib/side-menu';
import { BrandMark } from './BrandMark';
import { Mascot } from './Mascot';
import { Icon, type IconName } from './Icon';

/*
 * Fujin's look: rounded cards and pill buttons, Manrope text, the drum logo
 * as the brand sign. Text never relies on a fixed size: rows wrap, buttons
 * and segments shrink long labels, so every text-size setting fits.
 */

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

export function Screen({
  children,
  scroll = false,
  padded = true,
  edgeToEdge = false,
  scrollRef,
  onScroll,
}: {
  children: ReactNode;
  scroll?: boolean;
  /** With `scroll`: the scroll view, to scroll it from outside. */
  scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
  /** With `scroll`: the scroll offset, as it changes. */
  onScroll?: (y: number) => void;
  /** false for full-width lists (feeds) that bring their own padding. */
  padded?: boolean;
  /** Content starts under the status bar (a profile banner); the screen keeps clear of it itself. */
  edgeToEdge?: boolean;
}) {
  const styles = useStyles();
  return (
    <SafeAreaView style={styles.screen} edges={edgeToEdge ? ['bottom'] : ['top', 'bottom']}>
      {/* The app draws edge-to-edge, so Android no longer shrinks the window for
          the keyboard: make room ourselves, or the keyboard covers the inputs. */}
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
        {scroll ? (
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            scrollEventThrottle={onScroll ? 100 : undefined}
            onScroll={onScroll ? (e) => onScroll(e.nativeEvent.contentOffset.y) : undefined}>
            {children}
          </ScrollView>
        ) : (
          <View style={[padded ? styles.content : styles.bare, styles.fill]}>{children}</View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Chevron({ dir, color, size = 22 }: { dir: 'left' | 'down' | 'right'; color: string; size?: number }) {
  const d = dir === 'left' ? 'M15 5 L8 12 L15 19' : dir === 'right' ? 'M9 5 L16 12 L9 19' : 'M5 9 L12 16 L19 9';
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
      <Path d={d} />
    </Svg>
  );
}

/**
 * Screen header: [back] [drum logo] Title ……… [right]. The logo opens the
 * settings and spins while the screen is loading (`busy`).
 */
export function Header({
  title,
  back = true,
  right,
  busy = false,
  titleNode,
}: {
  title: string;
  /** Replaces the title text (e.g. the animated home title); `title` stays the label. */
  titleNode?: ReactNode;
  back?: boolean;
  right?: ReactNode;
  busy?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useT();
  const path = usePathname();
  return (
    <View style={styles.header}>
      {back ? (
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel={t('common.back')}>
          <Chevron dir="left" color={colors.primary} size={26} />
        </Pressable>
      ) : null}
      {/* On the main screens (no back arrow) the logo opens the side menu; elsewhere the settings. */}
      <Pressable
        onPress={() => (back ? path !== '/settings' && router.push('/settings') : openSideMenu())}
        hitSlop={8}
        accessibilityLabel={back ? t('settings.title') : t('menu.title')}>
        <BrandMark size={34} spin={busy} />
      </Pressable>
      {titleNode ?? (
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
          {title}
        </Text>
      )}
      {right}
    </View>
  );
}

/**
 * Rounded card with an optional caption. `collapsible` makes the caption a
 * toggle (settings sections); closed sections do not render their content.
 */
export function Panel({
  label,
  children,
  accent,
  style,
  right,
  collapsible = false,
  defaultOpen = true,
  icon,
}: {
  label?: string;
  children: ReactNode;
  accent?: string;
  style?: ViewStyle;
  /** Shown at the end of the caption row, e.g. a small toggle. */
  right?: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  /** Symbol in front of the caption (default: the drum logo). */
  icon?: IconName;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  const shown = !collapsible || open;
  const head =
    label || right ? (
      <View style={styles.panelHead}>
        {label ? (
          <SectionLabel style={styles.grow} icon={icon}>
            {label}
          </SectionLabel>
        ) : (
          <View style={styles.grow} />
        )}
        {right}
        {collapsible ? <Chevron dir={open ? 'down' : 'right'} color={colors.textDim} size={20} /> : null}
      </View>
    ) : null;
  return (
    <View style={[styles.panel, { borderColor: accent ?? colors.border }, style]}>
      {collapsible ? (
        <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={6}>
          {head}
        </Pressable>
      ) : (
        head
      )}
      {shown ? children : null}
    </View>
  );
}

/** "Label ……… value" line inside panels; wraps instead of cutting text. */
export function InfoRow({ k, v, strong = false, onPress }: { k: string; v: string; strong?: boolean; onPress?: () => void }) {
  const styles = useStyles();
  const value = <Mono style={[styles.infoValue, strong && styles.infoStrong]}>{v}</Mono>;
  return (
    <View style={styles.infoRow}>
      <Label>{k}</Label>
      {onPress ? (
        <Pressable onPress={onPress} hitSlop={8} style={styles.infoPress}>
          {value}
        </Pressable>
      ) : (
        value
      )}
    </View>
  );
}

export function Spacer({ size = space.md }: { size?: number }) {
  return <View style={{ height: size }} />;
}

/* ------------------------------------------------------------------ */
/* Text                                                                */
/* ------------------------------------------------------------------ */

/** Body text (the name is historic; it is Manrope, not monospace). */
export function Mono({ style, ...props }: TextProps) {
  const styles = useStyles();
  return <Text {...props} style={[styles.mono, style]} />;
}

/** Small caption in capitals. */
export function Label({ style, ...props }: TextProps) {
  const styles = useStyles();
  return <Text {...props} style={[styles.label, style]} />;
}

/** Section caption with the drum logo (or a symbol): "◉ NOTES". */
export function SectionLabel({ children, style, icon }: { children: ReactNode; style?: ViewStyle; icon?: IconName }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[styles.section, style]}>
      {icon ? <Icon name={icon} color={colors.primary} size={20} /> : <BrandMark size={18} />}
      <Label style={styles.sectionText}>{children}</Label>
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  const styles = useStyles();
  if (!children) return null;
  return <Mono style={styles.error}>{String(children)}</Mono>;
}

/** Loading indicator: the mascot, running. */
export function Spinner({ size = 36, style }: { size?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ alignItems: 'center', padding: space.lg }, style]}>
      <Mascot width={size} running />
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  icon,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  /** Shown before the label (e.g. a logo). */
  icon?: ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const palette = buttonPalette(colors)[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: palette.bg, borderColor: palette.border },
        pressed && styles.buttonPressed,
        inactive && styles.buttonDisabled,
      ]}>
      {loading ? (
        <ActivityIndicator color={palette.fg} />
      ) : (
        <View style={styles.buttonRow}>
          {icon}
          {/* Up to two lines, shrinking a little before that: fits any text size. */}
          <Text
            style={[styles.buttonLabel, { color: palette.fg }, icon ? styles.buttonLabelShrink : null]}
            numberOfLines={2}
            adjustsFontSizeToFit
            minimumFontScale={0.75}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

function buttonPalette(colors: ThemeColors): Record<ButtonVariant, { bg: string; fg: string; border: string }> {
  return {
    primary: { bg: colors.primary, fg: colors.onPrimary, border: colors.primary },
    secondary: { bg: colors.surface, fg: colors.primary, border: colors.primary },
    ghost: { bg: colors.surface, fg: colors.text, border: colors.borderStrong },
    danger: { bg: 'transparent', fg: colors.danger, border: colors.danger },
  };
}

export function Input({ style, ...props }: TextInputProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <TextInput
      placeholderTextColor={colors.textFaint}
      selectionColor={colors.primary}
      autoCapitalize="none"
      autoCorrect={false}
      {...props}
      style={[styles.input, props.multiline && styles.inputMultiline, style]}
    />
  );
}

const SEGMENT_GAP = 4;
const SEGMENT_PADDING = 2;
/** Smallest label size; below that the text would not be readable. */
const SEGMENT_MIN_FONT = 9;

/** Estimated width of the widest piece of a label that must stay on one line, in em. */
function widestPiece(label: string): number {
  let widest = 0;
  for (const word of label.split(/\s+/)) {
    let em = 0;
    let cjk = false;
    for (const char of word) {
      const wide = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/.test(char);
      cjk = cjk || wide;
      // Rough advance widths of Manrope Bold.
      if (wide) em += 1;
      else if (/[mwжмшщыюMW]/.test(char)) em += 0.9;
      else if (/[fijlrt]/.test(char)) em += 0.42;
      else em += char === char.toLowerCase() ? 0.62 : 0.72;
    }
    // Japanese and Chinese may break anywhere, so they can use both lines.
    widest = Math.max(widest, cjk ? Math.ceil(em / 2) : em);
  }
  return widest;
}

/** Row of mutually exclusive options in a pill. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const base = styles.segmentLabel.fontSize;
  // One size for the whole row, small enough for its longest word: with two lines
  // allowed, Android splits a word in the middle instead of shrinking it.
  const room = (width - 10 - SEGMENT_GAP * (options.length - 1)) / options.length - SEGMENT_PADDING * 2;
  const widest = Math.max(...options.map((option) => widestPiece(option.label)));
  const fit = Math.floor((room / (widest * fontScale)) * 2) / 2;
  const fontSize = width > 0 ? Math.min(base, Math.max(SEGMENT_MIN_FONT, fit)) : base;
  return (
    <View style={styles.segmented} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            style={[styles.segment, active && styles.segmentActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}>
            <Text
              style={[styles.segmentLabel, active && styles.segmentLabelActive, { fontSize }]}
              numberOfLines={/\s|[\u3000-\u30ff\u3400-\u9fff]/.test(option.label) ? 2 : 1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Wrapping set of small selectable pills, for longer option lists. */
export function Chips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.chips}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            style={[styles.chip, active && styles.chipActive]}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}>
            <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    content: { padding: space.md, gap: space.md },
    bare: { paddingTop: space.xs },
    fill: { flex: 1 },
    grow: { flex: 1 },

    // Fixed height: the logo sits at exactly the same spot on every screen, whatever is beside it.
    header: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 56, paddingHorizontal: space.xs },
    headerTitle: { flex: 1, fontSize: 22, fontFamily: fonts.bold, color: colors.text },

    panel: { borderWidth: 1, borderRadius: 16, backgroundColor: colors.surface, padding: space.md, gap: space.sm },
    panelHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 28 },
    infoRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: space.sm },
    infoPress: { flexShrink: 1 },
    infoValue: { flexShrink: 1, textAlign: 'right', fontSize: 14 },
    infoStrong: { fontFamily: fonts.bold, color: colors.primary, fontSize: 16 },

    mono: { fontFamily: fonts.regular, color: colors.text, fontSize: 15, lineHeight: 21 },
    label: { fontFamily: fonts.bold, color: colors.textDim, fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase' },
    section: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    sectionText: { flexShrink: 1 },
    error: { color: colors.danger, fontSize: 14 },

    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: colors.bg },
    chipActive: { borderColor: colors.primary, backgroundColor: colors.surface },
    chipLabel: { fontFamily: fonts.medium, fontSize: 14, color: colors.textDim },
    chipLabelActive: { color: colors.primary },

    button: {
      borderWidth: 1.5,
      borderRadius: 14,
      paddingVertical: 12,
      paddingHorizontal: space.md,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 50,
    },
    buttonPressed: { opacity: 0.75 },
    buttonDisabled: { opacity: 0.4 },
    buttonRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
    buttonLabelShrink: { flexShrink: 1 },
    buttonLabel: { fontFamily: fonts.bold, fontSize: 16, textAlign: 'center' },

    input: {
      fontFamily: fonts.regular,
      fontSize: 16,
      color: colors.text,
      backgroundColor: colors.bg,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 12,
      paddingHorizontal: space.md,
      paddingVertical: 12,
    },
    inputMultiline: { minHeight: 110, textAlignVertical: 'top' },

    segmented: { flexDirection: 'row', borderRadius: 14, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, padding: 4, gap: SEGMENT_GAP },
    segment: { flex: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SEGMENT_PADDING, paddingVertical: 6 },
    segmentActive: { backgroundColor: colors.primary },
    segmentLabel: { fontFamily: fonts.bold, fontSize: 14, color: colors.textDim, textAlign: 'center' },
    segmentLabelActive: { color: colors.onPrimary },
  }),
);
