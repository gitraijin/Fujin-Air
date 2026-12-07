import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { BrandMark } from '@/components/BrandMark';
import { QrCode } from '@/components/QrCode';
import { Button, ErrorText, Header, Input, Label, Mono, Panel, Screen, Spacer } from '@/components/ui';
import { useAccount } from '@/nostr/account';
import { createAccount, nsecOf, parseLogin, type StoredAccount } from '@/nostr/keys';
import { connectBunker, connectPhoneSigner, phoneSignerApps, startNostrConnect } from '@/nostr/signer';
import { useT } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';

export default function Onboarding() {
  const styles = useStyles();
  const t = useT();
  const { colors } = useTheme();
  const { login, accounts } = useAccount();
  const { add } = useLocalSearchParams<{ add?: string }>();
  const adding = !!add && accounts.length > 0;
  const [mode, setMode] = useState<'start' | 'login' | 'signer' | 'backup'>('start');
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [fresh, setFresh] = useState<StoredAccount | null>(null);
  const [copied, setCopied] = useState(false);
  const [connect, setConnect] = useState<ReturnType<typeof startNostrConnect> | null>(null);
  const [bunker, setBunker] = useState('');
  const [busy, setBusy] = useState(false);

  // Signer app (NIP-46): a nostrconnect:// link, opened on this phone or scanned
  // elsewhere; logs in as soon as the signer app accepts.
  const openSigner = () => {
    setError('');
    setConnect(startNostrConnect());
    setMode('signer');
  };
  useEffect(() => {
    if (!connect) return;
    let alive = true;
    connect.done
      .then(async (next) => {
        if (!alive) return;
        await login(next);
        router.replace('/home');
      })
      .catch(() => {
        if (alive) setError(t('onboarding.signerFail'));
      });
    return () => {
      alive = false;
      connect.cancel();
    };
    // Only a new link restarts the wait (login changes once the account is saved).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connect]);

  // Signer apps on this phone (NIP-55): Android passes every request on directly, no relays.
  const [phoneApps] = useState(phoneSignerApps);
  const loginPhone = async (pkg: string) => {
    setError('');
    setBusy(true);
    try {
      await login(await connectPhoneSigner(pkg));
      router.replace('/home');
    } catch {
      setError(t('onboarding.phoneSignerFail'));
    } finally {
      setBusy(false);
    }
  };

  const loginBunker = async (value: string) => {
    if (!/^bunker:\/\//i.test(value.trim())) return setError(t('onboarding.bunkerBad'));
    setBusy(true);
    setError('');
    try {
      await login(await connectBunker(value));
      router.replace('/home');
    } catch {
      setError(t('onboarding.signerFail'));
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    const parsed = parseLogin(input);
    if (parsed.kind === 'invalid') return setError(t('onboarding.invalid'));
    if (parsed.kind === 'bunker') return loginBunker(parsed.input);
    await login(parsed.account);
    router.replace('/home');
  };

  const create = () => {
    setFresh(createAccount());
    setMode('backup');
  };

  const finish = async () => {
    if (!fresh) return;
    await login(fresh);
    router.replace('/home');
  };

  return (
    <Screen scroll>
      {adding ? <Header title={t('accounts.add')} /> : null}
      <View style={styles.hero}>
        <BrandMark size={140} spin period={60000} />
        <Mono style={styles.title}>Fujin Air</Mono>
        <Mono style={{ color: colors.textDim }}>{t('brand.tagline')}</Mono>
      </View>

      {mode === 'start' ? (
        <>
          <Panel>
            <Mono>{t('onboarding.note1')}</Mono>
            <Mono>{t('onboarding.note2')}</Mono>
            <Mono>{t('onboarding.note3')}</Mono>
          </Panel>
          <Button label={t('onboarding.create')} onPress={create} />
          <Button label={t('onboarding.signer')} variant="secondary" onPress={openSigner} />
          <Button label={t('onboarding.login')} variant="ghost" onPress={() => setMode('login')} />
        </>
      ) : null}

      {mode === 'signer' ? (
        <>
          {phoneApps.length ? (
            <>
              <Mono style={styles.help}>{t('onboarding.phoneSignerHelp')}</Mono>
              {phoneApps.map((app) => (
                <Button key={app.package} label={t('onboarding.phoneSigner', { name: app.label })} disabled={busy} onPress={() => loginPhone(app.package)} />
              ))}
            </>
          ) : null}
          <Mono style={styles.help}>{t('onboarding.signerHelp')}</Mono>
          <Button
            label={t('onboarding.signerOpen')}
            disabled={!connect}
            onPress={() => {
              setError('');
              if (connect) Linking.openURL(connect.uri).catch(() => setError(t('onboarding.signerNone')));
            }}
          />
          {connect ? (
            <>
              <Mono style={styles.help}>{t('onboarding.signerScan')}</Mono>
              <View style={styles.qr}>
                <QrCode value={connect.uri} size={240} variant="square" logo={false} />
              </View>
            </>
          ) : null}
          <Mono style={styles.wait}>{t('onboarding.signerWait')}</Mono>
          <Label>{t('onboarding.bunkerField')}</Label>
          <Input
            value={bunker}
            onChangeText={(v) => {
              setBunker(v);
              setError('');
            }}
            placeholder="bunker://…"
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={() => loginBunker(bunker)}
          />
          <ErrorText>{error}</ErrorText>
          {error === t('onboarding.signerFail') ? (
            <Button
              label={t('onboarding.signer')}
              variant="ghost"
              onPress={openSigner}
            />
          ) : null}
          <Button label={t('onboarding.bunkerConnect')} variant="secondary" onPress={() => loginBunker(bunker)} disabled={!bunker.trim() || busy} />
          <Button
            label={t('common.back')}
            variant="ghost"
            onPress={() => {
              setError('');
              setConnect(null);
              setMode('start');
            }}
          />
        </>
      ) : null}

      {mode === 'login' ? (
        <>
          <Label>{t('onboarding.field')}</Label>
          <Input
            value={input}
            onChangeText={(v) => {
              setInput(v);
              setError('');
            }}
            placeholder="nsec1… / npub1…"
            secureTextEntry={input.startsWith('nsec')}
            onSubmitEditing={submit}
          />
          <Mono style={styles.help}>{t('onboarding.loginHelp')}</Mono>
          <ErrorText>{error}</ErrorText>
          <Button label={t('onboarding.login')} onPress={submit} disabled={!input.trim()} />
          <Button label={t('common.back')} variant="ghost" onPress={() => setMode('start')} />
        </>
      ) : null}

      {mode === 'backup' && fresh?.secret ? (
        <>
          <Panel label={t('onboarding.backupTitle')} accent={colors.primary}>
            <Mono selectable style={styles.secret}>
              {nsecOf(fresh.secret)}
            </Mono>
          </Panel>
          <Mono style={styles.help}>{t('onboarding.backupHelp')}</Mono>
          <Button
            label={copied ? t('common.copied') : t('common.copy')}
            variant="secondary"
            onPress={async () => {
              await Clipboard.setStringAsync(nsecOf(fresh.secret!));
              setCopied(true);
            }}
          />
          <Spacer size={space.sm} />
          <Button label={t('onboarding.backupDone')} onPress={finish} />
        </>
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    hero: { alignItems: 'center', gap: space.sm, paddingVertical: space.xl },
    title: { fontFamily: fonts.bold, fontSize: 34, lineHeight: 42, color: colors.primary },
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    wait: { color: colors.textDim, fontSize: 12, lineHeight: 18, textAlign: 'center' },
    qr: { alignItems: 'center', paddingVertical: space.sm },
    secret: { fontSize: 13, lineHeight: 20, color: colors.accent },
  }),
);
