import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { usePreferences } from '@/preferences/PreferencesContext';
import { makeStyles } from '@/theme';
import { DEFAULT_ESPLORA } from '@/wallet/onchain';

import { Button, Input, Label, Mono, Segmented } from './ui';

type OnOff = 'on' | 'off';

/** Settings → feed: replies in the home feed, link previews, YouTube, autoplay. */
export function FeedSettings() {
  const styles = useStyles();
  const { t, showReplies, linkPreviews, youtube, autoplayVideos, updatePrefs } = usePreferences();
  const onOff = [
    { value: 'on' as OnOff, label: t('settings.on') },
    { value: 'off' as OnOff, label: t('settings.modeOff') },
  ];
  return (
    <>
      <Label>{t('home.replies')}</Label>
      <Segmented<OnOff> options={onOff} value={showReplies ? 'on' : 'off'} onChange={(v) => updatePrefs({ showReplies: v === 'on' })} />
      <Mono style={styles.help}>{t('settings.repliesHelp')}</Mono>
      <Label>{t('settings.linkPreviews')}</Label>
      <Segmented<OnOff> options={onOff} value={linkPreviews ? 'on' : 'off'} onChange={(v) => updatePrefs({ linkPreviews: v === 'on' })} />
      <Mono style={styles.help}>{t('settings.linkPreviewsHelp')}</Mono>
      <Label>{t('settings.youtube')}</Label>
      <Segmented<OnOff>
        options={onOff}
        value={youtube && linkPreviews ? 'on' : 'off'}
        onChange={(v) => updatePrefs(v === 'on' ? { youtube: true, linkPreviews: true } : { youtube: false })}
      />
      <Mono style={styles.help}>{t('settings.youtubeHelp')}</Mono>
      <Label>{t('settings.autoplay')}</Label>
      <Segmented<OnOff> options={onOff} value={autoplayVideos ? 'on' : 'off'} onChange={(v) => updatePrefs({ autoplayVideos: v === 'on' })} />
      <Mono style={styles.help}>{t('settings.autoplayHelp')}</Mono>
    </>
  );
}

/** Settings → wallet, on-chain part: show the card, which Esplora server to ask. */
export function OnchainSettings() {
  const styles = useStyles();
  const { t, onchain, esploraUrl, updatePrefs } = usePreferences();
  const [url, setUrl] = useState(esploraUrl);
  const valid = /^https?:\/\/\S+$/.test(url.trim());
  return (
    <>
      <Label>{t('settings.onchain')}</Label>
      <Segmented<OnOff>
        options={[
          { value: 'on', label: t('settings.on') },
          { value: 'off', label: t('settings.modeOff') },
        ]}
        value={onchain ? 'on' : 'off'}
        onChange={(v) => updatePrefs({ onchain: v === 'on' })}
      />
      <Label>{t('settings.esplora')}</Label>
      <Input value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} placeholder={DEFAULT_ESPLORA} />
      <Mono style={styles.help}>{t('settings.esploraHelp')}</Mono>
      {url.trim() !== esploraUrl ? (
        <Button label={t('common.save')} variant="secondary" disabled={!valid} onPress={() => updatePrefs({ esploraUrl: url.trim() })} />
      ) : null}
      {esploraUrl !== DEFAULT_ESPLORA ? (
        <Button
          label={t('settings.reactionReset')}
          variant="ghost"
          onPress={() => {
            setUrl(DEFAULT_ESPLORA);
            updatePrefs({ esploraUrl: DEFAULT_ESPLORA });
          }}
        />
      ) : null}
    </>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
  }),
);
