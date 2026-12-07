import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { Feed } from '@/components/Feed';
import { Header, Screen } from '@/components/ui';
import { useAccount } from '@/nostr/account';
import { uniq } from '@/nostr/pool';
import { BOOTSTRAP_RELAYS } from '@/nostr/relays';
import { useT } from '@/preferences/PreferencesContext';
import { space } from '@/theme';

/** Pictures from the people you follow, as a grid (everyone's when you follow nobody yet). */
export default function Pictures() {
  const t = useT();
  const { follows, followsKnown, readRelays } = useAccount();
  const filter = useMemo(() => {
    if (!followsKnown) return null;
    return follows.length > 1 ? { kinds: [1], authors: follows.slice(-1000) } : { kinds: [1] };
  }, [follows, followsKnown]);
  const relays = useMemo(() => uniq([...readRelays, ...BOOTSTRAP_RELAYS]).slice(0, 10), [readRelays]);
  return (
    <Screen padded={false}>
      <View style={styles.top}>
        <Header title={t('menu.pictures')} />
      </View>
      <Feed filter={filter} relays={relays} gallery />
    </Screen>
  );
}

const styles = StyleSheet.create({ top: { paddingHorizontal: space.md } });
