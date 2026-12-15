import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';
import { isNwcUri, type NwcWallet, type PayMethod, useWallet } from '@/zap/wallet';

import { Button, Chips, ErrorText, Input, Label, Mono, Segmented } from './ui';

const AMOUNTS = [1, 5, 10, 21, 100, 210, 500, 1000, 2100, 5000];

/** One connected wallet: tap to make it the default, balance, remove (with a second tap). */
function WalletRow({ wallet, active }: { wallet: NwcWallet; active: boolean }) {
  const styles = useStyles();
  const { t, lang } = usePreferences();
  const { setActive, removeWallet, balance } = useWallet();
  const [sats, setSats] = useState<number | null | undefined>(undefined);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    let live = true;
    balance(wallet.id).then((b) => live && setSats(b));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet.id]);

  return (
    <View style={[styles.wallet, active && styles.walletOn]}>
      <Pressable style={styles.walletMain} onPress={() => setActive(wallet.id)} accessibilityRole="radio" accessibilityState={{ checked: active }}>
        <View style={[styles.radio, active && styles.radioOn]}>{active ? <View style={styles.dot} /> : null}</View>
        <View style={styles.grow}>
          <Text style={styles.walletName} numberOfLines={1}>
            {wallet.name}
          </Text>
          <Text style={styles.walletMeta} numberOfLines={1}>
            {sats === undefined ? '…' : sats === null ? t('settings.walletNoBalance') : `${sats.toLocaleString(lang)} sats`}
            {active ? ` · ${t('settings.walletDefault')}` : ''}
          </Text>
        </View>
      </Pressable>
      <Pressable
        hitSlop={8}
        onPress={() => (confirm ? removeWallet(wallet.id) : setConfirm(true))}
        accessibilityLabel={t('settings.nwcRemove')}>
        <Text style={[styles.remove, confirm && styles.removeConfirm]}>{confirm ? t('settings.walletRemoveConfirm') : '×'}</Text>
      </Pressable>
    </View>
  );
}

/** Settings → wallet: how zaps are paid (wallet app or NWC wallets) and the default amount. */
export function WalletSettings() {
  const styles = useStyles();
  const { t, lang } = usePreferences();
  const wallet = useWallet();
  const [uri, setUri] = useState('');
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const add = async () => {
    setError('');
    setStatus('');
    if (!isNwcUri(uri)) return setError(t('settings.nwcInvalid'));
    setBusy(true);
    try {
      const info = await wallet.addWallet(uri, name);
      setUri('');
      setName('');
      setAdding(false);
      const balance = info.balanceSats !== null ? ` · ${info.balanceSats.toLocaleString(lang)} sats` : '';
      setStatus(t('settings.nwcOk', { alias: info.alias, balance }) + (info.canPay ? '' : `\n${t('settings.nwcNoPay')}`));
    } catch (e) {
      setError(t('common.error', { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  const showForm = adding || !wallet.wallets.length;

  return (
    <>
      <Label>{t('settings.payWith')}</Label>
      <Segmented<PayMethod>
        options={[
          { value: 'external', label: t('settings.payApp') },
          { value: 'nwc', label: t('settings.payNwc') },
        ]}
        value={wallet.method}
        onChange={(method) => wallet.save({ method })}
      />
      {wallet.method === 'external' ? <Mono style={styles.help}>{t('settings.payAppHelp')}</Mono> : null}
      {wallet.method === 'nwc' ? (
        <>
          <Mono style={styles.help}>{t('settings.nwcHelp')}</Mono>
          {wallet.wallets.length ? <Label>{t('settings.wallets', { count: wallet.wallets.length })}</Label> : null}
          {wallet.wallets.map((w) => (
            <WalletRow key={w.id} wallet={w} active={w.id === wallet.active?.id} />
          ))}
          {wallet.wallets.length > 1 ? <Mono style={styles.help}>{t('settings.walletsHelp')}</Mono> : null}
          {showForm ? (
            <>
              <Label>{t('settings.walletName')}</Label>
              <Input value={name} onChangeText={setName} placeholder={t('settings.walletNamePlaceholder')} maxLength={40} />
              <Label>{t('settings.nwcField')}</Label>
              <Input value={uri} onChangeText={setUri} placeholder="nostr+walletconnect://…" secureTextEntry />
              <Button label={t('settings.nwcSave')} variant="secondary" onPress={add} loading={busy} disabled={!uri.trim()} />
              {adding ? <Button label={t('common.cancel')} variant="ghost" onPress={() => setAdding(false)} /> : null}
            </>
          ) : (
            <Button label={t('settings.walletAdd')} variant="ghost" onPress={() => setAdding(true)} />
          )}
          {status ? <Mono style={styles.ok}>{status}</Mono> : null}
          <ErrorText>{error}</ErrorText>
        </>
      ) : null}
      <Label>{t('settings.defaultZap')}</Label>
      <Chips
        options={AMOUNTS.map((a) => ({ value: String(a), label: a.toLocaleString(lang) }))}
        value={String(wallet.defaultSats)}
        onChange={(v) => wallet.save({ defaultSats: Number(v) })}
      />
      <Label>{t('settings.quickZap')}</Label>
      <Segmented<'on' | 'off'>
        options={[
          { value: 'off', label: t('settings.modeOff') },
          { value: 'on', label: t('settings.quickZapOn', { amount: wallet.defaultSats.toLocaleString(lang) }) },
        ]}
        value={wallet.quickZap ? 'on' : 'off'}
        onChange={(v) => wallet.save({ quickZap: v === 'on' })}
      />
      <Mono style={styles.help}>{t('settings.quickZapHelp')}</Mono>
      {wallet.signerCanPay ? (
        <>
          <Label>{t('settings.signerPay')}</Label>
          <Segmented<'on' | 'off'>
            options={[
              { value: 'on', label: t('settings.signerPayOn') },
              { value: 'off', label: t('settings.modeOff') },
            ]}
            value={wallet.signerPay ? 'on' : 'off'}
            onChange={(v) => wallet.save({ signerPay: v === 'on' })}
          />
          <Mono style={styles.help}>{t('settings.signerPayHelp')}</Mono>
        </>
      ) : null}
    </>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    ok: { color: colors.success, fontSize: 12 },
    grow: { flex: 1 },
    wallet: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      paddingVertical: 10,
      paddingHorizontal: 12,
    },
    walletOn: { borderColor: colors.primary },
    walletMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
    radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.textDim, alignItems: 'center', justifyContent: 'center' },
    radioOn: { borderColor: colors.primary },
    dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
    walletName: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
    walletMeta: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12 },
    remove: { color: colors.textDim, fontSize: 20, paddingHorizontal: 6 },
    removeConfirm: { color: colors.danger, fontSize: 13, fontFamily: fonts.bold },
  }),
);
