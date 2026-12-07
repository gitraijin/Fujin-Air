import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Button, Header, Mono, Screen } from '@/components/ui';
import { useAccount } from '@/nostr/account';
import { shortNpub } from '@/nostr/keys';
import { displayName, useProfile } from '@/nostr/profiles';
import { useT } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';

function AccountRow({ pubkey, readonly, signer, active }: { pubkey: string; readonly: boolean; signer: boolean; active: boolean }) {
  const styles = useStyles();
  const t = useT();
  const profile = useProfile(pubkey);
  const { switchAccount, removeAccount, accounts } = useAccount();
  const [confirm, setConfirm] = useState(false);
  const name = displayName(profile, shortNpub(pubkey));

  return (
    <View style={[styles.row, active && styles.active]}>
      <Pressable
        style={styles.main}
        onPress={async () => {
          await switchAccount(pubkey);
          router.replace('/home');
        }}>
        <Avatar pubkey={pubkey} size={46} />
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <Mono style={styles.meta}>
            {[active ? t('accounts.active') : null, readonly ? t('accounts.readonly') : null, signer ? t('accounts.signer') : null].filter(Boolean).join(' · ') || shortNpub(pubkey)}
          </Mono>
        </View>
        <Pressable hitSlop={10} onPress={() => setConfirm((c) => !c)}>
          <Text style={styles.remove}>✕</Text>
        </Pressable>
      </Pressable>
      {confirm ? (
        <View style={styles.confirm}>
          <Mono style={styles.warn}>{t('accounts.removeConfirm', { name })}</Mono>
          <Button
            label={t('accounts.remove')}
            variant="danger"
            onPress={async () => {
              const last = accounts.length === 1;
              await removeAccount(pubkey);
              if (last) router.replace('/onboarding');
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

export default function Accounts() {
  const t = useT();
  const { accounts, account } = useAccount();
  return (
    <Screen scroll>
      <Header title={t('accounts.title')} />
      {accounts.map((a) => (
        <AccountRow key={a.pubkey} pubkey={a.pubkey} readonly={!a.secret && !a.bunker && !a.nip55} signer={!a.secret && !!(a.bunker || a.nip55)} active={a.pubkey === account?.pubkey} />
      ))}
      <Button label={t('accounts.add')} variant="secondary" onPress={() => router.push({ pathname: '/onboarding', params: { add: '1' } })} />
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    // Rounded cards like the panels elsewhere; the active account in the accent colour.
    row: { borderWidth: 1, borderRadius: 16, overflow: 'hidden', borderColor: colors.border, backgroundColor: colors.surface },
    active: { borderColor: colors.primary, borderWidth: 1.5 },
    main: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
    text: { flex: 1, gap: 2 },
    name: { color: colors.text, fontSize: 16, fontFamily: fonts.bold },
    meta: { color: colors.textDim, fontSize: 12 },
    remove: { color: colors.textDim, fontSize: 16, fontFamily: fonts.bold, padding: 4 },
    confirm: { padding: space.md, paddingTop: 0, gap: space.sm },
    warn: { color: colors.danger, fontSize: 12 },
  }),
);
