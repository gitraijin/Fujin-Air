import { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';

import { usePreferences } from '@/preferences/PreferencesContext';
import { RED_LEVELS, setRed, updateReader, useReader } from '@/reader/reader';
import { fonts, makeStyles, space } from '@/theme';

import { FujinNight } from '../../modules/fujin-night';
import { Segmented } from './ui';

/** Keeps the window filter in step with the red night mode setting. */
export function RedNight() {
  const { mode, redLevel, steady } = useReader();
  const red = mode === 'red';
  // The keyboard is another app's window and keeps its colours: at full panel
  // brightness it would dazzle, so the system's brightness returns meanwhile.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const subs = [
      Keyboard.addListener('keyboardDidShow', () => setTyping(true)),
      Keyboard.addListener('keyboardDidHide', () => setTyping(false)),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);
  useEffect(() => {
    FujinNight?.apply(red, redLevel, steady && !typing);
  }, [red, redLevel, steady, typing]);
  return null;
}

/** Brightness and flicker of the red night mode (reader sheet and settings). */
export function RedOptions() {
  const styles = useStyles();
  const { t } = usePreferences();
  const { redLevel, steady } = useReader();
  const step = RED_LEVELS.indexOf(redLevel as (typeof RED_LEVELS)[number]);
  const setStep = (i: number) => updateReader({ redLevel: RED_LEVELS[Math.max(0, Math.min(RED_LEVELS.length - 1, i))] });
  if (!FujinNight) return null;
  return (
    <View style={styles.box}>
      <Text style={styles.label}>{t('red.brightness')}</Text>
      <View style={styles.row}>
        <Pressable style={[styles.button, step <= 0 && styles.disabled]} onPress={() => setStep(step - 1)} disabled={step <= 0} accessibilityLabel={t('red.darker')}>
          <Text style={styles.sign}>−</Text>
        </Pressable>
        <View style={styles.steps}>
          {RED_LEVELS.map((level, i) => (
            <Pressable key={level} onPress={() => setStep(i)} hitSlop={8} style={[styles.dot, i <= step && styles.dotOn]} />
          ))}
        </View>
        <Pressable
          style={[styles.button, step >= RED_LEVELS.length - 1 && styles.disabled]}
          onPress={() => setStep(step + 1)}
          disabled={step >= RED_LEVELS.length - 1}
          accessibilityLabel={t('red.brighter')}>
          <Text style={styles.sign}>+</Text>
        </Pressable>
      </View>
      <Text style={styles.label}>{t('red.dimming')}</Text>
      <Segmented
        options={[
          { value: 'steady', label: t('red.steady') },
          { value: 'system', label: t('red.system') },
        ]}
        value={steady ? 'steady' : 'system'}
        onChange={(v) => updateReader({ steady: v === 'steady' })}
      />
      <Text style={styles.hint}>{t(steady ? 'red.steadyHint' : 'red.systemHint')}</Text>
    </View>
  );
}

/** The switch on the settings page. */
export function RedSettings() {
  const styles = useStyles();
  const { t } = usePreferences();
  const red = useReader().mode === 'red';
  return (
    <View style={styles.box}>
      <Text style={styles.label}>{t('red.title')}</Text>
      <Segmented
        options={[
          { value: 'off', label: t('red.off') },
          { value: 'on', label: t('red.on') },
        ]}
        value={red ? 'on' : 'off'}
        onChange={(v) => setRed(v === 'on')}
      />
      <Text style={styles.hint}>{t('red.hint')}</Text>
      {red ? <RedOptions /> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    box: { gap: space.sm },
    label: { color: colors.textDim, fontFamily: fonts.medium, fontSize: 13, marginTop: space.sm },
    hint: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    button: {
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
    sign: { color: colors.text, fontFamily: fonts.bold, fontSize: 20 },
    steps: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.border },
    dotOn: { backgroundColor: colors.primary },
  }),
);
