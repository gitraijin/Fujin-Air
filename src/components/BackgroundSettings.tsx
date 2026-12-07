import { useEffect, useState } from 'react';
import { AppState, StyleSheet } from 'react-native';

import { askBatteryException, backgroundAvailable, batteryOptimized, ensureNotificationPermission, notificationsAllowed, setBackgroundOn, useBackgroundOn } from '@/net/background';
import { useT } from '@/preferences/PreferencesContext';
import { makeStyles } from '@/theme';

import { Button, Label, Mono, Segmented } from './ui';

type OnOff = 'on' | 'off';

/** Settings → background: stay connected, notification permission, battery optimization. */
export function BackgroundSettings() {
  const styles = useStyles();
  const t = useT();
  const on = useBackgroundOn();
  // System settings change outside the app: read them again when coming back.
  const [state, setState] = useState(() => ({ battery: batteryOptimized(), notify: notificationsAllowed() }));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && setState({ battery: batteryOptimized(), notify: notificationsAllowed() }));
    return () => sub.remove();
  }, []);

  if (!backgroundAvailable) return <Mono style={styles.help}>{t('bg.unavailable')}</Mono>;
  return (
    <>
      <Label>{t('bg.stay')}</Label>
      <Segmented<OnOff>
        options={[
          { value: 'on', label: t('settings.on') },
          { value: 'off', label: t('settings.modeOff') },
        ]}
        value={on ? 'on' : 'off'}
        onChange={(v) => setBackgroundOn(v === 'on').catch(() => {})}
      />
      <Mono style={styles.help}>{t('bg.help')}</Mono>
      {on && !state.notify ? (
        <>
          <Mono style={styles.warn}>{t('bg.noNotify')}</Mono>
          <Button
            label={t('bg.allowNotify')}
            variant="secondary"
            onPress={() => ensureNotificationPermission().then(() => setState((s) => ({ ...s, notify: notificationsAllowed() })))}
          />
        </>
      ) : null}
      {on && state.battery ? (
        <>
          <Mono style={styles.warn}>{t('bg.battery')}</Mono>
          <Button label={t('bg.batteryButton')} variant="secondary" onPress={askBatteryException} />
        </>
      ) : null}
    </>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    warn: { color: colors.accent, fontSize: 12, lineHeight: 18 },
  }),
);
