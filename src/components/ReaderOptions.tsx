import { type ReactNode, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Sheet } from '@/components/Sheet';
import type { TKey } from '@/i18n';
import { Segmented } from '@/components/ui';
import { RedOptions } from '@/components/RedNight';
import { usePreferences } from '@/preferences/PreferencesContext';
import { READER_MODES, READER_SIZES, readerColors, type ReaderMode, updateReader, useReader, WIDE_SPACING } from '@/reader/reader';
import { fonts, makeStyles, space, ThemeOverride, useTheme } from '@/theme';

const MODE_LABEL: Record<ReaderMode, TKey> = {
  app: 'reader.app',
  light: 'reader.light',
  sepia: 'reader.sepia',
  night: 'reader.night',
  red: 'reader.red',
};

/** The reading background (app, light, sepia, night, red) for the whole app; the status bar follows the theme. */
export function ReaderBackground({ children }: { children: ReactNode }) {
  const { mode } = useReader();
  const { colors: app } = useTheme();
  // The reading backgrounds keep the accent colour chosen in the settings.
  const look = useMemo(() => {
    const base = readerColors(mode);
    if (mode === 'red') return base;
    return base ? { ...base, colors: { ...base.colors, primary: app.primary, onPrimary: app.onPrimary } } : null;
  }, [mode, app.primary, app.onPrimary]);
  // Always the same tree: switching the background must not rebuild the
  // screen (that would close the sheet and jump back to the top).
  return (
    <ThemeOverride colors={look?.colors} dark={look?.dark}>
      {children}
    </ThemeOverride>
  );
}

/** Text size, font and line spacing for what is read: note texts, and articles from title to last line. */
export function ReaderText({ children }: { children: ReactNode }) {
  const { size, serif, wide } = useReader();
  const { settings } = useTheme();
  return (
    <ThemeOverride fontScale={settings.fontScale * size} serif={serif} lineSpacing={wide ? WIDE_SPACING : 1}>
      {children}
    </ThemeOverride>
  );
}

/** The reading bookmark, as the reader sheet offers it. */
export type BookmarkActions = { has: boolean; onSet: () => void; onJump: () => void; onRemove: () => void };

