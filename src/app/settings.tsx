import * as Clipboard from 'expo-clipboard';
import Constants from 'expo-constants';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { LanguageModels } from '@/components/LanguageModels';
import { Avatar } from '@/components/Avatar';
import { FeedSettings, OnchainSettings } from '@/components/FeedSettings';
import { ReactionSettings } from '@/components/ReactionSettings';
import { QrSettings } from '@/components/QrSettings';
import { RedSettings } from '@/components/RedNight';
import { ThemePicker } from '@/components/ThemePicker';
import { TorSettings } from '@/components/TorSettings';
import { BackgroundSettings } from '@/components/BackgroundSettings';
import { NotifySettings } from '@/components/NotifySettings';
import { WalletSettings } from '@/components/WalletSettings';
import { Button, Chips, Header, Input, Label, Mono, Panel, Screen, Segmented } from '@/components/ui';
import { LANGUAGES, type Lang, languageName, NOTE_LANGUAGES } from '@/i18n';
import { useAccount } from '@/nostr/account';
import { MEDIA_SERVERS } from '@/nostr/blossom';
import { npubOf, nsecOf, shortNpub } from '@/nostr/keys';
import { displayName, useProfile } from '@/nostr/profiles';
import { usePreferences, useT } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';
import { type ProviderName, type TranslationMode } from '@/translate/types';

function MutedRow({ pubkey }: { pubkey: string }) {
  const styles = useStyles();
  const t = useT();
  const profile = useProfile(pubkey);
  const { setMuted } = useAccount();
  return (
    <View style={styles.accountRow}>
      <Avatar pubkey={pubkey} size={30} />
      <Mono style={[styles.grow, styles.mutedName]} numberOfLines={1}>
        {displayName(profile, shortNpub(pubkey))}
      </Mono>
      <Pressable hitSlop={8} onPress={() => setMuted(pubkey, false).catch(() => {})}>
        <Mono style={styles.unmute}>{t('profile.unmute')}</Mono>
      </Pressable>
    </View>
  );
}

