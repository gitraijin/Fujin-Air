import * as nip19 from 'nostr-tools/nip19';
import { StyleSheet, View } from 'react-native';

import { useAccount } from '@/nostr/account';
import { type QrStyle, usePreferences } from '@/preferences/PreferencesContext';
import { makeStyles, space } from '@/theme';

import { QrCode } from './QrCode';
import { Label, Segmented } from './ui';

type OnOff = 'on' | 'off';

/** Settings → design: how QR codes look, with a live preview (your npub). */
export function QrSettings() {
  const styles = useStyles();
  const { t, qrStyle, qrLogo, updatePrefs } = usePreferences();
  const { account } = useAccount();
  const sample = account ? `nostr:${nip19.npubEncode(account.pubkey)}` : 'https://raijinhub.com';
  return (
    <>
      <Label>{t('qr.style')}</Label>
      <Segmented<QrStyle>
        options={[
          { value: 'rounded', label: t('qr.rounded') },
          { value: 'dots', label: t('qr.dots') },
          { value: 'square', label: t('qr.square') },
        ]}
        value={qrStyle}
        onChange={(v) => updatePrefs({ qrStyle: v })}
      />
      <Label>{t('qr.logo')}</Label>
      <Segmented<OnOff>
        options={[
          { value: 'on', label: t('settings.on') },
          { value: 'off', label: t('settings.modeOff') },
        ]}
        value={qrLogo ? 'on' : 'off'}
        onChange={(v) => updatePrefs({ qrLogo: v === 'on' })}
      />
      <View style={styles.preview}>
        <QrCode value={sample} size={180} />
      </View>
    </>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    preview: { alignItems: 'center', paddingTop: space.sm },
  }),
);