/** The round "Aa" button in the bottom right corner and the sheet it opens. */
export function ReaderButton({ bookmark, inline = false }: { bookmark?: BookmarkActions; /** In a column of corner buttons, placed by it. */ inline?: boolean }) {
  const styles = useStyles();
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable style={[styles.button, inline && styles.inline]} onPress={() => setOpen(true)} accessibilityLabel={t('reader.title')} hitSlop={6}>
        <Text style={styles.buttonText}>Aa</Text>
      </Pressable>
      {open ? <ReaderSheet bookmark={bookmark} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** A bookmark ribbon (also marks the place in the text). */
export function BookmarkIcon({ color, size = 18, filled = true }: { color: string; size?: number; filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M6 3 H18 V21 L12 16.5 L6 21 Z" fill={filled ? color : 'none'} stroke={color} strokeWidth={2} strokeLinejoin="round" />
    </Svg>
  );
}

function ReaderSheet({ onClose, bookmark }: { onClose: () => void; bookmark?: BookmarkActions }) {
  const styles = useStyles();
  const { t } = usePreferences();
  const { colors: current, appColors: own } = useTheme();
  // The accent marks the choice; the "App" preview shows the app theme, not the reading background.
  const appColors = { ...(own ?? current), primary: current.primary };
  const reader = useReader();
  const step = READER_SIZES.indexOf(reader.size as (typeof READER_SIZES)[number]);
  const setStep = (i: number) => updateReader({ size: READER_SIZES[Math.max(0, Math.min(READER_SIZES.length - 1, i))] });

  return (
    <Sheet title={t('reader.title')} onClose={onClose}>
      {(close) => (
      <View style={styles.body}>
        {bookmark ? (
          <>
            <Text style={styles.label}>{t('reader.bookmark')}</Text>
            <Pressable
              style={styles.markButton}
              onPress={() => {
                // Out first: the sheet would otherwise grow (new buttons) while sliding away.
                close();
                setTimeout(bookmark.onSet, 220);
              }}>
              <BookmarkIcon color={appColors.primary} />
              <Text style={styles.markText}>{bookmark.has ? t('reader.markMove') : t('reader.markHere')}</Text>
            </Pressable>
            {bookmark.has ? (
              <View style={styles.markRow}>
                <Pressable
                  style={[styles.markButton, styles.grow]}
                  onPress={() => {
                    close();
                    bookmark.onJump();
                  }}>
                  <Text style={styles.markText}>{t('reader.markJump')}</Text>
                </Pressable>
                <Pressable style={styles.markButton} onPress={bookmark.onRemove} accessibilityLabel={t('reader.markRemove')}>
                  <Text style={styles.markRemove}>{t('reader.markRemove')}</Text>
                </Pressable>
              </View>
            ) : null}
          </>
        ) : null}

        <Text style={styles.label}>{t('reader.background')}</Text>
        <View style={styles.modes}>
          {READER_MODES.map((mode) => {
            const c = readerColors(mode)?.colors ?? appColors;
            const active = reader.mode === mode;
            return (
              <Pressable key={mode} style={styles.mode} onPress={() => updateReader({ mode })} accessibilityRole="button" accessibilityState={{ selected: active }}>
                <View style={[styles.swatch, { backgroundColor: c.bg, borderColor: active ? appColors.primary : c.border }, active && styles.swatchActive]}>
                  <Text style={[styles.swatchText, { color: c.text }]}>Aa</Text>
                </View>
                <Text style={[styles.modeLabel, active && styles.modeLabelActive]}>{t(MODE_LABEL[mode])}</Text>
              </Pressable>
            );
          })}
        </View>
        {reader.mode === 'red' ? <RedOptions /> : null}

        <Text style={styles.label}>{t('reader.size')}</Text>
        <View style={styles.sizeRow}>
          <Pressable style={[styles.sizeButton, step <= 0 && styles.disabled]} onPress={() => setStep(step - 1)} disabled={step <= 0} accessibilityLabel={t('reader.smaller')}>
            <Text style={styles.sizeSmall}>A−</Text>
          </Pressable>
          <View style={styles.steps}>
            {READER_SIZES.map((s, i) => (
              <Pressable key={s} onPress={() => setStep(i)} hitSlop={8} style={[styles.dot, i <= step && styles.dotOn]} />
            ))}
          </View>
          <Pressable
            style={[styles.sizeButton, step >= READER_SIZES.length - 1 && styles.disabled]}
            onPress={() => setStep(step + 1)}
            disabled={step >= READER_SIZES.length - 1}
            accessibilityLabel={t('reader.larger')}>
            <Text style={styles.sizeLarge}>A+</Text>
          </Pressable>
        </View>

        <Text style={styles.label}>{t('reader.font')}</Text>
        <Segmented
          options={[
            { value: 'sans', label: t('reader.sans') },
            { value: 'serif', label: t('reader.serif') },
          ]}
          value={reader.serif ? 'serif' : 'sans'}
          onChange={(v) => updateReader({ serif: v === 'serif' })}
        />

        <Text style={styles.label}>{t('reader.spacing')}</Text>
        <Segmented
          options={[
            { value: 'normal', label: t('reader.normal') },
            { value: 'wide', label: t('reader.wide') },
          ]}
          value={reader.wide ? 'wide' : 'normal'}
          onChange={(v) => updateReader({ wide: v === 'wide' })}
        />
      </View>
      )}
    </Sheet>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    // Same place and look as the feeds' back-to-top arrow.
    button: {
      position: 'absolute',
      right: space.lg,
      bottom: space.lg,
      width: 46,
      height: 46,
      borderRadius: 23,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
      elevation: 4,
    },
    inline: { position: 'relative', right: 0, bottom: 0 },
    buttonText: { color: colors.primary, fontFamily: fonts.bold, fontSize: 17 },
    body: { gap: space.sm, paddingBottom: space.md },
    label: { color: colors.textDim, fontFamily: fonts.medium, fontSize: 13, marginTop: space.sm },
    modes: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
    mode: { flex: 1, alignItems: 'center', gap: space.xs },
    swatch: { width: '100%', height: 56, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    swatchActive: { borderWidth: 2.5 },
    swatchText: { fontFamily: fonts.bold, fontSize: 18 },
    modeLabel: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 13 },
    modeLabelActive: { color: colors.text, fontFamily: fonts.medium },
    sizeRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    sizeButton: {
      width: 52,
      height: 44,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    disabled: { opacity: 0.4 },
    sizeSmall: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
    sizeLarge: { color: colors.text, fontFamily: fonts.bold, fontSize: 20 },
    steps: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.border },
    dotOn: { backgroundColor: colors.primary },
    markRow: { flexDirection: 'row', gap: space.sm },
    grow: { flex: 1 },
    markButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: space.sm,
      minHeight: 46,
      paddingHorizontal: space.md,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      backgroundColor: colors.bg,
    },
    markText: { color: colors.text, fontFamily: fonts.medium, fontSize: 15 },
    markRemove: { color: colors.danger, fontFamily: fonts.medium, fontSize: 15 },
  }),
);
