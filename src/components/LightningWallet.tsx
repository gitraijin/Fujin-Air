import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { bolt11Sats } from '@/lib/bolt11';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';
import { type NwcWallet, useWallet } from '@/zap/wallet';
import { lightningAddressInvoice } from '@/zap/zap';

import { QrCode } from './QrCode';
import { Sheet } from './Sheet';
import { Button, ErrorText, Input, Label, Mono } from './ui';

/** One NWC wallet as a card: name, balance, default mark, receive and send. */
export function LightningCard({ wallet, register }: { wallet: NwcWallet; register: (load: () => Promise<unknown>) => () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, lang } = usePreferences();
  const { active, setActive, balance, removeWallet } = useWallet();
  const [sats, setSats] = useState<number | null | undefined>(undefined);
  const [sheet, setSheet] = useState<'receive' | 'send' | 'menu' | null>(null);
  const isDefault = active?.id === wallet.id;

  useEffect(() => {
    let live = true;
    balance(wallet.id).then((b) => live && setSats(b));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet.id]);
  useEffect(() => register(() => balance(wallet.id).then(setSats)), [register, balance, wallet.id]);

  return (
    <View style={[styles.card, isDefault && { borderColor: colors.primary }]}>
      <Pressable style={styles.head} onLongPress={() => setSheet('menu')} onPress={() => setSheet('menu')} accessibilityHint={t('wallet.menuHint')}>
        <View style={[styles.coin, { backgroundColor: colors.primary }]}>
          <Text style={[styles.coinText, { color: colors.onPrimary }]}>⚡</Text>
        </View>
        <View style={styles.grow}>
          <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={1}>
              {wallet.name}
            </Text>
            {isDefault ? (
              <View style={[styles.badge, { borderColor: colors.primary }]}>
                <Text style={[styles.badgeText, { color: colors.primary }]}>★ {t('settings.walletDefault')}</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.sub}>{t('wallet.lightningSub')}</Text>
        </View>
        <View style={styles.amount}>
          <Text style={[styles.sats, { color: colors.primary }]} numberOfLines={1} adjustsFontSizeToFit>
            {sats === undefined ? '…' : sats === null ? '–' : sats.toLocaleString(lang)}
          </Text>
          <Text style={styles.unit}>{sats === null ? t('settings.walletNoBalance') : 'sats'}</Text>
        </View>
      </Pressable>
      <View style={styles.actions}>
        <Pressable style={[styles.action, styles.ghost]} onPress={() => setSheet('receive')}>
          <Text style={styles.ghostText}>↓ {t('wallet.receive')}</Text>
        </Pressable>
        <Pressable style={[styles.action, { backgroundColor: colors.primary, borderColor: colors.primary }]} onPress={() => setSheet('send')}>
          <Text style={[styles.ghostText, { color: colors.onPrimary }]}>↑ {t('wallet.send')}</Text>
        </Pressable>
      </View>
      {sheet === 'menu' ? (
        <Sheet title={wallet.name} onClose={() => setSheet(null)}>
          {!isDefault ? (
            <Button
              label={t('wallet.makeDefault')}
              variant="secondary"
              onPress={async () => {
                await setActive(wallet.id);
                setSheet(null);
              }}
            />
          ) : (
            <Mono style={styles.small}>{t('wallet.isDefault')}</Mono>
          )}
          <Button label={t('wallet.remove')} variant="danger" onPress={() => removeWallet(wallet.id)} />
          <Button label={t('common.cancel')} variant="ghost" onPress={() => setSheet(null)} />
        </Sheet>
      ) : null}
      {sheet === 'receive' ? <ReceiveSheet wallet={wallet} onClose={() => setSheet(null)} /> : null}
      {sheet === 'send' ? (
        <SendSheet
          wallet={wallet}
          onClose={() => setSheet(null)}
          onPaid={() => balance(wallet.id).then(setSats)}
        />
      ) : null}
    </View>
  );
}

function ReceiveSheet({ wallet, onClose }: { wallet: NwcWallet; onClose: () => void }) {
  const styles = useStyles();
  const { t } = usePreferences();
  const { invoice } = useWallet();
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [pr, setPr] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const sats = Number(amount);

  const make = async () => {
    setBusy(true);
    setError('');
    try {
      setPr(await invoice(wallet.id, sats, memo.trim()));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title={t('wallet.receiveLightning', { name: wallet.name })} onClose={onClose}>
      {pr ? (
        <>
          <View style={styles.qr}>
            <QrCode value={pr} size={250} />
          </View>
          <Mono style={styles.center}>{`${sats.toLocaleString()} sats${memo ? ` · ${memo}` : ''}`}</Mono>
          <Button
            label={copied ? t('common.copied') : t('wallet.copyInvoice')}
            variant="secondary"
            onPress={async () => {
              await Clipboard.setStringAsync(pr);
              setCopied(true);
            }}
          />
          <Button label={t('common.done')} onPress={onClose} />
        </>
      ) : (
        <>
          <Label>{t('wallet.amount')}</Label>
          <Input value={amount} onChangeText={(v) => setAmount(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" placeholder="sats" />
          <Label>{t('wallet.memo')}</Label>
          <Input value={memo} onChangeText={setMemo} maxLength={120} />
          <ErrorText>{error}</ErrorText>
          <Button label={t('wallet.makeInvoice')} onPress={make} loading={busy} disabled={!Number.isInteger(sats) || sats <= 0} />
        </>
      )}
    </Sheet>
  );
}

/** Pays a BOLT11 invoice, or an amount to a Lightning address, from this wallet. */
function SendSheet({ wallet, onClose, onPaid }: { wallet: NwcWallet; onClose: () => void; onPaid: () => void }) {
  const styles = useStyles();
  const { t, lang } = usePreferences();
  const { pay } = useWallet();
  const [target, setTarget] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [paid, setPaid] = useState<number | null>(null);
  const clean = target.trim().replace(/^lightning:/i, '');
  const invoiceSats = /^ln(bc|tb|bcrt)/i.test(clean) ? bolt11Sats(clean) : null;
  const isInvoice = /^ln(bc|tb|bcrt)/i.test(clean);
  const isAddress = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || /^lnurl1/i.test(clean);
  const sats = isInvoice ? (invoiceSats ?? 0) : Number(amount);
  const ready = (isInvoice && invoiceSats !== null && invoiceSats > 0) || (isAddress && Number.isInteger(sats) && sats > 0);

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const invoice = isInvoice ? clean : await lightningAddressInvoice(clean, sats);
      await pay(invoice, wallet.id);
      setPaid(sats);
      onPaid();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (paid !== null) {
    return (
      <Sheet title={t('wallet.sendLightning', { name: wallet.name })} onClose={onClose}>
        <Text style={styles.done}>✓</Text>
        <Mono style={styles.center}>{t('wallet.paid', { amount: paid.toLocaleString(lang) })}</Mono>
        <Button label={t('common.done')} onPress={onClose} />
      </Sheet>
    );
  }

  return (
    <Sheet title={t('wallet.sendLightning', { name: wallet.name })} onClose={onClose}>
      <Label>{t('wallet.lnTarget')}</Label>
      <View style={styles.inputRow}>
        <View style={styles.grow}>
          <Input value={target} onChangeText={setTarget} placeholder="lnbc… / name@domain" autoCapitalize="none" autoCorrect={false} />
        </View>
        <Pressable style={styles.paste} onPress={async () => setTarget((await Clipboard.getStringAsync()).trim())}>
          <Text style={styles.pasteText}>{t('wallet.paste')}</Text>
        </Pressable>
      </View>
      {isInvoice ? (
        <Mono style={styles.small}>{invoiceSats ? `${invoiceSats.toLocaleString(lang)} sats` : t('wallet.noAmountInvoice')}</Mono>
      ) : null}
      {isAddress ? (
        <>
          <Label>{t('wallet.amount')}</Label>
          <Input value={amount} onChangeText={(v) => setAmount(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" placeholder="sats" />
        </>
      ) : null}
      {target && !isInvoice && !isAddress ? <ErrorText>{t('wallet.badLnTarget')}</ErrorText> : null}
      <ErrorText>{error}</ErrorText>
      <Button
        label={ready ? t('wallet.payAmount', { amount: sats.toLocaleString(lang) }) : t('wallet.send')}
        onPress={send}
        loading={busy}
        disabled={!ready}
      />
    </Sheet>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    card: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 20, padding: space.md, gap: space.sm, backgroundColor: colors.surface },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    coin: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    coinText: { fontSize: 22 },
    grow: { flex: 1 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    title: { color: colors.text, fontFamily: fonts.bold, fontSize: 17, flexShrink: 1 },
    badge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 },
    badgeText: { fontFamily: fonts.medium, fontSize: 11 },
    sub: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12, marginTop: 2 },
    amount: { alignItems: 'flex-end', maxWidth: 140 },
    sats: { fontFamily: fonts.bold, fontSize: 24 },
    unit: { color: colors.textDim, fontSize: 11 },
    actions: { flexDirection: 'row', gap: space.sm, marginTop: 4 },
    action: { flex: 1, borderRadius: 14, paddingVertical: 12, alignItems: 'center', borderWidth: 1 },
    ghost: { borderColor: colors.borderStrong },
    ghostText: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
    small: { color: colors.textDim, fontSize: 12 },
    qr: { alignSelf: 'center', padding: 10, backgroundColor: '#FFFFFF', borderRadius: 16 },
    center: { textAlign: 'center' },
    done: { fontSize: 48, textAlign: 'center', color: colors.success },
    inputRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
    paste: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12 },
    pasteText: { color: colors.text, fontFamily: fonts.medium, fontSize: 13 },
  }),
);