export default function Settings() {
  // ?open=wallet opens that section directly (e.g. from the wallet card's "change server").
  const { open } = useLocalSearchParams<{ open?: string }>();
  const styles = useStyles();
  const { t, lang, language, setLanguage, translation, updateTranslation, mediaServer, setMediaServer } = usePreferences();
  const { account, accounts, readRelays, muted, canSign, bookmarks } = useAccount();
  const profile = useProfile(account?.pubkey);
  const [note, setNote] = useState('');
  const [libreUrl, setLibreUrl] = useState(translation.libreUrl);
  const [libreKey, setLibreKey] = useState(translation.libreKey);
  const [deeplKey, setDeeplKey] = useState(translation.deeplKey);
  if (!account) return null;

  const toggleNever = (code: string) => {
    const set = new Set(translation.neverFrom);
    if (set.has(code)) set.delete(code);
    else set.add(code);
    updateTranslation({ neverFrom: [...set] });
  };

  return (
    <Screen scroll>
      <Header title={t('settings.title')} />

      <Panel label={t('settings.account')} icon="account" collapsible>
        <View style={styles.accountRow}>
          <Avatar pubkey={account.pubkey} size={44} />
          <View style={styles.grow}>
            <Mono style={styles.accountName} numberOfLines={1}>
              {displayName(profile, shortNpub(account.pubkey))}
            </Mono>
            <Pressable
              onPress={async () => {
                await Clipboard.setStringAsync(npubOf(account.pubkey));
                setNote(t('common.copied'));
              }}>
              <Mono style={styles.help}>{shortNpub(account.pubkey)}</Mono>
            </Pressable>
          </View>
        </View>
        {canSign ? <Button label={t('settings.editProfile')} variant="secondary" onPress={() => router.push('/profile-edit')} /> : null}
        <Button label={t('settings.accounts', { count: accounts.length })} variant="ghost" onPress={() => router.push('/accounts')} />
        <Button label={t('settings.relaysOpen', { count: readRelays.length })} variant="ghost" onPress={() => router.push('/relays')} />
        <Button label={t('settings.bookmarks', { count: bookmarks.length })} variant="ghost" onPress={() => router.push('/bookmarks')} />
        {account.secret ? (
          <Button
            label={t('settings.nsec')}
            variant="ghost"
            onPress={async () => {
              await Clipboard.setStringAsync(nsecOf(account.secret!));
              setNote(t('settings.nsecWarn'));
            }}
          />
        ) : null}
        {note ? <Mono style={styles.help}>{note}</Mono> : null}
      </Panel>

      {canSign ? (
        <Panel label={t('settings.wallet')} icon="wallet" collapsible defaultOpen={open === 'wallet'}>
          <WalletSettings />
          <OnchainSettings />
        </Panel>
      ) : null}

      {canSign ? (
        <Panel label={t('settings.reactions')} icon="reactions" collapsible defaultOpen={false}>
          <ReactionSettings />
        </Panel>
      ) : null}

      <Panel label={t('bg.title')} icon="relays" collapsible defaultOpen={false}>
        <BackgroundSettings />
      </Panel>

      {canSign ? (
        <Panel label={t('notify.title')} icon="reactions" collapsible defaultOpen={false}>
          <NotifySettings />
        </Panel>
      ) : null}

      <Panel label={t('tor.title')} icon="tor" collapsible defaultOpen={false}>
        <TorSettings />
      </Panel>

      <Panel label={t('settings.feed')} icon="notes" collapsible defaultOpen={false}>
        <FeedSettings />
      </Panel>

      <Panel label={t('settings.translation')} icon="translate" collapsible defaultOpen={false}>
        <Label>{t('settings.mode')}</Label>
        <Segmented<TranslationMode>
          options={[
            { value: 'off', label: t('settings.modeOff') },
            { value: 'tap', label: t('settings.modeTap') },
            { value: 'auto', label: t('settings.modeAuto') },
          ]}
          value={translation.mode}
          onChange={(mode) => updateTranslation({ mode })}
        />
        {/* Off: what the phone's translation reports to Google, before it is turned on. */}
        {translation.mode === 'off' && translation.provider === 'device' ? <Mono style={styles.help}>{t('settings.deviceHelp')}</Mono> : null}
        {translation.mode !== 'off' ? (
          <>
            <Label>{t('settings.target')}</Label>
            <Chips
              options={[
                { value: 'app', label: t('settings.targetApp') },
                ...NOTE_LANGUAGES.map((c) => ({ value: c, label: languageName(c, lang) })),
              ]}
              value={translation.target}
              onChange={(target) => updateTranslation({ target })}
            />
            <Label>{t('settings.neverFrom')}</Label>
            <View style={styles.chips}>
              {NOTE_LANGUAGES.map((code) => {
                const on = translation.neverFrom.includes(code);
                return (
                  <Pressable key={code} onPress={() => toggleNever(code)} style={[styles.chip, on && styles.chipOn]}>
                    <Mono style={[styles.chipLabel, on && styles.chipLabelOn]}>{languageName(code, lang)}</Mono>
                  </Pressable>
                );
              })}
            </View>
            <Label>{t('settings.provider')}</Label>
            <Segmented<ProviderName>
              options={[
                { value: 'device', label: t('settings.providerDevice') },
                { value: 'deepl', label: t('settings.providerDeepl') },
                { value: 'libre', label: t('settings.providerLibre') },
              ]}
              value={translation.provider}
              onChange={(provider) => updateTranslation({ provider })}
            />
            {translation.provider === 'libre' ? (
              <>
                <Mono style={styles.help}>{t('settings.libreHelp')}</Mono>
                <Label>{t('settings.libreUrl')}</Label>
                <Input
                  value={libreUrl}
                  onChangeText={setLibreUrl}
                  onEndEditing={() => updateTranslation({ libreUrl: libreUrl.trim() })}
                  placeholder="https://translate.example.org"
                  keyboardType="url"
                />
                <Label>{t('settings.libreKey')}</Label>
                <Input
                  value={libreKey}
                  onChangeText={setLibreKey}
                  onEndEditing={() => updateTranslation({ libreKey: libreKey.trim() })}
                  secureTextEntry
                />
              </>
            ) : null}
            {translation.provider === 'deepl' ? (
              <>
                <Mono style={styles.help}>{t('settings.deeplHelp')}</Mono>
                <Label>{t('settings.deeplKey')}</Label>
                <Input
                  value={deeplKey}
                  onChangeText={setDeeplKey}
                  onEndEditing={() => updateTranslation({ deeplKey: deeplKey.trim() })}
                  secureTextEntry
                />
              </>
            ) : null}
            {translation.provider === 'device' ? (
              <>
                <Mono style={styles.help}>{t('settings.deviceHelp')}</Mono>
                <LanguageModels />
              </>
            ) : null}
          </>
        ) : null}
      </Panel>

      <Panel label={t('settings.language')} icon="language" collapsible defaultOpen={false}>
        <Chips<Lang | 'auto'>
          options={[{ value: 'auto', label: t('settings.languageAuto') }, ...LANGUAGES.map((l) => ({ value: l.code, label: l.name }))]}
          value={language}
          onChange={setLanguage}
        />
      </Panel>

      <Panel label={t('settings.mediaServer')} icon="media" collapsible defaultOpen={false}>
        <Mono style={styles.help}>{t('settings.mediaHelp')}</Mono>
        <Chips
          options={MEDIA_SERVERS.map((url) => ({ value: url, label: url.replace('https://', '') }))}
          value={mediaServer}
          onChange={setMediaServer}
        />
      </Panel>

      <Panel label={t('settings.muted')} icon="muted" collapsible defaultOpen={false}>
        {muted.length ? (
          muted.map((pk) => <MutedRow key={pk} pubkey={pk} />)
        ) : (
          <Mono style={styles.help}>{t('settings.mutedNone')}</Mono>
        )}
      </Panel>

      <Panel label={t('settings.theme')} icon="design" collapsible defaultOpen={false}>
        <RedSettings />
        <ThemePicker />
        <QrSettings />
      </Panel>

      <Mono style={styles.about}>{t('settings.about', { version: Constants.expoConfig?.version ?? '' })}</Mono>
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    warn: { color: colors.danger, fontSize: 12 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14 },
    chipOn: { borderColor: colors.danger },
    chipLabel: { fontFamily: fonts.medium, fontSize: 12, color: colors.textDim },
    chipLabelOn: { color: colors.danger },
    toggle: { color: colors.text, fontSize: 13 },
    relay: { fontSize: 12, color: colors.textDim },
    accountRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    grow: { flex: 1 },
    accountName: { fontSize: 15, fontFamily: fonts.bold },
    mutedName: { fontSize: 13 },
    unmute: { color: colors.primary, fontSize: 12, fontFamily: fonts.medium },
    about: { color: colors.textFaint, fontSize: 11, textAlign: 'center', paddingVertical: space.lg },
  }),
);
