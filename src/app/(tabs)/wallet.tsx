import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { LightningCard } from '@/components/LightningWallet';
import { OnchainCard } from '@/components/OnchainWallet';
import { Sheet } from '@/components/Sheet';
import { Button, ErrorText, Header, Input, Label, Mono, Screen } from '@/components/ui';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';
import { isNwcUri, useWallet } from '@/zap/wallet';

/** Wallet tab: the on-chain Taproot wallet of the account plus any number of NWC (Lightning) wallets. */
export default function WalletTab() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, onchain } = usePreferences();
  const wallet = useWallet();
  const [adding, setAdding] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <Screen padded={false}>
      <View style={styles.top}>
        <Header
          title={t('tab.wallet')}
          back={false}
          right={
            <Pressable onPress={() => setAdding(true)} hitSlop={10} accessibilityLabel={t('wallet.addNwc')}>
              <Text style={[styles.plus, { color: colors.text }]}>＋</Text>
            </Pressable>
          }
        />
      </View>
      <ScrollView
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => setRefreshKey((k) => k + 1)} tintColor={colors.primary} colors={[colors.primary]} />}>
        {onchain ? <OnchainCard refreshKey={refreshKey} /> : null}
        {wallet.wallets.map((w) => (
          <LightningCard key={w.id} wallet={w} refreshKey={refreshKey} />
        ))}
        {!wallet.wallets.length ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{t('wallet.emptyTitle')}</Text>
            <Text style={styles.emptyText}>{t('wallet.emptyText')}</Text>
            <Button label={`＋ ${t('wallet.addNwc')}`} onPress={() => setAdding(true)} />
          </View>
        ) : null}
        {wallet.wallets.length > 1 ? <Mono style={styles.help}>{t('settings.walletsHelp')}</Mono> : null}
      </ScrollView>
      {adding ? <AddSheet onClose={() => setAdding(false)} /> : null}
    </Screen>
  );
}

function AddSheet({ onClose }: { onClose: () => void }) {
  const styles = useStyles();
  const { t } = usePreferences();
  const wallet = useWallet();
  const [uri, setUri] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const add = async () => {
    setError('');
    if (!isNwcUri(uri)) return setError(t('settings.nwcInvalid'));
    setBusy(true);
    try {
      const info = await wallet.addWallet(uri, name);
      if (!info.canPay) setError(t('settings.nwcNoPay'));
      else onClose();
    } catch (e) {
      setError(t('common.error', { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title={t('wallet.addNwc')} onClose={onClose}>
      <Mono style={styles.help}>{t('settings.nwcHelp')}</Mono>
      <Label>{t('settings.walletName')}</Label>
      <Input value={name} onChangeText={setName} placeholder={t('settings.walletNamePlaceholder')} maxLength={40} />
      <Label>{t('settings.nwcField')}</Label>
      <Input value={uri} onChangeText={setUri} placeholder="nostr+walletconnect://…" secureTextEntry autoCapitalize="none" />
      <ErrorText>{error}</ErrorText>
      <Button label={t('settings.nwcSave')} onPress={add} loading={busy} disabled={!uri.trim()} />
    </Sheet>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    top: { paddingHorizontal: space.md },
    plus: { fontSize: 28, fontFamily: fonts.regular, paddingHorizontal: 4 },
    list: { padding: space.md, gap: space.md, paddingBottom: space.xl * 2 },
    empty: { alignItems: 'center', gap: space.md, paddingVertical: space.xl, paddingHorizontal: space.md },
    emptyTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 22, textAlign: 'center' },
    emptyText: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 14, textAlign: 'center', lineHeight: 20 },
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
  }),
);
