import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';

import { Feed } from '@/components/Feed';
import { Header, Screen } from '@/components/ui';
import { useAccount } from '@/nostr/account';
import { uniq } from '@/nostr/pool';
import { BOOTSTRAP_RELAYS } from '@/nostr/relays';
import { useT } from '@/preferences/PreferencesContext';
import { space } from '@/theme';

/** Notes with one hashtag (t tag), from all read relays. */
export default function TagFeed() {
  const t = useT();
  const { tag } = useLocalSearchParams<{ tag: string }>();
  const { readRelays } = useAccount();
  const relays = useMemo(() => uniq([...readRelays, ...BOOTSTRAP_RELAYS]), [readRelays]);
  const filter = useMemo(() => (tag ? { kinds: [1], '#t': [tag.toLowerCase()] } : null), [tag]);
  return (
    <Screen padded={false}>
      <View style={{ paddingHorizontal: space.md }}>
        <Header title={t('tag.title', { tag: tag ?? '' })} />
      </View>
      <Feed filter={filter} relays={relays} />
    </Screen>
  );
}
