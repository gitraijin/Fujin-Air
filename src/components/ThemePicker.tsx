import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chips, Label, Mono, Segmented } from '@/components/ui';
import { usePreferences } from '@/preferences/PreferencesContext';
import {
  ACCENT_COLORS,
  fonts,
  makeStyles,
  readableOn,
  space,
  type Theme,
  THEME_ORDER,
  type ThemeName,
  themes,
  useTheme,
} from '@/theme';
import { FONT_SCALES, type ThemeMode } from '@/theme-context';

const HOURS = [17, 18, 19, 20, 21, 22, 23];
const SIZE_LABELS = ['theme.size.small', 'theme.size.normal', 'theme.size.large', 'theme.size.larger', 'theme.size.largest'] as const;
const MORNING = [5, 6, 7, 8, 9];

/** Theme settings: fixed theme, follow the system, or by time of day; plus accent color. Ported from Raijin Wallet. */
export function ThemePicker() {
  const styles = useStyles();
  const { t } = usePreferences();
  const { settings, updateSettings, setTheme, name: active } = useTheme();

  const darkThemes = THEME_ORDER.filter((n) => themes[n].dark);
  const lightThemes = THEME_ORDER.filter((n) => !themes[n].dark);

  return (
    <View style={styles.wrap}>
      <Segmented<ThemeMode>
        options={[
          { value: 'manual', label: t('theme.mode.manual') },
          { value: 'system', label: t('theme.mode.system') },
          { value: 'schedule', label: t('theme.mode.schedule') },
        ]}
        value={settings.mode}
        onChange={(mode) => updateSettings({ mode })}
      />

      {settings.mode === 'manual' ? (
        <PreviewGrid names={THEME_ORDER} selected={settings.name} onSelect={setTheme} />
      ) : (
        <>
          <Mono style={styles.hint}>
            {settings.mode === 'system'
              ? t('theme.systemHint')
              : t('theme.scheduleHint', { from: settings.darkFrom, until: settings.darkUntil })}
          </Mono>
          <Label>{t('theme.dark')}</Label>
          <PreviewGrid names={darkThemes} selected={settings.dark} onSelect={(dark) => updateSettings({ dark })} />
          <Label>{t('theme.light')}</Label>
          <PreviewGrid names={lightThemes} selected={settings.light} onSelect={(light) => updateSettings({ light })} />
          {settings.mode === 'schedule' ? (
            <>
              <Label>{t('theme.darkFrom')}</Label>
              <Chips
                options={HOURS.map((h) => ({ value: String(h), label: `${h}:00` }))}
                value={String(settings.darkFrom)}
                onChange={(h) => updateSettings({ darkFrom: Number(h) })}
              />
              <Label>{t('theme.darkUntil')}</Label>
              <Chips
                options={MORNING.map((h) => ({ value: String(h), label: `${h}:00` }))}
                value={String(settings.darkUntil)}
                onChange={(h) => updateSettings({ darkUntil: Number(h) })}
              />
            </>
          ) : null}
          <Mono style={styles.hint}>{t('theme.activeNow', { name: themes[active].label })}</Mono>
        </>
      )}

      <Label>{t('theme.fontSize')}</Label>
      <View style={styles.sizes}>
        {FONT_SCALES.map((scale, i) => {
          const selected = settings.fontScale === scale;
          return (
            <Pressable
              key={scale}
              onPress={() => updateSettings({ fontScale: scale })}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={t(SIZE_LABELS[i])}
              style={[styles.size, selected && styles.sizeSelected]}>
              {/* Fixed sizes on purpose: the preview must not grow with the setting. */}
              <Text allowFontScaling={false} style={[styles.sizeAa, { fontSize: Math.round(15 * scale) }, selected && styles.sizeAaSelected]}>
                Aa
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Mono style={styles.hint}>{t('theme.fontSizeHint', { size: t(SIZE_LABELS[FONT_SCALES.indexOf(settings.fontScale as never)] ?? 'theme.size.normal') })}</Mono>

      <Label>{t('theme.accent')}</Label>
      <View style={styles.accents}>
        <Pressable
          onPress={() => updateSettings({ accent: null })}
          accessibilityRole="radio"
          accessibilityState={{ selected: settings.accent === null }}
          accessibilityLabel={t('theme.accentDefault')}
          style={[styles.accent, styles.accentDefault, settings.accent === null && styles.accentSelected]}>
          <Mono style={styles.accentDefaultText}>A</Mono>
        </Pressable>
        {ACCENT_COLORS.map((color) => {
          const selected = settings.accent === color;
          return (
            <Pressable
              key={color}
              onPress={() => updateSettings({ accent: color })}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={color}
              style={[styles.accent, { backgroundColor: color }, selected && styles.accentSelected]}>
              {selected ? <Mono style={{ color: readableOn(color), fontFamily: fonts.bold }}>✓</Mono> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Mini home screens as theme swatches. */
function PreviewGrid({
  names,
  selected,
  onSelect,
}: {
  names: ThemeName[];
  selected: ThemeName;
  onSelect: (name: ThemeName) => void;
}) {
  const styles = useStyles();
  const { settings } = useTheme();
  return (
    <View style={styles.grid}>
      {names.map((name) => (
        <ThemePreview
          key={name}
          theme={themes[name]}
          accent={settings.accent}
          selected={name === selected}
          onPress={() => onSelect(name)}
          style={styles.tile}
        />
      ))}
    </View>
  );
}

function ThemePreview({
  theme,
  accent,
  selected,
  onPress,
  style,
}: {
  theme: Theme;
  accent: string | null;
  selected: boolean;
  onPress: () => void;
  style: object;
}) {
  const styles = useStyles();
  const c = theme.colors;
  const primary = accent ?? c.primary;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${theme.label} theme`}
      style={[style, { backgroundColor: c.bg, borderColor: selected ? primary : c.border }]}>
      {/* A mini note: avatar, name, two lines of text, a link and the action row. */}
      <View style={[styles.miniNote, { borderColor: c.border }]}>
        <View style={[styles.miniAvatar, { backgroundColor: primary }]} />
        <View style={styles.miniBody}>
          <View style={[styles.miniLine, { width: '45%', height: 4, backgroundColor: c.text }]} />
          <View style={[styles.miniLine, { width: '90%', backgroundColor: c.textDim }]} />
          <View style={[styles.miniLine, { width: '70%', backgroundColor: c.textDim }]} />
          <View style={[styles.miniLine, { width: '35%', backgroundColor: c.accent }]} />
        </View>
      </View>
      <View style={styles.miniButtons}>
        <View style={[styles.miniButton, { borderColor: c.borderStrong, backgroundColor: c.surface }]} />
        <View style={[styles.miniButton, { backgroundColor: primary, borderColor: primary }]} />
      </View>
      <Mono style={[styles.name, { color: selected ? primary : c.text }]}>
        {selected ? `✓ ${theme.label}` : theme.label}
      </Mono>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    wrap: { gap: space.sm },
    hint: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    tile: { width: '48%', borderWidth: 2, borderRadius: 14, padding: space.sm, gap: 6 },
    miniNote: { flexDirection: 'row', gap: 6, borderBottomWidth: 1, paddingBottom: 6 },
    miniAvatar: { width: 16, height: 16, borderRadius: 8 },
    miniBody: { flex: 1, gap: 3 },
    miniLine: { height: 3 },
    miniButtons: { flexDirection: 'row', gap: 4 },
    miniButton: { flex: 1, height: 10, borderWidth: 1, borderRadius: 5 },
    name: { fontFamily: fonts.bold, fontSize: 13 },
    sizes: { flexDirection: 'row', gap: 8, alignItems: 'flex-end' },
    size: { flex: 1, minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.border },
    sizeSelected: { borderColor: colors.primary },
    sizeAa: { color: colors.textDim, fontWeight: '700' },
    sizeAaSelected: { color: colors.primary },
    accents: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    accent: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
    accentDefault: { borderColor: colors.borderStrong },
    accentDefaultText: { fontFamily: fonts.bold, color: colors.textDim },
    accentSelected: { borderColor: colors.text },
  }),
);
