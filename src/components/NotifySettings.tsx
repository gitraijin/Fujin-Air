import { StyleSheet, Switch, Text, View } from 'react-native';

import type { TKey } from '@/i18n';
import { backgroundAvailable, useBackgroundOn } from '@/net/background';
import { type NotifySettings as Prefs, updateNotify, useNotify } from '@/notify/settings';
import { useT } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';

import { Mono } from './ui';

const ROWS: { key: keyof Prefs; label: TKey; help?: TKey }[] = [
  { key: 'dm', label: 'notify.dm' },
  { key: 'dmRequests', label: 'notify.dmRequests', help: 'notify.dmRequestsHelp' },
  { key: 'showText', label: 'notify.showText', help: 'notify.showTextHelp' },
  { key: 'replies', label: 'notify.replies' },
  { key: 'zaps', label: 'notify.zaps' },
  { key: 'reactions', label: 'notify.reactions' },
  { key: 'reposts', label: 'notify.reposts' },
];

/** Settings → notifications: which events bring a notification while Fujin Air is in the background. */
export function NotifySettings() {
  const styles = useStyles();
  const t = useT();
  const { colors } = useTheme();
  const prefs = useNotify();
  const background = useBackgroundOn();
  if (!backgroundAvailable) return <Mono style={styles.help}>{t('bg.unavailable')}</Mono>;
  return (
    <View style={styles.wrap}>
      <Mono style={styles.help}>{t('notify.help')}</Mono>
      {!background ? <Mono style={styles.warn}>{t('notify.needsBackground')}</Mono> : null}
      {ROWS.map((row) => (
        <View key={row.key} style={styles.row}>
          <View style={styles.text}>
            <Text style={styles.label}>{t(row.label)}</Text>
            {row.help ? <Text style={styles.small}>{t(row.help)}</Text> : null}
          </View>
          <Switch
            value={prefs[row.key]}
            onValueChange={(v) => updateNotify({ [row.key]: v })}
            trackColor={{ true: colors.primary, false: colors.borderStrong }}
            thumbColor={colors.text}
            disabled={row.key === 'showText' && !prefs.dm && !prefs.dmRequests}
          />
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    wrap: { gap: space.sm },
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    warn: { color: colors.accent, fontSize: 12, lineHeight: 18 },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 4 },
    text: { flex: 1, gap: 2 },
    label: { color: colors.text, fontFamily: fonts.medium, fontSize: 15 },
    small: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 },
  }),
);
