import type { NostrEvent } from 'nostr-tools/pure';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAccount } from '@/nostr/account';
import { shortNpub } from '@/nostr/keys';
import { uniq } from '@/nostr/pool';
import { displayName, useProfile } from '@/nostr/profiles';
import { BOOTSTRAP_RELAYS, STORM_RELAY } from '@/nostr/relays';
import { refreshStats } from '@/nostr/stats';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';
import { useWallet } from '@/zap/wallet';
import { requestZapInvoice } from '@/zap/zap';

import { Button, ErrorText, Input, Label, Mono } from './ui';

const PRESETS = [1, 5, 21, 100, 500, 1000, 5000, 21000];

type State = { kind: 'idle' } | { kind: 'busy' } | { kind: 'paid' } | { kind: 'opened' } | { kind: 'error'; message: string };

/** Zap dialog for a note or a profile (NIP-57). */
export function ZapSheet({
  recipient,
  event,
  onClose,
  onPaid,
  relays: extraRelays = [],
}: {
  recipient: string;
  event?: NostrEvent;
  /** Relays that should get the receipt first (e.g. a group's relay). */
  relays?: string[];
  onClose: () => void;
  /** Called after a payment went through (in the background), e.g. for the zap effect. */
  onPaid?: (sats: number) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, lang } = usePreferences();
  const profile = useProfile(recipient);
  const { sign, readRelays, writeRelays } = useAccount();
  const wallet = useWallet();
  const [amount, setAmount] = useState(String(wallet.defaultSats));
  const [comment, setComment] = useState('');
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [walletId, setWalletId] = useState(wallet.active?.id ?? '');
  // A wallet tapped here pays; otherwise the signer app (Kinko) goes first.
  const [picked, setPicked] = useState(false);
  const sats = Number(amount);
  const valid = Number.isInteger(sats) && sats > 0;
  const name = displayName(profile, shortNpub(recipient));

  const zap = async () => {
    if (!profile || !valid) return;
    setState({ kind: 'busy' });
    try {
      // The receipt goes to our read relays (so we see it) and the recipient's usual ones.
      // The RaijinHub relay first: News counts zaps whose receipts reach it.
      const relays = uniq([...extraRelays, STORM_RELAY, ...readRelays, ...writeRelays, ...BOOTSTRAP_RELAYS]);
      const invoice = await requestZapInvoice({ recipient, profile, event, amountSats: sats, comment: comment.trim(), relays, sign });
      const byHand = wallet.usesNwc && (picked || !wallet.usesSigner);
      const result = await wallet.pay(invoice, byHand ? walletId || undefined : undefined);
      setState({ kind: result });
      if (result === 'paid' && onPaid) {
        // Close first, so the effect plays on the note and not behind the dialog.
        onClose();
        setTimeout(() => onPaid(sats), 150);
      }
      // The receipt (kind 9735) comes from the recipient's wallet server; look for it shortly.
      if (event) refreshStats(event.id, result === 'paid' ? 4000 : 30000);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setState({ kind: 'error', message: /No Activity found|ActivityNotFound|Unable to open/i.test(message) ? t('zap.noWalletApp') : message });
    }
  };

  const done = state.kind === 'paid' || state.kind === 'opened';
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Mono style={styles.title}>{`⚡ ${t('zap.title', { name })}`}</Mono>
          {done ? (
            <>
              <Text style={styles.big}>{state.kind === 'paid' ? '✓' : '↗'}</Text>
              <Mono style={styles.center}>
                {state.kind === 'paid' ? t('zap.paid', { amount: sats.toLocaleString(lang) }) : t('zap.opened')}
              </Mono>
              <Button label={t('common.done')} onPress={onClose} />
            </>
          ) : (
            <>
              <View style={styles.presets}>
                {PRESETS.map((p) => (
                  <Pressable key={p} onPress={() => setAmount(String(p))} style={[styles.preset, Number(amount) === p && styles.presetOn]}>
                    <Mono style={[styles.presetText, Number(amount) === p && { color: colors.primary }]}>{p.toLocaleString(lang)}</Mono>
                  </Pressable>
                ))}
              </View>
              <Label>{t('zap.amount')}</Label>
              <Input value={amount} onChangeText={(v) => setAmount(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" />
              <Label>{t('zap.comment')}</Label>
              <Input value={comment} onChangeText={setComment} autoCapitalize="sentences" autoCorrect maxLength={200} />
              {wallet.usesNwc && wallet.wallets.length > 1 ? (
                <>
                  <Label>{t('zap.wallet')}</Label>
                  <View style={styles.presets}>
                    {wallet.wallets.map((w) => (
                      <Pressable
                        key={w.id}
                        onPress={() => {
                          setWalletId(w.id);
                          setPicked(true);
                        }}
                        style={[styles.preset, picked && walletId === w.id && styles.presetOn]}>
                        <Mono style={[styles.presetText, picked && walletId === w.id && { color: colors.primary }]} numberOfLines={1}>
                          {w.name}
                        </Mono>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}
              <Mono style={styles.hint}>
                {wallet.usesSigner && !picked
                  ? t('zap.viaSigner')
                  : wallet.usesNwc
                    ? t('zap.viaNwcNamed', { name: wallet.wallets.find((w) => w.id === walletId)?.name ?? wallet.active?.name ?? 'NWC' })
                    : t('zap.viaApp')}
              </Mono>
              {state.kind === 'error' ? <ErrorText>{state.message}</ErrorText> : null}
              <Button
                label={t('zap.send', { amount: valid ? sats.toLocaleString(lang) : '…' })}
                onPress={zap}
                loading={state.kind === 'busy'}
                disabled={!valid || !profile}
              />
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.surface,
      borderTopWidth: 1,
      borderColor: colors.primary,
      padding: space.lg,
      paddingBottom: space.xl,
      gap: space.sm,
    },
    title: { fontFamily: fonts.bold, fontSize: 15, color: colors.text },
    presets: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    preset: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 12, maxWidth: 200 },
    presetOn: { borderColor: colors.primary },
    presetText: { fontFamily: fonts.medium, fontSize: 13, color: colors.textDim },
    hint: { color: colors.textDim, fontSize: 11 },
    big: { fontSize: 48, textAlign: 'center', color: colors.success },
    center: { textAlign: 'center' },
  }),
);
