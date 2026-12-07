import { StyleSheet, Text, View } from 'react-native';

import { setTorMode, startTor, torAvailable, type TorMode, useTorMode, useTorStatus } from '@/net/tor';
import { useT } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';

import { Button, Label, Mono, Segmented } from './ui';

/** Short Tor state for the side menu and the settings: off, connecting 40 %, on, error. Follows the mode, like the notification. */
export function useTorLabel(): { text: string; tone: 'off' | 'busy' | 'on' | 'error' } {
  const t = useT();
  const mode = useTorMode();
  const status = useTorStatus();
  // Off is off, even while a .onion address keeps the daemon running.
  if (!torAvailable || mode === 'off') return { text: t('tor.off'), tone: 'off' };
  if (status.state === 'on') return { text: t('tor.on'), tone: 'on' };
  if (status.state === 'error') return { text: t('tor.error'), tone: 'error' };
  return { text: t('tor.starting', { progress: status.progress }), tone: 'busy' };
}

/** Settings → Tor: off / relays / everything, with the live state of the daemon. */
export function TorSettings() {
  const styles = useStyles();
  const t = useT();
  const { colors } = useTheme();
  const mode = useTorMode();
  const status = useTorStatus();
  const label = useTorLabel();

  if (!torAvailable) return <Mono style={styles.help}>{t('tor.unavailable')}</Mono>;

  const tone = { off: colors.textDim, busy: colors.accent, on: colors.success, error: colors.danger }[label.tone];
  return (
    <>
      <Label>{t('tor.mode')}</Label>
      <Segmented<TorMode>
        options={[
          { value: 'off', label: t('tor.modeOff') },
          { value: 'relays', label: t('tor.modeRelays') },
          { value: 'all', label: t('tor.modeAll') },
        ]}
        value={mode}
        onChange={(v) => setTorMode(v).catch(() => {})}
      />
      <Mono style={styles.help}>{t(mode === 'off' ? 'tor.helpOff' : mode === 'relays' ? 'tor.helpRelays' : 'tor.helpAll')}</Mono>
      <View style={styles.state}>
        <View style={[styles.dot, { backgroundColor: tone }]} />
        <Text style={[styles.stateText, { color: tone }]}>{label.text}</Text>
      </View>
      {status.state === 'starting' ? (
        <View style={styles.bar}>
          <View style={[styles.fill, { width: `${Math.max(4, status.progress)}%`, backgroundColor: colors.primary }]} />
        </View>
      ) : null}
      {status.error ? <Mono style={styles.help}>{status.error}</Mono> : null}
      {mode !== 'off' && status.state === 'error' ? <Button label={t('tor.retry')} variant="secondary" onPress={() => startTor().catch(() => {})} /> : null}
      <Mono style={styles.help}>{t('tor.note')}</Mono>
    </>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    state: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: space.xs },
    dot: { width: 10, height: 10, borderRadius: 5 },
    stateText: { fontFamily: fonts.bold, fontSize: 14 },
    bar: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
    fill: { height: 6, borderRadius: 3 },
  }),
);
