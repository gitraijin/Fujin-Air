import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DmNotices } from '@/components/DmNotices';
import { Feed } from '@/components/Feed';
import { NotificationRow } from '@/components/NotificationRow';
import { AutoHide } from '@/components/AutoHide';
import { Header, Screen } from '@/components/ui';
import { useAccount } from '@/nostr/account';
import { uniq } from '@/nostr/pool';
import { BOOTSTRAP_RELAYS } from '@/nostr/relays';
import { useTabBarHeight } from '@/lib/chrome';
import { useT } from '@/preferences/PreferencesContext';
import { space, useTheme } from '@/theme';

export default function Notifications() {
  const t = useT();
  const { account, readRelays } = useAccount();
  const me = account?.pubkey;
  const relays = useMemo(() => uniq([...readRelays, ...BOOTSTRAP_RELAYS]), [readRelays]);
  const filter = useMemo(() => (me ? { kinds: [1, 6, 7, 1111, 9735], '#p': [me] } : null), [me]);
  const { colors } = useTheme();
  const [headHeight, setHeadHeight] = useState(0);
  // The tab bar lies over the feed; the screen itself already keeps clear of the bottom inset.
  const barSpace = Math.max(0, useTabBarHeight() - useSafeAreaInsets().bottom);
  return (
    <Screen padded={false}>
      {/* The header lies over the feed and slides away while scrolling down; the tab bar too. */}
      <View style={{ flex: 1, overflow: 'hidden' }}>
        <AutoHide style={{ paddingHorizontal: space.md, backgroundColor: colors.bg }} onHeight={setHeadHeight}>
          <Header title={t('notif.title')} back={false} />
        </AutoHide>
        <Feed
          filter={filter}
          relays={relays}
          render={(e) => <NotificationRow event={e} />}
          exclude={me}
          header={<DmNotices />}
          tab="notifications"
          autoHide
          insetTop={headHeight}
          insetBottom={barSpace}
        />
      </View>
    </Screen>
  );
}
