import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { QrCode } from '@/components/QrCode';
import { Button, Chips, ErrorText, Header, Input, Label, Mono, Screen } from '@/components/ui';
import { RaijinMark } from '@/components/RaijinMark';
import { useAccount } from '@/nostr/account';
import { STORM_RELAY } from '@/nostr/relays';
import { usePreferences } from '@/preferences/PreferencesContext';
import { useStorm } from '@/storm/storm';
import { fonts, makeStyles, space, useTheme } from '@/theme';
import { useWallet } from '@/zap/wallet';

const AMOUNTS = ['2100', '21000', '50000', '210000', 'custom'] as const;
type Amount = (typeof AMOUNTS)[number];

type Step = { kind: 'form' } | { kind: 'invoice'; invoice: string; hash: string; sats: number } | { kind: 'thanks' };

/**
 * "Part of the storm": a donation to RaijinHub tied to your Nostr key. No
 * list of benefits on purpose (see the handbook): people join to support and
 * belong. Wording: donate, support, thank you – never buy or price.
 */
export default function StormScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, lang } = usePreferences();
  const { canSign, relayList, readRelays, saveRelays, followsLoaded } = useAccount();
  const storm = useStorm();
  const wallet = useWallet();
  const [amount, setAmount] = useState<Amount>('21000');
  const [custom, setCustom] = useState('');
  const [step, setStep] = useState<Step>({ kind: 'form' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [relayAdded, setRelayAdded] = useState(false);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const sats = amount === 'custom' ? Number(custom) : Number(amount);
  const fmt = (n: number) => n.toLocaleString(lang);
  const hasRelay = relayList.some((r) => r.url === STORM_RELAY) || readRelays.includes(STORM_RELAY);

  useEffect(() => () => clearInterval(poll.current ?? undefined), []);

  const watch = (hash: string) => {
    clearInterval(poll.current ?? undefined);
    const started = Date.now();
    poll.current = setInterval(async () => {
      if (Date.now() - started > 30 * 60 * 1000) return clearInterval(poll.current ?? undefined);
      try {
        if (await storm.isPaid(hash)) {
          clearInterval(poll.current ?? undefined);
          setStep({ kind: 'thanks' });
          storm.refresh();
        }
      } catch {
        // try again on the next tick
      }
    }, 3000);
  };

  const donate = async () => {
    setError('');
    setBusy(true);
    try {
      const { invoice, hash } = await storm.donate(sats);
      setStep({ kind: 'invoice', invoice, hash, sats });
      watch(hash);
      // With an NWC wallet it is paid right away; otherwise the wallet app opens.
      if (wallet.usesNwc || wallet.usesSigner) await wallet.pay(invoice);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const addRelay = async () => {
    await saveRelays([...(relayList.length ? relayList : readRelays.map((url) => ({ url, read: true, write: true }))), { url: STORM_RELAY, read: true, write: true }]);
    setRelayAdded(true);
  };

  return (
    <Screen scroll>
      <Header title={t('storm.title')} />
      <View style={styles.mark}>
        <RaijinMark size={88} />
      </View>
      <Text style={styles.headline}>{t('storm.headline')}</Text>
      <Text style={styles.body}>{t('storm.lede')}</Text>
      {storm.member ? (
        <View style={[styles.member, { borderColor: colors.primary }]}>
          <Text style={[styles.memberText, { color: colors.primary }]}>{t('storm.youAre')}</Text>
          {storm.until ? <Mono style={styles.small}>{t('storm.until', { date: storm.until.toLocaleDateString(lang) })}</Mono> : null}
        </View>
      ) : null}

      {step.kind === 'form' ? (
        <>
          <Label>{t('storm.amount')}</Label>
          <Chips<Amount>
            options={AMOUNTS.map((a) => ({ value: a, label: a === 'custom' ? t('storm.custom') : `${fmt(Number(a))} sat` }))}
            value={amount}
            onChange={setAmount}
          />
          {amount === 'custom' ? <Input value={custom} onChangeText={(v) => setCustom(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" placeholder="sat" /> : null}
          <ErrorText>{error}</ErrorText>
          {canSign ? (
            <Button label={`⚡ ${t('storm.donate', { amount: Number.isInteger(sats) && sats > 0 ? fmt(sats) : '…' })}`} onPress={donate} loading={busy} disabled={!Number.isInteger(sats) || sats < 100} />
          ) : (
            <Mono style={styles.small}>{t('storm.readOnly')}</Mono>
          )}
          <Mono style={styles.small}>{t('storm.private')}</Mono>
        </>
      ) : null}

      {step.kind === 'invoice' ? (
        <>
          <View style={styles.qr}>
            <QrCode value={step.invoice} size={240} />
          </View>
          <Text style={styles.center}>{`⚡ ${fmt(step.sats)} sat`}</Text>
          <Button
            label={copied ? t('common.copied') : t('wallet.copyInvoice')}
            variant="secondary"
            onPress={async () => {
              await Clipboard.setStringAsync(step.invoice);
              setCopied(true);
            }}
          />
          <Button label={t('storm.openWallet')} variant="ghost" onPress={() => wallet.pay(step.invoice).catch(() => {})} />
          <Mono style={styles.small}>{t('storm.waiting')}</Mono>
          <Pressable onPress={() => setStep({ kind: 'form' })}>
            <Text style={[styles.small, { color: colors.primary }]}>{`← ${t('common.back')}`}</Text>
          </Pressable>
        </>
      ) : null}

      {step.kind === 'thanks' ? (
        <View style={styles.thanks}>
          <Text style={styles.bolt}>⚡</Text>
          <Text style={styles.headline}>{t('storm.thanks')}</Text>
          <Text style={styles.body}>{t('storm.thanksText')}</Text>
          {!hasRelay && !relayAdded ? <Button label={t('storm.addRelay')} variant="secondary" onPress={addRelay} disabled={!followsLoaded} /> : null}
          {relayAdded ? <Mono style={styles.small}>{t('relays.saved')}</Mono> : null}
        </View>
      ) : null}

      <View style={styles.points}>
        <Text style={styles.point}>
          <Text style={[styles.pointHead, { color: colors.primary }]}>{t('storm.calm')} </Text>
          {t('storm.calmText')}
        </Text>
        <Text style={styles.point}>
          <Text style={[styles.pointHead, { color: colors.primary }]}>{t('storm.together')} </Text>
          {t('storm.togetherText')}
        </Text>
        <Text style={styles.point}>
          <Text style={[styles.pointHead, { color: colors.primary }]}>{t('storm.costs')} </Text>
          {t('storm.costsText')}
        </Text>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    mark: { alignItems: 'center', marginTop: space.sm },
    headline: { color: colors.text, fontFamily: fonts.bold, fontSize: 22, textAlign: 'center' },
    body: { color: colors.text, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, textAlign: 'center' },
    small: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    center: { color: colors.text, fontFamily: fonts.bold, fontSize: 16, textAlign: 'center' },
    qr: { alignSelf: 'center', padding: 10, backgroundColor: '#FFFFFF', borderRadius: 16 },
    member: { borderWidth: 1, borderRadius: 14, padding: space.md, alignItems: 'center', gap: 4 },
    memberText: { fontFamily: fonts.bold, fontSize: 15 },
    bolt: { fontSize: 56, textAlign: 'center' },
    thanks: { alignItems: 'center', gap: space.sm, paddingVertical: space.md },
    points: { gap: space.md, marginTop: space.lg },
    point: { color: colors.text, fontFamily: fonts.regular, fontSize: 14, lineHeight: 21 },
    pointHead: { fontFamily: fonts.bold },
  }),
);
