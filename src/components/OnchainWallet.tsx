import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { hostOf } from '@/lib/link-preview';
import { openLink } from '@/lib/open-link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { secretBytes } from '@/nostr/keys';
import { useAccount } from '@/nostr/account';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';
import {
  type Balance,
  broadcast,
  buildTransaction,
  type ChainTx,
  type Draft,
  type FeeRates,
  getBalance,
  getFeeRates,
  getTransactions,
  getUtxos,
  isAddress,
  networkOf,
  parseBitcoinUri,
  taprootAddress,
} from '@/wallet/onchain';

import { QrCode } from './QrCode';
import { Sheet } from './Sheet';
import { Button, ErrorText, Input, Label, Mono } from './ui';

const BTC_ORANGE = '#F7931A';

/** Balance and history of the account's Taproot address, refreshed on demand. */
function useChain(address: string | null, esplora: string) {
  const [data, setData] = useState<{ key: string; balance: Balance | null; txs: ChainTx[]; error: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const key = `${esplora}|${address}`;
  const refresh = useCallback(async () => {
    if (!address) return;
    setLoading(true);
    try {
      const [balance, txs] = await Promise.all([getBalance(esplora, address), getTransactions(esplora, address)]);
      setData({ key, balance, txs, error: '' });
    } catch (e) {
      setData((d) => ({ key, balance: d?.key === key ? d.balance : null, txs: d?.key === key ? d.txs : [], error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setLoading(false);
    }
  }, [address, esplora, key]);
  useEffect(() => {
    refresh();
  }, [refresh]);
  const current = data?.key === key ? data : null;
  return { balance: current?.balance ?? null, txs: current?.txs ?? [], error: current?.error ?? '', loading, refresh };
}

/** The on-chain card of the wallet tab: Taproot address from the npub, balance, receive, send, history. */
export function OnchainCard({ register }: { register: (load: () => Promise<unknown>) => () => void }) {
  const styles = useStyles();
  const { t, lang, esploraUrl } = usePreferences();
  // Sending needs the key on this device; a signer app cannot sign Bitcoin transactions.
  const { account, hasKey } = useAccount();
  const network = useMemo(() => networkOf(esploraUrl), [esploraUrl]);
  const address = useMemo(() => (account ? taprootAddress(account.pubkey, network) : null), [account, network]);
  const chain = useChain(address, esploraUrl);
  const [sheet, setSheet] = useState<'receive' | 'send' | 'info' | null>(null);
  const [open, setOpen] = useState(false);
  const { refresh } = chain;

  useEffect(() => register(refresh), [register, refresh]);

  if (!address) return null;
  const total = chain.balance ? chain.balance.confirmed + chain.balance.unconfirmed : null;
  const fmt = (n: number) => n.toLocaleString(lang);

  return (
    <View style={styles.card}>
      <Pressable style={styles.head} onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <View style={styles.coin}>
          <Text style={styles.coinText}>₿</Text>
        </View>
        <View style={styles.grow}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>Bitcoin</Text>
            <Pressable style={styles.badge} onPress={() => setSheet('info')} hitSlop={6} accessibilityLabel={t('wallet.publicInfo')}>
              <Text style={styles.badgeText}>ⓘ {t('wallet.public')}</Text>
            </Pressable>
          </View>
          <Text style={styles.sub}>{t('wallet.onchainSub')}</Text>
        </View>
        <View style={styles.amount}>
          <Text style={styles.sats} numberOfLines={1} adjustsFontSizeToFit>
            {total === null ? (chain.loading ? '…' : '–') : fmt(total)}
          </Text>
          <Text style={styles.unit}>sats</Text>
        </View>
      </Pressable>
      {chain.balance && chain.balance.unconfirmed !== 0 ? (
        <Mono style={styles.pending}>{t('wallet.unconfirmed', { amount: fmt(chain.balance.unconfirmed) })}</Mono>
      ) : null}
      {chain.error ? (
        <>
          <ErrorText>{t('wallet.chainError', { message: chain.error })}</ErrorText>
          {/* The way to another (or your own) server, right where it fails */}
          <Pressable onPress={() => router.push({ pathname: '/settings', params: { open: 'wallet' } })} hitSlop={6}>
            <Text style={styles.serverLink}>
              {t('wallet.server', { host: hostOf(esploraUrl) })} · <Text style={styles.serverChange}>{t('wallet.changeServer')}</Text>
            </Text>
          </Pressable>
        </>
      ) : null}
      <View style={styles.actions}>
        <Pressable style={[styles.action, styles.ghost]} onPress={() => setSheet('receive')}>
          <Text style={styles.ghostText}>↓ {t('wallet.receive')}</Text>
        </Pressable>
        {hasKey ? (
          <Pressable style={[styles.action, styles.solid]} onPress={() => setSheet('send')}>
            <Text style={styles.solidText}>↑ {t('wallet.send')}</Text>
          </Pressable>
        ) : null}
      </View>
      {open ? (
        <View style={styles.history}>
          {chain.txs.length ? (
            chain.txs.slice(0, 25).map((tx) => (
              <Pressable key={tx.txid} style={styles.tx} onPress={() => openLink(explorerTx(esploraUrl, tx.txid))}>
                <Text style={[styles.txAmount, tx.sats >= 0 ? styles.in : styles.out]}>
                  {tx.sats >= 0 ? '+' : '−'}
                  {fmt(Math.abs(tx.sats))}
                </Text>
                <Mono style={styles.txMeta} numberOfLines={1}>
                  {tx.confirmed && tx.time ? new Date(tx.time * 1000).toLocaleString(lang, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : t('wallet.pendingTx')}
                </Mono>
              </Pressable>
            ))
          ) : (
            <Mono style={styles.txMeta}>{chain.loading ? '…' : t('wallet.noTx')}</Mono>
          )}
        </View>
      ) : null}
      {sheet === 'info' ? (
        <Sheet title={t('wallet.publicTitle')} onClose={() => setSheet(null)}>
          <Text style={styles.body}>{t('wallet.publicBody')}</Text>
          <Text style={styles.body}>{t('wallet.recoverBody')}</Text>
          <Mono style={styles.small}>{t('wallet.backendNote', { url: esploraUrl })}</Mono>
          <Button label={t('common.done')} onPress={() => setSheet(null)} />
        </Sheet>
      ) : null}
      {sheet === 'receive' ? <ReceiveSheet address={address} onClose={() => setSheet(null)} /> : null}
      {sheet === 'send' && account?.secret ? (
        <SendSheet
          address={address}
          onClose={() => setSheet(null)}
          onSent={() => setTimeout(refresh, 1500)}
          available={chain.balance ? chain.balance.confirmed + chain.balance.unconfirmed : 0}
        />
      ) : null}
    </View>
  );
}

function explorerTx(esplora: string, txid: string): string {
  // mempool.space/api → mempool.space/tx/…; other Esplora hosts: same idea.
  return `${esplora.replace(/\/api\/?$/, '')}/tx/${txid}`;
}

function ReceiveSheet({ address, onClose }: { address: string; onClose: () => void }) {
  const styles = useStyles();
  const t = usePreferences().t;
  const [copied, setCopied] = useState(false);
  return (
    <Sheet title={t('wallet.receiveOnchain')} onClose={onClose}>
      <View style={styles.qr}>
        <QrCode value={address} size={240} />
      </View>
      <Mono style={styles.address} selectable>
        {address}
      </Mono>
      <Button
        label={copied ? t('common.copied') : t('wallet.copyAddress')}
        variant="secondary"
        onPress={async () => {
          await Clipboard.setStringAsync(address);
          setCopied(true);
        }}
      />
      <Mono style={styles.small}>{t('wallet.receiveHint')}</Mono>
    </Sheet>
  );
}

type FeeLevel = keyof FeeRates;
const FEE_LABEL = { fast: 'wallet.feeFast', medium: 'wallet.feeMedium', slow: 'wallet.feeSlow' } as const;

/** Send on-chain to someone else's address (e.g. from a profile): your own coins, their address filled in. */
export function OnchainPaySheet({ to, onClose }: { to: string; onClose: () => void }) {
  const { esploraUrl } = usePreferences();
  const { account } = useAccount();
  const network = useMemo(() => networkOf(esploraUrl), [esploraUrl]);
  const address = useMemo(() => (account ? taprootAddress(account.pubkey, network) : null), [account, network]);
  const chain = useChain(address, esploraUrl);
  if (!address || !account?.secret) return null;
  const available = chain.balance ? chain.balance.confirmed + chain.balance.unconfirmed : 0;
  return <SendSheet address={address} available={available} initialTo={to} onClose={onClose} onSent={() => {}} />;
}

function SendSheet({
  address,
  available,
  initialTo = '',
  onClose,
  onSent,
}: {
  address: string;
  available: number;
  initialTo?: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, lang, esploraUrl } = usePreferences();
  const { account } = useAccount();
  const network = useMemo(() => networkOf(esploraUrl), [esploraUrl]);
  const [to, setTo] = useState(initialTo);
  const [amount, setAmount] = useState('');
  const [all, setAll] = useState(false);
  const [fees, setFees] = useState<FeeRates | null>(null);
  const [level, setLevel] = useState<FeeLevel>('medium');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const fmt = (n: number) => n.toLocaleString(lang);

  useEffect(() => {
    getFeeRates(esploraUrl)
      .then(setFees)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [esploraUrl]);

  const dest = parseBitcoinUri(to).address;
  const sats = Number(amount);
  const validAmount = all || (Number.isInteger(sats) && sats >= 330);
  const validTo = isAddress(dest, network) && dest !== address;

  const review = async () => {
    if (!account?.secret || !fees) return;
    setError('');
    setBusy(true);
    try {
      const utxos = await getUtxos(esploraUrl, address);
      const d = buildTransaction({
        secret: secretBytes(account.secret),
        pubkeyHex: account.pubkey,
        utxos,
        to: dest,
        amount: all ? null : sats,
        feeRate: fees[level],
        network,
      });
      setDraft(d);
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setError(/not enough funds/.test(m) ? t('wallet.notEnough') : m);
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (!draft) return;
    setBusy(true);
    setError('');
    try {
      const txid = await broadcast(esploraUrl, draft.hex);
      setSent(txid);
      onSent();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Sheet title={t('wallet.sendOnchain')} onClose={onClose}>
        <Text style={styles.done}>✓</Text>
        <Mono style={styles.center}>{t('wallet.sentOnchain')}</Mono>
        <Button label={t('wallet.showTx')} variant="ghost" onPress={() => openLink(explorerTx(esploraUrl, sent))} />
        <Button label={t('common.done')} onPress={onClose} />
      </Sheet>
    );
  }

  if (draft) {
    return (
      <Sheet title={t('wallet.review')} onClose={onClose}>
        <Row k={t('wallet.to')} v={dest} mono />
        <Row k={t('wallet.amount')} v={`${fmt(draft.amount)} sats`} />
        <Row k={t('wallet.fee')} v={`${fmt(draft.fee)} sats · ${fees?.[level]} sat/vB`} />
        <Row k={t('wallet.total')} v={`${fmt(draft.amount + draft.fee)} sats`} strong />
        <Mono style={styles.warn}>{t('wallet.final')}</Mono>
        <ErrorText>{error}</ErrorText>
        <Button label={t('wallet.sendNow')} onPress={send} loading={busy} />
        <Button label={t('common.back')} variant="ghost" onPress={() => setDraft(null)} />
      </Sheet>
    );
  }

  return (
    <Sheet title={t('wallet.sendOnchain')} onClose={onClose}>
      <Label>{t('wallet.to')}</Label>
      <View style={styles.inputRow}>
        <View style={styles.grow}>
          <Input value={to} onChangeText={(v) => {
            setTo(v);
            const p = parseBitcoinUri(v);
            if (p.sats) setAmount(String(p.sats));
          }} placeholder="bc1…" autoCapitalize="none" autoCorrect={false} />
        </View>
        <Pressable style={styles.paste} onPress={async () => setTo((await Clipboard.getStringAsync()).trim())}>
          <Text style={styles.pasteText}>{t('wallet.paste')}</Text>
        </Pressable>
      </View>
      {to && !validTo ? <ErrorText>{dest === address ? t('wallet.ownAddress') : t('wallet.badAddress')}</ErrorText> : null}
      <Label>{t('wallet.amount')}</Label>
      <View style={styles.inputRow}>
        <View style={styles.grow}>
          <Input
            value={all ? fmt(available) : amount}
            editable={!all}
            onChangeText={(v) => setAmount(v.replace(/[^0-9]/g, ''))}
            keyboardType="number-pad"
            placeholder="sats"
          />
        </View>
        <Pressable style={[styles.paste, all && { borderColor: colors.primary }]} onPress={() => setAll(!all)}>
          <Text style={[styles.pasteText, all && { color: colors.primary }]}>{t('wallet.max')}</Text>
        </Pressable>
      </View>
      <Label>{t('wallet.speed')}</Label>
      <View style={styles.fees}>
        {(['fast', 'medium', 'slow'] as FeeLevel[]).map((l) => (
          <Pressable key={l} style={[styles.fee, level === l && { borderColor: colors.primary }]} onPress={() => setLevel(l)}>
            <Text style={[styles.feeName, level === l && { color: colors.primary }]}>{t(FEE_LABEL[l])}</Text>
            <Mono style={styles.small}>{fees ? `${fees[l]} sat/vB` : '…'}</Mono>
          </Pressable>
        ))}
      </View>
      <ErrorText>{error}</ErrorText>
      <Button label={t('wallet.review')} onPress={review} loading={busy} disabled={!validTo || !validAmount || !fees} />
    </Sheet>
  );
}

function Row({ k, v, mono = false, strong = false }: { k: string; v: string; mono?: boolean; strong?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Mono style={styles.rowKey}>{k}</Mono>
      <Text style={[styles.rowValue, mono && styles.mono, strong && styles.strong]} selectable>
        {v}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    serverLink: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 13 },
    serverChange: { color: colors.primary, fontFamily: fonts.bold },
    card: {
      borderWidth: 2,
      borderColor: BTC_ORANGE,
      borderRadius: 20,
      padding: space.md,
      gap: space.sm,
      backgroundColor: colors.surface,
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    coin: { width: 44, height: 44, borderRadius: 22, backgroundColor: BTC_ORANGE, alignItems: 'center', justifyContent: 'center' },
    coinText: { color: '#FFFFFF', fontSize: 24, fontFamily: fonts.bold, lineHeight: 28 },
    grow: { flex: 1 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
    title: { color: colors.text, fontFamily: fonts.bold, fontSize: 18 },
    badge: { backgroundColor: colors.borderStrong, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
    badgeText: { color: colors.textDim, fontFamily: fonts.medium, fontSize: 11 },
    sub: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12, marginTop: 2 },
    amount: { alignItems: 'flex-end', maxWidth: 140 },
    sats: { color: BTC_ORANGE, fontFamily: fonts.bold, fontSize: 26 },
    unit: { color: colors.textDim, fontSize: 12 },
    pending: { color: colors.textDim, fontSize: 11 },
    actions: { flexDirection: 'row', gap: space.sm, marginTop: 4 },
    action: { flex: 1, borderRadius: 14, paddingVertical: 12, alignItems: 'center', borderWidth: 1 },
    ghost: { borderColor: colors.borderStrong },
    ghostText: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
    solid: { backgroundColor: BTC_ORANGE, borderColor: BTC_ORANGE },
    solidText: { color: '#1A1000', fontFamily: fonts.bold, fontSize: 14 },
    history: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderStrong, paddingTop: space.sm, gap: 6 },
    tx: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
    txAmount: { fontFamily: fonts.bold, fontSize: 14 },
    in: { color: colors.success },
    out: { color: colors.text },
    txMeta: { color: colors.textDim, fontSize: 11, flexShrink: 1 },
    body: { color: colors.text, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
    small: { color: colors.textDim, fontSize: 11, lineHeight: 16 },
    qr: { alignSelf: 'center', padding: 10, backgroundColor: '#FFFFFF', borderRadius: 16 },
    address: { color: colors.text, fontSize: 13, textAlign: 'center' },
    inputRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
    paste: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12 },
    pasteText: { color: colors.text, fontFamily: fonts.medium, fontSize: 13 },
    fees: { flexDirection: 'row', gap: space.sm },
    fee: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, gap: 2 },
    feeName: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
    row: { gap: 2, paddingVertical: 4 },
    rowKey: { color: colors.textDim, fontSize: 11 },
    rowValue: { color: colors.text, fontFamily: fonts.medium, fontSize: 15 },
    mono: { fontSize: 13 },
    strong: { fontFamily: fonts.bold, fontSize: 17 },
    warn: { color: colors.textDim, fontSize: 12 },
    done: { fontSize: 48, textAlign: 'center', color: colors.success },
    center: { textAlign: 'center' },
  }),
);
